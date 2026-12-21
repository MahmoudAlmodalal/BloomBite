"use client";

import createClient from "openapi-fetch";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import type { components, paths } from "@/lib/api.generated";
import { Button } from "@/components/ui/button";
import { clearDevice, RequestError } from "@/components/identity/api";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { isAbortError } from "@/components/dashboard/api";
import {
  DetailGrid,
  LtrValue,
  Money,
  StatusBadge,
  type StatusTone,
} from "@/components/dashboard/detail";
import {
  AccessDeniedState,
  ConflictBanner,
  EmptyState,
  ErrorRetryState,
  LoadingState,
  NoticeBanner,
} from "@/components/dashboard/feedback";
import { FilterBar, FilterField } from "@/components/dashboard/filters";
import { FormField } from "@/components/dashboard/form";
import shellStyles from "@/components/dashboard/shell-views.module.css";
import styles from "./reconciliation.module.css";

type StaffPaymentReviewList = components["schemas"]["StaffPaymentReviewList"];
type StaffPaymentReviewItem = components["schemas"]["StaffPaymentReviewItem"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const LEGACY_URL = "/api/v1/staff/console/payments";

function buildPaymentsHref(params: {
  reference?: string;
  page?: string;
  page_size?: string;
}): string {
  const sp = new URLSearchParams();
  if (params.reference) sp.set("reference", params.reference);
  if (params.page && params.page !== "1") sp.set("page", params.page);
  if (params.page_size && params.page_size !== "25") sp.set("page_size", params.page_size);
  const qs = sp.toString();
  return qs ? `/admin/payments?${qs}` : "/admin/payments";
}

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function formatUtcTimestamp(iso: string): string {
  return iso.replace("T", " ").replace(/\.\d+Z$/, "Z");
}

function statusTone(status: string): StatusTone {
  if (status === "paid" || status === "completed" || status === "delivered") return "success";
  if (status === "failed" || status === "mismatch" || status === "expired" || status === "cancelled") {
    return "error";
  }
  if (
    status === "pending" ||
    status === "pending_payment" ||
    status === "timeout" ||
    status === "awaiting_payment" ||
    status === "partially_refunded"
  ) {
    return "warning";
  }
  return "info";
}

function localizedStatus(value: string, en: boolean): string {
  const labels: Record<string, [string, string]> = {
    pending: ["Pending", "قيد الانتظار"],
    pending_payment: ["Pending payment", "بانتظار تأكيد الدفع"],
    paid: ["Paid", "مدفوع"],
    failed: ["Failed", "فشل"],
    timeout: ["Timeout", "انتهت المهلة"],
    mismatch: ["Mismatch", "تعارض"],
    refunded: ["Refunded", "مسترد"],
    partially_refunded: ["Partially refunded", "مسترد جزئيًا"],
    completed: ["Completed", "مكتمل"],
    awaiting_payment: ["Awaiting payment", "بانتظار الدفع"],
    awaiting_acceptance: ["Awaiting acceptance", "بانتظار القبول"],
    expired: ["Expired", "منتهي الصلاحية"],
    cancelled: ["Cancelled", "ملغى"],
    created: ["Created", "تم الإنشاء"],
    lookup: ["Provider check", "فحص المزود"],
    callback: ["Callback", "إشعار المزود"],
    refund: ["Refund", "استرداد"],
  };
  const pair = labels[value];
  return pair ? (en ? pair[0] : pair[1]) : value;
}

function errorMessage(code: string, en: boolean): string {
  const messages: Record<string, [string, string]> = {
    invalid: [
      "Check the reference, evidence, and resolution notes (non-empty, within limits).",
      "تحقق من المرجع ودليل التسوية وملاحظات الحل (غير فارغة وضمن الحد المسموح).",
    ],
    invalid_query: [
      "Unsupported or duplicate query parameters were supplied.",
      "تم تمرير معاملات بحث غير مدعومة أو مكررة.",
    ],
    invalid_page: ["Select a valid page number.", "اختر رقم صفحة صالحًا."],
    invalid_page_size: ["Page size must be between 1 and 50.", "يجب أن يكون حجم الصفحة بين 1 و50."],
    forbidden: [
      "You do not have permission to review payments.",
      "ليست لديك صلاحية لمراجعة المدفوعات.",
    ],
    conflict: [
      "This payment is no longer unresolved. Refresh the queue to review its latest status.",
      "لم يعد هذا الدفع غير محسوم. حدّث القائمة لمراجعة آخر حالة.",
    ],
    retry: [
      "A concurrent update occurred. Refresh and review before retrying.",
      "حدث تحديث متزامن. حدّث الصفحة وراجع الحالة قبل إعادة المحاولة.",
    ],
    unavailable: [
      "Payment verification service is temporarily unavailable.",
      "خدمة التحقق من المدفوعات غير متاحة مؤقتًا.",
    ],
  };
  const pair = messages[code];
  return pair
    ? en
      ? pair[0]
      : pair[1]
    : en
      ? "Could not complete this request. Refresh and try again."
      : "تعذّر إتمام الطلب. حدّث الصفحة وحاول مجددًا.";
}

type ReadState =
  | { kind: "loading" }
  | { kind: "ready"; data: StaffPaymentReviewList }
  | { kind: "denied"; code: string }
  | { kind: "error"; code: string };

type ActionBanner =
  | { kind: "resolved"; reference: string }
  | { kind: "open"; reference: string }
  | { kind: "conflict"; reference: string }
  | { kind: "uncertain"; reference: string }
  | { kind: "error"; reference: string; code: string };

type FormDraft = {
  evidence: string;
  resolution: string;
  error: string | null;
};

export function ReconciliationView() {
  const { session, overview, en } = useAdminShell();
  const router = useRouter();
  const searchParams = useSearchParams();
  const refInputId = useId();

  const referenceParam = (searchParams.get("reference") ?? "").trim().toUpperCase();
  const pageParam = searchParams.get("page") ?? "1";
  const pageSizeParam = searchParams.get("page_size") ?? "25";

  const [draftState, setDraftState] = useState<{ key: string; value: string }>({
    key: referenceParam,
    value: referenceParam,
  });
  const referenceDraft = draftState.key === referenceParam ? draftState.value : referenceParam;
  const [reloadTick, setReloadTick] = useState(0);
  const [state, setState] = useState<ReadState>({ kind: "loading" });
  const [drafts, setDrafts] = useState<Record<string, FormDraft>>({});
  const [submittingRef, setSubmittingRef] = useState<string | null>(null);
  const [banner, setBanner] = useState<ActionBanner | null>(null);

  const canAccess = overview.capabilities.operations || overview.capabilities.support;

  const currentHref = useMemo(
    () =>
      buildPaymentsHref({
        reference: referenceParam,
        page: pageParam,
        page_size: pageSizeParam,
      }),
    [referenceParam, pageParam, pageSizeParam],
  );

  useEffect(() => {
    if (!canAccess) {
      return;
    }
    const controller = new AbortController();
    let cancelled = false;

    const load = async () => {
      setState({ kind: "loading" });
      try {
        const query: NonNullable<paths["/staff/payments"]["get"]["parameters"]["query"]> = {};
        if (referenceParam) query.reference = referenceParam;
        const parsedPage = Number.parseInt(pageParam, 10);
        if (Number.isFinite(parsedPage) && parsedPage >= 1) query.page = parsedPage;
        const parsedSize = Number.parseInt(pageSizeParam, 10);
        if (Number.isFinite(parsedSize) && parsedSize >= 1) query.page_size = parsedSize;

        const { data, error, response } = await client.GET("/staff/payments", {
          params: { query },
          headers: { "X-Identity-ID": String(session.id) },
          signal: controller.signal,
        });
        if (cancelled) return;
        if (response.status === 401) {
          clearDevice();
          window.location.replace(`/sign-in?returnTo=${encodeURIComponent(currentHref)}`);
          return;
        }
        if (response.status === 403) {
          setState({ kind: "denied", code: errorCodeFromBody(error) });
          return;
        }
        if (!response.ok || !data) {
          setState({ kind: "error", code: errorCodeFromBody(error) });
          return;
        }
        setState({ kind: "ready", data });
      } catch (err) {
        if (cancelled || isAbortError(err)) return;
        const code = err instanceof RequestError ? err.message : "unavailable";
        setState({ kind: "error", code });
      }
    };

    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [canAccess, session.id, session.grant_id, referenceParam, pageParam, pageSizeParam, reloadTick, currentHref]);

  const handleFilterSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleaned = referenceDraft.trim().toUpperCase();
    router.push(buildPaymentsHref({ reference: cleaned, page: "1", page_size: pageSizeParam }));
  };

  const handleReset = () => {
    setDraftState({ key: "", value: "" });
    setBanner(null);
    router.push(buildPaymentsHref({ page: "1", page_size: pageSizeParam }));
  };

  const updateDraft = (reference: string, patch: Partial<FormDraft>) => {
    setDrafts(prev => {
      const current = prev[reference] ?? { evidence: "", resolution: "", error: null };
      return { ...prev, [reference]: { ...current, ...patch } };
    });
  };

  const handleReconcile = async (event: FormEvent<HTMLFormElement>, item: StaffPaymentReviewItem) => {
    event.preventDefault();
    if (submittingRef !== null) return;
    const draft = drafts[item.reference] ?? { evidence: "", resolution: "", error: null };
    const evidence = draft.evidence.trim();
    const resolution = draft.resolution.trim();
    if (!evidence || evidence.length > 200 || !resolution || resolution.length > 200) {
      updateDraft(item.reference, {
        error: en
          ? "Enter evidence and resolution notes (1 to 200 characters each)."
          : "أدخل دليل التسوية وملاحظات الحل (من 1 إلى 200 حرف لكل منهما).",
      });
      return;
    }
    if (!session.grant_id) {
      setBanner({ kind: "error", reference: item.reference, code: "forbidden" });
      return;
    }

    setSubmittingRef(item.reference);
    setBanner(null);
    updateDraft(item.reference, { error: null });

    try {
      const csrfRes = await fetch("/api/v1/auth/csrf", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!csrfRes.ok) {
        setBanner({ kind: "uncertain", reference: item.reference });
        return;
      }
      const csrfJson = (await csrfRes.json()) as { csrfToken?: string };
      if (!csrfJson.csrfToken) {
        setBanner({ kind: "uncertain", reference: item.reference });
        return;
      }

      const { data, error, response } = await client.POST("/staff/payments/reconcile", {
        params: {
          header: {
            "X-Identity-ID": session.id,
            "X-CSRFToken": csrfJson.csrfToken,
          },
        },
        body: {
          grant_id: session.grant_id,
          reference: item.reference,
          evidence,
          resolution,
        },
      });

      if (response.status === 401) {
        clearDevice();
        window.location.replace(`/sign-in?returnTo=${encodeURIComponent(currentHref)}`);
        return;
      }
      if (response.status === 409) {
        setBanner({ kind: "conflict", reference: item.reference });
        return;
      }
      if (response.status >= 500) {
        setBanner({ kind: "uncertain", reference: item.reference });
        return;
      }
      if (!response.ok || !data) {
        setBanner({
          kind: "error",
          reference: item.reference,
          code: errorCodeFromBody(error),
        });
        return;
      }

      setDrafts(prev => {
        const next = { ...prev };
        delete next[item.reference];
        return next;
      });
      setBanner({
        kind: data.resolved ? "resolved" : "open",
        reference: item.reference,
      });
      setReloadTick(tick => tick + 1);
    } catch {
      // Never auto-retry uncertain writes; operator must recheck current status first.
      setBanner({ kind: "uncertain", reference: item.reference });
    } finally {
      setSubmittingRef(null);
    }
  };

  return (
    <div className={styles.stack}>
      <header className={shellStyles.pageHeader}>
        <div className={shellStyles.pageHeaderCopy}>
          <h1 className={shellStyles.pageTitle}>
            {en ? "Payment reconciliation" : "مراجعة المدفوعات"}
          </h1>
          <p className={shellStyles.pageDescription}>
            {en
              ? "Compare payment attempts with order status and verify delayed outcomes against the provider."
              : "قارن محاولات الدفع بحالة الطلب وتحقق من النتائج المتأخرة لدى مزود الدفع."}
          </p>
        </div>
        <div className={styles.actionsRow}>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Django renders this fallback. */}
          <a href={`${LEGACY_URL}?legacy=1`} className={styles.inlineLink}>
            {en ? "Legacy console" : "الواجهة السابقة"}
          </a>
          <Button
            variant="outline"
            size="md"
            width="content"
            type="button"
            disabled={state.kind === "loading" || submittingRef !== null}
            onClick={() => setReloadTick(tick => tick + 1)}
          >
            {en ? "Refresh" : "تحديث"}
          </Button>
        </div>
      </header>

      <FilterBar
        ariaLabel={en ? "Lookup payment by order reference" : "البحث عن دفع بمرجع الطلب"}
        onSubmit={handleFilterSubmit}
        onReset={referenceParam ? handleReset : undefined}
        applyLabel={en ? "Show payment timeline" : "عرض سجل الدفع"}
        clearLabel={en ? "Unresolved payments" : "المدفوعات غير المحسومة"}
        busy={state.kind === "loading"}
      >
        <FilterField id={refInputId} label={en ? "Order reference" : "مرجع الطلب"}>
          <input
            id={refInputId}
            name="reference"
            type="text"
            maxLength={24}
            dir="ltr"
            value={referenceDraft}
            onChange={event => setDraftState({ key: referenceParam, value: event.target.value })}
            placeholder={en ? "e.g. BB-1A2B3C4D" : "مثال: BB-1A2B3C4D"}
            className={styles.controlInput}
          />
        </FilterField>
      </FilterBar>

      {banner?.kind === "resolved" && (
        <NoticeBanner tone="success" title={en ? "Payment verified" : "تم التحقق من الدفع"}>
          <span>
            {en
              ? `Payment verified and review recorded for ${banner.reference}.`
              : `تم التحقق من الدفع وتسجيل المراجعة للطلب ${banner.reference}.`}
          </span>
        </NoticeBanner>
      )}
      {banner?.kind === "open" && (
        <NoticeBanner tone="warning" title={en ? "Still unresolved" : "لم تحسم النتيجة بعد"}>
          <span>
            {en
              ? `The outcome for ${banner.reference} remains unresolved. Review recorded.`
              : `لم تحسم النتيجة للطلب ${banner.reference} بعد. تم تسجيل المراجعة.`}
          </span>
        </NoticeBanner>
      )}
      {banner?.kind === "conflict" && (
        <ConflictBanner
          title={en ? "Queue changed" : "تغيرت حالة الدفع"}
          description={errorMessage("conflict", en)}
          actionLabel={en ? "Refresh queue" : "تحديث القائمة"}
          onAction={() => {
            setBanner(null);
            setReloadTick(tick => tick + 1);
          }}
        />
      )}
      {banner?.kind === "uncertain" && (
        <ConflictBanner
          title={en ? "Check status before retrying" : "تحقق من الحالة قبل إعادة المحاولة"}
          description={
            en
              ? `We could not confirm whether the reconciliation for ${banner.reference} was saved. Refresh to verify its latest state before retrying.`
              : `تعذّر تأكيد حفظ المراجعة للطلب ${banner.reference}. حدّث الصفحة للتحقق من آخر حالة قبل إعادة المحاولة.`
          }
          actionLabel={en ? "Recheck status" : "إعادة فحص الحالة"}
          onAction={() => {
            setBanner(null);
            setReloadTick(tick => tick + 1);
          }}
        />
      )}
      {banner?.kind === "error" && (
        <NoticeBanner tone="error" role="alert">
          <span>{errorMessage(banner.code, en)}</span>
        </NoticeBanner>
      )}

      {!canAccess ? (
        <AccessDeniedState
          title={en ? "Access denied" : "الوصول مرفوض"}
          description={errorMessage("forbidden", en)}
          code="forbidden"
        />
      ) : (
        <>
          {state.kind === "loading" && (
            <LoadingState
              label={en ? "Loading payment reviews…" : "جارٍ تحميل مراجعة المدفوعات…"}
              rows={4}
            />
          )}

          {state.kind === "denied" && (
            <AccessDeniedState
              title={en ? "Access denied" : "الوصول مرفوض"}
              description={errorMessage(state.code, en)}
              code={state.code}
            />
          )}
        </>
      )}

      {canAccess && state.kind === "error" && (
        <ErrorRetryState
          title={en ? "Could not load payment reviews" : "تعذّر تحميل مراجعة المدفوعات"}
          description={errorMessage(state.code, en)}
          errorCode={state.code}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={() => setReloadTick(tick => tick + 1)}
        />
      )}

      {canAccess && state.kind === "ready" && (
        <>
          {!state.data.can_check && (
            <NoticeBanner tone="info">
              {en
                ? "Read-only support view: operator evidence notes and reconciliation actions are restricted to operations staff."
                : "عرض دعم للقراءة فقط: ملاحظات أدلة التسوية وإجراءات إعادة التحقق متاحة لفريق العمليات فقط."}
            </NoticeBanner>
          )}

          {state.data.items.length === 0 ? (
            <EmptyState
              title={en ? "No matching payments" : "لا توجد مدفوعات مطابقة"}
              description={
                referenceParam
                  ? en
                    ? `No payment events matched reference ${referenceParam}.`
                    : `لم يتم العثور على أحداث دفع للمرجع ${referenceParam}.`
                  : en
                    ? "All payment attempts and reversals are currently resolved."
                    : "جميع محاولات الدفع وعمليات الاسترداد محسومة حاليًا."
              }
              action={
                referenceParam ? (
                  <Link
                    href={buildPaymentsHref({ page: "1", page_size: pageSizeParam })}
                    className={styles.inlineLink}
                  >
                    {en ? "Unresolved payments" : "المدفوعات غير المحسومة"}
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <div className={styles.stack}>
              {state.data.items.map(item => {
                const draft = drafts[item.reference] ?? {
                  evidence: "",
                  resolution: "",
                  error: null,
                };
                const evidenceId = `evidence-${item.reference}`;
                const resolutionId = `resolution-${item.reference}`;
                const isBusy = submittingRef === item.reference;

                return (
                  <article key={item.id} className={styles.card}>
                    <header className={styles.cardHeader}>
                      <div className={styles.cardTitleRow}>
                        <h2 className={styles.cardTitle}>
                          <LtrValue mono>{item.reference}</LtrValue>
                        </h2>
                        <StatusBadge tone={statusTone(item.payment_status)}>
                          {localizedStatus(item.payment_status, en)}
                        </StatusBadge>
                        {item.unresolved && (
                          <StatusBadge tone="warning">
                            {en ? "Needs review" : "تحتاج مراجعة"}
                          </StatusBadge>
                        )}
                      </div>
                      <Money value={item.total} currency={item.currency} size="md" />
                    </header>

                    <DetailGrid
                      columns={3}
                      items={[
                        {
                          key: "order-status",
                          label: en ? "Order status" : "حالة الطلب",
                          value: localizedStatus(item.order_status, en),
                        },
                        {
                          key: "payment-method",
                          label: en ? "Payment method" : "طريقة الدفع",
                          value: <LtrValue>{item.payment_method}</LtrValue>,
                        },
                        {
                          key: "attempts",
                          label: en ? "Attempts" : "المحاولات",
                          value:
                            item.attempts.length === 0 ? (
                              "—"
                            ) : (
                              <span className={styles.compactStack}>
                                {item.attempts.map(attempt => (
                                  <span key={attempt.attempt_suffix} className={styles.timelineMeta}>
                                    <LtrValue mono>…{attempt.attempt_suffix}</LtrValue>
                                    {attempt.masked_reference && (
                                      <LtrValue>{attempt.masked_reference}</LtrValue>
                                    )}
                                    <Money value={attempt.amount} currency={attempt.currency} />
                                    <StatusBadge tone={statusTone(attempt.status)}>
                                      {localizedStatus(attempt.status, en)}
                                    </StatusBadge>
                                  </span>
                                ))}
                              </span>
                            ),
                        },
                      ]}
                    />

                    <section className={styles.compactStack}>
                      <h3 className={styles.sectionHeading}>
                        {en ? "Payment timeline" : "سجل الدفع"}
                      </h3>
                      <ol className={styles.timelineList}>
                        {item.timeline.map(event => (
                          <li
                            key={event.id}
                            className={[
                              styles.timelineItem,
                              event.needs_review && styles.timelineItemFlagged,
                            ]
                              .filter(Boolean)
                              .join(" ")}
                          >
                            <div className={styles.timelineMeta}>
                              <time dateTime={event.created_at}>
                                <LtrValue mono>{formatUtcTimestamp(event.created_at)}</LtrValue>
                              </time>
                              <LtrValue mono>…{event.attempt_suffix}</LtrValue>
                              {event.masked_reference && <LtrValue>{event.masked_reference}</LtrValue>}
                              {event.refund_suffix && (
                                <LtrValue mono>…{event.refund_suffix}</LtrValue>
                              )}
                              <Money value={event.amount} currency={event.currency} />
                              <StatusBadge tone={statusTone(event.outcome)}>
                                {localizedStatus(event.kind, en)} · {localizedStatus(event.outcome, en)}
                              </StatusBadge>
                            </div>
                          </li>
                        ))}
                      </ol>
                    </section>

                    {state.data.can_check && item.checks.length > 0 && (
                      <section className={styles.compactStack}>
                        <h3 className={styles.sectionHeading}>
                          {en ? "Operator checks" : "مراجعات المشغلين"}
                        </h3>
                        <ul className={styles.checksList}>
                          {item.checks.map(check => (
                            <li key={check.id} className={styles.checkItem}>
                              <div className={styles.timelineMeta}>
                                <time dateTime={check.created_at}>
                                  <LtrValue mono>{formatUtcTimestamp(check.created_at)}</LtrValue>
                                </time>
                                <LtrValue mono>#{check.operator_id}</LtrValue>
                                <StatusBadge tone={check.unresolved ? "warning" : "success"}>
                                  {localizedStatus(check.state, en)}
                                  {check.unresolved
                                    ? en
                                      ? " · Unresolved"
                                      : " · غير محسوم"
                                    : ""}
                                </StatusBadge>
                              </div>
                              <p className={styles.checkReason}>{check.reason}</p>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}

                    {state.data.can_check && item.unresolved && (
                      <form
                        noValidate
                        className={styles.reconcileForm}
                        aria-busy={isBusy || undefined}
                        onSubmit={event => void handleReconcile(event, item)}
                      >
                        <h3 className={styles.sectionHeading}>
                          {en ? "Recheck and record review" : "إعادة التحقق والتسجيل"}
                        </h3>
                        <FormField
                          id={evidenceId}
                          label={en ? "Reconciliation evidence" : "دليل التسوية"}
                          required
                          span="full"
                          error={draft.error ?? undefined}
                        >
                          {controlProps => (
                            <textarea
                              {...controlProps}
                              name="evidence"
                              maxLength={200}
                              disabled={isBusy}
                              value={draft.evidence}
                              onChange={event =>
                                updateDraft(item.reference, {
                                  evidence: event.target.value,
                                  error: null,
                                })
                              }
                              className={styles.controlTextarea}
                            />
                          )}
                        </FormField>
                        <FormField
                          id={resolutionId}
                          label={en ? "Resolution notes" : "ملاحظات الحل"}
                          required
                          span="full"
                        >
                          {controlProps => (
                            <textarea
                              {...controlProps}
                              name="resolution"
                              maxLength={200}
                              disabled={isBusy}
                              value={draft.resolution}
                              onChange={event =>
                                updateDraft(item.reference, {
                                  resolution: event.target.value,
                                  error: null,
                                })
                              }
                              className={styles.controlTextarea}
                            />
                          )}
                        </FormField>
                        <div className={styles.actionsRow}>
                          <Button
                            type="submit"
                            variant="primary"
                            size="md"
                            width="content"
                            loading={isBusy}
                            disabled={submittingRef !== null && !isBusy}
                          >
                            {en ? "Recheck and record" : "إعادة التحقق والتسجيل"}
                          </Button>
                        </div>
                      </form>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          {state.data.total_pages > 1 && (
            <nav
              aria-label={en ? "Pagination" : "التنقل بين الصفحات"}
              className={styles.paginationBar}
            >
              <p className={styles.mutedText}>
                {en
                  ? `Page ${state.data.page} of ${state.data.total_pages} (${state.data.total_count} orders)`
                  : `صفحة ${state.data.page} من ${state.data.total_pages} (${state.data.total_count} طلب)`}
              </p>
              <div className={styles.actionsRow}>
                {state.data.has_previous && (
                  <Link
                    href={buildPaymentsHref({
                      reference: referenceParam,
                      page: String(state.data.page - 1),
                      page_size: pageSizeParam,
                    })}
                    className={styles.inlineLink}
                  >
                    {en ? "Previous" : "السابق"}
                  </Link>
                )}
                {state.data.has_next && (
                  <Link
                    href={buildPaymentsHref({
                      reference: referenceParam,
                      page: String(state.data.page + 1),
                      page_size: pageSizeParam,
                    })}
                    className={styles.inlineLink}
                  >
                    {en ? "Next" : "التالي"}
                  </Link>
                )}
              </div>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
