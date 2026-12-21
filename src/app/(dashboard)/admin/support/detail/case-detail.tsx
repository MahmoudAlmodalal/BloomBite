"use client";
import { Investigation } from "./investigation";

import Link from "next/link";
import createClient from "openapi-fetch";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import type { components, paths } from "@/lib/api.generated";
import { clearDevice } from "@/components/identity/api";
import {
  AccessDeniedState,
  ConflictBanner,
  DetailGrid,
  EmptyState,
  ErrorRetryState,
  FormCard,
  FormField,
  LoadingState,
  LtrValue,
  Money,
  NoticeBanner,
  StatusBadge,
  useAdminShell,
} from "@/components/dashboard";
import { isAbortError, RequestError } from "@/components/dashboard/api";
import baseStyles from "@/components/dashboard/dashboard.module.css";
import styles from "@/components/dashboard/shell-views.module.css";
import { Button } from "@/components/ui/button";
import {
  buildDetailHref,
  buildQueueHref,
  CASE_REF_RE,
  errorCodeFromBody,
  eventTypeLabel,
  extractQueueContext,
  formatUtcTimestamp,
  localizedRestaurantName,
  makeSubmissionKey,
  priorityOptionLabel,
  priorityTone,
  statusTone,
} from "../support-shared";

type CaseDetailData = components["schemas"]["StaffSupportCaseDetail"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function linkErrorMessage(code: string, en: boolean): string {
  const map: Record<string, [string, string]> = {
    order_not_permitted: [
      "This order does not belong to the case customer and cannot be linked.",
      "هذا الطلب لا يتبع عميل التذكرة ولا يمكن ربطه.",
    ],
    order_not_found: [
      "No order was found with that reference or ID.",
      "لم يتم العثور على طلب بهذا المرجع أو المعرّف.",
    ],
    order_link_locked: [
      "This case already has a refund request, so the linked order is locked.",
      "يوجد طلب استرداد مرتبط بهذه التذكرة، لذا تم قفل تغيير الطلب.",
    ],
    already_linked: [
      "This order is already linked to the case.",
      "هذا الطلب مرتبط بالتذكرة بالفعل.",
    ],
    case_closed: [
      "Closed cases cannot be modified.",
      "لا يمكن تعديل التذاكر المغلقة.",
    ],
    invalid_transition: [
      "Resolved cases cannot change their linked order.",
      "لا يمكن تغيير الطلب المرتبط بالتذاكر المحلولة.",
    ],
    conflict: [
      "This case was updated by another request. Recheck the latest details before retrying.",
      "تم تحديث هذه التذكرة بواسطة طلب آخر. أعد التحقق من أحدث التفاصيل قبل المحاولة مجددًا.",
    ],
    invalid_payload: [
      "Enter a valid order reference (BB-...) or order UUID.",
      "أدخل مرجع طلب صالحًا (BB-...) أو معرّف UUID صالحًا.",
    ],
  };
  return (map[code] ?? [
    "Unable to confirm whether the order was linked. Recheck the case before retrying.",
    "تعذّر التأكد من ربط الطلب. أعد التحقق من التذكرة قبل إعادة المحاولة.",
  ])[en ? 0 : 1];
}

export function CaseDetail() {
  const searchParams = useSearchParams();
  const { session, overview, activeGrant, reads, en } = useAdminShell();

  const orderInputId = useId();
  const reasonInputId = useId();

  const canSupport = overview.capabilities.support;
  const scopeKey = `${session.id}:${activeGrant.id}`;

  const rawSearch = searchParams.toString();
  const rawRef = (searchParams.get("reference") ?? "").trim().toUpperCase();
  const reference = CASE_REF_RE.test(rawRef) ? rawRef : "";
  const queueContext = useMemo(
    () => extractQueueContext(new URLSearchParams(rawSearch)),
    [rawSearch],
  );
  const backHref = useMemo(() => buildQueueHref(queueContext), [queueContext]);
  const cleanDetailHref = useMemo(
    () => (reference ? buildDetailHref(reference, queueContext) : "/admin/support"),
    [reference, queueContext],
  );

  // Scrub unknown/sensitive params while preserving reference + safe queue context.
  useEffect(() => {
    if (!reference) return;
    const current = window.location.pathname + window.location.search;
    if (rawSearch && current !== cleanDetailHref) {
      window.history.replaceState(null, "", cleanDetailHref);
    }
  }, [rawSearch, reference, cleanDetailHref]);

  const [refreshTick, setRefreshTick] = useState(0);
  const [loaded, setLoaded] = useState<{
    scopeKey: string;
    reference: string;
    data: CaseDetailData;
  } | null>(null);
  const [failure, setFailure] = useState<{
    scopeKey: string;
    reference: string;
    status: number | null;
    code: string;
  } | null>(null);

  const [orderSelector, setOrderSelector] = useState("");
  const [reason, setReason] = useState("");
  const [linking, setLinking] = useState(false);
  const [linkNotice, setLinkNotice] = useState<{ tone: "success" | "error"; text: string } | null>(
    null,
  );
  const [uncertain, setUncertain] = useState(false);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);

  const pendingPayloadRef = useRef<{ signature: string; key: string } | null>(null);
  const epochRef = useRef(0);

  const loadDetail = useCallback(
    async (signal: AbortSignal, epoch: number) => {
      const resourceKey = `support-case-detail:${reference}`;
      const data = await reads.read(
        scopeKey,
        resourceKey,
        async readSignal => {
          const { data: body, error, response } = await client.GET(
            "/staff/support-cases/detail",
            {
              params: { query: { reference } },
              headers: { "X-Identity-ID": String(session.id) },
              signal: readSignal,
            },
          );
          if (!response.ok) {
            throw new RequestError(response.status, errorCodeFromBody(error));
          }
          if (!body) throw new Error("Unexpected response");
          return body;
        },
        signal,
      );
      if (signal.aborted || epoch !== epochRef.current) return;
      setFailure(null);
      setLoaded({ scopeKey, reference, data });
    },
    [reads, reference, scopeKey, session.id],
  );

  useEffect(() => {
    if (!canSupport || !reference) return;
    const controller = new AbortController();
    const epoch = ++epochRef.current;

    void loadDetail(controller.signal, epoch).catch(err => {
      if (isAbortError(err) || controller.signal.aborted || epoch !== epochRef.current) return;
      if (err instanceof RequestError && err.status === 401) {
        clearDevice();
        window.location.replace(`/sign-in?returnTo=${encodeURIComponent(cleanDetailHref)}`);
        return;
      }
      setLoaded(null);
      setFailure({
        scopeKey,
        reference,
        status: err instanceof RequestError ? err.status : null,
        code: err instanceof RequestError ? err.message : "failed",
      });
    });

    return () => {
      controller.abort();
      epochRef.current += 1;
    };
  }, [canSupport, reference, scopeKey, cleanDetailHref, loadDetail, refreshTick]);

  const detail =
    loaded && loaded.scopeKey === scopeKey && loaded.reference === reference ? loaded.data : null;
  const activeError =
    failure && failure.scopeKey === scopeKey && failure.reference === reference ? failure : null;
  const isLoading = canSupport && Boolean(reference) && !detail && !activeError;

  const recheckCase = () => {
    setUncertain(false);
    setLinkNotice(null);
    reads.invalidate(scopeKey, `support-case-detail:${reference}`);
    setRefreshTick(tick => tick + 1);
  };

  const handleLinkOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!detail || linking) return;

    const trimmed = orderSelector.trim();
    const isUuid = UUID_RE.test(trimmed);
    const normalizedRef = trimmed.toUpperCase();
    const isRef = /^BB-[A-Z0-9]{1,21}$/.test(normalizedRef);

    if (!isUuid && !isRef) {
      setFieldError(
        en
          ? "Enter a valid order reference (BB-...) or order UUID."
          : "أدخل مرجع طلب صالحًا (BB-...) أو معرّف UUID صالحًا.",
      );
      return;
    }

    setFieldError(undefined);
    setLinkNotice(null);
    setLinking(true);
    const signature = `${detail.reference}|${isUuid ? trimmed.toLowerCase() : normalizedRef}|${reason.trim()}`;
    const submissionKey =
      pendingPayloadRef.current && pendingPayloadRef.current.signature === signature
        ? pendingPayloadRef.current.key
        : makeSubmissionKey("link");
    pendingPayloadRef.current = { signature, key: submissionKey };

    try {
      const csrfResponse = await fetch("/api/v1/auth/csrf", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!csrfResponse.ok) {
        throw new RequestError(csrfResponse.status, "csrf_failed");
      }
      const csrfData = (await csrfResponse.json()) as { csrfToken?: string };
      if (!csrfData.csrfToken) {
        throw new RequestError(500, "csrf_failed");
      }

      const payload: components["schemas"]["StaffSupportCaseLinkOrderRequest"] = {
        grant_id: activeGrant.id,
        reference: detail.reference,
        revision: detail.revision,
        submission_key: submissionKey,
        ...(isUuid ? { order_id: trimmed } : { order_reference: normalizedRef }),
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      };

      const { data, error, response } = await client.POST("/staff/support-cases/link-order", {
        body: payload,
        params: { header: {
          "X-CSRFToken": csrfData.csrfToken,
          "X-Identity-ID": session.id,
        } },
      });

      if (!response.ok) {
        const code = errorCodeFromBody(error);
        if (response.status === 401) {
          clearDevice();
          window.location.replace(`/sign-in?returnTo=${encodeURIComponent(cleanDetailHref)}`);
          return;
        }
        if (response.status >= 500) {
          setUncertain(true);
          setLinkNotice({ tone: "error", text: linkErrorMessage(code, en) });
          return;
        }
        pendingPayloadRef.current = null;
        if (response.status === 409 && code === "conflict") {
          setUncertain(true);
        }
        setLinkNotice({ tone: "error", text: linkErrorMessage(code, en) });
        return;
      }

      if (!data) {
        setUncertain(true);
        setLinkNotice({ tone: "error", text: linkErrorMessage("failed", en) });
        return;
      }

      pendingPayloadRef.current = null;
      setUncertain(false);
      setOrderSelector("");
      setReason("");
      setLoaded({ scopeKey, reference, data });
      reads.invalidate(scopeKey, "support-cases:");
      setLinkNotice({
        tone: "success",
        text: data.replayed
          ? en
            ? "Order association already confirmed."
            : "تم تأكيد ربط الطلب مسبقًا."
          : en
            ? "Order linked successfully."
            : "تم ربط الطلب بنجاح.",
      });
    } catch {
      setUncertain(true);
      setLinkNotice({ tone: "error", text: linkErrorMessage("unavailable", en) });
    } finally {
      setLinking(false);
    }
  };

  if (!canSupport || activeError?.status === 403) {
    return (
      <AccessDeniedState
        title={en ? "Support permission required" : "مطلوب صلاحية الدعم"}
        description={
          en
            ? "Your platform role does not allow viewing or linking support cases."
            : "صلاحية المنصة الخاصة بك لا تسمح بعرض أو ربط طلبات الدعم."
        }
        code="403"
        action={
          <Link className={styles.utilityLink} href="/admin">
            {en ? "Back to admin overview" : "العودة إلى لوحة الإدارة"}
          </Link>
        }
      />
    );
  }

  if (!reference) {
    return (
      <EmptyState
        title={en ? "Missing case reference" : "مرجع التذكرة غير موجود"}
        description={
          en
            ? "Select a case from the support queue to inspect its details."
            : "اختر تذكرة من قائمة الدعم لعرض تفاصيلها."
        }
        action={
          <Link className={styles.utilityLink} href={backHref}>
            {en ? "Back to cases" : "العودة إلى الطلبات"}
          </Link>
        }
      />
    );
  }

  if (isLoading) {
    return (
      <LoadingState
        rows={5}
        label={en ? "Loading support case details…" : "جارٍ تحميل تفاصيل طلب الدعم…"}
      />
    );
  }

  if (activeError) {
    if (activeError.status === 404) {
      return (
        <EmptyState
          title={en ? "Support case not found" : "لم يتم العثور على طلب الدعم"}
          description={
            en
              ? "The requested case reference does not exist."
              : "مرجع طلب الدعم المطلوب غير موجود."
          }
          action={
            <Link className={styles.utilityLink} href={backHref}>
              {en ? "Back to cases" : "العودة إلى الطلبات"}
            </Link>
          }
        />
      );
    }
    return (
      <ErrorRetryState
        title={en ? "Unable to load case details" : "تعذّر تحميل تفاصيل الطلب"}
        description={
          en
            ? "The support case service could not be reached. Retry safely."
            : "تعذّر الاتصال بخدمة طلبات الدعم. أعد المحاولة بأمان."
        }
        errorCode={activeError.status ? String(activeError.status) : undefined}
        retryLabel={en ? "Retry" : "إعادة المحاولة"}
        onRetry={recheckCase}
      />
    );
  }

  if (!detail) return null;

  const publicMessages = detail.messages.filter(msg => msg.visibility === "public");
  const internalNotes = detail.messages.filter(msg => msg.visibility === "internal");

  return (
    <div className={styles.stack}>
      <div className={styles.metaRow}>
        <div>
          <h2 className={baseStyles.cardTitle}>
            <LtrValue mono>{detail.reference}</LtrValue> · {detail.status_label}
          </h2>
          <p className={baseStyles.cardDescription}>
            {detail.topic_label} ·{" "}
            {en ? `Customer #${detail.customer_id}` : `العميل رقم ${detail.customer_id}`} ·{" "}
            {en ? `Revision ${detail.revision}` : `المراجعة ${detail.revision}`}
          </p>
        </div>
        <div className={styles.compactActions}>
          <Link className={styles.utilityLink} href={backHref}>
            {en ? "Back to cases" : "العودة إلى الطلبات"}
          </Link>
          {/* Full-page links required for Django-proxied HTML routes (never RSC-prefetch). */}
          <a
            className={styles.utilityLink}
            href={`/admin/support/refunds?reference=${encodeURIComponent(detail.reference)}`}
          >
            {en ? "Refund requests" : "طلبات الاسترداد"}
          </a>
          <a
            className={styles.utilityLink}
            href={`/api/v1/staff/console/cases/detail?reference=${encodeURIComponent(detail.reference)}&legacy=1`}
          >
            {en ? "Legacy console" : "اللوحة الحالية"}
          </a>
        </div>
      </div>

      {detail.status !== "closed" && <Investigation key={detail.reference} reference={detail.reference} revision={detail.revision} />}

      <section className={baseStyles.surfaceCard}>
        <div className={styles.badgeRow}>
          <StatusBadge tone={statusTone(detail.status)}>{detail.status_label}</StatusBadge>
          <StatusBadge tone="neutral">{detail.topic_label}</StatusBadge>
          <StatusBadge tone={priorityTone(detail.priority)}>
            {priorityOptionLabel(detail.priority, en)}
          </StatusBadge>
          {detail.assigned_to ? (
            <StatusBadge tone="info">
              <LtrValue>{detail.assigned_to.label}</LtrValue>
            </StatusBadge>
          ) : (
            <StatusBadge tone="neutral">{en ? "Unassigned" : "غير مسند"}</StatusBadge>
          )}
          {detail.escalated_label && (
            <StatusBadge tone="error">
              {en ? `Escalated: ${detail.escalated_label}` : `مصعّد: ${detail.escalated_label}`}
            </StatusBadge>
          )}
          {detail.reopen_count > 0 && (
            <StatusBadge tone="warning">
              {en ? `Reopened ${detail.reopen_count}x` : `أُعيد فتحه ${detail.reopen_count}`}
            </StatusBadge>
          )}
        </div>
        {detail.subject && <p className={baseStyles.cardTitle}>{detail.subject}</p>}
        {detail.escalated_to && detail.escalation_reason && (
          <NoticeBanner
            tone="error"
            title={en ? "Escalation reason (staff only)" : "سبب التصعيد (للموظفين فقط)"}
          >
            {detail.escalation_reason}
          </NoticeBanner>
        )}
        {detail.resolution_outcome && (
          <NoticeBanner
            tone="success"
            title={`${en ? "Outcome:" : "النتيجة:"} ${detail.outcome_label}`}
          >
            {detail.resolution_summary}
          </NoticeBanner>
        )}
      </section>

      <DetailGrid
        title={en ? "Linked order" : "الطلب المرتبط"}
        description={
          en
            ? "Only orders belonging to this case customer may be associated."
            : "يمكن ربط الطلبات التابعة لعميل هذه التذكرة فقط."
        }
        columns={3}
        items={[
          {
            key: "order_ref",
            label: en ? "Order reference" : "مرجع الطلب",
            value: (
              <span data-testid="linked-order-ref">
                <LtrValue mono>{detail.order.reference}</LtrValue>
              </span>
            ),
          },
          {
            key: "restaurant",
            label: en ? "Restaurant" : "المطعم",
            value: localizedRestaurantName(
              detail.order.restaurant_name,
              detail.order.restaurant_slug,
              en,
            ),
          },
          {
            key: "order_status",
            label: en ? "Order status" : "حالة الطلب",
            value: <StatusBadge tone="neutral">{detail.order.order_status}</StatusBadge>,
          },
          {
            key: "total",
            label: en ? "Total" : "الإجمالي",
            value: <Money value={detail.order.total} currency={detail.order.currency} />,
          },
          {
            key: "created",
            label: en ? "Placed at" : "تاريخ الطلب",
            value: (
              <time dateTime={detail.order.created_at}>
                <LtrValue mono>{formatUtcTimestamp(detail.order.created_at)}</LtrValue>
              </time>
            ),
          },
          {
            key: "lock",
            label: en ? "Link status" : "حالة الربط",
            value: detail.order_link_locked ? (
              <StatusBadge tone="warning">
                {en ? "Locked by refund request" : "مقفل بسبب طلب استرداد"}
              </StatusBadge>
            ) : (
              <StatusBadge tone="success">{en ? "Permitted" : "متاح للتغيير"}</StatusBadge>
            ),
          },
        ]}
      />

      {detail.can_link_order ? (
        <FormCard
          title={en ? "Associate permitted order" : "ربط طلب مسموح"}
          description={
            en
              ? "Select one of this customer's orders or enter an exact order reference (BB-...). Unrelated orders are rejected."
              : "اختر أحد طلبات هذا العميل أو أدخل مرجع طلب دقيق (BB-...). تُرفض الطلبات غير المرتبطة بالعميل."
          }
          busy={linking}
          onSubmit={event => {
            void handleLinkOrder(event);
          }}
          notice={
            <>
              {uncertain && (
                <ConflictBanner
                  title={en ? "Recheck before retrying" : "أعد التحقق قبل إعادة المحاولة"}
                  description={
                    en
                      ? "Verify the latest case state before resending the link request."
                      : "تحقق من أحدث حالة للتذكرة قبل إعادة إرسال طلب الربط."
                  }
                  actionLabel={en ? "Recheck case" : "إعادة التحقق من التذكرة"}
                  onAction={recheckCase}
                />
              )}
              {linkNotice && (
                <NoticeBanner tone={linkNotice.tone}>{linkNotice.text}</NoticeBanner>
              )}
            </>
          }
          actions={
            <>
              <Button type="submit" variant="primary" size="md" width="content" loading={linking}>
                {en ? "Link order" : "ربط الطلب"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="md"
                width="content"
                onClick={recheckCase}
              >
                {en ? "Recheck case" : "إعادة التحقق من التذكرة"}
              </Button>
            </>
          }
        >
          <FormField
            id={orderInputId}
            label={en ? "Order reference or UUID" : "مرجع الطلب أو معرّف UUID"}
            error={fieldError}
            required
          >
            {controlProps => (
              <input
                {...controlProps}
                name="order_selector"
                type="text"
                dir="ltr"
                maxLength={36}
                placeholder="BB-1A2B3C4D"
                autoComplete="off"
                value={orderSelector}
                onChange={event => {
                  setOrderSelector(event.target.value);
                  setFieldError(undefined);
                }}
              />
            )}
          </FormField>

          <FormField
            id={reasonInputId}
            label={en ? "Internal rationale (staff only, optional)" : "السبب الداخلي (للموظفين فقط، اختياري)"}
          >
            {controlProps => (
              <input
                {...controlProps}
                name="reason"
                type="text"
                maxLength={500}
                value={reason}
                onChange={event => setReason(event.target.value)}
              />
            )}
          </FormField>
        </FormCard>
      ) : (
        <NoticeBanner tone="warning">
          {detail.order_link_locked
            ? en
              ? "Order linking is locked because a refund request references this case."
              : "تغيير الطلب المرتبط مقفل لوجود طلب استرداد مرتبط بهذه التذكرة."
            : en
              ? "Only open cases can be linked to another order."
              : "تغيير الطلب المرتبط متاح للتذاكر المفتوحة فقط."}
        </NoticeBanner>
      )}

      {detail.permitted_orders.length > 0 && (
        <section className={baseStyles.surfaceCard} aria-labelledby="permitted-orders-title">
          <div className={baseStyles.cardHeader}>
            <h3 id="permitted-orders-title" className={baseStyles.cardTitle}>
              {en ? "Customer orders" : "طلبات العميل"}
            </h3>
          </div>
          <ul className={styles.detailList}>
            {detail.permitted_orders.map(order => (
              <li
                key={order.id}
                data-testid="candidate-order-option"
                className={styles.detailListItem}
              >
                <div>
                  <LtrValue mono>{order.reference}</LtrValue> ·{" "}
                  {localizedRestaurantName(order.restaurant_name, order.restaurant_slug, en)} ·{" "}
                  <Money value={order.total} currency={order.currency} />
                </div>
                <div className={styles.compactActions}>
                  <StatusBadge tone={order.is_linked ? "success" : "neutral"}>
                    {order.is_linked ? (en ? "Linked" : "مرتبط") : order.order_status}
                  </StatusBadge>
                  {detail.can_link_order && !order.is_linked && (
                    <Button
                      type="button"
                      variant="outline"
                      size="md"
                      width="content"
                      onClick={() => {
                        setOrderSelector(order.reference);
                        setFieldError(undefined);
                      }}
                    >
                      {en ? "Select" : "اختيار"}
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={baseStyles.surfaceCard} aria-labelledby="public-thread-title">
        <div className={baseStyles.cardHeader}>
          <h3 id="public-thread-title" className={baseStyles.cardTitle}>
            {en ? "Customer-visible conversation" : "المحادثة الظاهرة للعميل"}
          </h3>
        </div>
        {publicMessages.length === 0 ? (
          <p className={baseStyles.cardDescription}>
            {en ? "No public messages yet." : "لا توجد رسائل عامة بعد."}
          </p>
        ) : (
          <ul className={styles.detailList}>
            {publicMessages.map(msg => (
              <li key={msg.id} className={styles.detailListItem}>
                <div>
                  <strong>{msg.author_label}</strong>
                  <p>{msg.body}</p>
                  <time dateTime={msg.created_at}>
                    <LtrValue mono>{formatUtcTimestamp(msg.created_at)}</LtrValue>
                  </time>
                </div>
                <StatusBadge tone="neutral">{en ? "Public" : "عام"}</StatusBadge>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={baseStyles.surfaceCard} aria-labelledby="internal-notes-title">
        <div className={baseStyles.cardHeader}>
          <h3 id="internal-notes-title" className={baseStyles.cardTitle}>
            {en ? "Internal notes (staff only)" : "ملاحظات داخلية (للموظفين فقط)"}
          </h3>
        </div>
        {internalNotes.length === 0 ? (
          <p className={baseStyles.cardDescription}>
            {en ? "No internal notes yet." : "لا توجد ملاحظات داخلية بعد."}
          </p>
        ) : (
          <ul className={styles.detailList}>
            {internalNotes.map(note => (
              <li key={note.id} className={styles.detailListItem}>
                <div>
                  <strong>{note.author_label}</strong>
                  <p>{note.body}</p>
                  <time dateTime={note.created_at}>
                    <LtrValue mono>{formatUtcTimestamp(note.created_at)}</LtrValue>
                  </time>
                </div>
                <StatusBadge tone="error">{en ? "Internal" : "داخلي"}</StatusBadge>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={baseStyles.surfaceCard} aria-labelledby="audit-events-title">
        <div className={baseStyles.cardHeader}>
          <h3 id="audit-events-title" className={baseStyles.cardTitle}>
            {en ? "Audit timeline" : "سجل التدقيق الزمني"}
          </h3>
        </div>
        {detail.events.length === 0 ? (
          <p className={baseStyles.cardDescription}>
            {en ? "No audit events recorded yet." : "لا توجد أحداث مسجلة بعد."}
          </p>
        ) : (
          <ul className={styles.detailList}>
            {detail.events.map(ev => (
              <li key={ev.id} className={styles.detailListItem}>
                <div>
                  <strong>{eventTypeLabel(ev.event_type, en)}</strong>
                  {ev.actor && (
                    <>
                      {" "}
                      · <LtrValue>{ev.actor.label}</LtrValue>
                    </>
                  )}
                  {ev.metadata &&
                    typeof ev.metadata.previous_order_reference === "string" &&
                    typeof ev.metadata.order_reference === "string" && (
                      <p>
                        <LtrValue mono>{ev.metadata.previous_order_reference}</LtrValue> →{" "}
                        <LtrValue mono>{ev.metadata.order_reference}</LtrValue>
                      </p>
                    )}
                  {ev.internal_note && <p>{ev.internal_note}</p>}
                  <time dateTime={ev.created_at}>
                    <LtrValue mono>{formatUtcTimestamp(ev.created_at)}</LtrValue>
                  </time>
                </div>
                <StatusBadge tone={ev.visibility === "internal" ? "error" : "neutral"}>
                  {ev.visibility === "internal" ? (en ? "Internal" : "داخلي") : en ? "Public" : "عام"}
                </StatusBadge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
