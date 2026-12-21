"use client";

import createClient from "openapi-fetch";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { clearDevice, RequestError } from "@/components/identity/api";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { isAbortError } from "@/components/dashboard/api";
import { ConfirmDialog } from "@/components/dashboard/dialog";
import { LtrValue, StatusBadge } from "@/components/dashboard/detail";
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
import { dashboardPathFromLocation } from "@/components/dashboard/paths";
import { DataTable, type DataTableColumn } from "@/components/dashboard/table";
import type { components, paths } from "@/lib/api.generated";
import shellStyles from "@/components/dashboard/shell-views.module.css";
import styles from "./review-reports.module.css";

type ReviewReportItem = components["schemas"]["ReviewReportItem"];
type ReviewReportDecisionAuditItem = components["schemas"]["ReviewReportDecisionAuditItem"];
type ReviewReportQueueResponse = components["schemas"]["ReviewReportQueueResponse"];
type ReviewReportDecisionAction = components["schemas"]["ReviewReportDecisionAction"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const ALLOWED_PARAMS = new Set(["status", "page", "page_size"]);
const STATUS_OPTIONS = [
  { value: "open", en: "Open", ar: "مفتوحة" },
  { value: "resolved", en: "Resolved", ar: "محسومة" },
  { value: "all", en: "All", ar: "الكل" },
] as const;
const PAGE_SIZE_OPTIONS = ["10", "20", "30", "50"] as const;

const REASON_LABELS: Record<string, [string, string]> = {
  spam: ["Spam or promotional", "رسالة مزعجة أو ترويجية"],
  harassment: ["Harassment or abuse", "إساءة أو مضايقة"],
  off_topic: ["Off-topic", "خارج عن الموضوع"],
  personal_info: ["Personal information", "معلومات شخصية"],
  inappropriate: ["Inappropriate content", "محتوى غير لائق"],
  other: ["Other", "أخرى"],
};

const DECISION_LABELS: Record<string, [string, string]> = {
  retained: ["Retained", "أُبقي عليه"],
  hidden: ["Hidden", "مخفي"],
};

const STATUS_LABELS: Record<string, [string, string]> = {
  open: ["Open", "مفتوح"],
  resolved: ["Resolved", "محسوم"],
  published: ["Published", "منشور"],
  hidden: ["Hidden", "مخفي"],
};

type BannerState =
  | { kind: "success"; action: ReviewReportDecisionAction }
  | { kind: "conflict" }
  | { kind: "uncertain" }
  | { kind: "denied" }
  | { kind: "error"; en: string; ar: string };

type PendingHideState = {
  report: ReviewReportItem;
  rationale: string;
};

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function buildReportsHref(params: { status?: string; page?: string; page_size?: string }): string {
  const sp = new URLSearchParams();
  if (params.status && params.status !== "open") sp.set("status", params.status);
  if (params.page && params.page !== "1") sp.set("page", params.page);
  if (params.page_size && params.page_size !== "30") sp.set("page_size", params.page_size);
  const qs = sp.toString();
  return qs ? `/admin/reports?${qs}` : "/admin/reports";
}

function formatUtcTimestamp(iso: string): string {
  return iso.replace("T", " ").replace(/\.\d+Z$/, "Z");
}

function filterErrorText(code: string, en: boolean): string {
  if (code === "invalid_status") {
    return en
      ? "Invalid filter: choose Open, Resolved, or All."
      : "فلتر غير صالح: اختر مفتوحة أو محسومة أو الكل.";
  }
  if (code === "invalid_page") {
    return en
      ? "Invalid filter: page number must be between 1 and 10000."
      : "فلتر غير صالح: رقم الصفحة يجب أن يكون بين 1 و10000.";
  }
  if (code === "invalid_page_size") {
    return en
      ? "Invalid filter: page size must be between 1 and 50."
      : "فلتر غير صالح: حجم الصفحة يجب أن يكون بين 1 و50.";
  }
  return en
    ? "Invalid filter parameters were removed from this link."
    : "الرابط يحتوي على معلمات تصفية غير صالحة.";
}

function decisionErrorCopy(code: string): { en: string; ar: string } {
  switch (code) {
    case "invalid_rationale":
      return {
        en: "Enter a rationale of up to 500 characters.",
        ar: "أدخل مبرر القرار بما لا يزيد عن 500 حرف.",
      };
    case "invalid_decision":
      return {
        en: "Choose retain or hide.",
        ar: "اختر الإبقاء أو الإخفاء.",
      };
    case "report_not_found":
      return {
        en: "Report not found. Refresh the queue to continue.",
        ar: "البلاغ غير موجود. حدّث القائمة للمتابعة.",
      };
    default:
      return {
        en: "Check the submitted moderation details.",
        ar: "تحقق من تفاصيل القرار المرسلة.",
      };
  }
}

async function fetchCsrfToken(): Promise<string> {
  const response = await fetch("/api/v1/auth/csrf", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!response.ok) {
    throw new RequestError(response.status, "csrf_failed");
  }
  const data = (await response.json()) as { csrfToken?: string };
  if (!data.csrfToken) {
    throw new RequestError(500, "csrf_failed");
  }
  return data.csrfToken;
}

export function ReviewReports() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, activeGrant, overview, scopeKey, reads, en } = useAdminShell();

  const rawSearch = searchParams.toString();
  const statusParam = searchParams.get("status") ?? "open";
  const pageParam = searchParams.get("page") ?? "1";
  const pageSizeParam = searchParams.get("page_size") ?? "30";

  const hasInvalidOrUnexpectedParam = useMemo(() => {
    for (const key of searchParams.keys()) {
      if (!ALLOWED_PARAMS.has(key) || searchParams.getAll(key).length > 1) return true;
    }
    if (statusParam !== "" && statusParam !== "open" && statusParam !== "resolved" && statusParam !== "all") {
      return true;
    }
    if (pageParam !== "" && !/^\d+$/.test(pageParam)) return true;
    if (pageSizeParam !== "" && !/^\d+$/.test(pageSizeParam)) return true;
    return false;
  }, [searchParams, statusParam, pageParam, pageSizeParam]);

  const normalizedStatus =
    statusParam === "open" || statusParam === "resolved" || statusParam === "all"
      ? statusParam
      : "open";
  const normalizedPageSize = PAGE_SIZE_OPTIONS.includes(
    pageSizeParam as (typeof PAGE_SIZE_OPTIONS)[number],
  )
    ? pageSizeParam
    : "30";

  const [phase, setPhase] = useState<"loading" | "ready" | "invalid" | "denied" | "error">(
    "loading",
  );
  const [data, setData] = useState<ReviewReportQueueResponse | null>(null);
  const [errorCode, setErrorCode] = useState<string>("failed");
  const [refreshTick, setRefreshTick] = useState(0);

  const [rationales, setRationales] = useState<Record<string, string>>({});
  const [rationaleErrors, setRationaleErrors] = useState<Record<string, string>>({});
  const [busyReportId, setBusyReportId] = useState<string | null>(null);
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [pendingHide, setPendingHide] = useState<PendingHideState | null>(null);
  const hideTriggerRef = useRef<HTMLButtonElement | null>(null);

  const requestVersionRef = useRef(0);

  const loadReports = useCallback(
    (forceFresh: boolean) => {
      if (forceFresh) {
        reads.clear();
      }
      setRefreshTick(tick => tick + 1);
    },
    [reads],
  );

  useEffect(() => {
    if (!overview.capabilities.support) return;

    const controller = new AbortController();
    const version = ++requestVersionRef.current;
    const queryKey = `GET:/staff/review-reports?${rawSearch}`;

    async function run() {
      setPhase("loading");
      try {
        let nextData: ReviewReportQueueResponse;
        if (hasInvalidOrUnexpectedParam) {
          // Forward raw invalid query directly to Django so server rejects with 400.
          const response = await fetch(`/api/v1/staff/review-reports?${rawSearch}`, {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            headers: { "X-Identity-ID": String(session.id) },
            signal: controller.signal,
          });
          const payload = (await response.json().catch(() => null)) as unknown;
          if (!response.ok) {
            throw new RequestError(response.status, errorCodeFromBody(payload));
          }
          nextData = payload as ReviewReportQueueResponse;
        } else {
          const query: paths["/staff/review-reports"]["get"]["parameters"]["query"] = {};
          if (statusParam) query.status = statusParam as "open" | "resolved" | "all";
          if (pageParam && pageParam !== "1") query.page = Number(pageParam);
          if (pageSizeParam && pageSizeParam !== "30") query.page_size = Number(pageSizeParam);

          nextData = await reads.read(
            scopeKey,
            queryKey,
            async signal => {
              const { data: body, error, response } = await client.GET("/staff/review-reports", {
                params: { query },
                headers: { "X-Identity-ID": String(session.id) },
                signal,
              });
              if (!response.ok) {
                throw new RequestError(response.status, errorCodeFromBody(error));
              }
              if (!body) throw new RequestError(500, "unexpected_response");
              return body;
            },
            controller.signal,
          );
        }

        if (controller.signal.aborted || version !== requestVersionRef.current) return;
        setData(nextData);
        setPhase("ready");
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted || version !== requestVersionRef.current) {
          return;
        }
        if (err instanceof RequestError && err.status === 401) {
          clearDevice();
          const returnTo = dashboardPathFromLocation(
            window.location.pathname,
            window.location.search,
            "/admin",
          );
          window.location.replace(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
          return;
        }
        if (err instanceof RequestError && err.status === 403) {
          setData(null);
          setPhase("denied");
          return;
        }
        if (err instanceof RequestError && err.status === 400) {
          setErrorCode(err.message);
          setData(null);
          setPhase("invalid");
          return;
        }
        setErrorCode(err instanceof RequestError ? String(err.status) : "unavailable");
        setPhase("error");
      }
    }

    void run();
    return () => {
      controller.abort();
    };
  }, [
    overview.capabilities.support,
    rawSearch,
    hasInvalidOrUnexpectedParam,
    statusParam,
    pageParam,
    pageSizeParam,
    session.id,
    scopeKey,
    reads,
    refreshTick,
  ]);

  const validateRationale = useCallback(
    (reportId: string): string | null => {
      const value = (rationales[reportId] ?? "").trim();
      if (!value) {
        setRationaleErrors(prev => ({
          ...prev,
          [reportId]: en
            ? "Enter a decision rationale."
            : "أدخل مبرر القرار.",
        }));
        return null;
      }
      if (value.length > 500) {
        setRationaleErrors(prev => ({
          ...prev,
          [reportId]: en
            ? "Rationale must be 500 characters or fewer."
            : "مبرر القرار يجب ألا يتجاوز 500 حرف.",
        }));
        return null;
      }
      setRationaleErrors(prev => {
        const next = { ...prev };
        delete next[reportId];
        return next;
      });
      return value;
    },
    [rationales, en],
  );

  const submitDecision = useCallback(
    async (
      reportId: string,
      action: ReviewReportDecisionAction,
      rationale: string,
    ) => {
      setBanner(null);
      setBusyReportId(reportId);
      try {
        const csrfToken = await fetchCsrfToken();
        const { error, response } = await client.POST("/staff/review-reports", {
          params: { header: {
            "X-CSRFToken": csrfToken,
            "X-Identity-ID": session.id,
          } },
          body: {
            grant_id: activeGrant.id,
            report_id: reportId,
            decision: action,
            rationale,
          },
        });

        if (response.status === 401) {
          clearDevice();
          const returnTo = dashboardPathFromLocation(
            window.location.pathname,
            window.location.search,
            "/admin",
          );
          window.location.replace(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
          return;
        }
        if (response.status === 403) {
          setBanner({ kind: "denied" });
          return;
        }
        if (response.status === 409) {
          setBanner({ kind: "conflict" });
          return;
        }
        if (response.status >= 500) {
          setBanner({ kind: "uncertain" });
          return;
        }
        if (!response.ok) {
          setBanner({ kind: "error", ...decisionErrorCopy(errorCodeFromBody(error)) });
          return;
        }

        setRationales(prev => {
          const next = { ...prev };
          delete next[reportId];
          return next;
        });
        setBanner({ kind: "success", action });
        loadReports(true);
      } catch {
        // Network/timeout write outcome is uncertain — never auto-retry.
        setBanner({ kind: "uncertain" });
      } finally {
        setBusyReportId(null);
        setPendingHide(null);
      }
    },
    [session.id, activeGrant.id, loadReports],
  );

  const auditColumns = useMemo<readonly DataTableColumn<ReviewReportDecisionAuditItem>[]>(
    () => [
      {
        key: "time",
        header: en ? "Time" : "الوقت",
        cell: row => <LtrValue mono>{formatUtcTimestamp(row.created_at)}</LtrValue>,
      },
      {
        key: "actor",
        header: en ? "Moderator" : "المشرف",
        cell: row => (
          <span>{en ? `User #${row.actor_id}` : `مستخدم #${row.actor_id}`}</span>
        ),
      },
      {
        key: "decision",
        header: en ? "Decision" : "القرار",
        cell: row => (
          <StatusBadge tone={row.decision === "hidden" ? "error" : "success"}>
            {DECISION_LABELS[row.decision]?.[en ? 0 : 1] ?? row.decision}
          </StatusBadge>
        ),
      },
      {
        key: "review",
        header: en ? "Review" : "التقييم",
        cell: row => <LtrValue mono>{row.review_id}</LtrValue>,
      },
      {
        key: "transition",
        header: en ? "Status change" : "تغيير الحالة",
        cell: row => {
          const idx = en ? 0 : 1;
          const prev = STATUS_LABELS[row.previous_status]?.[idx] ?? row.previous_status;
          const next = STATUS_LABELS[row.resulting_status]?.[idx] ?? row.resulting_status;
          return <span>{`${prev} → ${next}`}</span>;
        },
      },
      {
        key: "rationale",
        header: en ? "Rationale" : "المبرر",
        cell: row => <span dir="auto">{row.rationale}</span>,
      },
    ],
    [en],
  );

  if (!overview.capabilities.support || phase === "denied") {
    return (
      <AccessDeniedState
        title={
          en
            ? "Support moderation permission required"
            : "مطلوب صلاحية دعم الإشراف"
        }
        description={
          en
            ? "Only MFA-verified platform staff with support permission can review reported reviews."
            : "فقط موظفو المنصة الموثقون بتحقق ثنائي وصلاحية الدعم يمكنهم مراجعة التقييمات المبلّغ عنها."
        }
        code="403"
        action={
          <Link className={shellStyles.utilityLink} href="/admin">
            {en ? "Back to overview" : "العودة إلى النظرة العامة"}
          </Link>
        }
      />
    );
  }

  const localeIdx = en ? 0 : 1;

  return (
    <div className={shellStyles.stack}>
      <div className={styles.headerRow}>
        <div className={styles.headingBlock}>
          <h1 className={styles.title}>
            {en ? "Review moderation" : "إشراف التقييمات"}
          </h1>
          <p className={styles.subtitle}>
            {en
              ? "Investigate flagged reviews privately. Reporter identities remain protected and every decision is audited."
              : "تحقق من التقييمات المبلّغ عنها بخصوصية. تبقى هوية المبلّغ محمية ويُسجّل كل قرار في سجل التدقيق."}
          </p>
        </div>
        {/* Full-page navigation required for Django-proxied HTML (never RSC-prefetch). */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a
          className={shellStyles.utilityLink}
          href="/api/v1/staff/console/review-reports?legacy=1"
        >
          {en ? "Legacy view" : "العرض التقليدي"}
        </a>
      </div>

      <FilterBar
        key={`${normalizedStatus}:${normalizedPageSize}`}
        ariaLabel={en ? "Filter reports" : "تصفية البلاغات"}
        applyLabel={en ? "Apply" : "تطبيق"}
        clearLabel={en ? "Reset" : "إعادة ضبط"}
        onSubmit={event => {
          setBanner(null);
          const formData = new FormData(event.currentTarget);
          const nextStatus = String(formData.get("status") ?? "open");
          const nextPageSize = String(formData.get("page_size") ?? "30");
          router.push(
            buildReportsHref({
              status: nextStatus,
              page: "1",
              page_size: nextPageSize,
            }),
          );
        }}
        onReset={() => {
          setBanner(null);
          router.push("/admin/reports");
        }}
        summary={
          data ? (
            <p className={shellStyles.paginationInfo}>
              {en
                ? `${data.total_count} report${data.total_count === 1 ? "" : "s"}`
                : `${data.total_count} بلاغ`}
            </p>
          ) : undefined
        }
      >
        <FilterField id="reports-status-filter" label={en ? "Status" : "الحالة"}>
          <select
            id="reports-status-filter"
            name="status"
            defaultValue={normalizedStatus}
          >
            {STATUS_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>
                {en ? option.en : option.ar}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField id="reports-page-size-filter" label={en ? "Per page" : "في الصفحة"}>
          <select
            id="reports-page-size-filter"
            name="page_size"
            defaultValue={normalizedPageSize}
          >
            {PAGE_SIZE_OPTIONS.map(size => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </FilterField>
      </FilterBar>

      {banner?.kind === "success" && (
        <NoticeBanner tone="success">
          {banner.action === "retain"
            ? en
              ? "Decision saved: review retained and remains visible."
              : "تم حفظ القرار: أُبقي على التقييم ويظل ظاهرًا للعامة."
            : en
              ? "Decision saved: review hidden from public ratings and lists."
              : "تم حفظ القرار: أُخفي التقييم من التقييمات والقوائم العامة."}
        </NoticeBanner>
      )}

      {banner?.kind === "conflict" && (
        <ConflictBanner
          title={
            en
              ? "This report has already been decided"
              : "تم البت في هذا البلاغ بالفعل"
          }
          description={
            en
              ? "Refresh the queue to view the latest status and audit history before taking further action."
              : "حدّث القائمة لعرض أحدث حالة وسجل التدقيق قبل اتخاذ أي إجراء إضافي."
          }
          actionLabel={en ? "Refresh queue" : "تحديث القائمة"}
          onAction={() => {
            setBanner(null);
            loadReports(true);
          }}
        />
      )}

      {banner?.kind === "uncertain" && (
        <NoticeBanner
          tone="warning"
          role="alert"
          title={
            en ? "Unable to confirm moderation decision" : "تعذّر تأكيد قرار الإشراف"
          }
          action={
            <Button
              type="button"
              variant="outline"
              size="md"
              width="content"
              onClick={() => {
                setBanner(null);
                loadReports(true);
              }}
            >
              {en ? "Recheck queue" : "إعادة التحقق"}
            </Button>
          }
        >
          {en
            ? "The request may still have completed. Recheck the queue and audit history before retrying."
            : "ربما تم تنفيذ الطلب رغم انقطاع الاتصال. أعد التحقق من القائمة وسجل التدقيق قبل إعادة المحاولة."}
        </NoticeBanner>
      )}

      {banner?.kind === "denied" && (
        <NoticeBanner tone="error">
          {en
            ? "Your session is no longer authorized to moderate reviews."
            : "لم تعد جلستك مصرّحة بإدارة بلاغات التقييمات."}
        </NoticeBanner>
      )}

      {banner?.kind === "error" && (
        <NoticeBanner tone="error">{en ? banner.en : banner.ar}</NoticeBanner>
      )}

      {phase === "loading" && (
        <LoadingState
          label={en ? "Loading review reports…" : "جارٍ تحميل بلاغات التقييمات…"}
        />
      )}

      {phase === "invalid" && (
        <NoticeBanner
          tone="error"
          action={
            <Link className={shellStyles.utilityLink} href="/admin/reports">
              {en ? "Reset filters" : "إعادة ضبط الفلاتر"}
            </Link>
          }
        >
          {filterErrorText(errorCode, en)}
        </NoticeBanner>
      )}

      {phase === "error" && (
        <ErrorRetryState
          title={
            en ? "Unable to load review reports" : "تعذّر تحميل بلاغات التقييمات"
          }
          description={
            en
              ? "The moderation service could not be reached. Retry without losing your filter."
              : "تعذّر الاتصال بخدمة الإشراف. أعد المحاولة دون فقدان التصفية الحالية."
          }
          errorCode={errorCode}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={() => loadReports(true)}
        />
      )}

      {phase === "ready" && data && (
        <>
          {data.items.length === 0 ? (
            <EmptyState
              title={
                en
                  ? "No reports match this filter."
                  : "لا توجد بلاغات مطابقة لهذا المرشّح."
              }
              description={
                en
                  ? "Switch the status filter to inspect resolved or all reports."
                  : "بدّل فلتر الحالة لعرض البلاغات المحسومة أو جميع البلاغات."
              }
            />
          ) : (
            <div className={shellStyles.stack}>
              {data.items.map(report => {
                const isBusy = busyReportId === report.id;
                const restaurantName = en
                  ? report.restaurant_name_en
                  : report.restaurant_name_ar;
                const reasonLabel = REASON_LABELS[report.reason]?.[localeIdx] ?? report.reason;
                const statusLabel = STATUS_LABELS[report.status]?.[localeIdx] ?? report.status;
                const reviewStatusLabel =
                  STATUS_LABELS[report.review_status]?.[localeIdx] ?? report.review_status;
                const resolutionLabel = report.resolution
                  ? DECISION_LABELS[report.resolution]?.[localeIdx] ?? report.resolution
                  : null;
                const reporterLabel =
                  report.reporter_type === "registered"
                    ? en
                      ? "Registered customer"
                      : "مستخدم مسجّل"
                    : en
                      ? "Anonymous visitor"
                      : "زائر مجهول";
                const rationaleId = `rationale-${report.id}`;

                return (
                  <section
                    key={report.id}
                    className={styles.reportCard}
                    data-report-id={report.id}
                    data-report-status={report.status}
                  >
                    <div className={styles.reportHeader}>
                      <div className={styles.headingBlock}>
                        <h2 className={styles.restaurantTitle}>{restaurantName}</h2>
                        <p className={styles.metaText}>
                          <LtrValue mono>{report.restaurant_slug}</LtrValue>
                        </p>
                      </div>
                      <div className={shellStyles.badgeRow}>
                        <StatusBadge tone={report.status === "open" ? "warning" : "info"}>
                          {statusLabel}
                        </StatusBadge>
                        {resolutionLabel && (
                          <StatusBadge
                            tone={report.resolution === "hidden" ? "error" : "success"}
                          >
                            {resolutionLabel}
                          </StatusBadge>
                        )}
                        <StatusBadge
                          tone={report.review_status === "hidden" ? "error" : "neutral"}
                        >
                          {en
                            ? `Review: ${reviewStatusLabel}`
                            : `التقييم: ${reviewStatusLabel}`}
                        </StatusBadge>
                      </div>
                    </div>

                    <div className={styles.reportColumns}>
                      <div className={styles.subPanel}>
                        <h3 className={styles.subHeading}>
                          {en ? "Flagged review" : "التقييم المبلّغ عنه"}
                        </h3>
                        <p className={styles.metaText}>
                          <LtrValue>{`${report.review_rating} / 5`}</LtrValue>
                          {" · "}
                          <LtrValue mono>{report.review_id}</LtrValue>
                        </p>
                        <p className={styles.bodyText} dir="auto">
                          {report.review_text
                            ? report.review_text
                            : en
                              ? "Rated without written feedback."
                              : "تقييم بدون نص."}
                        </p>
                      </div>

                      <div className={styles.subPanel}>
                        <h3 className={styles.subHeading}>
                          {en ? "Private report" : "تفاصيل البلاغ الخاصة"}
                        </h3>
                        <p className={styles.bodyText}>
                          <strong>{reasonLabel}</strong>
                        </p>
                        <p className={styles.bodyText} dir="auto">
                          {report.details
                            ? report.details
                            : en
                              ? "No extra details provided."
                              : "لم تُقدّم تفاصيل إضافية."}
                        </p>
                        <p className={styles.metaText}>
                          {reporterLabel}
                          {" · "}
                          <LtrValue mono>{formatUtcTimestamp(report.created_at)}</LtrValue>
                        </p>
                      </div>
                    </div>

                    {report.status === "open" ? (
                      <form
                        className={styles.decisionForm}
                        noValidate
                        onSubmit={event => {
                          event.preventDefault();
                        }}
                      >
                        <FormField
                          id={rationaleId}
                          label={en ? "Decision rationale" : "مبرر القرار"}
                          required
                          span="full"
                          error={rationaleErrors[report.id]}
                        >
                          {controlProps => (
                            <textarea
                              {...controlProps}
                              className={styles.textarea}
                              maxLength={500}
                              rows={2}
                              dir="auto"
                              disabled={isBusy}
                              value={rationales[report.id] ?? ""}
                              onChange={event => {
                                const val = event.target.value;
                                setRationales(prev => ({ ...prev, [report.id]: val }));
                                if (rationaleErrors[report.id]) {
                                  setRationaleErrors(prev => {
                                    const next = { ...prev };
                                    delete next[report.id];
                                    return next;
                                  });
                                }
                              }}
                            />
                          )}
                        </FormField>

                        <div className={styles.decisionActions}>
                          <Button
                            type="button"
                            variant="secondary"
                            size="md"
                            width="content"
                            loading={isBusy}
                            disabled={busyReportId !== null}
                            onClick={() => {
                              const rationale = validateRationale(report.id);
                              if (!rationale) return;
                              void submitDecision(report.id, "retain", rationale);
                            }}
                          >
                            {en ? "Retain review" : "الإبقاء على التقييم"}
                          </Button>
                          <Button
                            type="button"
                            variant="destructive"
                            size="md"
                            width="content"
                            disabled={busyReportId !== null}
                            onClick={event => {
                              const rationale = validateRationale(report.id);
                              if (!rationale) return;
                              hideTriggerRef.current = event.currentTarget;
                              setPendingHide({ report, rationale });
                            }}
                          >
                            {en ? "Hide review" : "إخفاء التقييم"}
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <div className={styles.resolvedBox}>
                        <p className={styles.metaText}>
                          <strong>{resolutionLabel}</strong>
                          {report.resolved_by_id !== null && (
                            <>
                              {" · "}
                              {en
                                ? `User #${report.resolved_by_id}`
                                : `مستخدم #${report.resolved_by_id}`}
                            </>
                          )}
                          {report.resolved_at && (
                            <>
                              {" · "}
                              <LtrValue mono>
                                {formatUtcTimestamp(report.resolved_at)}
                              </LtrValue>
                            </>
                          )}
                        </p>
                        <p className={styles.bodyText} dir="auto">
                          {report.rationale}
                        </p>
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}

          {data.total_pages > 1 && (
            <nav
              className={shellStyles.paginationBar}
              aria-label={en ? "Report pages" : "صفحات البلاغات"}
            >
              <div>
                {data.has_previous && (
                  <Link
                    className={shellStyles.utilityLink}
                    href={buildReportsHref({
                      status: data.status,
                      page: String(data.page - 1),
                      page_size: String(data.page_size),
                    })}
                  >
                    {en ? "Newer reports" : "بلاغات أحدث"}
                  </Link>
                )}
              </div>
              <p className={shellStyles.paginationInfo}>
                <LtrValue mono>{`${data.page} / ${data.total_pages}`}</LtrValue>
              </p>
              <div>
                {data.has_next && (
                  <Link
                    className={shellStyles.utilityLink}
                    href={buildReportsHref({
                      status: data.status,
                      page: String(data.page + 1),
                      page_size: String(data.page_size),
                    })}
                  >
                    {en ? "Older reports" : "بلاغات أقدم"}
                  </Link>
                )}
              </div>
            </nav>
          )}

          <section
            className={styles.auditSection}
            aria-label={
              en ? "Moderation audit history" : "سجل قرارات الإشراف"
            }
          >
            <h2 className={styles.auditHeading}>
              {en ? "Moderation audit history" : "سجل قرارات الإشراف"}
            </h2>
            <DataTable
              caption={
                en ? "Moderation audit history" : "سجل قرارات الإشراف"
              }
              hideCaptionVisually
              columns={auditColumns}
              rows={data.decisions}
              getRowKey={row => row.id}
              wide
              scrollHint={
                en
                  ? "Scroll horizontally to view all audit columns."
                  : "مرّر أفقيًا لعرض جميع أعمدة سجل التدقيق."
              }
              emptyState={
                <EmptyState
                  title={
                    en
                      ? "No moderation decisions recorded yet."
                      : "لم تُسجّل قرارات إشراف بعد."
                  }
                />
              }
            />
          </section>
        </>
      )}

      <ConfirmDialog
        open={pendingHide !== null}
        role="alertdialog"
        variant="destructive"
        title={en ? "Hide reported review" : "إخفاء التقييم المبلّغ عنه"}
        description={
          en
            ? "Hiding removes this review from public restaurant pages and rating averages, resolves all open reports on it, and records your decision in the audit trail."
            : "سيُخفي هذا الإجراء التقييم من صفحات المطعم العامة ومتوسط التقييمات، ويحسم جميع البلاغات المفتوحة عليه، ويسجّل قرارك في سجل التدقيق."
        }
        confirmLabel={en ? "Confirm hide" : "تأكيد الإخفاء"}
        cancelLabel={en ? "Cancel" : "إلغاء"}
        closeAriaLabel={en ? "Close dialog" : "إغلاق النافذة"}
        busy={pendingHide !== null && busyReportId === pendingHide.report.id}
        returnFocusRef={hideTriggerRef}
        onClose={() => {
          if (busyReportId === null) setPendingHide(null);
        }}
        onConfirm={() => {
          if (!pendingHide) return;
          void submitDecision(pendingHide.report.id, "hide", pendingHide.rationale);
        }}
      />
    </div>
  );
}
