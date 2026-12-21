"use client";

import createClient from "openapi-fetch";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { clearDevice, RequestError } from "@/components/identity/api";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { isAbortError } from "@/components/dashboard/api";
import { ConfirmDialog } from "@/components/dashboard/dialog";
import { LtrValue, Money, StatusBadge } from "@/components/dashboard/detail";
import {
  AccessDeniedState,
  ConflictBanner,
  EmptyState,
  ErrorRetryState,
  LoadingState,
  NoticeBanner,
} from "@/components/dashboard/feedback";
import { FilterBar, FilterField } from "@/components/dashboard/filters";
import { FormCard, FormField } from "@/components/dashboard/form";
import { dashboardPathFromLocation } from "@/components/dashboard/paths";
import { DataTable, type DataTableColumn } from "@/components/dashboard/table";
import type { components, paths } from "@/lib/api.generated";
import shellStyles from "@/components/dashboard/shell-views.module.css";
import styles from "./adjustments-console.module.css";

type AdjustmentListResponse = components["schemas"]["FinanceAdjustmentListResponse"];
type AdjustmentEntry = components["schemas"]["FinanceAdjustmentEntry"];
type AdjustmentOrderBalance = components["schemas"]["FinanceAdjustmentOrderBalance"];
type AdjustmentException = components["schemas"]["FinanceAdjustmentException"];
type AdjustmentPreDelivery = components["schemas"]["FinanceAdjustmentPreDeliveryReversal"];
type AdjustmentMoneyMap = components["schemas"]["FinanceAdjustmentMoneyMap"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const ALLOWED_PARAMS = new Set([
  "start",
  "end",
  "currency",
  "reference",
  "order_id",
  "restaurant_id",
  "kind",
  "page",
  "page_size",
]);
const PAGE_SIZE_OPTIONS = ["10", "25", "50"] as const;
const MONEY_FIELDS = [
  "cash",
  "processor",
  "restaurant",
  "platform",
  "driver_amount",
  "commission",
] as const;

const HOLD_LABELS: Record<string, [string, string]> = {
  not_delivered: ["Not delivered", "لم يتم التسليم"],
  missing_snapshot: ["Terms snapshot missing", "لقطة الشروط مفقودة"],
  no_approved_terms: ["No approved terms", "لا توجد شروط معتمدة"],
  payout_evidence_missing: ["Payout evidence missing", "إثبات التحويل مفقود"],
  clearance_missing: ["Clearance missing", "سجل التحقق مفقود"],
  disputed: ["Disputed", "متنازع عليه"],
  cash_unverified: ["Cash unverified", "النقد غير متحقق"],
  provider_unverified: ["Provider unverified", "الدفع الإلكتروني غير متحقق"],
  ledger_unposted: ["Ledger entry unposted", "قيد الدفتر غير مرحّل"],
  unresolved_refund: ["Unresolved refund", "استرداد غير محسوم"],
};

const CHANNEL_LABELS: Record<string, [string, string]> = {
  processor: ["Processor refund", "استرداد إلكتروني"],
  cash: ["Cash reimbursement", "تعويض نقدي"],
  adjustment: ["Staff adjustment", "تسوية مالية"],
};

const SIGNED_AMOUNT_RE = /^-?[0-9]{1,8}(?:\.[0-9]{1,2})?$/;
const CLAIM_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

type FilterState = {
  start: string;
  end: string;
  currency: string;
  reference: string;
  order_id: string;
  restaurant_id: string;
  kind: string;
  page: string;
  page_size: string;
};

type PostDraft = {
  reference: string;
  adjustment_ref: string;
  original_id: string;
  cash: string;
  processor: string;
  restaurant: string;
  platform: string;
  driver_amount: string;
  commission: string;
  reason: string;
  evidence: string;
};

type BannerState =
  | { kind: "created"; adjustmentRef: string; duplicate: boolean }
  | { kind: "conflict"; code: string }
  | { kind: "uncertain" }
  | { kind: "denied" }
  | { kind: "error"; en: string; ar: string };

const EMPTY_DRAFT: PostDraft = {
  reference: "",
  adjustment_ref: "",
  original_id: "",
  cash: "0.00",
  processor: "0.00",
  restaurant: "0.00",
  platform: "0.00",
  driver_amount: "0.00",
  commission: "0.00",
  reason: "",
  evidence: "",
};

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function buildHref(filters: Partial<FilterState>): string {
  const sp = new URLSearchParams();
  if (filters.start) sp.set("start", filters.start);
  if (filters.end) sp.set("end", filters.end);
  if (filters.currency) sp.set("currency", filters.currency.toUpperCase());
  if (filters.reference) sp.set("reference", filters.reference.toUpperCase());
  if (filters.order_id) sp.set("order_id", filters.order_id);
  if (filters.restaurant_id) sp.set("restaurant_id", filters.restaurant_id);
  if (filters.kind) sp.set("kind", filters.kind);
  if (filters.page && filters.page !== "1") sp.set("page", filters.page);
  if (filters.page_size && filters.page_size !== "25") sp.set("page_size", filters.page_size);
  const qs = sp.toString();
  return qs ? `/admin/finance/adjustments?${qs}` : "/admin/finance/adjustments";
}

function formatUtcTimestamp(iso: string): string {
  return iso.replace("T", " ").replace(/\.\d+Z$/, "Z");
}

function toCents(raw: string): number | null {
  const text = raw.trim();
  if (!text) return 0;
  if (!SIGNED_AMOUNT_RE.test(text)) return null;
  const neg = text.startsWith("-");
  const unsigned = neg ? text.slice(1) : text;
  const [whole, frac = ""] = unsigned.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return neg ? -cents : cents;
}

function formatCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
}

function conflictMessage(code: string, en: boolean): string {
  const map: Record<string, [string, string]> = {
    duplicate_adjustment: [
      "This adjustment reference was already posted with different details. Refresh to review the recorded entry before taking further action.",
      "تم تسجيل مرجع التسوية هذا مسبقًا ببيانات مختلفة. حدّث الصفحة لمراجعة القيد المسجّل قبل أي إجراء آخر.",
    ],
    original_missing: [
      "The referenced original ledger entry could not be found for this order. Refresh and recheck the order ledger.",
      "تعذّر العثور على القيد الأصلي المحدد لهذا الطلب. حدّث الصفحة وراجع دفتر الطلب.",
    ],
    excess_refund: [
      "This adjustment exceeds the remaining cash or processor balance. Refresh and inspect current balances.",
      "هذه التسوية تتجاوز الرصيد المتبقي للنقد أو المعالج. حدّث الصفحة وتحقق من الأرصدة الحالية.",
    ],
    unverified_collection: [
      "Adjustments cannot create unverified cash or processor collections. Refresh and verify collected amounts.",
      "لا يمكن للتسوية إنشاء تحصيل نقدي أو إلكتروني غير متحقق. حدّث الصفحة وتحقق من المبالغ المحصّلة.",
    ],
  };
  const pair = map[code] ?? [
    "A concurrent update conflicted with this adjustment. Refresh to inspect the latest ledger state before retrying.",
    "حدث تعارض مع تحديث متزامن أثناء تسجيل التسوية. حدّث الصفحة لمراجعة آخر حالة للدفتر قبل إعادة المحاولة.",
  ];
  return en ? pair[0] : pair[1];
}

function postErrorMessage(code: string, en: boolean): string {
  const map: Record<string, [string, string]> = {
    unbalanced: [
      "Entry is unbalanced: cash + processor must equal restaurant + platform + driver.",
      "القيد غير متوازن: يجب أن يساوي النقد + المعالج مجموع المطعم + المنصة + السائق.",
    ],
    invalid_amount: [
      "Enter valid non-zero signed amounts with at most 2 decimal places.",
      "أدخل مبالغ صحيحة غير صفرية بحد أقصى خانتين عشريتين.",
    ],
    order_not_found: [
      "Referenced order was not found.",
      "لم يتم العثور على الطلب المحدد.",
    ],
  };
  const pair = map[code] ?? [
    "Adjustment rejected. Review the fields and try again.",
    "تم رفض التسوية. راجع الحقول وأعد المحاولة.",
  ];
  return en ? pair[0] : pair[1];
}

type CurrencyRow = {
  key: string;
  currency: string;
  channelLabel: string;
  amounts: AdjustmentMoneyMap;
  isTotal: boolean;
};

export function AdjustmentsConsole() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, activeGrant, scopeKey, reads, en } = useAdminShell();

  const canAccess = Boolean(activeGrant.finance);

  const parsedUrl = useMemo(() => {
    let hadInvalid = false;
    const seen = new Set<string>();
    for (const key of searchParams.keys()) {
      if (!ALLOWED_PARAMS.has(key) || seen.has(key)) hadInvalid = true;
      seen.add(key);
    }
    const rawPage = searchParams.get("page") ?? "1";
    const page = /^[1-9]\d{0,4}$/.test(rawPage) && Number(rawPage) <= 10000 ? rawPage : "1";
    if (rawPage !== page) hadInvalid = true;

    const rawPageSize = searchParams.get("page_size") ?? "25";
    const page_size = (PAGE_SIZE_OPTIONS as readonly string[]).includes(rawPageSize)
      ? rawPageSize
      : "25";
    if (rawPageSize !== page_size) hadInvalid = true;

    const rawKind = searchParams.get("kind") ?? "";
    const kind = rawKind === "" || rawKind === "refund" || rawKind === "adjustment" ? rawKind : "";
    if (rawKind !== kind) hadInvalid = true;

    const rawCurrency = (searchParams.get("currency") ?? "").trim().toUpperCase();
    const currency = rawCurrency === "" || /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : "";
    if (rawCurrency !== currency) hadInvalid = true;

    const filters: FilterState = {
      start: (searchParams.get("start") ?? "").trim(),
      end: (searchParams.get("end") ?? "").trim(),
      currency,
      reference: (searchParams.get("reference") ?? "").trim().toUpperCase().slice(0, 24),
      order_id: (searchParams.get("order_id") ?? "").trim(),
      restaurant_id: (searchParams.get("restaurant_id") ?? "").trim(),
      kind,
      page,
      page_size,
    };
    return { filters, hadInvalid };
  }, [searchParams]);

  const { filters, hadInvalid } = parsedUrl;
  const currentPath = useMemo(() => buildHref(filters), [filters]);

  const [filterEdit, setFilterEdit] = useState<{ path: string; draft: FilterState }>({
    path: currentPath,
    draft: filters,
  });
  const filterDraft = filterEdit.path === currentPath ? filterEdit.draft : filters;
  const updateFilterDraft = useCallback(
    (updater: (prev: FilterState) => FilterState) => {
      setFilterEdit((prev) => ({
        path: currentPath,
        draft: updater(prev.path === currentPath ? prev.draft : filters),
      }));
    },
    [currentPath, filters],
  );

  const [reloadTick, setReloadTick] = useState(0);
  const readKey = `staff-adjustments:${scopeKey}:${currentPath}:${reloadTick}`;
  const [readState, setReadState] = useState<{
    key: string;
    phase: "ready" | "denied" | "error";
    data: AdjustmentListResponse | null;
    errorCode?: string;
  }>({ key: "", phase: "ready", data: null });

  const data = readState.data;
  const phase: "loading" | "ready" | "denied" | "error" =
    readState.key === readKey ? readState.phase : "loading";
  const errorCode = readState.key === readKey ? readState.errorCode : undefined;

  const [banner, setBanner] = useState<BannerState | null>(null);
  const [postDraft, setPostDraft] = useState<PostDraft>(EMPTY_DRAFT);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [posting, setPosting] = useState(false);
  const submitButtonRef = useRef<HTMLButtonElement | null>(null);

  const redirectToSignIn = useCallback(() => {
    clearDevice();
    const prefix = en ? "/en" : "";
    const safeReturn = dashboardPathFromLocation(
      "/admin/finance/adjustments",
      new URLSearchParams(currentPath.split("?")[1] ?? "").toString(),
      "/admin",
    );
    router.replace(`${prefix}/sign-in?returnTo=${encodeURIComponent(safeReturn)}`);
  }, [currentPath, en, router]);

  const fetchAdjustments = useCallback(
    async (signal: AbortSignal) => {
      const query: Record<string, string> = {
        page: filters.page,
        page_size: filters.page_size,
      };
      if (filters.start) query.start = filters.start;
      if (filters.end) query.end = filters.end;
      if (filters.currency) query.currency = filters.currency;
      if (filters.reference) query.reference = filters.reference;
      if (filters.order_id) query.order_id = filters.order_id;
      if (filters.restaurant_id) query.restaurant_id = filters.restaurant_id;
      if (filters.kind) query.kind = filters.kind;

      const { data: body, error, response } = await client.GET("/staff/adjustments", {
        params: {
          query: query as paths["/staff/adjustments"]["get"]["parameters"]["query"],
        },
        headers: { "X-Identity-ID": String(session.id) },
        signal,
      });
      if (!response.ok) {
        const details = error && typeof error === "object" ? error : undefined;
        throw new RequestError(response.status, errorCodeFromBody(details), details);
      }
      if (!body) throw new Error("Unexpected response");
      return body;
    },
    [filters, session.id],
  );

  useEffect(() => {
    if (!canAccess) return;
    const controller = new AbortController();
    let active = true;

    reads
      .read(scopeKey, readKey, fetchAdjustments, controller.signal)
      .then((result) => {
        if (!active || controller.signal.aborted) return;
        setReadState({ key: readKey, phase: "ready", data: result });
      })
      .catch((err: unknown) => {
        if (!active || controller.signal.aborted || isAbortError(err)) return;
        if (err instanceof RequestError) {
          if (err.status === 401) {
            redirectToSignIn();
            return;
          }
          if (err.status === 403) {
            setReadState((prev) => ({ key: readKey, phase: "denied", data: prev.data }));
            return;
          }
          setReadState((prev) => ({
            key: readKey,
            phase: "error",
            data: prev.data,
            errorCode: err.message,
          }));
        } else {
          setReadState((prev) => ({
            key: readKey,
            phase: "error",
            data: prev.data,
            errorCode: "network_error",
          }));
        }
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [canAccess, scopeKey, fetchAdjustments, readKey, reads, redirectToSignIn]);

  const balancePreview = useMemo(() => {
    const cash = toCents(postDraft.cash);
    const processor = toCents(postDraft.processor);
    const restaurant = toCents(postDraft.restaurant);
    const platform = toCents(postDraft.platform);
    const driver = toCents(postDraft.driver_amount);
    const commission = toCents(postDraft.commission);
    if (
      cash === null ||
      processor === null ||
      restaurant === null ||
      platform === null ||
      driver === null ||
      commission === null
    ) {
      return { valid: false, reason: "format" as const, left: null, right: null };
    }
    const left = cash + processor;
    const right = restaurant + platform + driver;
    const allZero =
      cash === 0 && processor === 0 && restaurant === 0 && platform === 0 && driver === 0 && commission === 0;
    if (allZero) return { valid: false, reason: "zero" as const, left, right };
    if (left !== right) return { valid: false, reason: "unbalanced" as const, left, right };
    return { valid: true, reason: "ok" as const, left, right };
  }, [postDraft]);

  const triggerRefresh = useCallback(() => {
    setReloadTick((tick) => tick + 1);
  }, []);

  const handleFilterSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    router.push(buildHref({ ...filterDraft, page: "1" }));
  };

  const handleFilterReset = () => {
    router.push("/admin/finance/adjustments");
  };

  const handlePreparePost = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBanner(null);
    const ref = postDraft.reference.trim().toUpperCase();
    const adjRef = postDraft.adjustment_ref.trim().toUpperCase();
    const reason = postDraft.reason.trim();
    const evidence = postDraft.evidence.trim();

    if (!ref || ref.length > 24 || !CLAIM_RE.test(adjRef) || !reason || !evidence) {
      setBanner({
        kind: "error",
        en: "Complete order reference, valid adjustment ref, reason, and evidence.",
        ar: "أكمل مرجع الطلب ومرجع تسوية صالح والسبب والإثبات.",
      });
      return;
    }
    if (!balancePreview.valid) {
      setBanner({
        kind: "error",
        en:
          balancePreview.reason === "unbalanced"
            ? "Entry is unbalanced: cash + processor must equal restaurant + platform + driver."
            : "Enter valid non-zero signed amounts with at most 2 decimal places.",
        ar:
          balancePreview.reason === "unbalanced"
            ? "القيد غير متوازن: يجب أن يساوي النقد + المعالج مجموع المطعم + المنصة + السائق."
            : "أدخل مبالغ صحيحة غير صفرية بحد أقصى خانتين عشريتين.",
      });
      return;
    }
    setConfirmOpen(true);
  };

  const handleConfirmPost = async () => {
    setPosting(true);
    setBanner(null);
    try {
      const csrfResp = await fetch("/api/v1/auth/csrf", {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!csrfResp.ok) {
        setBanner({ kind: "uncertain" });
        setConfirmOpen(false);
        return;
      }
      const csrfBody = (await csrfResp.json()) as { csrfToken?: string };
      if (!csrfBody.csrfToken) {
        setBanner({ kind: "uncertain" });
        setConfirmOpen(false);
        return;
      }

      const body: components["schemas"]["FinanceAdjustmentPostRequest"] = {
        grant_id: activeGrant.id,
        reference: postDraft.reference.trim().toUpperCase(),
        adjustment_ref: postDraft.adjustment_ref.trim().toUpperCase(),
        cash: postDraft.cash.trim() || "0.00",
        processor: postDraft.processor.trim() || "0.00",
        restaurant: postDraft.restaurant.trim() || "0.00",
        platform: postDraft.platform.trim() || "0.00",
        driver_amount: postDraft.driver_amount.trim() || "0.00",
        commission: postDraft.commission.trim() || "0.00",
        reason: postDraft.reason.trim(),
        evidence: postDraft.evidence.trim(),
        ...(postDraft.original_id.trim() ? { original_id: postDraft.original_id.trim() } : {}),
      };

      const { data: result, error, response } = await client.POST("/staff/adjustments", {
        params: {
          header: {
            "X-CSRFToken": csrfBody.csrfToken,
            "X-Identity-ID": session.id,
          },
        },
        body,
      });

      setConfirmOpen(false);

      if (response.status === 401) {
        redirectToSignIn();
        return;
      }
      if (response.status === 403) {
        setBanner({ kind: "denied" });
        return;
      }
      if (response.status === 409) {
        setBanner({ kind: "conflict", code: errorCodeFromBody(error) });
        return;
      }
      if (response.status >= 500) {
        setBanner({ kind: "uncertain" });
        return;
      }
      if (!response.ok || !result) {
        const code = errorCodeFromBody(error);
        setBanner({
          kind: "error",
          en: postErrorMessage(code, true),
          ar: postErrorMessage(code, false),
        });
        return;
      }

      setBanner({
        kind: "created",
        adjustmentRef: result.adjustment.reference,
        duplicate: result.duplicate,
      });
      setPostDraft((prev) => ({
        ...EMPTY_DRAFT,
        reference: prev.reference.trim().toUpperCase(),
      }));
      triggerRefresh();
    } catch {
      setConfirmOpen(false);
      setBanner({ kind: "uncertain" });
    } finally {
      setPosting(false);
    }
  };

  const currencyRows = useMemo<CurrencyRow[]>(() => {
    if (!data) return [];
    const rows: CurrencyRow[] = [];
    for (const [currency, net] of Object.entries(data.totals_by_currency)) {
      const br = data.breakdown_by_currency[currency];
      if (br) {
        rows.push({
          key: `${currency}-proc`,
          currency,
          channelLabel: en ? "Processor refunds" : "استردادات إلكترونية",
          amounts: br.processor_refunds,
          isTotal: false,
        });
        rows.push({
          key: `${currency}-cash`,
          currency,
          channelLabel: en ? "Cash reimbursements" : "تعويضات نقدية",
          amounts: br.cash_reimbursements,
          isTotal: false,
        });
        rows.push({
          key: `${currency}-adj`,
          currency,
          channelLabel: en ? "Staff adjustments" : "تسويات مالية",
          amounts: br.staff_adjustments,
          isTotal: false,
        });
      }
      rows.push({
        key: `${currency}-net`,
        currency,
        channelLabel: en ? "Net total" : "الصافي",
        amounts: net,
        isTotal: true,
      });
    }
    return rows;
  }, [data, en]);

  const prefillForOrder = useCallback((reference: string, originalId?: string | null) => {
    setPostDraft((prev) => ({
      ...prev,
      reference,
      original_id: originalId ?? "",
    }));
  }, []);

  if (!canAccess) {
    return (
      <AccessDeniedState
        title={en ? "Finance permission required" : "يتطلب صلاحية المالية"}
        description={
          en
            ? "Your active platform workspace does not grant access to financial adjustments."
            : "مساحة عمل المنصة النشطة لا تمنح صلاحية الوصول إلى التسويات المالية."
        }
        code="forbidden"
        action={
          <Link href="/admin" className={shellStyles.utilityLink}>
            {en ? "Back to overview" : "العودة إلى النظرة العامة"}
          </Link>
        }
      />
    );
  }

  const currencyColumns: DataTableColumn<CurrencyRow>[] = [
    {
      key: "currency",
      header: en ? "Currency" : "العملة",
      rowHeader: true,
      dir: "ltr",
      cell: (row) => (row.isTotal ? <strong>{row.currency}</strong> : row.currency),
    },
    {
      key: "channel",
      header: en ? "Channel" : "القناة",
      cell: (row) => (row.isTotal ? <strong>{row.channelLabel}</strong> : row.channelLabel),
    },
    ...MONEY_FIELDS.map((field) => ({
      key: field,
      header:
        field === "cash"
          ? en ? "Cash" : "النقد"
          : field === "processor"
            ? en ? "Processor" : "المعالج"
            : field === "restaurant"
              ? en ? "Restaurant" : "المطعم"
              : field === "platform"
                ? en ? "Platform" : "المنصة"
                : field === "driver_amount"
                  ? en ? "Driver" : "السائق"
                  : en ? "Commission" : "العمولة",
      align: "end" as const,
      dir: "ltr" as const,
      cell: (row: CurrencyRow) =>
        row.isTotal ? (
          <strong><Money value={row.amounts[field]} /></strong>
        ) : (
          <Money value={row.amounts[field]} />
        ),
    })),
  ];

  const entryColumns: DataTableColumn<AdjustmentEntry>[] = [
    {
      key: "posted",
      header: en ? "Posted (UTC)" : "وقت الترحيل (UTC)",
      dir: "ltr",
      cell: (item) => <LtrValue mono>{formatUtcTimestamp(item.posted_at)}</LtrValue>,
    },
    {
      key: "order",
      header: en ? "Order & original" : "الطلب والأصل",
      rowHeader: true,
      cell: (item) => (
        <div className={styles.compactStack}>
          <LtrValue mono><strong>{item.order_reference}</strong></LtrValue>
          {item.original_reference && <LtrValue mono>{item.original_reference}</LtrValue>}
          {item.prior_period_correction && (
            <StatusBadge tone="warning">
              {en ? "Prior-period correction" : "تصحيح فترة سابقة"}
            </StatusBadge>
          )}
          <div className={styles.linkRow}>
            <a href={item.links.order_timeline} className={styles.touchLink}>
              {en ? "Order timeline" : "سجل الطلب"}
            </a>
            <a href={item.links.payment_timeline} className={styles.touchLink}>
              {en ? "Payment timeline" : "سجل الدفع"}
            </a>
          </div>
        </div>
      ),
    },
    {
      key: "channel",
      header: en ? "Channel" : "القناة",
      cell: (item) => (
        <div className={styles.compactStack}>
          <span>{(CHANNEL_LABELS[item.channel] ?? [item.channel, item.channel])[en ? 0 : 1]}</span>
          <LtrValue mono>{item.currency}</LtrValue>
        </div>
      ),
    },
    ...MONEY_FIELDS.map((field) => ({
      key: field,
      header:
        field === "cash"
          ? en ? "Cash" : "النقد"
          : field === "processor"
            ? en ? "Processor" : "المعالج"
            : field === "restaurant"
              ? en ? "Restaurant" : "المطعم"
              : field === "platform"
                ? en ? "Platform" : "المنصة"
                : field === "driver_amount"
                  ? en ? "Driver" : "السائق"
                  : en ? "Commission" : "العمولة",
      align: "end" as const,
      dir: "ltr" as const,
      cell: (item: AdjustmentEntry) => <Money value={item[field]} />,
    })),
    {
      key: "actor",
      header: en ? "Actor, reason & history" : "الموظف والسبب والسجل",
      cell: (item) => (
        <div className={styles.compactStack}>
          <LtrValue mono>{item.actor_email}</LtrValue>
          <span>{item.reason}</span>
          <span className={styles.metaText}><LtrValue mono>{item.evidence}</LtrValue></span>
          {item.history.length > 0 && (
            <ul className={styles.historyList}>
              {item.history.map((ev, idx) => (
                <li key={`${item.id}-${idx}`}>
                  <LtrValue mono>
                    {formatUtcTimestamp(ev.created_at)} · {ev.status} · {ev.actor_email} · {ev.evidence}
                  </LtrValue>
                </li>
              ))}
            </ul>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: en ? "Payout status" : "حالة الصرف",
      cell: (item) => (
        <div className={styles.compactStack}>
          {item.payout_eligible ? (
            <StatusBadge tone="success">{en ? "Eligible" : "مؤهل"}</StatusBadge>
          ) : (
            <>
              <StatusBadge tone="error">{en ? "Held" : "معلّق"}</StatusBadge>
              {item.hold_reason && (
                <span className={styles.metaText}>
                  {(HOLD_LABELS[item.hold_reason] ?? [item.hold_reason, item.hold_reason])[en ? 0 : 1]}
                </span>
              )}
            </>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            width="content"
            onClick={() => prefillForOrder(item.order_reference, item.original_id)}
          >
            {en ? "Adjust" : "تسوية"}
          </Button>
        </div>
      ),
    },
  ];

  const balanceColumns: DataTableColumn<AdjustmentOrderBalance>[] = [
    {
      key: "order",
      header: en ? "Order" : "الطلب",
      rowHeader: true,
      cell: (row) => (
        <div className={styles.compactStack}>
          <LtrValue mono><strong>{row.order_reference}</strong></LtrValue>
          <span className={styles.metaText}>
            <LtrValue mono>{row.currency}</LtrValue> · {row.order_status}
          </span>
        </div>
      ),
    },
    ...(["cash", "processor", "restaurant", "platform", "driver_amount"] as const).map((field) => ({
      key: field,
      header:
        field === "cash"
          ? en ? "Cash" : "النقد"
          : field === "processor"
            ? en ? "Processor" : "المعالج"
            : field === "restaurant"
              ? en ? "Restaurant" : "المطعم"
              : field === "platform"
                ? en ? "Platform" : "المنصة"
                : en ? "Driver" : "السائق",
      align: "end" as const,
      dir: "ltr" as const,
      cell: (row: AdjustmentOrderBalance) => <Money value={row.net_balance[field]} />,
    })),
    {
      key: "remaining",
      header: en ? "Remaining refundable" : "المتبقي للاسترداد",
      align: "end",
      dir: "ltr",
      cell: (row) => <Money value={row.remaining_refundable} />,
    },
    {
      key: "status",
      header: en ? "Payout status" : "حالة الصرف",
      cell: (row) => (
        <div className={styles.compactStack}>
          {row.payout_eligible ? (
            <StatusBadge tone="success">{en ? "Eligible" : "مؤهل"}</StatusBadge>
          ) : (
            <>
              <StatusBadge tone="error">{en ? "Held" : "معلّق"}</StatusBadge>
              {row.hold_reason && (
                <span className={styles.metaText}>
                  {(HOLD_LABELS[row.hold_reason] ?? [row.hold_reason, row.hold_reason])[en ? 0 : 1]}
                </span>
              )}
            </>
          )}
          <div className={styles.linkRow}>
            <Link
              href={buildHref({ reference: row.order_reference })}
              className={styles.touchLink}
            >
              {en ? "Filter" : "تصفية"}
            </Link>
            <Button
              type="button"
              variant="outline"
              size="sm"
              width="content"
              onClick={() => prefillForOrder(row.order_reference, null)}
            >
              {en ? "Adjust" : "تسوية"}
            </Button>
          </div>
        </div>
      ),
    },
  ];

  const exceptionColumns: DataTableColumn<AdjustmentException>[] = [
    {
      key: "order",
      header: en ? "Order" : "الطلب",
      rowHeader: true,
      cell: (item) => (
        <div className={styles.compactStack}>
          <LtrValue mono><strong>{item.order_reference}</strong></LtrValue>
          <div className={styles.linkRow}>
            <a href={item.links.order_timeline} className={styles.touchLink}>
              {en ? "Order timeline" : "سجل الطلب"}
            </a>
            <a href={item.links.payment_timeline} className={styles.touchLink}>
              {en ? "Payment timeline" : "سجل الدفع"}
            </a>
          </div>
        </div>
      ),
    },
    {
      key: "channel",
      header: en ? "Channel & status" : "القناة والحالة",
      cell: (item) => (
        <div className={styles.compactStack}>
          <span>{(CHANNEL_LABELS[item.channel] ?? [item.channel, item.channel])[en ? 0 : 1]}</span>
          <LtrValue mono>{item.status}</LtrValue>
        </div>
      ),
    },
    {
      key: "amount",
      header: en ? "Amount" : "المبلغ",
      align: "end",
      dir: "ltr",
      cell: (item) => <Money value={item.amount} currency={item.currency} />,
    },
    {
      key: "reason",
      header: en ? "Claim / reason" : "المطالبة / السبب",
      cell: (item) => (
        <div className={styles.compactStack}>
          <LtrValue mono>{item.claim}</LtrValue>
          <span>{item.reason}</span>
          <span className={styles.metaText}><LtrValue mono>{item.evidence}</LtrValue></span>
        </div>
      ),
    },
    {
      key: "hold",
      header: en ? "Hold" : "سبب التعليق",
      cell: (item) => (
        <StatusBadge tone="error">
          {(HOLD_LABELS[item.hold_reason] ?? [item.hold_reason, item.hold_reason])[en ? 0 : 1]}
        </StatusBadge>
      ),
    },
  ];

  const preDeliveryColumns: DataTableColumn<AdjustmentPreDelivery>[] = [
    {
      key: "order",
      header: en ? "Order" : "الطلب",
      rowHeader: true,
      cell: (row) => (
        <a href={row.links.payment_timeline} className={styles.touchLink}>
          <LtrValue mono>{row.order_reference}</LtrValue>
        </a>
      ),
    },
    {
      key: "claim",
      header: en ? "Claim" : "المطالبة",
      dir: "ltr",
      cell: (row) => <LtrValue mono>{row.claim}</LtrValue>,
    },
    {
      key: "amount",
      header: en ? "Amount" : "المبلغ",
      align: "end",
      dir: "ltr",
      cell: (row) => <Money value={row.amount} currency={row.currency} />,
    },
    {
      key: "impact",
      header: en ? "Earnings impact" : "الأثر على الأرباح",
      align: "end",
      dir: "ltr",
      cell: (row) => <Money value={row.earnings_impact} />,
    },
    {
      key: "reason",
      header: en ? "Reason & evidence" : "السبب والإثبات",
      cell: (row) => (
        <span>
          {row.reason} <span className={styles.metaText}><LtrValue mono>{row.evidence}</LtrValue></span>
        </span>
      ),
    },
  ];

  return (
    <div className={styles.stack}>
      <div className={styles.sectionHeader}>
        <div>
          <h1 className={styles.sectionTitle}>
            {en ? "Financial adjustments & refunds" : "التسويات والمبالغ المستردة"}
          </h1>
          <p className={styles.metaText}>
            {en
              ? "Review balanced adjustments, actor history, currency totals, and held exceptions before posting."
              : "راجع التسويات المتوازنة وسجل الموظفين والإجماليات حسب العملة والاستثناءات المعلّقة قبل الترحيل."}
          </p>
        </div>
        <div className={styles.actionRow}>
          <Button
            type="button"
            variant="outline"
            size="md"
            width="content"
            onClick={triggerRefresh}
            loading={phase === "loading"}
          >
            {en ? "Refresh" : "تحديث"}
          </Button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Django renders this fallback. */}
          <a href="/api/v1/staff/console/adjustments?legacy=1" className={shellStyles.utilityLink}>
            {en ? "Legacy view" : "العرض السابق"}
          </a>
        </div>
      </div>

      {hadInvalid && (
        <NoticeBanner tone="warning" role="status">
          {en
            ? "Unsupported or invalid filter parameters were ignored."
            : "تم تجاهل معلمات تصفية غير مدعومة أو غير صالحة."}
        </NoticeBanner>
      )}

      {banner?.kind === "created" && (
        <NoticeBanner tone="success" role="status">
          {banner.duplicate
            ? en
              ? `Duplicate retry acknowledged for ${banner.adjustmentRef} without creating another ledger entry.`
              : `تم تأكيد إعادة المحاولة للمرجع ${banner.adjustmentRef} دون إنشاء قيد إضافي.`
            : en
              ? `Balanced adjustment recorded (${banner.adjustmentRef}).`
              : `تم تسجيل التسوية المتوازنة (${banner.adjustmentRef}).`}
        </NoticeBanner>
      )}

      {banner?.kind === "conflict" && (
        <ConflictBanner
          title={en ? "Adjustment conflict" : "تعارض في التسوية"}
          description={conflictMessage(banner.code, en)}
          actionLabel={en ? "Refresh ledger" : "تحديث الدفتر"}
          onAction={triggerRefresh}
        />
      )}

      {banner?.kind === "uncertain" && (
        <NoticeBanner
          tone="warning"
          role="alert"
          title={en ? "Write outcome uncertain" : "نتيجة الترحيل غير مؤكدة"}
          action={
            <Button type="button" variant="outline" size="md" width="content" onClick={triggerRefresh}>
              {en ? "Recheck ledger" : "إعادة التحقق"}
            </Button>
          }
        >
          {en
            ? "The request did not confirm completion. Do not resubmit blindly — recheck posted entries and order balances first."
            : "لم يتم تأكيد إتمام الطلب. لا تعد الإرسال مباشرة — أعد التحقق من القيود المرحّلة وأرصدة الطلبات أولًا."}
        </NoticeBanner>
      )}

      {banner?.kind === "denied" && (
        <NoticeBanner tone="error" role="alert">
          {en
            ? "You no longer have permission to post financial adjustments in this workspace."
            : "لم تعد تملك صلاحية تسجيل التسويات المالية في هذه المساحة."}
        </NoticeBanner>
      )}

      {banner?.kind === "error" && (
        <NoticeBanner tone="error" role="alert">
          {en ? banner.en : banner.ar}
        </NoticeBanner>
      )}

      <FilterBar
        ariaLabel={en ? "Filter adjustments" : "تصفية التسويات"}
        onSubmit={handleFilterSubmit}
        onReset={handleFilterReset}
        applyLabel={en ? "Apply" : "تصفية"}
        clearLabel={en ? "Clear" : "مسح"}
        busy={phase === "loading"}
      >
        <FilterField id="adj-filter-start" label={en ? "Start (UTC)" : "البداية (UTC)"}>
          <input
            id="adj-filter-start"
            className={styles.controlInput}
            dir="ltr"
            placeholder="2026-12-01"
            value={filterDraft.start}
            onChange={(e) => updateFilterDraft((prev) => ({ ...prev, start: e.target.value }))}
          />
        </FilterField>
        <FilterField id="adj-filter-end" label={en ? "End (UTC)" : "النهاية (UTC)"}>
          <input
            id="adj-filter-end"
            className={styles.controlInput}
            dir="ltr"
            placeholder="2026-12-31"
            value={filterDraft.end}
            onChange={(e) => updateFilterDraft((prev) => ({ ...prev, end: e.target.value }))}
          />
        </FilterField>
        <FilterField id="adj-filter-currency" label={en ? "Currency" : "العملة"}>
          <input
            id="adj-filter-currency"
            className={styles.controlInput}
            dir="ltr"
            maxLength={3}
            placeholder="ILS"
            value={filterDraft.currency}
            onChange={(e) => updateFilterDraft((prev) => ({ ...prev, currency: e.target.value.toUpperCase() }))}
          />
        </FilterField>
        <FilterField id="adj-filter-reference" label={en ? "Order reference" : "مرجع الطلب"}>
          <input
            id="adj-filter-reference"
            className={styles.controlInput}
            dir="ltr"
            maxLength={24}
            value={filterDraft.reference}
            onChange={(e) => updateFilterDraft((prev) => ({ ...prev, reference: e.target.value.toUpperCase() }))}
          />
        </FilterField>
        <FilterField id="adj-filter-kind" label={en ? "Kind" : "النوع"}>
          <select
            id="adj-filter-kind"
            className={styles.controlInput}
            value={filterDraft.kind}
            onChange={(e) => updateFilterDraft((prev) => ({ ...prev, kind: e.target.value }))}
          >
            <option value="">{en ? "All" : "الكل"}</option>
            <option value="refund">{en ? "Refund" : "استرداد"}</option>
            <option value="adjustment">{en ? "Adjustment" : "تسوية"}</option>
          </select>
        </FilterField>
        <FilterField id="adj-filter-page-size" label={en ? "Per page" : "في الصفحة"}>
          <select
            id="adj-filter-page-size"
            className={styles.controlInput}
            value={filterDraft.page_size}
            onChange={(e) => updateFilterDraft((prev) => ({ ...prev, page_size: e.target.value }))}
          >
            {PAGE_SIZE_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>{opt}</option>
            ))}
          </select>
        </FilterField>
      </FilterBar>

      {phase === "loading" && !data && (
        <LoadingState label={en ? "Loading adjustments…" : "جارٍ تحميل التسويات…"} rows={4} />
      )}

      {phase === "denied" && (
        <AccessDeniedState
          title={en ? "Access denied" : "تم رفض الوصول"}
          description={
            en
              ? "Finance permission and verified MFA are required."
              : "تتطلب هذه الصفحة صلاحية المالية وتحققًا ثنائيًا مفعّلًا."
          }
          code="forbidden"
        />
      )}

      {phase === "error" && (
        <ErrorRetryState
          title={en ? "Could not load adjustments" : "تعذّر تحميل التسويات"}
          errorCode={errorCode}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={triggerRefresh}
        />
      )}

      {data && phase !== "denied" && (
        <>
          {currencyRows.length > 0 && (
            <section className={styles.sectionCard}>
              <DataTable
                caption={en ? "Totals & channel breakdown by currency" : "الإجماليات والتفصيل حسب القناة والعملة"}
                columns={currencyColumns}
                rows={currencyRows}
                getRowKey={(row) => row.key}
                wide
                scrollHint={en ? "Scroll horizontally to view all columns." : "مرّر أفقيًا لعرض جميع الأعمدة."}
              />
            </section>
          )}

          {data.exceptions.length > 0 && (
            <section className={styles.sectionCard}>
              <DataTable
                caption={en ? "Held exceptions (outside payout eligibility)" : "الاستثناءات المعلّقة (خارج أهلية الصرف)"}
                columns={exceptionColumns}
                rows={data.exceptions}
                getRowKey={(row) => `${row.channel}-${row.order_id}-${row.claim}`}
                wide
                scrollHint={en ? "Scroll horizontally to view all columns." : "مرّر أفقيًا لعرض جميع الأعمدة."}
              />
            </section>
          )}

          <section className={styles.sectionCard}>
            <DataTable
              caption={en ? "Posted refunds & adjustments" : "المبالغ المستردة والتسويات المرحّلة"}
              columns={entryColumns}
              rows={data.entries}
              getRowKey={(row) => row.id}
              wide
              scrollHint={en ? "Scroll horizontally to view all columns." : "مرّر أفقيًا لعرض جميع الأعمدة."}
              emptyState={
                <EmptyState
                  title={en ? "No adjustments or refunds found" : "لا توجد تسويات أو مبالغ مستردة"}
                  description={
                    en
                      ? "Adjust your filters or post a balanced staff adjustment below."
                      : "عدّل معايير التصفية أو سجّل تسوية مالية متوازنة أدناه."
                  }
                />
              }
            />
            <div className={styles.paginationBar}>
              <span className={styles.metaText}>
                {en
                  ? `Page ${data.page}${data.total_pages ? ` of ${data.total_pages}` : ""} · ${data.total_count} entries`
                  : `صفحة ${data.page}${data.total_pages ? ` من ${data.total_pages}` : ""} · ${data.total_count} قيد`}
              </span>
              <div className={styles.actionRow}>
                {data.has_previous && (
                  <Link
                    className={shellStyles.utilityLink}
                    href={buildHref({ ...filters, page: String(data.page - 1) })}
                  >
                    {en ? "Previous" : "السابق"}
                  </Link>
                )}
                {data.has_next && (
                  <Link
                    className={shellStyles.utilityLink}
                    href={buildHref({ ...filters, page: String(data.page + 1) })}
                  >
                    {en ? "Next" : "التالي"}
                  </Link>
                )}
              </div>
            </div>
          </section>

          {data.balances_by_order.length > 0 && (
            <section className={styles.sectionCard}>
              <DataTable
                caption={en ? "Order balances" : "أرصدة الطلبات"}
                columns={balanceColumns}
                rows={data.balances_by_order}
                getRowKey={(row) => row.order_id}
                wide
                scrollHint={en ? "Scroll horizontally to view all columns." : "مرّر أفقيًا لعرض جميع الأعمدة."}
              />
            </section>
          )}

          {data.pre_delivery_reversals.length > 0 && (
            <section className={styles.sectionCard}>
              <DataTable
                caption={en ? "Pre-delivery reversals (zero earnings impact)" : "عكس المدفوعات قبل التسليم (دون أثر على الأرباح)"}
                columns={preDeliveryColumns}
                rows={data.pre_delivery_reversals}
                getRowKey={(row) => `${row.order_id}-${row.claim}`}
                wide
                scrollHint={en ? "Scroll horizontally to view all columns." : "مرّر أفقيًا لعرض جميع الأعمدة."}
              />
            </section>
          )}
        </>
      )}

      <FormCard
        title={en ? "Post staff adjustment" : "تسجيل تسوية مالية"}
        description={
          en
            ? "Record a balanced immutable ledger adjustment without altering verification or dispute flags."
            : "سجّل تسوية متوازنة غير قابلة للتعديل دون تغيير حالات التحقق أو النزاع."
        }
        onSubmit={handlePreparePost}
        busy={posting}
        notice={
          <div className={styles.balanceCheck}>
            <span>
              {en
                ? "Sources (cash + processor) vs. Allocations (restaurant + platform + driver):"
                : "المصادر (النقد + المعالج) مقابل التوزيع (المطعم + المنصة + السائق):"}
            </span>
            <LtrValue mono>
              {balancePreview.left !== null ? formatCents(balancePreview.left) : "?"} ={" "}
              {balancePreview.right !== null ? formatCents(balancePreview.right) : "?"}
            </LtrValue>
            <StatusBadge tone={balancePreview.valid ? "success" : "warning"}>
              {balancePreview.valid
                ? en ? "Balanced" : "متوازن"
                : balancePreview.reason === "unbalanced"
                  ? en ? "Unbalanced" : "غير متوازن"
                  : balancePreview.reason === "zero"
                    ? en ? "Zero" : "صفري"
                    : en ? "Invalid" : "غير صالح"}
            </StatusBadge>
          </div>
        }
        actions={
          <Button
            ref={submitButtonRef}
            type="submit"
            variant="primary"
            size="md"
            width="content"
            loading={posting}
          >
            {en ? "Review & post adjustment" : "مراجعة وتسجيل التسوية"}
          </Button>
        }
      >
        <FormField id="adj-post-ref" label={en ? "Order reference" : "مرجع الطلب"} required>
          {(props) => (
            <input
              {...props}
              className={styles.controlInput}
              dir="ltr"
              maxLength={24}
              value={postDraft.reference}
              onChange={(e) => setPostDraft((prev) => ({ ...prev, reference: e.target.value.toUpperCase() }))}
            />
          )}
        </FormField>
        <FormField id="adj-post-adj-ref" label={en ? "Adjustment ref" : "مرجع التسوية"} required>
          {(props) => (
            <input
              {...props}
              className={styles.controlInput}
              dir="ltr"
              maxLength={64}
              placeholder="ADJ-001"
              value={postDraft.adjustment_ref}
              onChange={(e) => setPostDraft((prev) => ({ ...prev, adjustment_ref: e.target.value.toUpperCase() }))}
            />
          )}
        </FormField>
        <FormField id="adj-post-orig" label={en ? "Original entry ID (optional)" : "معرّف القيد الأصلي (اختياري)"}>
          {(props) => (
            <input
              {...props}
              className={styles.controlInput}
              dir="ltr"
              maxLength={36}
              value={postDraft.original_id}
              onChange={(e) => setPostDraft((prev) => ({ ...prev, original_id: e.target.value }))}
            />
          )}
        </FormField>
        {MONEY_FIELDS.map((field) => (
          <FormField
            key={field}
            id={`adj-post-${field}`}
            label={
              field === "cash"
                ? en ? "Cash" : "النقد"
                : field === "processor"
                  ? en ? "Processor" : "المعالج"
                  : field === "restaurant"
                    ? en ? "Restaurant" : "المطعم"
                    : field === "platform"
                      ? en ? "Platform" : "المنصة"
                      : field === "driver_amount"
                        ? en ? "Driver" : "السائق"
                        : en ? "Commission" : "العمولة"
            }
          >
            {(props) => (
              <input
                {...props}
                className={styles.controlInput}
                dir="ltr"
                inputMode="decimal"
                value={postDraft[field]}
                onChange={(e) => setPostDraft((prev) => ({ ...prev, [field]: e.target.value }))}
              />
            )}
          </FormField>
        ))}
        <FormField id="adj-post-reason" label={en ? "Reason" : "السبب"} required span="full">
          {(props) => (
            <input
              {...props}
              className={styles.controlInput}
              maxLength={500}
              value={postDraft.reason}
              onChange={(e) => setPostDraft((prev) => ({ ...prev, reason: e.target.value }))}
            />
          )}
        </FormField>
        <FormField id="adj-post-evidence" label={en ? "Evidence" : "الإثبات"} required span="full">
          {(props) => (
            <input
              {...props}
              className={styles.controlInput}
              maxLength={255}
              value={postDraft.evidence}
              onChange={(e) => setPostDraft((prev) => ({ ...prev, evidence: e.target.value }))}
            />
          )}
        </FormField>
      </FormCard>

      <ConfirmDialog
        open={confirmOpen}
        title={en ? "Confirm financial adjustment" : "تأكيد التسوية المالية"}
        description={
          en
            ? `Post immutable adjustment ${postDraft.adjustment_ref.trim().toUpperCase()} for order ${postDraft.reference.trim().toUpperCase()}?`
            : `هل تريد ترحيل التسوية غير القابلة للتعديل ${postDraft.adjustment_ref.trim().toUpperCase()} للطلب ${postDraft.reference.trim().toUpperCase()}؟`
        }
        confirmLabel={en ? "Post adjustment" : "ترحيل التسوية"}
        cancelLabel={en ? "Cancel" : "إلغاء"}
        closeAriaLabel={en ? "Close dialog" : "إغلاق الحوار"}
        busy={posting}
        returnFocusRef={submitButtonRef}
        onConfirm={handleConfirmPost}
        onClose={() => {
          if (!posting) setConfirmOpen(false);
        }}
      >
        <p className={styles.metaText}>
          <LtrValue mono>
            cash={postDraft.cash} · processor={postDraft.processor} · restaurant={postDraft.restaurant} · platform={postDraft.platform} · driver={postDraft.driver_amount} · commission={postDraft.commission}
          </LtrValue>
        </p>
      </ConfirmDialog>
    </div>
  );
}
