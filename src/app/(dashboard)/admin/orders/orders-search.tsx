"use client";
import { OrderActions } from "@/components/dashboard/order-actions";

import createClient from "openapi-fetch";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useState } from "react";
import type { components, paths } from "@/lib/api.generated";
import { clearDevice } from "@/components/identity/api";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { isAbortError } from "@/components/dashboard/api";
import { isOrderUuid, isPublicOrderReference } from "@/components/dashboard/paths";
import {
  DetailGrid,
  LtrValue,
  Money,
  StatusBadge,
  type StatusTone,
} from "@/components/dashboard/detail";
import {
  AccessDeniedState,
  EmptyState,
  ErrorRetryState,
  LoadingState,
  NoticeBanner,
} from "@/components/dashboard/feedback";
import { FilterBar, FilterField } from "@/components/dashboard/filters";
import { DataTable, type DataTableColumn } from "@/components/dashboard/table";
import baseStyles from "@/components/dashboard/dashboard.module.css";
import shellStyles from "@/components/dashboard/shell-views.module.css";
import styles from "./orders-search.module.css";

type StaffOrderList = components["schemas"]["StaffOrderList"];
type StaffOrderListItem = components["schemas"]["StaffOrderListItem"];
type StaffOrderTimeline = components["schemas"]["StaffOrderTimeline"];
type StaffOrderEvent = components["schemas"]["StaffOrderEvent"];
type StaffOrderCaseReport = components["schemas"]["StaffOrderCaseReport"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const PAGE_SIZE_OPTIONS = ["10", "20", "30", "50"] as const;

type StaffOrdersQuery = NonNullable<paths["/staff/orders"]["get"]["parameters"]["query"]>;
type StaffOrderStatus = Exclude<NonNullable<StaffOrdersQuery["status"]>, "">;
type StaffPaymentStatus = Exclude<NonNullable<StaffOrdersQuery["payment_status"]>, "">;
type StaffOrderQueue = Exclude<NonNullable<StaffOrdersQuery["queue"]>, "">;
type StaffOrderHasCase = Exclude<NonNullable<StaffOrdersQuery["has_case"]>, "">;

const ORDER_STATUS_VALUES = new Set<StaffOrderStatus>([
  "awaiting_payment",
  "awaiting_acceptance",
  "accepted",
  "preparing",
  "ready",
  "delivery_review",
  "out_for_delivery",
  "failed",
  "delivered",
  "rejected",
  "cancelled",
  "expired",
]);

const PAYMENT_STATUS_VALUES = new Set<StaffPaymentStatus>([
  "uncollected",
  "cash_due",
  "pending_payment",
  "paid",
  "refunded",
  "failed",
  "partially_refunded",
  "voided",
]);

const QUEUE_VALUES = new Set<StaffOrderQueue>([
  "all",
  "exceptions",
  "overdue",
  "cancellation_requests",
  "cash_exceptions",
]);

const HAS_CASE_VALUES = new Set<StaffOrderHasCase>(["yes", "no", "open"]);

function parseBoundedInt(raw: string, min: number, max: number): number | null {
  if (!/^[1-9]\d{0,4}$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
}

function asOrderStatus(value: string | undefined): StaffOrderStatus | "" {
  return value && ORDER_STATUS_VALUES.has(value as StaffOrderStatus)
    ? (value as StaffOrderStatus)
    : "";
}

function asPaymentStatus(value: string | undefined): StaffPaymentStatus | "" {
  return value && PAYMENT_STATUS_VALUES.has(value as StaffPaymentStatus)
    ? (value as StaffPaymentStatus)
    : "";
}

function asQueue(value: string | undefined): StaffOrderQueue {
  return value && QUEUE_VALUES.has(value as StaffOrderQueue)
    ? (value as StaffOrderQueue)
    : "all";
}

function asHasCase(value: string | undefined): StaffOrderHasCase | "" {
  return value && HAS_CASE_VALUES.has(value as StaffOrderHasCase)
    ? (value as StaffOrderHasCase)
    : "";
}

type FilterDraft = {
  q: string;
  status: string;
  payment_status: string;
  queue: string;
  has_case: string;
  page_size: string;
};

function buildOrdersHref(
  params: Partial<FilterDraft> & { page?: string; order_id?: string },
): string {
  const sp = new URLSearchParams();
  const orderId = params.order_id?.trim() ?? "";
  if (orderId && isOrderUuid(orderId)) sp.set("order_id", orderId);
  const q = params.q?.trim() ?? "";
  if (q && isPublicOrderReference(q)) sp.set("q", q);
  const status = asOrderStatus(params.status);
  if (status) sp.set("status", status);
  const paymentStatus = asPaymentStatus(params.payment_status);
  if (paymentStatus) sp.set("payment_status", paymentStatus);
  const queue = asQueue(params.queue);
  if (queue !== "all") sp.set("queue", queue);
  const hasCase = asHasCase(params.has_case);
  if (hasCase) sp.set("has_case", hasCase);
  const page = parseBoundedInt(params.page ?? "", 1, 10_000);
  if (page !== null && page !== 1) sp.set("page", String(page));
  const pageSize = parseBoundedInt(params.page_size ?? "", 1, 50);
  if (pageSize !== null && pageSize !== 20) sp.set("page_size", String(pageSize));
  const qs = sp.toString();
  return qs ? `/admin/orders?${qs}` : "/admin/orders";
}

function buildOrdersApiQuery(
  activeQ: string,
  filters: FilterDraft,
  pageStr: string,
): StaffOrdersQuery {
  const query: StaffOrdersQuery = {};
  const trimmedQ = activeQ.trim();
  if (trimmedQ) query.q = trimmedQ.slice(0, 120);
  const status = asOrderStatus(filters.status);
  if (status) query.status = status;
  const paymentStatus = asPaymentStatus(filters.payment_status);
  if (paymentStatus) query.payment_status = paymentStatus;
  const queue = asQueue(filters.queue);
  if (queue !== "all") query.queue = queue;
  const hasCase = asHasCase(filters.has_case);
  if (hasCase) query.has_case = hasCase;
  const page = parseBoundedInt(pageStr, 1, 10_000);
  if (page !== null && page !== 1) query.page = page;
  const pageSize = parseBoundedInt(filters.page_size, 1, 50);
  if (pageSize !== null && pageSize !== 20) query.page_size = pageSize;
  return query;
}

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function formatUtcTimestamp(iso: string | null): string {
  if (!iso) return "—";
  return iso.replace("T", " ").replace(/\.\d+Z$/, "Z");
}

function statusTone(status: string): StatusTone {
  if (status === "delivered" || status === "paid") return "success";
  if (
    status === "delivery_review" ||
    status === "failed" ||
    status === "rejected" ||
    status === "cancelled" ||
    status === "expired" ||
    status === "voided"
  ) {
    return "error";
  }
  if (
    status === "awaiting_acceptance" ||
    status === "awaiting_payment" ||
    status === "pending_payment" ||
    status === "cash_due"
  ) {
    return "warning";
  }
  if (
    status === "accepted" ||
    status === "preparing" ||
    status === "ready" ||
    status === "out_for_delivery"
  ) {
    return "info";
  }
  return "neutral";
}

function errorMessage(code: string, en: boolean): string {
  const messages: Record<string, [string, string]> = {
    invalid_query: [
      "Unsupported, oversized, or duplicate filter parameters were supplied.",
      "تم تمرير معاملات تصفية غير مدعومة أو طويلة جدًا أو مكررة.",
    ],
    invalid_status: ["Select a valid order status.", "اختر حالة طلب صالحة."],
    invalid_payment_status: ["Select a valid payment status.", "اختر حالة دفع صالحة."],
    invalid_queue: ["Select a valid queue filter.", "اختر قائمة عمليات صالحة."],
    invalid_has_case: ["Select a valid delivery case filter.", "اختر فلتر بلاغات صالحًا."],
    invalid_page: ["The requested page number is invalid.", "رقم الصفحة المطلوب غير صالح."],
    invalid_page_size: [
      "Page size must be between 1 and 50.",
      "عدد الطلبات في الصفحة يجب أن يكون بين 1 و50.",
    ],
    order_not_found: ["Order not found.", "الطلب غير موجود."],
  };
  return (
    messages[code]?.[en ? 0 : 1] ??
    (en ? "Unable to load orders right now." : "تعذّر تحميل الطلبات حاليًا.")
  );
}

function CaseReportCard({
  report,
  currency,
  en,
}: {
  report: StaffOrderCaseReport;
  currency: string;
  en: boolean;
}) {
  return (
    <article className={styles.caseBox}>
      <div className={styles.badgeGroup}>
        <StatusBadge tone={report.resolved_at ? "success" : "warning"}>
          {report.resolved_at
            ? en
              ? "Resolved"
              : "تمت المعالجة"
            : en
              ? "Open report"
              : "بلاغ مفتوح"}
        </StatusBadge>
        <strong>{report.reason_label}</strong>
        <span className={styles.mutedText}>
          {en ? `Attempt #${report.attempt}` : `محاولة #${report.attempt}`}
        </span>
      </div>
      <p className={styles.caseMeta}>
        <bdi>{report.reported_by_email}</bdi> ·{" "}
        <LtrValue mono>{formatUtcTimestamp(report.reported_at)}</LtrValue>
      </p>
      <p className={styles.caseText} dir="auto">
        {report.details}
      </p>
      {report.cash_due !== null ? (
        <p className={styles.caseMeta}>
          {en ? "Cash due" : "المطلوب نقدًا"}: <Money value={report.cash_due} currency={currency} />
          {report.cash_offered !== null && (
            <>
              {" · "}
              {en ? "Offered" : "المبلغ المعروض"}:{" "}
              <Money value={report.cash_offered} currency={currency} />
            </>
          )}
        </p>
      ) : (
        <p className={styles.caseMeta}>{en ? "Prepaid" : "مدفوع مسبقًا"}</p>
      )}
      {report.resolved_at && (
        <div className={styles.compactStack}>
          <p className={styles.caseMeta}>
            <strong>{report.decision_label || report.decision}</strong>
            {report.waiver_amount !== null && (
              <>
                {" · "}
                {en ? "Waived to" : "تم الاعتماد إلى"}{" "}
                <Money value={report.waiver_amount} currency={currency} />
              </>
            )}
            {report.resolved_by_email && (
              <>
                {" · "}
                <bdi>{report.resolved_by_email}</bdi>
              </>
            )}
            {" · "}
            <LtrValue mono>{formatUtcTimestamp(report.resolved_at)}</LtrValue>
          </p>
          {report.resolution_reason && (
            <p className={styles.caseText} dir="auto">
              {report.resolution_reason}
            </p>
          )}
        </div>
      )}
    </article>
  );
}

function actorLabel(event: StaffOrderEvent, en: boolean): string {
  if (event.actor_email) {
    return event.actor_id ? `${event.actor_email} (#${event.actor_id})` : event.actor_email;
  }
  if (event.actor_id) return `#${event.actor_id}`;
  return en ? "system" : "النظام";
}

export function OrdersSearchView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, overview, scopeKey, en } = useAdminShell();

  const rawSearch = searchParams.toString();
  const rawOrderId = searchParams.get("order_id") ?? "";
  const orderId = isOrderUuid(rawOrderId) ? rawOrderId.trim() : "";
  const rawUrlQ = searchParams.get("q") ?? "";
  const urlQ = isPublicOrderReference(rawUrlQ) ? rawUrlQ.trim() : "";
  const urlStatus = asOrderStatus(searchParams.get("status") ?? undefined);
  const urlPaymentStatus = asPaymentStatus(searchParams.get("payment_status") ?? undefined);
  const urlQueue = asQueue(searchParams.get("queue") ?? undefined);
  const urlHasCase = asHasCase(searchParams.get("has_case") ?? undefined);
  const parsedUrlPage = parseBoundedInt(searchParams.get("page") ?? "", 1, 10_000);
  const urlPage = parsedUrlPage !== null ? String(parsedUrlPage) : "1";
  const parsedUrlPageSize = parseBoundedInt(searchParams.get("page_size") ?? "", 1, 50);
  const urlPageSize = parsedUrlPageSize !== null ? String(parsedUrlPageSize) : "20";

  // Keep sensitive free-text search queries (emails, phone numbers) strictly in memory.
  const [ephemeralSearch, setEphemeralSearch] = useState<{
    scopeKey: string;
    q: string;
  } | null>(null);
  const activeEphemeralQ = ephemeralSearch?.scopeKey === scopeKey ? ephemeralSearch.q : "";
  const activeQ = activeEphemeralQ || urlQ;

  const urlFilters = useMemo<FilterDraft>(
    () => ({
      q: urlQ,
      status: urlStatus,
      payment_status: urlPaymentStatus,
      queue: urlQueue,
      has_case: urlHasCase,
      page_size: urlPageSize,
    }),
    [urlQ, urlStatus, urlPaymentStatus, urlQueue, urlHasCase, urlPageSize],
  );

  const activeFilters = useMemo<FilterDraft>(
    () => ({
      q: activeQ,
      status: urlStatus,
      payment_status: urlPaymentStatus,
      queue: urlQueue,
      has_case: urlHasCase,
      page_size: urlPageSize,
    }),
    [activeQ, urlStatus, urlPaymentStatus, urlQueue, urlHasCase, urlPageSize],
  );

  const cleanCurrentHref = useMemo(
    () =>
      buildOrdersHref({
        ...urlFilters,
        page: urlPage,
        order_id: orderId || undefined,
      }),
    [urlFilters, urlPage, orderId],
  );

  // Scrub sensitive, unknown, or malformed query params from direct arrivals without extra fetches.
  useEffect(() => {
    const current = window.location.pathname + window.location.search + window.location.hash;
    if ((rawSearch || window.location.hash) && current !== cleanCurrentHref) {
      window.history.replaceState(null, "", cleanCurrentHref);
    }
  }, [rawSearch, cleanCurrentHref]);

  const filterKey = `${activeQ}|${urlStatus}|${urlPaymentStatus}|${urlQueue}|${urlHasCase}|${urlPageSize}`;
  const [draftState, setDraftState] = useState<{ key: string; value: FilterDraft }>({
    key: filterKey,
    value: activeFilters,
  });
  const draft = draftState.key === filterKey ? draftState.value : activeFilters;
  const updateDraft = (patch: Partial<FilterDraft>) =>
    setDraftState({ key: filterKey, value: { ...draft, ...patch } });

  const queryId = useId();
  const statusId = useId();
  const paymentId = useId();
  const queueId = useId();
  const hasCaseId = useId();
  const pageSizeId = useId();

  const [retryToken, setRetryToken] = useState(0);
  const listFetchKey = `${activeQ}|${urlStatus}|${urlPaymentStatus}|${urlQueue}|${urlHasCase}|${urlPage}|${urlPageSize}|${scopeKey}|${retryToken}`;
  const timelineFetchKey = `${orderId}|${scopeKey}|${retryToken}`;

  type ListResult =
    | { status: "ready"; data: StaffOrderList }
    | { status: "denied" }
    | { status: "error"; code: string };
  type TimelineResult =
    | { status: "ready"; data: StaffOrderTimeline }
    | { status: "denied" }
    | { status: "not_found" }
    | { status: "error"; code: string };

  const [listResult, setListResult] = useState<{ key: string; value: ListResult } | null>(null);
  const [timelineResult, setTimelineResult] = useState<{
    key: string;
    value: TimelineResult;
  } | null>(null);

  const listState: { status: "loading" } | ListResult = !overview.capabilities.operations
    ? { status: "denied" }
    : listResult?.key === listFetchKey
      ? listResult.value
      : { status: "loading" };

  const timelineState: { status: "loading" } | TimelineResult =
    timelineResult?.key === timelineFetchKey ? timelineResult.value : { status: "loading" };

  // Fetch list when no order_id is selected.
  useEffect(() => {
    if (orderId || !overview.capabilities.operations) return;

    const controller = new AbortController();

    const query = buildOrdersApiQuery(activeQ, urlFilters, urlPage);

    client
      .GET("/staff/orders", {
        params: { query },
        headers: { "X-Identity-ID": String(session.id) },
        signal: controller.signal,
      })
      .then(({ data, error, response }) => {
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          clearDevice();
          const returnTo = buildOrdersHref({ ...urlFilters, page: urlPage });
          router.replace(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
          return;
        }
        if (response.status === 403) {
          setListResult({ key: listFetchKey, value: { status: "denied" } });
          return;
        }
        if (!response.ok || !data) {
          setListResult({
            key: listFetchKey,
            value: { status: "error", code: errorCodeFromBody(error) },
          });
          return;
        }
        setListResult({ key: listFetchKey, value: { status: "ready", data } });
      })
      .catch(err => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setListResult({ key: listFetchKey, value: { status: "error", code: "unavailable" } });
      });

    return () => controller.abort();
  }, [
    orderId,
    listFetchKey,
    overview.capabilities.operations,
    session.id,
    activeQ,
    urlFilters,
    urlPage,
    router,
  ]);

  // Fetch timeline when order_id query parameter is present.
  useEffect(() => {
    if (!orderId) return;

    const controller = new AbortController();

    client
      .GET("/staff/order-timeline", {
        params: { query: { order_id: orderId } },
        headers: { "X-Identity-ID": String(session.id) },
        signal: controller.signal,
      })
      .then(({ data, error, response }) => {
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          clearDevice();
          const returnTo = buildOrdersHref({ ...urlFilters, page: urlPage, order_id: orderId });
          router.replace(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
          return;
        }
        if (response.status === 403) {
          setTimelineResult({ key: timelineFetchKey, value: { status: "denied" } });
          return;
        }
        if (response.status === 404) {
          setTimelineResult({ key: timelineFetchKey, value: { status: "not_found" } });
          return;
        }
        if (!response.ok || !data) {
          setTimelineResult({
            key: timelineFetchKey,
            value: { status: "error", code: errorCodeFromBody(error) },
          });
          return;
        }
        setTimelineResult({ key: timelineFetchKey, value: { status: "ready", data } });
      })
      .catch(err => {
        if (controller.signal.aborted || isAbortError(err)) return;
        setTimelineResult({
          key: timelineFetchKey,
          value: { status: "error", code: "unavailable" },
        });
      });

    return () => controller.abort();
  }, [orderId, timelineFetchKey, session.id, urlFilters, urlPage, router]);

  const backToListHref = useMemo(
    () => buildOrdersHref({ ...urlFilters, page: urlPage }),
    [urlFilters, urlPage],
  );

  // Timeline detail view
  if (orderId) {
    return (
      <div className={styles.stack}>
        <header className={shellStyles.sectionHeader}>
          <div className={styles.compactStack}>
            <h1 className={shellStyles.sectionTitle}>
              {en ? "Order timeline" : "السجل الزمني للطلب"}
              {timelineState.status === "ready" && (
                <>
                  {" · "}
                  <LtrValue mono>{timelineState.data.order.reference}</LtrValue>
                </>
              )}
            </h1>
            <p className={styles.mutedText}>
              {en
                ? "Trace lifecycle stages, actors, timestamps, and role-gated delivery case reports."
                : "تتبّع مراحل الطلب والمنفّذين والأوقات وبلاغات التوصيل وفق الصلاحيات."}
            </p>
          </div>
          <div className={shellStyles.badgeRow}>
            {overview.capabilities.operations && (
              <Link href={backToListHref} className={shellStyles.utilityLink}>
                {en ? "Back to orders" : "العودة إلى الطلبات"}
              </Link>
            )}
            <a
              href={`/api/v1/staff/console/orders/${encodeURIComponent(orderId)}/timeline?legacy=1`}
              className={shellStyles.utilityLink}
            >
              {en ? "Legacy timeline" : "السجل التقليدي"}
            </a>
          </div>
        </header>

        {timelineState.status === "loading" && (
          <LoadingState label={en ? "Loading order timeline…" : "جارٍ تحميل السجل الزمني…"} />
        )}

        {timelineState.status === "denied" && (
          <AccessDeniedState
            title={en ? "Access restricted" : "الوصول مقيّد"}
            code="forbidden"
            description={
              en
                ? "Operations or support permission is required to inspect order timelines."
                : "يلزم امتلاك صلاحية العمليات أو الدعم لعرض السجل الزمني للطلب."
            }
          />
        )}

        {timelineState.status === "not_found" && (
          <EmptyState
            title={en ? "Order not found" : "الطلب غير موجود"}
            description={
              en
                ? "Verify the order reference or return to the filtered list."
                : "تحقق من رقم الطلب أو عُد إلى القائمة المفلترة."
            }
            action={
              overview.capabilities.operations ? (
                <Link href={backToListHref} className={shellStyles.utilityLink}>
                  {en ? "Back to orders" : "العودة إلى الطلبات"}
                </Link>
              ) : undefined
            }
          />
        )}

        {timelineState.status === "error" && (
          <ErrorRetryState
            title={en ? "Unable to load timeline" : "تعذّر تحميل السجل الزمني"}
            errorCode={timelineState.code}
            description={errorMessage(timelineState.code, en)}
            retryLabel={en ? "Retry" : "إعادة المحاولة"}
            onRetry={() => setRetryToken(token => token + 1)}
          />
        )}

        {timelineState.status === "ready" && (
          <>
            <DetailGrid
              title={en ? "Order summary" : "ملخص الطلب"}
              columns={3}
              items={[
                {
                  key: "restaurant",
                  label: en ? "Restaurant" : "المطعم",
                  value: <bdi>{timelineState.data.order.restaurant_title}</bdi>,
                },
                {
                  key: "statuses",
                  label: en ? "Stages" : "المراحل",
                  value: (
                    <div className={styles.badgeGroup}>
                      <StatusBadge tone={statusTone(timelineState.data.order.order_status)}>
                        <LtrValue mono>{timelineState.data.order.order_status}</LtrValue>
                      </StatusBadge>
                      <StatusBadge tone={statusTone(timelineState.data.order.delivery_status)}>
                        <LtrValue mono>{timelineState.data.order.delivery_status}</LtrValue>
                      </StatusBadge>
                      <StatusBadge tone={statusTone(timelineState.data.order.payment_status)}>
                        <LtrValue mono>{timelineState.data.order.payment_status}</LtrValue>
                      </StatusBadge>
                    </div>
                  ),
                },
                {
                  key: "total",
                  label: en ? "Total" : "الإجمالي",
                  value: (
                    <Money
                      value={timelineState.data.order.total}
                      currency={timelineState.data.order.currency}
                    />
                  ),
                },
                ...(timelineState.data.order.customer_email
                  ? [
                      {
                        key: "customer",
                        label: en ? "Customer" : "العميل",
                        value: <LtrValue>{timelineState.data.order.customer_email}</LtrValue>,
                      },
                    ]
                  : []),
                {
                  key: "prep",
                  label: en ? "Prep estimate" : "الوقت المقدر للتحضير",
                  value: timelineState.data.order.prep_time_minutes
                    ? `${timelineState.data.order.prep_time_minutes} ${en ? "min" : "دقيقة"}`
                    : "—",
                },
                {
                  key: "deadline",
                  label: en ? "Acceptance deadline" : "مهلة القبول",
                  value: (
                    <LtrValue mono>
                      {formatUtcTimestamp(timelineState.data.order.acceptance_deadline_at)}
                    </LtrValue>
                  ),
                },
                {
                  key: "cancel_request",
                  label: en ? "Cancellation request" : "طلب الإلغاء",
                  span: "full",
                  value: timelineState.data.order.cancellation_requested_at ? (
                    <div className={styles.compactStack}>
                      <LtrValue mono>
                        {formatUtcTimestamp(timelineState.data.order.cancellation_requested_at)}
                      </LtrValue>
                      <span dir="auto">
                        {timelineState.data.order.cancellation_request_reason || "—"}
                      </span>
                    </div>
                  ) : (
                    "—"
                  ),
                },
                ...(timelineState.data.order.cancellation_reason
                  ? [
                      {
                        key: "cancel_reason",
                        label: en ? "Cancellation reason" : "سبب الإلغاء",
                        span: "full" as const,
                        value: <span dir="auto">{timelineState.data.order.cancellation_reason}</span>,
                      },
                    ]
                  : []),
                ...(timelineState.data.order.decline_reason
                  ? [
                      {
                        key: "decline_reason",
                        label: en ? "Decline reason" : "سبب الرفض",
                        span: "full" as const,
                        value: <span dir="auto">{timelineState.data.order.decline_reason}</span>,
                      },
                    ]
                  : []),
              ]}
            />

            <section className={baseStyles.surfaceCard}>
              <div className={baseStyles.cardHeader}>
                <h2 className={baseStyles.cardTitle}>
                  {en ? "Lifecycle events" : "أحداث دورة حياة الطلب"}
                </h2>
              </div>
              <DataTable<StaffOrderEvent>
                caption={en ? "Lifecycle events" : "أحداث دورة حياة الطلب"}
                hideCaptionVisually
                mobileStacked
                rows={timelineState.data.events}
                getRowKey={ev => ev.id}
                emptyState={
                  <p className={styles.mutedText}>
                    {en ? "No events recorded." : "لا توجد أحداث مسجّلة."}
                  </p>
                }
                columns={[
                  {
                    key: "timestamp",
                    header: en ? "Timestamp" : "الوقت",
                    dir: "ltr",
                    cell: ev => <LtrValue mono>{formatUtcTimestamp(ev.created_at)}</LtrValue>,
                  },
                  {
                    key: "event",
                    header: en ? "Event" : "الحدث",
                    dir: "ltr",
                    rowHeader: true,
                    cell: ev => (
                      <strong>
                        <LtrValue mono>{ev.event_type}</LtrValue>
                      </strong>
                    ),
                  },
                  {
                    key: "transition",
                    header: en ? "Transition" : "الانتقال",
                    dir: "ltr",
                    cell: ev => (
                      <LtrValue mono>{`${ev.from_status || "—"} → ${ev.to_status}`}</LtrValue>
                    ),
                  },
                  {
                    key: "actor",
                    header: en ? "Actor" : "المنفّذ",
                    dir: "ltr",
                    cell: ev => <bdi dir="ltr">{actorLabel(ev, en)}</bdi>,
                  },
                  {
                    key: "role",
                    header: en ? "Role" : "الدور",
                    dir: "ltr",
                    cell: ev => <LtrValue mono>{ev.actor_role}</LtrValue>,
                  },
                  {
                    key: "reason",
                    header: en ? "Reason" : "السبب",
                    cell: ev => <span dir="auto">{ev.reason || "—"}</span>,
                  },
                ]}
              />
            </section>

            <section className={baseStyles.surfaceCard}>
              <div className={baseStyles.cardHeader}>
                <h2 className={baseStyles.cardTitle}>
                  {en ? "Delivery case reports" : "بلاغات التوصيل"}
                </h2>
              </div>
              {!timelineState.data.can_view_cases ? (
                <NoticeBanner tone="info">
                  {en
                    ? "Private delivery case reports require operations permission and are hidden for support-only access."
                    : "تتطلب بلاغات التوصيل الخاصة صلاحية العمليات وهي مخفية لحسابات الدعم فقط."}
                </NoticeBanner>
              ) : timelineState.data.cases.length === 0 ? (
                <p className={styles.mutedText}>
                  {en
                    ? "No delivery case reports for this order."
                    : "لا توجد بلاغات توصيل لهذا الطلب."}
                </p>
              ) : (
                <div className={styles.stack}>
                  {timelineState.data.cases.map(report => (
                    <CaseReportCard
                      key={report.id}
                      report={report}
                      currency={timelineState.data.order.currency}
                      en={en}
                    />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
        {overview.capabilities.operations && (timelineState.status === "ready" || timelineState.status === "loading") && (
          <OrderActions key={orderId} orderId={orderId} refresh={() => setRetryToken(token => token + 1)} />
        )}
      </div>
    );
  }

  // Search & queue list view
  const columns: DataTableColumn<StaffOrderListItem>[] = [
    {
      key: "reference",
      header: en ? "Reference" : "المرجع",
      rowHeader: true,
      cell: item => (
        <div className={styles.compactStack}>
          <Link
            href={buildOrdersHref({ ...urlFilters, page: urlPage, order_id: item.id })}
            className={styles.referenceLink}
          >
            <LtrValue mono>{item.reference}</LtrValue>
          </Link>
          <span className={styles.mutedText}>
            <bdi>{item.restaurant_title}</bdi>
          </span>
          <span className={styles.mutedText}>
            <LtrValue>{item.customer_email}</LtrValue>
          </span>
        </div>
      ),
    },
    {
      key: "stages",
      header: en ? "Stages" : "المراحل",
      cell: item => (
        <div className={styles.compactStack}>
          <div className={styles.badgeGroup}>
            <StatusBadge tone={statusTone(item.order_status)}>
              <LtrValue mono>{item.order_status}</LtrValue>
            </StatusBadge>
            <StatusBadge tone={statusTone(item.delivery_status)}>
              <LtrValue mono>{item.delivery_status}</LtrValue>
            </StatusBadge>
            <StatusBadge tone={statusTone(item.payment_status)}>
              <LtrValue mono>{item.payment_status}</LtrValue>
            </StatusBadge>
            {item.is_overdue && (
              <StatusBadge tone="error">{en ? "Overdue" : "متأخر"}</StatusBadge>
            )}
          </div>
          <Money value={item.total} currency={item.currency} />
        </div>
      ),
    },
    {
      key: "latest_event",
      header: en ? "Latest decision / actor" : "آخر حدث / منفّذ",
      cell: item =>
        item.latest_event ? (
          <div className={styles.compactStack}>
            <strong>
              <LtrValue mono>{item.latest_event.event_type}</LtrValue>
            </strong>
            <span className={styles.mutedText}>
              <LtrValue mono>
                {`${item.latest_event.from_status || "—"} → ${item.latest_event.to_status}`}
              </LtrValue>
            </span>
            <span className={styles.mutedText}>
              <bdi dir="ltr">{actorLabel(item.latest_event, en)}</bdi> ·{" "}
              <LtrValue mono>{formatUtcTimestamp(item.latest_event.created_at)}</LtrValue>
            </span>
            {item.latest_event.reason && (
              <span className={styles.caseText} dir="auto">
                {item.latest_event.reason}
              </span>
            )}
          </div>
        ) : (
          <span>—</span>
        ),
    },
    {
      key: "cases",
      header: en ? "Case reports" : "بلاغات التوصيل",
      cell: item =>
        item.cases.length === 0 ? (
          <span className={styles.mutedText}>{en ? "None" : "لا يوجد"}</span>
        ) : (
          <div className={styles.caseListInline}>
            {item.cases.map(report => (
              <CaseReportCard
                key={report.id}
                report={report}
                currency={item.currency}
                en={en}
              />
            ))}
          </div>
        ),
    },
    {
      key: "actions",
      header: en ? "Links" : "الروابط",
      cell: item => (
        <div className={styles.badgeGroup}>
          <Link
            href={buildOrdersHref({ ...urlFilters, page: urlPage, order_id: item.id })}
            className={styles.inlineActionLink}
          >
            {en ? "Timeline" : "السجل الزمني"}
          </Link>
          <a href={item.links.legacy_timeline} className={styles.inlineActionLink}>
            {en ? "Legacy" : "تقليدي"}
          </a>
        </div>
      ),
    },
  ];

  const queueOptions = [
    { value: "all", label: en ? "All orders" : "جميع الطلبات" },
    { value: "exceptions", label: en ? "Delivery exceptions" : "مشكلات التوصيل" },
    { value: "overdue", label: en ? "Overdue acceptance" : "متأخرة عن القبول" },
    { value: "cancellation_requests", label: en ? "Cancellation requests" : "طلبات الإلغاء" },
    { value: "cash_exceptions", label: en ? "Cash waivers eligible" : "استثناءات تحصيل" },
  ];

  const readyData = listState.status === "ready" ? listState.data : null;

  return (
    <div className={styles.stack}>
      <header className={shellStyles.sectionHeader}>
        <div className={styles.compactStack}>
          <h1 className={shellStyles.sectionTitle}>{en ? "Orders" : "الطلبات"}</h1>
          <p className={styles.mutedText}>
            {en
              ? "Search orders, trace lifecycle decisions, and inspect embedded delivery case reports."
              : "ابحث عن الطلبات وتتبّع القرارات واطّلع على بلاغات التوصيل المضمّنة."}
          </p>
        </div>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Django renders this fallback. */}
        <a href="/api/v1/staff/console/orders?legacy=1" className={shellStyles.utilityLink}>
          {en ? "Legacy actions console" : "لوحة الإجراءات التقليدية"}
        </a>
      </header>

      {listState.status === "denied" && (
        <AccessDeniedState
          title={en ? "Operations permission required" : "صلاحية العمليات مطلوبة"}
          code="forbidden"
          description={
            en
              ? "Order search and private delivery case reports are restricted to operations staff. Support staff may open an order timeline directly with its reference."
              : "البحث في الطلبات وبلاغات التوصيل الخاصة مقتصر على فريق العمليات. يمكن للدعم فتح السجل الزمني لطلب محدد عبر معرّفه مباشرة."
          }
        />
      )}

      {listState.status !== "denied" && (
        <>
          {readyData && (
            <nav
              aria-label={en ? "Order queues" : "قوائم الطلبات"}
              className={styles.summaryGrid}
            >
              {[
                {
                  key: "exceptions",
                  label: en ? "Open delivery cases" : "بلاغات توصيل مفتوحة",
                  count: readyData.summary.open_cases,
                },
                {
                  key: "overdue",
                  label: en ? "Overdue acceptance" : "متأخرة عن القبول",
                  count: readyData.summary.overdue_orders,
                },
                {
                  key: "cancellation_requests",
                  label: en ? "Cancellation requests" : "طلبات الإلغاء",
                  count: readyData.summary.cancellation_requests,
                },
                {
                  key: "cash_exceptions",
                  label: en ? "Cash waivers eligible" : "استثناءات تحصيل",
                  count: readyData.summary.cash_orders,
                },
              ].map(card => (
                <Link
                  key={card.key}
                  href={buildOrdersHref({
                    ...urlFilters,
                    queue: urlFilters.queue === card.key ? "all" : card.key,
                    page: "1",
                  })}
                  className={[
                    styles.summaryCard,
                    urlFilters.queue === card.key && styles.summaryCardActive,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                >
                  <span className={styles.summaryLabel}>{card.label}</span>
                  <span className={styles.summaryCount}>{card.count}</span>
                </Link>
              ))}
            </nav>
          )}

          <FilterBar
            ariaLabel={en ? "Filter orders" : "تصفية الطلبات"}
            applyLabel={en ? "Apply" : "تطبيق"}
            clearLabel={en ? "Clear" : "مسح"}
            busy={listState.status === "loading"}
            onSubmit={() => {
              const trimmedQ = draft.q.trim();
              if (trimmedQ && !isPublicOrderReference(trimmedQ)) {
                setEphemeralSearch({ scopeKey, q: trimmedQ });
                const nextHref = buildOrdersHref({ ...draft, q: "", page: "1" });
                if (nextHref !== cleanCurrentHref) router.push(nextHref);
              } else {
                setEphemeralSearch(null);
                const nextHref = buildOrdersHref({ ...draft, q: trimmedQ, page: "1" });
                if (nextHref !== cleanCurrentHref) router.push(nextHref);
              }
            }}
            onReset={() => {
              setEphemeralSearch(null);
              setDraftState({
                key: filterKey,
                value: {
                  q: "",
                  status: "",
                  payment_status: "",
                  queue: "all",
                  has_case: "",
                  page_size: "20",
                },
              });
              if (cleanCurrentHref !== "/admin/orders") router.push("/admin/orders");
            }}
          >
            <FilterField
              id={queryId}
              label={en ? "Search (ref, email, restaurant, ID)" : "بحث (مرجع، بريد، مطعم، معرّف)"}
            >
              <input
                id={queryId}
                type="search"
                maxLength={120}
                value={draft.q}
                onChange={event => updateDraft({ q: event.target.value })}
                className={styles.controlInput}
                placeholder={en ? "BB-1234ABCD or email" : "BB-1234ABCD أو البريد"}
              />
            </FilterField>

            <FilterField id={queueId} label={en ? "Queue" : "القائمة"}>
              <select
                id={queueId}
                value={draft.queue}
                onChange={event => updateDraft({ queue: event.target.value })}
                className={styles.controlSelect}
              >
                {queueOptions.map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </FilterField>

            <FilterField id={statusId} label={en ? "Order status" : "حالة الطلب"}>
              <select
                id={statusId}
                value={draft.status}
                onChange={event => updateDraft({ status: event.target.value })}
                className={styles.controlSelect}
              >
                <option value="">{en ? "All statuses" : "كل الحالات"}</option>
                {(readyData?.statuses ?? []).map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </FilterField>

            <FilterField id={paymentId} label={en ? "Payment status" : "حالة الدفع"}>
              <select
                id={paymentId}
                value={draft.payment_status}
                onChange={event => updateDraft({ payment_status: event.target.value })}
                className={styles.controlSelect}
              >
                <option value="">{en ? "All payments" : "كل حالات الدفع"}</option>
                {(readyData?.payment_statuses ?? []).map(opt => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </FilterField>

            <FilterField id={hasCaseId} label={en ? "Delivery cases" : "بلاغات التوصيل"}>
              <select
                id={hasCaseId}
                value={draft.has_case}
                onChange={event => updateDraft({ has_case: event.target.value })}
                className={styles.controlSelect}
              >
                <option value="">{en ? "Any" : "الكل"}</option>
                <option value="open">{en ? "Open reports" : "بلاغات مفتوحة"}</option>
                <option value="yes">{en ? "Has any report" : "يوجد بلاغ"}</option>
                <option value="no">{en ? "No reports" : "بدون بلاغات"}</option>
              </select>
            </FilterField>

            <FilterField id={pageSizeId} label={en ? "Per page" : "في الصفحة"}>
              <select
                id={pageSizeId}
                value={draft.page_size}
                onChange={event => updateDraft({ page_size: event.target.value })}
                className={styles.controlSelect}
              >
                {PAGE_SIZE_OPTIONS.map(size => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </FilterField>
          </FilterBar>

          {listState.status === "loading" && (
            <LoadingState label={en ? "Loading orders…" : "جارٍ تحميل الطلبات…"} />
          )}

          {listState.status === "error" && (
            <ErrorRetryState
              title={en ? "Unable to load orders" : "تعذّر تحميل الطلبات"}
              errorCode={listState.code}
              description={errorMessage(listState.code, en)}
              retryLabel={en ? "Retry" : "إعادة المحاولة"}
              onRetry={() => setRetryToken(token => token + 1)}
            />
          )}

          {listState.status === "ready" && (
            <>
              <DataTable<StaffOrderListItem>
                caption={en ? "Orders" : "الطلبات"}
                hideCaptionVisually
                mobileStacked
                rows={listState.data.items}
                getRowKey={item => item.id}
                columns={columns}
                emptyState={
                  <EmptyState
                    title={en ? "No matching orders" : "لا توجد طلبات مطابقة"}
                    description={
                      en
                        ? "Try adjusting the search query or clearing active filters."
                        : "جرّب تعديل عبارة البحث أو مسح الفلاتر النشطة."
                    }
                    action={
                      <Link
                        href="/admin/orders"
                        onClick={() => setEphemeralSearch(null)}
                        className={shellStyles.utilityLink}
                      >
                        {en ? "Reset filters" : "إعادة ضبط الفلاتر"}
                      </Link>
                    }
                  />
                }
              />

              {listState.data.total_pages > 1 && (
                <nav
                  aria-label={en ? "Pagination" : "التنقل بين الصفحات"}
                  className={styles.paginationBar}
                >
                  <p className={styles.mutedText}>
                    {en
                      ? `Page ${listState.data.page} of ${listState.data.total_pages} (${listState.data.total_count} orders)`
                      : `صفحة ${listState.data.page} من ${listState.data.total_pages} (${listState.data.total_count} طلب)`}
                  </p>
                  <div className={styles.paginationLinks}>
                    {listState.data.has_previous && (
                      <Link
                        href={buildOrdersHref({
                          ...urlFilters,
                          page: String(listState.data.page - 1),
                        })}
                        className={styles.inlineActionLink}
                      >
                        {en ? "Previous" : "السابق"}
                      </Link>
                    )}
                    {listState.data.has_next && (
                      <Link
                        href={buildOrdersHref({
                          ...urlFilters,
                          page: String(listState.data.page + 1),
                        })}
                        className={styles.inlineActionLink}
                      >
                        {en ? "Next" : "التالي"}
                      </Link>
                    )}
                  </div>
                </nav>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
