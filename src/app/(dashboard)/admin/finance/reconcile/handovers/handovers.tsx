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
import { LtrValue, Money, StatusBadge, type StatusTone } from "@/components/dashboard/detail";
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
import styles from "./handovers.module.css";

type HandoverOrder = components["schemas"]["StaffHandoverOrder"];
type HandoverListResponse = components["schemas"]["StaffHandoverListResponse"];
type HandoverCurrencyTotals = components["schemas"]["StaffHandoverCurrencyTotals"];
type CashDisputeRecord = components["schemas"]["StaffCashDisputeRecord"];
type CashDisputeResolution = components["schemas"]["StaffCashDisputeResolution"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const ALLOWED_PARAMS = new Set([
  "start",
  "end",
  "currency",
  "driver_id",
  "reference",
  "page",
  "page_size",
]);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const CURRENCY_RE = /^[A-Z]{3}$/;
const AMOUNT_RE = /^\d{1,10}(?:\.\d{1,2})?$/;
const NAIVE_DT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/;

const STATUS_META: Record<string, { tone: StatusTone; en: string; ar: string }> = {
  pending: { tone: "warning", en: "Pending handover", ar: "بانتظار التسليم" },
  short: { tone: "error", en: "Short handover", ar: "تسليم ناقص" },
  disputed: { tone: "error", en: "Disputed", ar: "متنازع عليه" },
  verified: { tone: "success", en: "Verified", ar: "تم التحقق" },
  not_applicable: { tone: "neutral", en: "N/A", ar: "غير منطبق" },
};

const HOLD_LABELS: Record<string, [string, string]> = {
  cash_unverified: ["Cash unverified", "النقد غير متحقق"],
  disputed: ["Disputed hold", "معلّق بسبب نزاع"],
  pending_terms: ["Pending terms", "بانتظار الشروط"],
};

const ERROR_COPY: Record<string, [string, string]> = {
  invalid: ["Check the submitted details.", "تحقق من التفاصيل المرسلة."],
  order_not_found: ["Order not found.", "الطلب غير موجود."],
  not_cod_order: [
    "Only cash-on-delivery orders support handovers.",
    "طلبات الدفع عند الاستلام فقط تدعم التسليم.",
  ],
  not_delivered: [
    "Order must be delivered with proof first.",
    "يجب تسليم الطلب مع إثبات التسليم أولاً.",
  ],
  currency_mismatch: ["Currency does not match the order.", "العملة لا تطابق الطلب."],
  exceeds_cash_collected: [
    "Amount exceeds the remaining cash owed.",
    "المبلغ يتجاوز النقد المتبقي المستحق.",
  ],
  handover_conflict: [
    "Handover reference already used with different details.",
    "مرجع التسليم مستخدم بتفاصيل مختلفة.",
  ],
  dispute_conflict: [
    "Dispute reference already used with different details.",
    "مرجع النزاع مستخدم بتفاصيل مختلفة.",
  ],
  dispute_not_found: ["Dispute not found.", "النزاع غير موجود."],
  stale_revision: [
    "Dispute was updated; refresh and retry.",
    "تم تحديث النزاع؛ حدّث وأعد المحاولة.",
  ],
  shortage_open: [
    "Cannot clear dispute while a cash shortage remains.",
    "لا يمكن إغلاق النزاع كمسوّى مع بقاء عجز نقدي.",
  ],
};

type RecordDraft = {
  handover_reference: string;
  amount: string;
  received_at: string;
  evidence: string;
  notes: string;
};

type OpenDisputeDraft = {
  dispute_reference: string;
  amount: string;
  reason: string;
  evidence: string;
};

type ResolveDraft = {
  resolution: CashDisputeResolution;
  reason: string;
  evidence: string;
};

type BannerState =
  | { kind: "success"; en: string; ar: string; replayed?: boolean }
  | { kind: "conflict"; code: string }
  | { kind: "uncertain" }
  | { kind: "denied" }
  | { kind: "error"; code: string };

type PendingConfirm =
  | { kind: "record"; order: HandoverOrder; draft: RecordDraft }
  | { kind: "open_dispute"; order: HandoverOrder; draft: OpenDisputeDraft }
  | { kind: "resolve_dispute"; order: HandoverOrder; dispute: CashDisputeRecord; draft: ResolveDraft };

type TotalsRow = { currency: string } & HandoverCurrencyTotals;

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function localizedError(code: string, en: boolean): string {
  const pair = ERROR_COPY[code];
  if (pair) return en ? pair[0] : pair[1];
  return en ? "Request failed. Check the details and try again." : "فشل الطلب. تحقق من التفاصيل وحاول مجددًا.";
}

function toUtcIso(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (NAIVE_DT_RE.test(trimmed)) {
    const withSeconds = trimmed.length === 16 ? `${trimmed}:00` : trimmed;
    const parsed = new Date(`${withSeconds}Z`);
    return Number.isNaN(parsed.getTime()) ? null : `${withSeconds}Z`;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function buildHandoversHref(params: Record<string, string>): string {
  const sp = new URLSearchParams();
  for (const key of ["start", "end", "currency", "driver_id", "reference", "page", "page_size"]) {
    const value = params[key]?.trim() ?? "";
    if (!value) continue;
    if (key === "page" && value === "1") continue;
    if (key === "page_size" && value === "25") continue;
    sp.set(key, value);
  }
  const qs = sp.toString();
  return qs
    ? `/admin/finance/reconcile/handovers?${qs}`
    : "/admin/finance/reconcile/handovers";
}

function buildLegacyHref(params: Record<string, string>): string {
  const sp = new URLSearchParams({ legacy: "1" });
  for (const key of ["start", "end", "currency", "driver_id", "reference", "page"]) {
    const value = params[key]?.trim() ?? "";
    if (value) sp.set(key, value);
  }
  return `/api/v1/staff/console/handovers?${sp.toString()}`;
}

function buildJsonHref(rawSearch: string): string {
  return rawSearch ? `/api/v1/staff/handovers?${rawSearch}` : "/api/v1/staff/handovers";
}

function formatUtcTimestamp(iso: string): string {
  return iso.replace("T", " ").replace(/\+00:00$|\.\d+Z$/, "Z");
}

function isPositiveAmount(raw: string): boolean {
  const trimmed = raw.trim();
  if (!AMOUNT_RE.test(trimmed)) return false;
  return Number(trimmed) > 0;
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

function redirectToSignIn() {
  clearDevice();
  const returnTo = dashboardPathFromLocation(
    window.location.pathname,
    window.location.search,
    "/admin",
  );
  window.location.replace(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
}

export function HandoversView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, activeGrant, scopeKey, reads, en } = useAdminShell();
  const allowed = Boolean(activeGrant.cashier);

  const rawSearch = searchParams.toString();
  const urlFilters = useMemo(() => {
    return {
      start: searchParams.get("start") ?? "",
      end: searchParams.get("end") ?? "",
      currency: searchParams.get("currency") ?? "",
      driver_id: searchParams.get("driver_id") ?? "",
      reference: searchParams.get("reference") ?? "",
      page: searchParams.get("page") ?? "1",
      page_size: searchParams.get("page_size") ?? "25",
    };
  }, [searchParams]);

  const hasInvalidQuery = useMemo(() => {
    for (const key of searchParams.keys()) {
      if (!ALLOWED_PARAMS.has(key) || searchParams.getAll(key).length > 1) return true;
    }
    if (urlFilters.start && !DATE_RE.test(urlFilters.start)) return true;
    if (urlFilters.end && !DATE_RE.test(urlFilters.end)) return true;
    if (urlFilters.currency && !CURRENCY_RE.test(urlFilters.currency)) return true;
    if (urlFilters.driver_id && (!/^\d+$/.test(urlFilters.driver_id) || Number(urlFilters.driver_id) < 1)) {
      return true;
    }
    if (urlFilters.reference.length > 24) return true;
    if (urlFilters.page && !/^\d+$/.test(urlFilters.page)) return true;
    if (urlFilters.page_size && !/^\d+$/.test(urlFilters.page_size)) return true;
    return false;
  }, [searchParams, urlFilters]);

  const [filterDraft, setFilterDraft] = useState(urlFilters);
  const [prevSearch, setPrevSearch] = useState(rawSearch);
  if (prevSearch !== rawSearch) {
    setPrevSearch(rawSearch);
    setFilterDraft(urlFilters);
  }

  const [phase, setPhase] = useState<"loading" | "ready" | "invalid" | "denied" | "error">(
    "loading",
  );
  const [data, setData] = useState<HandoverListResponse | null>(null);
  const [errorCode, setErrorCode] = useState("failed");
  const [refreshTick, setRefreshTick] = useState(0);

  const [recordDrafts, setRecordDrafts] = useState<Record<string, RecordDraft>>({});
  const [disputeDrafts, setDisputeDrafts] = useState<Record<string, OpenDisputeDraft>>({});
  const [resolveDrafts, setResolveDrafts] = useState<Record<string, ResolveDraft>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingConfirm | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const requestVersionRef = useRef(0);

  const refresh = useCallback(() => {
    reads.clear();
    setRefreshTick(tick => tick + 1);
  }, [reads]);

  useEffect(() => {
    if (!allowed) return;
    const controller = new AbortController();
    const version = ++requestVersionRef.current;
    const queryKey = `GET:/staff/handovers?${rawSearch}`;

    async function run() {
      setPhase("loading");
      try {
        let nextData: HandoverListResponse;
        if (hasInvalidQuery) {
          const response = await fetch(`/api/v1/staff/handovers?${rawSearch}`, {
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
          nextData = payload as HandoverListResponse;
        } else {
          const query: paths["/staff/handovers"]["get"]["parameters"]["query"] = {};
          if (urlFilters.start) query.start = urlFilters.start;
          if (urlFilters.end) query.end = urlFilters.end;
          if (urlFilters.currency) query.currency = urlFilters.currency;
          if (urlFilters.driver_id) query.driver_id = Number(urlFilters.driver_id);
          if (urlFilters.reference) query.reference = urlFilters.reference;
          if (urlFilters.page && urlFilters.page !== "1") query.page = Number(urlFilters.page);
          if (urlFilters.page_size && urlFilters.page_size !== "25") {
            query.page_size = Number(urlFilters.page_size);
          }
          nextData = await reads.read(
            scopeKey,
            queryKey,
            async signal => {
              const { data: body, error, response } = await client.GET("/staff/handovers", {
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
        if (err instanceof RequestError) {
          if (err.status === 401) {
            redirectToSignIn();
            return;
          }
          if (err.status === 403) {
            setPhase("denied");
            return;
          }
          if (err.status === 400) {
            setErrorCode(err.message);
            setPhase("invalid");
            return;
          }
          setErrorCode(err.message);
          setPhase("error");
          return;
        }
        setErrorCode("network_error");
        setPhase("error");
      }
    }

    void run();
    return () => controller.abort();
  }, [allowed, rawSearch, hasInvalidQuery, urlFilters, session.id, scopeKey, reads, refreshTick]);

  const getRecordDraft = useCallback(
    (order: HandoverOrder): RecordDraft =>
      recordDrafts[order.order_id] ?? {
        handover_reference: "",
        amount: order.cash_owed,
        received_at: "",
        evidence: "",
        notes: "",
      },
    [recordDrafts],
  );

  const getDisputeDraft = useCallback(
    (order: HandoverOrder): OpenDisputeDraft =>
      disputeDrafts[order.order_id] ?? {
        dispute_reference: "",
        amount: order.shortage !== "0.00" ? order.shortage : order.cash_owed,
        reason: "",
        evidence: "",
      },
    [disputeDrafts],
  );

  const getResolveDraft = useCallback(
    (dispute: CashDisputeRecord): ResolveDraft =>
      resolveDrafts[dispute.id] ?? {
        resolution: "upheld_owed",
        reason: "",
        evidence: "",
      },
    [resolveDrafts],
  );

  const setFieldError = useCallback((key: string, message: string | null) => {
    setFieldErrors(prev => {
      const next = { ...prev };
      if (message) next[key] = message;
      else delete next[key];
      return next;
    });
  }, []);

  const executeConfirmed = useCallback(async () => {
    if (!pending) return;
    const actionKey =
      pending.kind === "record"
        ? `record:${pending.order.order_id}`
        : pending.kind === "open_dispute"
          ? `dispute:${pending.order.order_id}`
          : `resolve:${pending.dispute.id}`;

    setBusyKey(actionKey);
    setBanner(null);
    setPending(null);

    try {
      const csrfToken = await fetchCsrfToken();
      const header = {
        "X-CSRFToken": csrfToken,
        "X-Identity-ID": session.id,
      };

      if (pending.kind === "record") {
        const receivedIso = toUtcIso(pending.draft.received_at);
        if (!receivedIso) {
          setBanner({ kind: "error", code: "invalid" });
          return;
        }
        const notes = pending.draft.notes.trim();
        const { data: result, error, response } = await client.POST("/staff/handovers/records", {
          params: { header },
          body: {
            grant_id: activeGrant.id,
            order_reference: pending.order.order_reference,
            handover_reference: pending.draft.handover_reference.trim(),
            amount: pending.draft.amount.trim(),
            received_at: receivedIso,
            evidence: pending.draft.evidence.trim(),
            currency: pending.order.currency,
            ...(notes ? { notes } : {}),
          },
        });
        if (response.status === 401) return redirectToSignIn();
        if (response.status === 403) return setBanner({ kind: "denied" });
        if (response.status === 409) {
          return setBanner({ kind: "conflict", code: errorCodeFromBody(error) });
        }
        if (response.status >= 500) return setBanner({ kind: "uncertain" });
        if (!response.ok || !result) {
          return setBanner({ kind: "error", code: errorCodeFromBody(error) });
        }
        setRecordDrafts(prev => {
          const next = { ...prev };
          delete next[pending.order.order_id];
          return next;
        });
        setBanner({
          kind: "success",
          replayed: result.replayed,
          en: result.replayed
            ? "Handover already recorded with identical details. No duplicate was created."
            : "Cash handover recorded.",
          ar: result.replayed
            ? "تم تسجيل التسليم مسبقاً بنفس التفاصيل. لم يُنشأ سجل مكرر."
            : "تم تسجيل تسليم النقد.",
        });
        refresh();
        return;
      }

      if (pending.kind === "open_dispute") {
        const { data: result, error, response } = await client.POST("/staff/handovers/disputes", {
          params: { header },
          body: {
            grant_id: activeGrant.id,
            order_reference: pending.order.order_reference,
            dispute_reference: pending.draft.dispute_reference.trim(),
            amount: pending.draft.amount.trim(),
            reason: pending.draft.reason.trim(),
            evidence: pending.draft.evidence.trim(),
            currency: pending.order.currency,
          },
        });
        if (response.status === 401) return redirectToSignIn();
        if (response.status === 403) return setBanner({ kind: "denied" });
        if (response.status === 409) {
          return setBanner({ kind: "conflict", code: errorCodeFromBody(error) });
        }
        if (response.status >= 500) return setBanner({ kind: "uncertain" });
        if (!response.ok || !result) {
          return setBanner({ kind: "error", code: errorCodeFromBody(error) });
        }
        setDisputeDrafts(prev => {
          const next = { ...prev };
          delete next[pending.order.order_id];
          return next;
        });
        setBanner({
          kind: "success",
          replayed: result.replayed,
          en: result.replayed
            ? "Dispute already opened with identical details. No duplicate was created."
            : "Cash dispute opened.",
          ar: result.replayed
            ? "النزاع مفتوح مسبقاً بنفس التفاصيل. لم يُنشأ سجل مكرر."
            : "تم فتح النزاع النقدي.",
        });
        refresh();
        return;
      }

      const { data: result, error, response } = await client.POST(
        "/staff/handovers/disputes/resolve",
        {
          params: { header },
          body: {
            grant_id: activeGrant.id,
            dispute_id: pending.dispute.id,
            revision: pending.dispute.revision,
            resolution: pending.draft.resolution,
            reason: pending.draft.reason.trim(),
            evidence: pending.draft.evidence.trim(),
          },
        },
      );
      if (response.status === 401) return redirectToSignIn();
      if (response.status === 403) return setBanner({ kind: "denied" });
      if (response.status === 409) {
        return setBanner({ kind: "conflict", code: errorCodeFromBody(error) });
      }
      if (response.status >= 500) return setBanner({ kind: "uncertain" });
      if (!response.ok || !result) {
        return setBanner({ kind: "error", code: errorCodeFromBody(error) });
      }
      setResolveDrafts(prev => {
        const next = { ...prev };
        delete next[pending.dispute.id];
        return next;
      });
      setBanner({
        kind: "success",
        replayed: result.replayed,
        en: result.replayed
          ? "Dispute already resolved with identical details. No duplicate was created."
          : "Cash dispute resolved.",
        ar: result.replayed
          ? "تم حل النزاع مسبقاً بنفس التفاصيل. لم يُنشأ سجل مكرر."
          : "تم حل النزاع النقدي.",
      });
      refresh();
    } catch {
      setBanner({ kind: "uncertain" });
    } finally {
      setBusyKey(null);
    }
  }, [pending, session.id, activeGrant.id, refresh]);

  const totalsRows: TotalsRow[] = useMemo(() => {
    if (!data) return [];
    return Object.entries(data.totals_by_currency).map(([currency, amounts]) => ({
      currency,
      ...amounts,
    }));
  }, [data]);

  const totalsColumns: DataTableColumn<TotalsRow>[] = useMemo(
    () => [
      {
        key: "currency",
        header: en ? "Currency" : "العملة",
        rowHeader: true,
        dir: "ltr",
        cell: row => <strong>{row.currency}</strong>,
      },
      {
        key: "collected",
        header: en ? "Cash collected" : "النقد المحصّل",
        dir: "ltr",
        cell: row => <Money value={row.cash_collected} currency={row.currency} />,
      },
      {
        key: "remitted",
        header: en ? "Cash remitted" : "النقد المسلّم",
        dir: "ltr",
        cell: row => <Money value={row.cash_remitted} currency={row.currency} />,
      },
      {
        key: "owed",
        header: en ? "Cash owed" : "النقد المستحق",
        dir: "ltr",
        cell: row => <Money value={row.cash_owed} currency={row.currency} />,
      },
      {
        key: "shortage",
        header: en ? "Shortage" : "العجز",
        dir: "ltr",
        cell: row => <Money value={row.shortage} currency={row.currency} />,
      },
      {
        key: "disputed",
        header: en ? "Disputed" : "المتنازع عليه",
        dir: "ltr",
        cell: row => <Money value={row.disputed_amount} currency={row.currency} />,
      },
      {
        key: "earnings",
        header: en ? "Driver earnings" : "أرباح السائق",
        dir: "ltr",
        cell: row => <Money value={row.driver_earnings} currency={row.currency} />,
      },
    ],
    [en],
  );

  if (!allowed || phase === "denied") {
    return (
      <AccessDeniedState
        title={en ? "Cashier permission required" : "مطلوب صلاحية أمين الصندوق"}
        code="forbidden"
        description={
          en
            ? "This workspace requires an MFA-verified platform grant with cashier access."
            : "تتطلب هذه الصفحة صلاحية أمين الصندوق ضمن جلسة منصة موثّقة بالتحقق الثنائي."
        }
        action={
          <Link href="/admin" className={styles.utilityLink}>
            {en ? "Back to overview" : "العودة إلى النظرة العامة"}
          </Link>
        }
      />
    );
  }

  return (
    <div style={{ display: "grid", gap: "var(--spacing-bb-20)" }}>
      <header className={styles.headerRow}>
        <div className={styles.headingBlock}>
          <h1 className={styles.title}>{en ? "Cash handovers" : "تسليمات النقد"}</h1>
          <p className={styles.subtitle}>
            {en
              ? "Compare cash collected with remittances received per currency and resolve discrepancies."
              : "قارن النقد المحصّل بالمبالغ المسلّمة حسب العملة وتابع حل الفروقات والنزاعات."}
          </p>
        </div>
        <div className={styles.headerActions}>
          <Button
            variant="outline"
            size="md"
            width="content"
            type="button"
            disabled={phase === "loading" || busyKey !== null}
            onClick={refresh}
          >
            {en ? "Refresh" : "تحديث"}
          </Button>
          <a href={buildJsonHref(rawSearch)} className={styles.utilityLink} dir="ltr">
            JSON
          </a>
          <a href={buildLegacyHref(urlFilters)} className={styles.utilityLink}>
            {en ? "Legacy console" : "الواجهة القديمة"}
          </a>
        </div>
      </header>

      {banner?.kind === "success" && (
        <NoticeBanner tone={banner.replayed ? "info" : "success"}>
          {en ? banner.en : banner.ar}
        </NoticeBanner>
      )}
      {banner?.kind === "conflict" && (
        <ConflictBanner
          title={en ? "Update conflict" : "تعارض في التحديث"}
          description={localizedError(banner.code, en)}
          actionLabel={en ? "Refresh" : "تحديث"}
          onAction={() => {
            setBanner(null);
            refresh();
          }}
        />
      )}
      {banner?.kind === "uncertain" && (
        <NoticeBanner
          tone="warning"
          role="alert"
          title={en ? "Result unconfirmed" : "النتيجة غير مؤكدة"}
          action={
            <Button
              variant="outline"
              size="md"
              width="content"
              type="button"
              onClick={() => {
                setBanner(null);
                refresh();
              }}
            >
              {en ? "Recheck balances" : "إعادة التحقق من الأرصدة"}
            </Button>
          }
        >
          {en
            ? "The write did not return a clear confirmation. Refresh and recheck history and balances before retrying."
            : "لم يصل تأكيد واضح للعملية. حدّث الصفحة وأعد التحقق من السجل والأرصدة قبل المحاولة مجددًا."}
        </NoticeBanner>
      )}
      {banner?.kind === "denied" && (
        <NoticeBanner tone="error" role="alert">
          {en ? "Action denied. Cashier permission is required." : "تم رفض الإجراء. مطلوب صلاحية أمين الصندوق."}
        </NoticeBanner>
      )}
      {banner?.kind === "error" && (
        <NoticeBanner tone="error" role="alert">
          {localizedError(banner.code, en)}
        </NoticeBanner>
      )}

      <FilterBar
        ariaLabel={en ? "Filter cash handovers" : "تصفية تسليمات النقد"}
        applyLabel={en ? "Filter" : "تصفية"}
        clearLabel={en ? "Clear" : "مسح"}
        busy={phase === "loading"}
        onSubmit={() => {
          router.push(
            buildHandoversHref({
              ...filterDraft,
              currency: filterDraft.currency.trim().toUpperCase(),
              reference: filterDraft.reference.trim().toUpperCase(),
              page: "1",
            }),
          );
        }}
        onReset={() => {
          router.push("/admin/finance/reconcile/handovers");
        }}
      >
        <FilterField id="hov-start" label={en ? "Start date (UTC)" : "تاريخ البداية (UTC)"}>
          <input
            id="hov-start"
            type="date"
            dir="ltr"
            className={styles.control}
            value={filterDraft.start}
            onChange={e => setFilterDraft(prev => ({ ...prev, start: e.target.value }))}
          />
        </FilterField>
        <FilterField id="hov-end" label={en ? "End date (UTC, exclusive)" : "تاريخ النهاية (UTC، غير شامل)"}>
          <input
            id="hov-end"
            type="date"
            dir="ltr"
            className={styles.control}
            value={filterDraft.end}
            onChange={e => setFilterDraft(prev => ({ ...prev, end: e.target.value }))}
          />
        </FilterField>
        <FilterField id="hov-currency" label={en ? "Currency" : "العملة"}>
          <input
            id="hov-currency"
            dir="ltr"
            maxLength={3}
            placeholder="ILS"
            className={styles.control}
            value={filterDraft.currency}
            onChange={e => setFilterDraft(prev => ({ ...prev, currency: e.target.value }))}
          />
        </FilterField>
        <FilterField id="hov-driver" label={en ? "Driver ID" : "معرّف السائق"}>
          <input
            id="hov-driver"
            dir="ltr"
            inputMode="numeric"
            className={styles.control}
            value={filterDraft.driver_id}
            onChange={e => setFilterDraft(prev => ({ ...prev, driver_id: e.target.value }))}
          />
        </FilterField>
        <FilterField id="hov-reference" label={en ? "Order reference" : "مرجع الطلب"}>
          <input
            id="hov-reference"
            dir="ltr"
            maxLength={24}
            className={styles.control}
            value={filterDraft.reference}
            onChange={e => setFilterDraft(prev => ({ ...prev, reference: e.target.value }))}
          />
        </FilterField>
      </FilterBar>

      {phase === "loading" && (
        <LoadingState label={en ? "Loading cash handovers…" : "جارٍ تحميل تسليمات النقد…"} rows={4} />
      )}

      {phase === "invalid" && (
        <ErrorRetryState
          title={en ? "Invalid filters" : "فلاتر غير صالحة"}
          errorCode={errorCode}
          description={
            en
              ? "Check the date range, 3-letter currency code, driver ID, or page number."
              : "تحقق من نطاق التاريخ أو رمز العملة أو معرّف السائق أو رقم الصفحة."
          }
          retryLabel={en ? "Clear filters" : "مسح الفلاتر"}
          onRetry={() => router.push("/admin/finance/reconcile/handovers")}
        />
      )}

      {phase === "error" && (
        <ErrorRetryState
          title={en ? "Unable to load handovers" : "تعذّر تحميل تسليمات النقد"}
          errorCode={errorCode}
          description={
            en
              ? "Try again to load the latest reconciliation history and balances."
              : "أعد المحاولة لتحميل أحدث سجل للمطابقة والأرصدة."
          }
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={refresh}
        />
      )}

      {phase === "ready" && data && (
        <>
          {totalsRows.length > 0 && (
            <section className={styles.panel} aria-labelledby="totals-heading">
              <h2 id="totals-heading" className={styles.sectionTitle}>
                {en ? "Totals by currency" : "الإجماليات حسب العملة"}
              </h2>
              <DataTable
                caption={en ? "Totals by currency" : "الإجماليات حسب العملة"}
                hideCaptionVisually
                wide
                scrollHint={en ? "Scroll horizontally to view all amounts." : "مرّر أفقيًا لعرض جميع المبالغ."}
                columns={totalsColumns}
                rows={totalsRows}
                getRowKey={row => row.currency}
              />
            </section>
          )}

          <section aria-labelledby="deliveries-heading" style={{ display: "grid", gap: "var(--spacing-bb-16)" }}>
            <h2 id="deliveries-heading" className={styles.sectionTitle}>
              {en ? "COD deliveries" : "توصيلات الدفع عند الاستلام"}
            </h2>

            {data.orders.length === 0 ? (
              <EmptyState
                title={en ? "No COD deliveries found" : "لا توجد توصيلات دفع عند الاستلام"}
                description={
                  en
                    ? "Adjust your filters or wait for completed cash-on-delivery orders."
                    : "عدّل الفلاتر أو انتظر اكتمال طلبات الدفع عند الاستلام."
                }
              />
            ) : (
              data.orders.map(order => {
                const statusInfo = STATUS_META[order.handover_status] ?? STATUS_META.not_applicable;
                const holdPair = HOLD_LABELS[order.hold_reason];
                const recDraft = getRecordDraft(order);
                const dspDraft = getDisputeDraft(order);
                const recBusy = busyKey === `record:${order.order_id}`;
                const dspBusy = busyKey === `dispute:${order.order_id}`;

                return (
                  <article
                    key={order.order_id}
                    className={styles.orderCard}
                    aria-label={order.order_reference}
                  >
                    <div className={styles.orderHeader}>
                      <div className={styles.headingBlock}>
                        <div className={styles.orderMeta}>
                          <strong>
                            <LtrValue mono>{order.order_reference}</LtrValue>
                          </strong>
                          <span aria-hidden="true">·</span>
                          <LtrValue>{order.shift_date}</LtrValue>
                          <span aria-hidden="true">·</span>
                          <span>
                            {order.driver_name} <LtrValue>#{order.driver_id}</LtrValue>
                          </span>
                        </div>
                        <div className={styles.orderMeta}>
                          <StatusBadge tone={statusInfo.tone}>
                            {en ? statusInfo.en : statusInfo.ar}
                          </StatusBadge>
                          <StatusBadge tone={order.payout_eligible ? "success" : "warning"}>
                            {order.payout_eligible
                              ? en
                                ? "Payout eligible"
                                : "مؤهل للصرف"
                              : holdPair
                                ? en
                                  ? holdPair[0]
                                  : holdPair[1]
                                : en
                                  ? "Hold"
                                  : "معلّق"}
                          </StatusBadge>
                        </div>
                      </div>
                      {activeGrant.finance && (
                        <nav className={styles.crossLinks} aria-label={en ? "Finance links" : "روابط مالية"}>
                          <a href={order.links.order_timeline} className={styles.utilityLink}>
                            {en ? "Order" : "الطلب"}
                          </a>
                          <a href={order.links.payment_timeline} className={styles.utilityLink}>
                            {en ? "Payment" : "الدفع"}
                          </a>
                          <a href={order.links.ledger_order} className={styles.utilityLink}>
                            {en ? "Ledger" : "الدفتر"}
                          </a>
                        </nav>
                      )}
                    </div>

                    <dl className={styles.amountsGrid}>
                      <div className={styles.amountCell}>
                        <dt className={styles.amountTerm}>{en ? "Collected" : "المحصّل"}</dt>
                        <dd className={styles.amountValue}>
                          <Money value={order.cash_collected} currency={order.currency} />
                        </dd>
                      </div>
                      <div className={styles.amountCell}>
                        <dt className={styles.amountTerm}>{en ? "Remitted" : "المسلّم"}</dt>
                        <dd className={styles.amountValue}>
                          <Money value={order.cash_remitted} currency={order.currency} />
                        </dd>
                      </div>
                      <div className={styles.amountCell}>
                        <dt className={styles.amountTerm}>{en ? "Owed" : "المستحق"}</dt>
                        <dd className={styles.amountValue}>
                          <Money value={order.cash_owed} currency={order.currency} />
                        </dd>
                      </div>
                      <div className={styles.amountCell}>
                        <dt className={styles.amountTerm}>{en ? "Shortage" : "العجز"}</dt>
                        <dd className={styles.amountValue}>
                          <Money value={order.shortage} currency={order.currency} />
                        </dd>
                      </div>
                      <div className={styles.amountCell}>
                        <dt className={styles.amountTerm}>{en ? "Disputed" : "المتنازع عليه"}</dt>
                        <dd className={styles.amountValue}>
                          <Money value={order.disputed_amount} currency={order.currency} />
                        </dd>
                      </div>
                      <div className={styles.amountCell}>
                        <dt className={styles.amountTerm}>{en ? "Driver earnings" : "أرباح السائق"}</dt>
                        <dd className={styles.amountValue}>
                          {order.driver_earnings !== null ? (
                            <Money value={order.driver_earnings} currency={order.currency} />
                          ) : en ? (
                            "Pending terms"
                          ) : (
                            "بانتظار الشروط"
                          )}
                        </dd>
                      </div>
                    </dl>

                    <div className={styles.columnsGrid}>
                      <section className={styles.subSection}>
                        <h3 className={styles.subTitle}>
                          {en ? "Recorded handovers" : "التسليمات المسجلة"}
                        </h3>
                        {order.handovers.length === 0 ? (
                          <p className={styles.muted}>
                            {en ? "No handovers yet." : "لا توجد تسليمات بعد."}
                          </p>
                        ) : (
                          <ul className={styles.recordList}>
                            {order.handovers.map(h => (
                              <li key={h.id} className={styles.recordItem}>
                                <div className={styles.recordRow}>
                                  <strong>
                                    <LtrValue mono>{h.reference}</LtrValue>
                                  </strong>
                                  <Money value={h.amount} currency={h.currency} />
                                </div>
                                <p className={styles.muted}>
                                  <LtrValue>{formatUtcTimestamp(h.received_at)}</LtrValue> ·{" "}
                                  <LtrValue mono>{h.evidence}</LtrValue>
                                </p>
                                {h.notes && <p className={styles.muted}>{h.notes}</p>}
                              </li>
                            ))}
                          </ul>
                        )}

                        {order.cash_owed !== "0.00" && (
                          <form
                            noValidate
                            className={styles.actionForm}
                            onSubmit={e => {
                              e.preventDefault();
                              const errKey = `record:${order.order_id}`;
                              if (
                                !recDraft.handover_reference.trim() ||
                                !isPositiveAmount(recDraft.amount) ||
                                !toUtcIso(recDraft.received_at) ||
                                !recDraft.evidence.trim()
                              ) {
                                setFieldError(
                                  errKey,
                                  en
                                    ? "Enter reference, positive amount, valid UTC time, and evidence."
                                    : "أدخل المرجع ومبلغًا موجبًا ووقتًا صحيحًا (UTC) والدليل.",
                                );
                                return;
                              }
                              setFieldError(errKey, null);
                              triggerRef.current = e.currentTarget.querySelector("button[type=submit]");
                              setPending({ kind: "record", order, draft: recDraft });
                            }}
                          >
                            <div className={styles.formGrid}>
                              <FormField id={`rec-ref-${order.order_id}`} label={en ? "Reference" : "المرجع"} required>
                                {controlProps => (
                                  <input
                                    {...controlProps}
                                    dir="ltr"
                                    maxLength={128}
                                    className={styles.control}
                                    value={recDraft.handover_reference}
                                    onChange={e =>
                                      setRecordDrafts(prev => ({
                                        ...prev,
                                        [order.order_id]: { ...recDraft, handover_reference: e.target.value },
                                      }))
                                    }
                                  />
                                )}
                              </FormField>
                              <FormField id={`rec-amt-${order.order_id}`} label={en ? "Amount" : "المبلغ"} required>
                                {controlProps => (
                                  <input
                                    {...controlProps}
                                    dir="ltr"
                                    className={styles.control}
                                    value={recDraft.amount}
                                    onChange={e =>
                                      setRecordDrafts(prev => ({
                                        ...prev,
                                        [order.order_id]: { ...recDraft, amount: e.target.value },
                                      }))
                                    }
                                  />
                                )}
                              </FormField>
                              <FormField id={`rec-time-${order.order_id}`} label={en ? "Time (UTC)" : "الوقت (UTC)"} required>
                                {controlProps => (
                                  <input
                                    {...controlProps}
                                    type="datetime-local"
                                    dir="ltr"
                                    className={styles.control}
                                    value={recDraft.received_at}
                                    onChange={e =>
                                      setRecordDrafts(prev => ({
                                        ...prev,
                                        [order.order_id]: { ...recDraft, received_at: e.target.value },
                                      }))
                                    }
                                  />
                                )}
                              </FormField>
                              <FormField id={`rec-ev-${order.order_id}`} label={en ? "Evidence" : "الدليل"} required>
                                {controlProps => (
                                  <input
                                    {...controlProps}
                                    dir="ltr"
                                    maxLength={255}
                                    className={styles.control}
                                    value={recDraft.evidence}
                                    onChange={e =>
                                      setRecordDrafts(prev => ({
                                        ...prev,
                                        [order.order_id]: { ...recDraft, evidence: e.target.value },
                                      }))
                                    }
                                  />
                                )}
                              </FormField>
                              <FormField id={`rec-notes-${order.order_id}`} label={en ? "Notes" : "ملاحظات"} span="full">
                                {controlProps => (
                                  <input
                                    {...controlProps}
                                    maxLength={500}
                                    className={styles.control}
                                    value={recDraft.notes}
                                    onChange={e =>
                                      setRecordDrafts(prev => ({
                                        ...prev,
                                        [order.order_id]: { ...recDraft, notes: e.target.value },
                                      }))
                                    }
                                  />
                                )}
                              </FormField>
                            </div>
                            {fieldErrors[`record:${order.order_id}`] && (
                              <NoticeBanner tone="error" role="alert">
                                {fieldErrors[`record:${order.order_id}`]}
                              </NoticeBanner>
                            )}
                            <div>
                              <Button
                                type="submit"
                                variant="primary"
                                size="md"
                                width="content"
                                loading={recBusy}
                                disabled={busyKey !== null && !recBusy}
                              >
                                {en ? "Record handover" : "تسجيل التسليم"}
                              </Button>
                            </div>
                          </form>
                        )}
                      </section>

                      <section className={styles.subSection}>
                        <h3 className={styles.subTitle}>{en ? "Cash disputes" : "نزاعات النقد"}</h3>
                        {order.disputes.length === 0 ? (
                          <p className={styles.muted}>{en ? "No disputes." : "لا توجد نزاعات."}</p>
                        ) : (
                          <ul className={styles.recordList}>
                            {order.disputes.map(d => {
                              const rDraft = getResolveDraft(d);
                              const rBusy = busyKey === `resolve:${d.id}`;
                              return (
                                <li key={d.id} className={styles.recordItem}>
                                  <div className={styles.recordRow}>
                                    <strong>
                                      <LtrValue mono>{d.reference}</LtrValue>
                                    </strong>
                                    <StatusBadge tone={d.status === "resolved" ? "success" : "error"}>
                                      {d.status === "resolved"
                                        ? `${en ? "Resolved" : "محسوم"}${d.resolution ? ` (${d.resolution})` : ""}`
                                        : en
                                          ? "Open"
                                          : "مفتوح"}
                                    </StatusBadge>
                                  </div>
                                  <p className={styles.muted}>
                                    <Money value={d.amount} currency={d.currency} /> · {d.reason} ·{" "}
                                    <LtrValue mono>{d.evidence}</LtrValue>
                                  </p>
                                  {d.status === "resolved" ? (
                                    <p className={styles.muted}>
                                      {d.resolution_reason} ·{" "}
                                      <LtrValue mono>{d.resolution_evidence}</LtrValue>
                                    </p>
                                  ) : (
                                    <form
                                      noValidate
                                      className={styles.actionForm}
                                      onSubmit={e => {
                                        e.preventDefault();
                                        const errKey = `resolve:${d.id}`;
                                        if (!rDraft.reason.trim() || !rDraft.evidence.trim()) {
                                          setFieldError(
                                            errKey,
                                            en
                                              ? "Resolution reason and evidence are required."
                                              : "السبب والدليل مطلوبان لحل النزاع.",
                                          );
                                          return;
                                        }
                                        setFieldError(errKey, null);
                                        triggerRef.current = e.currentTarget.querySelector("button[type=submit]");
                                        setPending({ kind: "resolve_dispute", order, dispute: d, draft: rDraft });
                                      }}
                                    >
                                      <div className={styles.formGrid}>
                                        <FormField id={`res-opt-${d.id}`} label={en ? "Resolution" : "القرار"} required>
                                          {controlProps => (
                                            <select
                                              {...controlProps}
                                              className={styles.control}
                                              value={rDraft.resolution}
                                              onChange={e =>
                                                setResolveDrafts(prev => ({
                                                  ...prev,
                                                  [d.id]: {
                                                    ...rDraft,
                                                    resolution: e.target.value as CashDisputeResolution,
                                                  },
                                                }))
                                              }
                                            >
                                              <option value="upheld_owed">
                                                {en ? "Upheld (still owed)" : "مؤيّد (لا يزال مستحقًا)"}
                                              </option>
                                              <option value="cleared">
                                                {en ? "Cleared (verified)" : "مسوّى (تم التحقق)"}
                                              </option>
                                            </select>
                                          )}
                                        </FormField>
                                        <FormField id={`res-rsn-${d.id}`} label={en ? "Reason" : "السبب"} required>
                                          {controlProps => (
                                            <input
                                              {...controlProps}
                                              maxLength={500}
                                              className={styles.control}
                                              value={rDraft.reason}
                                              onChange={e =>
                                                setResolveDrafts(prev => ({
                                                  ...prev,
                                                  [d.id]: { ...rDraft, reason: e.target.value },
                                                }))
                                              }
                                            />
                                          )}
                                        </FormField>
                                        <FormField id={`res-ev-${d.id}`} label={en ? "Evidence" : "الدليل"} required>
                                          {controlProps => (
                                            <input
                                              {...controlProps}
                                              dir="ltr"
                                              maxLength={255}
                                              className={styles.control}
                                              value={rDraft.evidence}
                                              onChange={e =>
                                                setResolveDrafts(prev => ({
                                                  ...prev,
                                                  [d.id]: { ...rDraft, evidence: e.target.value },
                                                }))
                                              }
                                            />
                                          )}
                                        </FormField>
                                      </div>
                                      {fieldErrors[`resolve:${d.id}`] && (
                                        <NoticeBanner tone="error" role="alert">
                                          {fieldErrors[`resolve:${d.id}`]}
                                        </NoticeBanner>
                                      )}
                                      <div>
                                        <Button
                                          type="submit"
                                          variant="primary"
                                          size="md"
                                          width="content"
                                          loading={rBusy}
                                          disabled={busyKey !== null && !rBusy}
                                        >
                                          {en ? "Resolve dispute" : "حل النزاع"}
                                        </Button>
                                      </div>
                                    </form>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}

                        <form
                          noValidate
                          className={styles.actionForm}
                          onSubmit={e => {
                            e.preventDefault();
                            const errKey = `dispute:${order.order_id}`;
                            if (
                              !dspDraft.dispute_reference.trim() ||
                              !isPositiveAmount(dspDraft.amount) ||
                              !dspDraft.reason.trim() ||
                              !dspDraft.evidence.trim()
                            ) {
                              setFieldError(
                                errKey,
                                en
                                  ? "Enter dispute ref, positive amount, reason, and evidence."
                                  : "أدخل مرجع النزاع ومبلغًا موجبًا والسبب والدليل.",
                              );
                              return;
                            }
                            setFieldError(errKey, null);
                            triggerRef.current = e.currentTarget.querySelector("button[type=submit]");
                            setPending({ kind: "open_dispute", order, draft: dspDraft });
                          }}
                        >
                          <div className={styles.formGrid}>
                            <FormField id={`dsp-ref-${order.order_id}`} label={en ? "Dispute ref" : "مرجع النزاع"} required>
                              {controlProps => (
                                <input
                                  {...controlProps}
                                  dir="ltr"
                                  maxLength={128}
                                  className={styles.control}
                                  value={dspDraft.dispute_reference}
                                  onChange={e =>
                                    setDisputeDrafts(prev => ({
                                      ...prev,
                                      [order.order_id]: { ...dspDraft, dispute_reference: e.target.value },
                                    }))
                                  }
                                />
                              )}
                            </FormField>
                            <FormField id={`dsp-amt-${order.order_id}`} label={en ? "Amount" : "المبلغ"} required>
                              {controlProps => (
                                <input
                                  {...controlProps}
                                  dir="ltr"
                                  className={styles.control}
                                  value={dspDraft.amount}
                                  onChange={e =>
                                    setDisputeDrafts(prev => ({
                                      ...prev,
                                      [order.order_id]: { ...dspDraft, amount: e.target.value },
                                    }))
                                  }
                                />
                              )}
                            </FormField>
                            <FormField id={`dsp-rsn-${order.order_id}`} label={en ? "Reason" : "السبب"} required>
                              {controlProps => (
                                <input
                                  {...controlProps}
                                  maxLength={500}
                                  className={styles.control}
                                  value={dspDraft.reason}
                                  onChange={e =>
                                    setDisputeDrafts(prev => ({
                                      ...prev,
                                      [order.order_id]: { ...dspDraft, reason: e.target.value },
                                    }))
                                  }
                                />
                              )}
                            </FormField>
                            <FormField id={`dsp-ev-${order.order_id}`} label={en ? "Evidence" : "الدليل"} required>
                              {controlProps => (
                                <input
                                  {...controlProps}
                                  dir="ltr"
                                  maxLength={255}
                                  className={styles.control}
                                  value={dspDraft.evidence}
                                  onChange={e =>
                                    setDisputeDrafts(prev => ({
                                      ...prev,
                                      [order.order_id]: { ...dspDraft, evidence: e.target.value },
                                    }))
                                  }
                                />
                              )}
                            </FormField>
                          </div>
                          {fieldErrors[`dispute:${order.order_id}`] && (
                            <NoticeBanner tone="error" role="alert">
                              {fieldErrors[`dispute:${order.order_id}`]}
                            </NoticeBanner>
                          )}
                          <div>
                            <Button
                              type="submit"
                              variant="secondary"
                              size="md"
                              width="content"
                              loading={dspBusy}
                              disabled={busyKey !== null && !dspBusy}
                            >
                              {en ? "Open dispute" : "فتح نزاع"}
                            </Button>
                          </div>
                        </form>
                      </section>
                    </div>
                  </article>
                );
              })
            )}
          </section>

          {data.total_pages > 1 && (
            <nav className={styles.paginationRow} aria-label={en ? "Pagination" : "التنقل بين الصفحات"}>
              <p className={styles.muted}>
                {en
                  ? `Page ${data.page} of ${data.total_pages} (${data.total_count} deliveries)`
                  : `صفحة ${data.page} من ${data.total_pages} (${data.total_count} توصيل)`}
              </p>
              <div className={styles.paginationActions}>
                <Button
                  variant="outline"
                  size="md"
                  width="content"
                  type="button"
                  disabled={!data.has_previous}
                  onClick={() =>
                    router.push(buildHandoversHref({ ...urlFilters, page: String(data.page - 1) }))
                  }
                >
                  {en ? "Previous" : "السابق"}
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  width="content"
                  type="button"
                  disabled={!data.has_next}
                  onClick={() =>
                    router.push(buildHandoversHref({ ...urlFilters, page: String(data.page + 1) }))
                  }
                >
                  {en ? "Next" : "التالي"}
                </Button>
              </div>
            </nav>
          )}
        </>
      )}

      <ConfirmDialog
        open={pending !== null}
        role="alertdialog"
        variant={pending?.kind === "open_dispute" ? "destructive" : "primary"}
        busy={busyKey !== null}
        returnFocusRef={triggerRef}
        title={
          pending?.kind === "record"
            ? en
              ? "Confirm cash handover"
              : "تأكيد تسجيل التسليم"
            : pending?.kind === "open_dispute"
              ? en
                ? "Confirm cash dispute"
                : "تأكيد فتح النزاع"
              : en
                ? "Confirm dispute resolution"
                : "تأكيد حل النزاع"
        }
        description={
          pending?.kind === "record"
            ? en
              ? `Record ${pending.draft.amount.trim()} ${pending.order.currency} for ${pending.order.order_reference} (ref ${pending.draft.handover_reference.trim()})?`
              : `هل تريد تسجيل ${pending.draft.amount.trim()} ${pending.order.currency} للطلب ${pending.order.order_reference} (مرجع ${pending.draft.handover_reference.trim()})؟`
            : pending?.kind === "open_dispute"
              ? en
                ? `Open dispute ${pending.draft.dispute_reference.trim()} for ${pending.draft.amount.trim()} ${pending.order.currency} on ${pending.order.order_reference}?`
                : `هل تريد فتح النزاع ${pending.draft.dispute_reference.trim()} بمبلغ ${pending.draft.amount.trim()} ${pending.order.currency} للطلب ${pending.order.order_reference}؟`
              : pending
                ? en
                  ? `Resolve dispute ${pending.dispute.reference} as ${pending.draft.resolution}?`
                  : `هل تريد حل النزاع ${pending.dispute.reference} بقرار ${pending.draft.resolution}؟`
                : ""
        }
        confirmLabel={en ? "Confirm" : "تأكيد"}
        cancelLabel={en ? "Cancel" : "إلغاء"}
        closeAriaLabel={en ? "Close dialog" : "إغلاق النافذة"}
        onClose={() => setPending(null)}
        onConfirm={() => void executeConfirmed()}
      />
    </div>
  );
}
