"use client";

import createClient from "openapi-fetch";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import type { components, paths } from "@/lib/api.generated";
import { Button } from "@/components/ui/button";
import { RequestError } from "@/components/identity/api";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { isAbortError } from "@/components/dashboard/api";
import { LtrValue, Money, StatusBadge } from "@/components/dashboard/detail";
import {
  AccessDeniedState,
  EmptyState,
  ErrorRetryState,
  LoadingState,
  NoticeBanner,
} from "@/components/dashboard/feedback";
import { FilterBar, FilterField } from "@/components/dashboard/filters";
import { DataTable, type DataTableColumn } from "@/components/dashboard/table";
import shellStyles from "@/components/dashboard/shell-views.module.css";
import dashboardStyles from "@/components/dashboard/dashboard.module.css";

type StaffLedgerResponse = components["schemas"]["StaffLedgerResponse"];
type StaffLedgerEntry = components["schemas"]["StaffLedgerEntry"];
type StaffLedgerHeldOrder = components["schemas"]["StaffLedgerHeldOrder"];

type TotalsRow = {
  currency: string;
  cash: string;
  processor: string;
  restaurant: string;
  platform: string;
  driver_amount: string;
  commission: string;
};

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const KIND_OPTIONS = ["sale", "refund", "adjustment"] as const;
const PAGE_SIZE_OPTIONS = ["10", "25", "50"] as const;
const SAFE_REF_RE = /^[A-Z0-9-]{1,24}$/;

const KIND_LABELS: Record<string, [string, string]> = {
  sale: ["Sale", "بيع"],
  refund: ["Refund", "استرداد"],
  adjustment: ["Adjustment", "تسوية"],
};

const HOLD_LABELS: Record<string, [string, string]> = {
  not_delivered: ["Not delivered", "لم يتم التسليم"],
  missing_snapshot: ["Terms snapshot missing", "لقطة الشروط مفقودة"],
  no_approved_terms: ["No approved terms", "لا توجد شروط معتمدة"],
  payout_evidence_missing: ["Payout evidence missing", "إثبات التحويل مفقود"],
  clearance_missing: ["Clearance missing", "سجل التحقق مفقود"],
  disputed: ["Disputed", "متنازع عليه"],
  unresolved_refund: ["Unresolved refund", "استرداد غير محسوم"],
  payment_review: ["Payment under review", "الدفع قيد المراجعة"],
  cash_unverified: ["Cash unverified", "النقد غير متحقق"],
  provider_unverified: ["Provider unverified", "الدفع الإلكتروني غير متحقق"],
  ledger_unposted: ["Ledger entry unposted", "قيد الدفتر غير مرحّل"],
};

function errorMessageFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function formatUtcTimestamp(iso: string): string {
  return iso.replace("T", " ").replace(/\.\d+(?:\+00:00|Z)$/, "Z");
}

function withLegacyParam(href: string): string {
  const [path, query = ""] = href.split("?");
  const sp = new URLSearchParams(query);
  sp.set("legacy", "1");
  return `${path}?${sp.toString()}`;
}

function buildLedgerHref(params: {
  reference?: string;
  order_id?: string;
  restaurant_id?: string;
  currency?: string;
  kind?: string;
  page?: string;
  page_size?: string;
}): string {
  const sp = new URLSearchParams();
  if (params.reference) sp.set("reference", params.reference);
  if (params.order_id) sp.set("order_id", params.order_id);
  if (params.restaurant_id) sp.set("restaurant_id", params.restaurant_id);
  if (params.currency) sp.set("currency", params.currency);
  if (params.kind) sp.set("kind", params.kind);
  if (params.page && params.page !== "1") sp.set("page", params.page);
  if (params.page_size && params.page_size !== "25") sp.set("page_size", params.page_size);
  const qs = sp.toString();
  return qs ? `/admin/finance/ledger?${qs}` : "/admin/finance/ledger";
}

function buildQueryObject(params: {
  reference: string;
  order_id: string;
  restaurant_id: string;
  currency: string;
  kind: string;
  page: string;
  page_size: string;
}): Record<string, string> {
  const q: Record<string, string> = {};
  if (params.reference) q.reference = params.reference;
  if (params.order_id) q.order_id = params.order_id;
  if (params.restaurant_id) q.restaurant_id = params.restaurant_id;
  if (params.currency) q.currency = params.currency;
  if (params.kind) q.kind = params.kind;
  if (params.page && params.page !== "1") q.page = params.page;
  if (params.page_size && params.page_size !== "25") q.page_size = params.page_size;
  return q;
}

function kindLabel(value: string, en: boolean): string {
  return KIND_LABELS[value]?.[en ? 0 : 1] ?? value;
}

function holdLabel(value: string, en: boolean): string {
  return HOLD_LABELS[value]?.[en ? 0 : 1] ?? value;
}

export function LedgerView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, en, scopeKey } = useAdminShell();

  const refInputId = useId();
  const orderInputId = useId();
  const restaurantInputId = useId();
  const currencyInputId = useId();
  const kindInputId = useId();
  const pageSizeInputId = useId();

  const activeFilters = useMemo(
    () => ({
      reference: (searchParams.get("reference") ?? "").trim().toUpperCase(),
      order_id: (searchParams.get("order_id") ?? "").trim(),
      restaurant_id: (searchParams.get("restaurant_id") ?? "").trim(),
      currency: (searchParams.get("currency") ?? "").trim().toUpperCase(),
      kind: (searchParams.get("kind") ?? "").trim(),
      page: (searchParams.get("page") ?? "1").trim() || "1",
      page_size: (searchParams.get("page_size") ?? "25").trim() || "25",
    }),
    [searchParams],
  );
  const queryKey = useMemo(() => JSON.stringify(activeFilters), [activeFilters]);

  const [reloadTick, setReloadTick] = useState(0);
  const [phase, setPhase] = useState<"loading" | "ready" | "denied" | "error">("loading");
  const [payload, setPayload] = useState<StaffLedgerResponse | null>(null);
  const [errorCode, setErrorCode] = useState<string | undefined>(undefined);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function load() {
      setPhase("loading");
      setErrorCode(undefined);
      setExportError(null);
      try {
        const query = buildQueryObject(activeFilters);
        const { data, error, response } = await client.GET("/staff/ledger", {
          params: {
            query: query as paths["/staff/ledger"]["get"]["parameters"]["query"],
          },
          headers: { "X-Identity-ID": String(session.id) },
          signal: controller.signal,
        });
        if (!active) return;
        if (!response.ok) {
          throw new RequestError(response.status, errorMessageFromBody(error));
        }
        if (!data) {
          throw new Error("Unexpected response");
        }
        setPayload(data);
        setPhase("ready");
      } catch (err) {
        if (!active || isAbortError(err)) return;
        if (err instanceof RequestError && (err.status === 401 || err.status === 403)) {
          setErrorCode(err.message);
          setPhase("denied");
          return;
        }
        setErrorCode(err instanceof RequestError ? err.message : "unavailable");
        setPhase("error");
      }
    }

    void load();
    return () => {
      active = false;
      controller.abort();
    };
  }, [activeFilters, queryKey, reloadTick, scopeKey, session.id]);

  function handleFilterSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const val = (key: string) => String(formData.get(key) ?? "").trim();
    router.push(
      buildLedgerHref({
        reference: val("reference").toUpperCase(),
        order_id: val("order_id"),
        restaurant_id: val("restaurant_id"),
        currency: val("currency").toUpperCase(),
        kind: val("kind"),
        page: "1",
        page_size: val("page_size") || "25",
      }),
    );
  }

  function handleClear() {
    router.push("/admin/finance/ledger");
  }

  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    setExportError(null);
    try {
      const sp = new URLSearchParams(buildQueryObject(activeFilters));
      const qs = sp.toString();
      const response = await fetch(`/api/v1/staff/ledger/export${qs ? `?${qs}` : ""}`, {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "X-Identity-ID": String(session.id),
        },
      });
      const contentType = response.headers.get("content-type") || "";
      if (!response.ok || !contentType.includes("application/json")) {
        const body = await response.json().catch(() => null);
        throw new RequestError(response.status, errorMessageFromBody(body));
      }
      const blob = await response.blob();
      const safeRef = SAFE_REF_RE.test(activeFilters.reference) ? activeFilters.reference : "";
      const filename = safeRef ? `ledger-${safeRef}.json` : "ledger.json";
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(objectUrl);
    } catch (err) {
      const code = err instanceof RequestError ? err.message : "unavailable";
      setExportError(
        en
          ? `Could not download ledger JSON (${code}). Refresh before retrying.`
          : `تعذّر تنزيل ملف دفتر المالية (${code}). حدّث الصفحة قبل إعادة المحاولة.`,
      );
    } finally {
      setExporting(false);
    }
  }

  const totalsRows: TotalsRow[] = useMemo(() => {
    if (!payload) return [];
    return Object.entries(payload.totals_by_currency).map(([currency, amounts]) => ({
      currency,
      ...amounts,
    }));
  }, [payload]);

  const totalsColumns: DataTableColumn<TotalsRow>[] = [
    {
      key: "currency",
      header: en ? "Currency" : "العملة",
      rowHeader: true,
      dir: "ltr",
      cell: row => <LtrValue mono>{row.currency}</LtrValue>,
    },
    {
      key: "cash",
      header: en ? "Cash held" : "النقد المحتجز",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.cash} />,
    },
    {
      key: "processor",
      header: en ? "Processor funds" : "أموال المعالج",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.processor} />,
    },
    {
      key: "restaurant",
      header: en ? "Restaurant payable" : "مستحق المطعم",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.restaurant} />,
    },
    {
      key: "platform",
      header: en ? "Platform revenue" : "إيراد المنصة",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.platform} />,
    },
    {
      key: "driver_amount",
      header: en ? "Driver earnings" : "أرباح السائق",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.driver_amount} />,
    },
    {
      key: "commission",
      header: en ? "Commission" : "العمولة",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.commission} />,
    },
  ];

  const entryColumns: DataTableColumn<StaffLedgerEntry>[] = [
    {
      key: "posted_at",
      header: en ? "Posted (UTC)" : "وقت الترحيل (UTC)",
      dir: "ltr",
      cell: row => <LtrValue mono>{formatUtcTimestamp(row.posted_at)}</LtrValue>,
    },
    {
      key: "order",
      header: en ? "Order" : "الطلب",
      rowHeader: true,
      cell: row => (
        <div className={shellStyles.stack}>
          <LtrValue mono>{row.order_reference}</LtrValue>
          <div className={shellStyles.compactActions}>
            <Link
              className={shellStyles.tableLink}
              href={`/admin/finance/history?order=${encodeURIComponent(row.order_id)}#order`}
            >
              {en ? "Order timeline" : "سجل الطلب"}
            </Link>
            <Link
              className={shellStyles.tableLink}
              href={`/admin/finance/history?order=${encodeURIComponent(row.order_id)}#payments`}
            >
              {en ? "Payment timeline" : "سجل الدفع"}
            </Link>
          </div>
        </div>
      ),
    },
    {
      key: "kind",
      header: en ? "Kind" : "النوع",
      cell: row => (
        <div className={shellStyles.stack}>
          <span>{kindLabel(row.kind, en)}</span>
          <LtrValue mono>{row.currency}</LtrValue>
        </div>
      ),
    },
    {
      key: "cash",
      header: en ? "Cash" : "النقد",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.cash} />,
    },
    {
      key: "processor",
      header: en ? "Processor" : "المعالج",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.processor} />,
    },
    {
      key: "restaurant",
      header: en ? "Restaurant" : "المطعم",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.restaurant} />,
    },
    {
      key: "platform",
      header: en ? "Platform" : "المنصة",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.platform} />,
    },
    {
      key: "driver_amount",
      header: en ? "Driver" : "السائق",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.driver_amount} />,
    },
    {
      key: "commission",
      header: en ? "Commission" : "العمولة",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.commission} />,
    },
    {
      key: "status",
      header: en ? "Payout status" : "حالة الصرف",
      cell: row => (
        <div className={shellStyles.stack}>
          <StatusBadge tone={row.payout_eligible ? "success" : "error"}>
            {row.payout_eligible ? (en ? "Eligible" : "مؤهل") : en ? "Held" : "معلّق"}
          </StatusBadge>
          {row.hold_reason && <span>{holdLabel(row.hold_reason, en)}</span>}
        </div>
      ),
    },
    {
      key: "evidence",
      header: en ? "Event & evidence" : "المرجع والدليل",
      dir: "ltr",
      cell: row => (
        <div className={shellStyles.stack}>
          <LtrValue mono>{row.reference}</LtrValue>
          {row.evidence && <LtrValue mono>{row.evidence}</LtrValue>}
        </div>
      ),
    },
  ];

  const heldColumns: DataTableColumn<StaffLedgerHeldOrder>[] = [
    {
      key: "order",
      header: en ? "Order" : "الطلب",
      rowHeader: true,
      cell: row => (
        <div className={shellStyles.stack}>
          <LtrValue mono>{row.order_reference}</LtrValue>
          <div className={shellStyles.compactActions}>
            <Link
              className={shellStyles.tableLink}
              href={`/admin/finance/history?order=${encodeURIComponent(row.order_id)}#order`}
            >
              {en ? "Order timeline" : "سجل الطلب"}
            </Link>
            <Link
              className={shellStyles.tableLink}
              href={`/admin/finance/history?order=${encodeURIComponent(row.order_id)}#payments`}
            >
              {en ? "Payment timeline" : "سجل الدفع"}
            </Link>
          </div>
        </div>
      ),
    },
    {
      key: "method",
      header: en ? "Method" : "الطريقة",
      dir: "ltr",
      cell: row => <LtrValue mono>{row.payment_method}</LtrValue>,
    },
    {
      key: "total",
      header: en ? "Total" : "الإجمالي",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.total} currency={row.currency} />,
    },
    {
      key: "cash_collected",
      header: en ? "Cash collected" : "النقد المحصّل",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.cash_collected} fallback="—" />,
    },
    {
      key: "processor_funds",
      header: en ? "Processor funds" : "أموال المعالج",
      align: "end",
      dir: "ltr",
      cell: row => <Money value={row.processor_funds} />,
    },
    {
      key: "status",
      header: en ? "Status" : "الحالة",
      cell: row => (
        <div className={shellStyles.stack}>
          <StatusBadge tone="error">{en ? "Held" : "معلّق"}</StatusBadge>
          {row.hold_reason && <span>{holdLabel(row.hold_reason, en)}</span>}
        </div>
      ),
    },
  ];

  const legacyConsoleHref = withLegacyParam(
    payload?.legacy_console_url ?? "/api/v1/staff/console/ledger",
  );
  const legacyJsonHref = payload?.legacy_json_url ?? "/api/v1/staff/console/ledger?format=json";

  return (
    <div className={shellStyles.stack}>
      <header className={dashboardStyles.pageHeader}>
        <div className={dashboardStyles.pageHeaderCopy}>
          <h1 className={dashboardStyles.pageTitle}>
            {en ? "Finance ledger" : "دفتر المالية"}
          </h1>
          <p className={dashboardStyles.pageSubtitle}>
            {en
              ? "Trace immutable ledger entries, exact totals by currency, and held unposted deliveries."
              : "تتبّع القيود المالية الثابتة والإجماليات الدقيقة حسب العملة والتوصيلات المعلّقة غير المرحّلة."}
          </p>
        </div>
        <div className={dashboardStyles.pageActions}>
          <Button
            variant="secondary"
            size="md"
            width="content"
            type="button"
            loading={exporting}
            disabled={phase !== "ready"}
            onClick={() => void handleExport()}
          >
            {en ? "Download JSON" : "تنزيل JSON"}
          </Button>
          <a className={shellStyles.utilityLink} href={legacyJsonHref} dir="ltr">
            {en ? "Legacy JSON" : "ملف JSON السابق"}
          </a>
          <a className={shellStyles.utilityLink} href={legacyConsoleHref}>
            {en ? "Legacy console" : "الواجهة السابقة"}
          </a>
        </div>
      </header>

      {exportError && (
        <NoticeBanner tone="error" title={en ? "Download failed" : "تعذّر التنزيل"}>
          {exportError}
        </NoticeBanner>
      )}

      <FilterBar
        key={queryKey}
        ariaLabel={en ? "Filter ledger entries" : "تصفية قيود الدفتر"}
        applyLabel={en ? "Apply" : "تصفية"}
        clearLabel={en ? "Clear" : "مسح"}
        busy={phase === "loading"}
        onSubmit={handleFilterSubmit}
        onReset={handleClear}
      >
        <FilterField id={refInputId} label={en ? "Order reference" : "مرجع الطلب"}>
          <input
            id={refInputId}
            name="reference"
            type="text"
            dir="ltr"
            maxLength={24}
            defaultValue={activeFilters.reference}
            placeholder="BB-1234ABCD"
          />
        </FilterField>
        <FilterField id={orderInputId} label={en ? "Order ID" : "معرّف الطلب"}>
          <input
            id={orderInputId}
            name="order_id"
            type="text"
            dir="ltr"
            defaultValue={activeFilters.order_id}
          />
        </FilterField>
        <FilterField id={restaurantInputId} label={en ? "Restaurant ID" : "معرّف المطعم"}>
          <input
            id={restaurantInputId}
            name="restaurant_id"
            type="text"
            dir="ltr"
            defaultValue={activeFilters.restaurant_id}
          />
        </FilterField>
        <FilterField id={currencyInputId} label={en ? "Currency" : "العملة"}>
          <input
            id={currencyInputId}
            name="currency"
            type="text"
            dir="ltr"
            maxLength={3}
            defaultValue={activeFilters.currency}
            placeholder="ILS"
          />
        </FilterField>
        <FilterField id={kindInputId} label={en ? "Kind" : "النوع"}>
          <select id={kindInputId} name="kind" defaultValue={activeFilters.kind}>
            <option value="">{en ? "All" : "الكل"}</option>
            {KIND_OPTIONS.map(value => (
              <option key={value} value={value}>
                {kindLabel(value, en)}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField id={pageSizeInputId} label={en ? "Rows per page" : "عدد الصفوف"}>
          <select
            id={pageSizeInputId}
            name="page_size"
            defaultValue={activeFilters.page_size}
          >
            {PAGE_SIZE_OPTIONS.map(value => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </FilterField>
      </FilterBar>

      {phase === "loading" && (
        <LoadingState label={en ? "Loading ledger entries…" : "جارٍ تحميل قيود الدفتر…"} rows={4} />
      )}

      {phase === "denied" && (
        <AccessDeniedState
          title={en ? "Finance access required" : "صلاحية المالية مطلوبة"}
          code={errorCode}
          description={
            en
              ? "Your current staff grant cannot view the platform ledger or export ledger records."
              : "لا تتيح صلاحياتك الحالية عرض دفتر المالية أو تصدير سجلاته."
          }
        />
      )}

      {phase === "error" && (
        <ErrorRetryState
          title={en ? "Unable to load ledger" : "تعذّر تحميل دفتر المالية"}
          errorCode={errorCode}
          description={
            en
              ? "Check the filter parameters and retry."
              : "تحقّق من معايير التصفية ثم أعد المحاولة."
          }
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={() => setReloadTick(t => t + 1)}
        />
      )}

      {phase === "ready" && payload && (
        <>
          {totalsRows.length > 0 && (
            <section className={dashboardStyles.surfaceCard}>
              <div className={dashboardStyles.cardHeader}>
                <h2 className={dashboardStyles.cardTitle}>
                  {en ? "Totals by currency" : "الإجماليات حسب العملة"}
                </h2>
              </div>
              <DataTable
                caption={en ? "Totals by currency" : "الإجماليات حسب العملة"}
                hideCaptionVisually
                wide
                scrollHint={
                  en ? "Scroll horizontally to view all columns." : "مرّر أفقيًا لعرض جميع الأعمدة."
                }
                columns={totalsColumns}
                rows={totalsRows}
                getRowKey={row => row.currency}
              />
            </section>
          )}

          <section className={dashboardStyles.surfaceCard}>
            <div className={dashboardStyles.cardHeader}>
              <h2 className={dashboardStyles.cardTitle}>
                {en ? "Ledger entries" : "قيود الدفتر"}
              </h2>
              <p className={dashboardStyles.cardDescription}>
                {en
                  ? `${payload.total_count} matching entries`
                  : `${payload.total_count} قيد مطابق`}
              </p>
            </div>
            <DataTable
              caption={en ? "Ledger entries" : "قيود الدفتر"}
              hideCaptionVisually
              wide
              scrollHint={
                en ? "Scroll horizontally to view all columns." : "مرّر أفقيًا لعرض جميع الأعمدة."
              }
              columns={entryColumns}
              rows={payload.entries}
              getRowKey={row => row.id}
              emptyState={
                <EmptyState
                  title={en ? "No ledger entries found." : "لا توجد قيود في الدفتر."}
                  description={
                    en
                      ? "Adjust or clear your filters to trace other transactions."
                      : "عدّل معايير التصفية أو امسحها لتتبّع معاملات أخرى."
                  }
                />
              }
            />
            <nav
              aria-label={en ? "Ledger pagination" : "تنقل صفحات الدفتر"}
              className={shellStyles.paginationBar}
            >
              <span className={shellStyles.paginationInfo}>
                {en
                  ? `Page ${payload.page} of ${Math.max(payload.total_pages, 1)}`
                  : `صفحة ${payload.page} من ${Math.max(payload.total_pages, 1)}`}
              </span>
              <div className={shellStyles.compactActions}>
                {payload.has_previous && (
                  <Link
                    className={shellStyles.utilityLink}
                    href={buildLedgerHref({
                      ...activeFilters,
                      page: String(payload.page - 1),
                    })}
                  >
                    {en ? "Previous" : "السابق"}
                  </Link>
                )}
                {payload.has_next && (
                  <Link
                    className={shellStyles.utilityLink}
                    href={buildLedgerHref({
                      ...activeFilters,
                      page: String(payload.page + 1),
                    })}
                  >
                    {en ? "Next" : "التالي"}
                  </Link>
                )}
              </div>
            </nav>
          </section>

          {payload.held_orders.length > 0 && (
            <section className={dashboardStyles.surfaceCard}>
              <div className={dashboardStyles.cardHeader}>
                <h2 className={dashboardStyles.cardTitle}>
                  {en ? "Held unposted deliveries" : "توصيلات معلّقة غير مرحّلة"}
                </h2>
                {payload.held_orders_truncated && (
                  <p className={dashboardStyles.cardDescription}>
                    {en
                      ? "Showing the first 50 held deliveries. Narrow filters to trace more."
                      : "عرض أول 50 توصيلة معلّقة. ضيّق التصفية لتتبّع المزيد."}
                  </p>
                )}
              </div>
              <DataTable
                caption={en ? "Held unposted deliveries" : "توصيلات معلّقة غير مرحّلة"}
                hideCaptionVisually
                wide
                scrollHint={
                  en ? "Scroll horizontally to view all columns." : "مرّر أفقيًا لعرض جميع الأعمدة."
                }
                columns={heldColumns}
                rows={payload.held_orders}
                getRowKey={row => row.order_id}
              />
            </section>
          )}
        </>
      )}
    </div>
  );
}
