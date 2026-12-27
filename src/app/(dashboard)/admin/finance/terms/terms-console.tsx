"use client";

import createClient from "openapi-fetch";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { clearDevice, RequestError } from "@/components/identity/api";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { isAbortError } from "@/components/dashboard/api";
import { ConfirmDialog } from "@/components/dashboard/dialog";
import { DetailGrid, LtrValue, Money, StatusBadge } from "@/components/dashboard/detail";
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
import styles from "./terms.module.css";

type TermsRecord = components["schemas"]["FinanceTermsRecord"];
type TermsListResponse = components["schemas"]["FinanceTermsListResponse"];
type TermsSnapshot = components["schemas"]["FinanceTermsOrderSnapshot"];
type TermsCommissionBasis = components["schemas"]["FinanceTermsCommissionBasis"];
type TermsDeliveryResp = components["schemas"]["FinanceTermsDeliveryResponsibility"];
type TermsFeeAllocation = components["schemas"]["FinanceTermsFeeAllocation"];
type TermsDiscountFunding = components["schemas"]["FinanceTermsDiscountFunding"];
type TermsRoundingPolicy = components["schemas"]["FinanceTermsRoundingPolicy"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const ALLOWED_PARAMS = new Set([
  "restaurant_id",
  "currency",
  "status",
  "at",
  "reference",
  "order_id",
  "settlement_eligible",
]);

const ERROR_COPY: Record<string, [string, string]> = {
  invalid: ["Check the submitted fields.", "تحقق من الحقول المرسلة."],
  invalid_restaurant: ["Select a valid restaurant.", "اختر مطعمًا صالحًا."],
  restaurant_not_found: ["Restaurant not found.", "المطعم غير موجود."],
  invalid_currency: ["Choose a supported currency.", "اختر عملة مدعومة."],
  invalid_commission_basis: ["Choose a valid commission basis.", "اختر أساس عمولة صالحًا."],
  invalid_commission_rate: ["Enter a commission rate between 0 and 100.", "أدخل نسبة عمولة بين 0 و100."],
  invalid_delivery_responsibility: ["Choose a valid delivery responsibility.", "اختر مسؤولية توصيل صالحة."],
  invalid_fee_allocation: ["Choose a valid fee allocation.", "اختر توزيع رسوم صالحًا."],
  invalid_discount_funding: ["Choose a valid discount funding.", "اختر تمويل خصم صالحًا."],
  invalid_discount_share: ["Platform discount share must match the funding policy.", "يجب أن تطابق حصة المنصة سياسة تمويل الخصم."],
  invalid_rounding_policy: ["Choose a valid rounding policy.", "اختر سياسة تقريب صالحة."],
  invalid_effective_date: ["Enter valid UTC dates (end after start; lookup requires restaurant & currency).", "أدخل تواريخ UTC صالحة (النهاية بعد البداية؛ والبحث يتطلب المطعم والعملة)."],
  invalid_status: ["Invalid status filter.", "حالة التصفية غير صالحة."],
  stale_revision: ["Agreement changed elsewhere. Refresh before retrying.", "تغيرت الاتفاقية. حدّث الصفحة قبل إعادة المحاولة."],
  terms_immutable: ["Approved agreements are immutable and cannot be edited.", "الاتفاقيات المعتمدة غير قابلة للتعديل."],
  evidence_signoff_required: ["Payout evidence sign-off is required before approval.", "مطلوب توقيع إثبات الدفع قبل الاعتماد."],
  retroactive_effective_date: ["Effective dates cannot be set in the past.", "لا يمكن تحديد تواريخ سريان في الماضي."],
  terms_overlap: ["Window overlaps an existing approved agreement.", "الفترة تتداخل مع اتفاقية معتمدة حالية."],
  terms_conflict: ["Concurrent update detected. Refresh and try again.", "تم رصد تحديث متزامن. حدّث الصفحة وحاول مجددًا."],
  order_not_found: ["Order not found.", "الطلب غير موجود."],
  invalid_reference: ["Enter a valid order reference.", "أدخل مرجع طلب صالحًا."],
};

type BannerState =
  | { kind: "success"; en: string; ar: string }
  | { kind: "conflict"; en: string; ar: string }
  | { kind: "uncertain" }
  | { kind: "error"; en: string; ar: string };

type CheckResult =
  | { eligible: true; reference: string; termsId: string | null }
  | { eligible: false; reference: string; reason: string };

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function fmtUtc(value: string | null | undefined): string {
  return value ? value.replace("T", " ").replace(/\.\d+Z$/, "Z") : "—";
}

function shortId(id: string | null | undefined): string {
  return id ? id.slice(0, 8) : "—";
}

function buildTermsHref(params: Record<string, string>, base = "/admin/finance/terms"): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (ALLOWED_PARAMS.has(k) && v.trim()) sp.set(k, v.trim());
  }
  const qs = sp.toString();
  return qs ? `${base}?${qs}` : base;
}

async function fetchCsrfToken(): Promise<string> {
  const res = await fetch("/api/v1/auth/csrf", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!res.ok) throw new RequestError(res.status, "csrf_failed");
  const body = (await res.json()) as { csrfToken?: string };
  if (!body.csrfToken) throw new RequestError(500, "csrf_failed");
  return body.csrfToken;
}

export function TermsConsole() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, overview, activeGrant, scopeKey, reads, en } = useAdminShell();

  const rawSearch = searchParams.toString();
  const hasInvalidParam = useMemo(() => {
    const sp = new URLSearchParams(rawSearch);
    for (const key of sp.keys()) {
      if (!ALLOWED_PARAMS.has(key) || sp.getAll(key).length !== 1) return true;
    }
    return false;
  }, [rawSearch]);

  const applied = useMemo(
    () => ({
      restaurant_id: searchParams.get("restaurant_id") ?? "",
      currency: searchParams.get("currency") ?? "",
      status: searchParams.get("status") ?? "",
      at: searchParams.get("at") ?? "",
      reference: searchParams.get("reference") ?? "",
      order_id: searchParams.get("order_id") ?? "",
      settlement_eligible: searchParams.get("settlement_eligible") ?? "",
    }),
    [searchParams],
  );

  // Scope each JSON output exactly like the corresponding dashboard read.
  const { termsQuery, ordersQuery } = useMemo(() => {
    const termsQuery: Record<string, string> = {};
    if (applied.restaurant_id) termsQuery.restaurant_id = applied.restaurant_id;
    if (applied.currency) termsQuery.currency = applied.currency;
    if (applied.status) termsQuery.status = applied.status;
    if (applied.at) termsQuery.at = applied.at;

    const ordersQuery: Record<string, string> = {};
    if (applied.restaurant_id) ordersQuery.restaurant_id = applied.restaurant_id;
    if (applied.order_id) ordersQuery.order_id = applied.order_id;
    if (applied.reference) ordersQuery.reference = applied.reference;
    if (applied.settlement_eligible) ordersQuery.settlement_eligible = applied.settlement_eligible;
    return { termsQuery, ordersQuery };
  }, [applied]);

  const [filterDraft, setFilterDraft] = useState<{ key: string; values: typeof applied }>({
    key: rawSearch,
    values: applied,
  });
  const filterInputs = filterDraft.key === rawSearch ? filterDraft.values : applied;
  const updateFilter = (patch: Partial<typeof applied>) =>
    setFilterDraft(prev => ({
      key: rawSearch,
      values: { ...(prev.key === rawSearch ? prev.values : applied), ...patch },
    }));

  const [phase, setPhase] = useState<"loading" | "ready" | "denied" | "error">("loading");
  const [errorCode, setErrorCode] = useState<string>("unavailable");
  const [termsData, setTermsData] = useState<TermsListResponse | null>(null);
  const [orders, setOrders] = useState<TermsSnapshot[]>([]);
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [pendingApprove, setPendingApprove] = useState<{ item: TermsRecord; reason: string } | null>(null);

  const [draftForm, setDraftForm] = useState({
    restaurant_id: applied.restaurant_id,
    currency: "ILS",
    commission_basis: "merchandise_subtotal" as TermsCommissionBasis,
    commission_rate_percent: "10.0000",
    delivery_responsibility: "merchant" as TermsDeliveryResp,
    fee_allocation: "delivery_owner" as TermsFeeAllocation,
    discount_funding: "restaurant" as TermsDiscountFunding,
    discount_platform_share_percent: "0.0000",
    rounding_policy: "HALF_EVEN" as TermsRoundingPolicy,
    effective_immediately: false,
    effective_from: "",
    effective_to: "",
    payout_evidence_ref: "",
    payout_evidence_note: "",
    reason: "",
  });

  const [rowDrafts, setRowDrafts] = useState<
    Record<string, { rate: string; rounding: TermsRoundingPolicy; updateReason: string; evRef: string; evNote: string; signReason: string; approveReason: string }>
  >({});

  const canFinance = Boolean(overview.capabilities.finance);

  const redirectToSignIn = useCallback(() => {
    clearDevice();
    const back = dashboardPathFromLocation(window.location.pathname, window.location.search, "/admin");
    window.location.replace(`/sign-in?returnTo=${encodeURIComponent(back)}`);
  }, []);

  const refresh = useCallback(() => setRefreshTick(t => t + 1), []);

  useEffect(() => {
    if (!canFinance) return;
    const controller = new AbortController();
    const readKey = `terms:${scopeKey}:${rawSearch}:${refreshTick}`;

    async function load() {
      setPhase("loading");
      try {
        const result = await reads.read(scopeKey, readKey, async (signal) => {
          const [termsRes, ordersRes] = await Promise.all([
            client.GET("/staff/terms", {
              params: {
                header: { "X-Identity-ID": session.id },
                query: termsQuery as paths["/staff/terms"]["get"]["parameters"]["query"],
              },
              signal,
            }),
            client.GET("/staff/terms/orders", {
              params: {
                header: { "X-Identity-ID": session.id },
                query: ordersQuery as paths["/staff/terms/orders"]["get"]["parameters"]["query"],
              },
              signal,
            }),
          ]);

          if (!termsRes.response.ok) {
            throw new RequestError(termsRes.response.status, errorCodeFromBody(termsRes.error));
          }
          if (!ordersRes.response.ok) {
            throw new RequestError(ordersRes.response.status, errorCodeFromBody(ordersRes.error));
          }
          if (!termsRes.data || !ordersRes.data) {
            throw new RequestError(502, "invalid_response");
          }
          return { termsData: termsRes.data, orders: ordersRes.data.orders };
        }, controller.signal);

        if (controller.signal.aborted) return;
        setTermsData(result.termsData);
        setOrders(result.orders);
        setDraftForm(prev => ({
          ...prev,
          restaurant_id: prev.restaurant_id || applied.restaurant_id || result.termsData.restaurants[0]?.id || "",
          currency: result.termsData.currencies.includes(prev.currency)
            ? prev.currency
            : (result.termsData.currencies[0] ?? "ILS"),
        }));
        setPhase("ready");
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
        if (err instanceof RequestError) {
          if (err.status === 401) {
            redirectToSignIn();
            return;
          }
          if (err.status === 403) {
            setPhase("denied");
            return;
          }
          setErrorCode(err.message);
        } else {
          setErrorCode("unavailable");
        }
        setPhase("error");
      }
    }

    void load();
    return () => controller.abort();
  }, [canFinance, scopeKey, rawSearch, applied, termsQuery, ordersQuery, session.id, reads, refreshTick, redirectToSignIn]);

  const getRowDraft = (item: TermsRecord) =>
    rowDrafts[item.id] ?? {
      rate: item.commission_rate_percent,
      rounding: item.rounding_policy,
      updateReason: "",
      evRef: item.payout_evidence_ref,
      evNote: item.payout_evidence_note,
      signReason: "",
      approveReason: "",
    };

  const patchRowDraft = (id: string, patch: Partial<ReturnType<typeof getRowDraft>>) => {
    setRowDrafts(prev => {
      const current = termsData?.terms.find(t => t.id === id);
      const base = prev[id] ?? {
        rate: current?.commission_rate_percent ?? "10.0000",
        rounding: current?.rounding_policy ?? "HALF_EVEN",
        updateReason: "",
        evRef: current?.payout_evidence_ref ?? "",
        evNote: current?.payout_evidence_note ?? "",
        signReason: "",
        approveReason: "",
      };
      return { ...prev, [id]: { ...base, ...patch } };
    });
  };

  const runMutation = useCallback(
    async (
      key: string,
      execute: (csrfToken: string) => Promise<{ ok: boolean; status: number; code: string }>,
      successMsg: [string, string],
    ) => {
      setBanner(null);
      setBusyKey(key);
      try {
        const csrfToken = await fetchCsrfToken();
        const res = await execute(csrfToken);
        if (res.ok) {
          setBanner({ kind: "success", en: successMsg[0], ar: successMsg[1] });
          setPendingApprove(null);
          refresh();
          return;
        }
        if (res.status === 401) {
          redirectToSignIn();
          return;
        }
        if (res.status === 403) {
          setPhase("denied");
          return;
        }
        const pair = ERROR_COPY[res.code] ?? ERROR_COPY.invalid;
        if (res.status === 409) {
          setBanner({ kind: "conflict", en: pair[0], ar: pair[1] });
          return;
        }
        if (res.status >= 500) {
          setBanner({ kind: "uncertain" });
          return;
        }
        setBanner({ kind: "error", en: pair[0], ar: pair[1] });
      } catch {
        setBanner({ kind: "uncertain" });
      } finally {
        setPendingApprove(null);
        setBusyKey(null);
      }
    },
    [redirectToSignIn, refresh],
  );

  const handleCreate = (event: FormEvent) => {
    event.preventDefault();
    void runMutation(
      "create",
      async csrfToken => {
        const { error, response } = await client.POST("/staff/terms/create", {
          params: { header: { "X-CSRFToken": csrfToken, "X-Identity-ID": session.id } },
          body: {
            grant_id: activeGrant.id,
            restaurant_id: draftForm.restaurant_id,
            currency: draftForm.currency,
            commission_basis: draftForm.commission_basis,
            commission_rate_percent: draftForm.commission_rate_percent.trim(),
            delivery_responsibility: draftForm.delivery_responsibility,
            fee_allocation: draftForm.fee_allocation,
            discount_funding: draftForm.discount_funding,
            discount_platform_share_percent: draftForm.discount_platform_share_percent.trim(),
            rounding_policy: draftForm.rounding_policy,
            effective_immediately: draftForm.effective_immediately,
            effective_from: draftForm.effective_immediately ? null : (draftForm.effective_from.trim() || null),
            effective_to: draftForm.effective_to.trim() || null,
            payout_evidence_ref: draftForm.payout_evidence_ref.trim(),
            payout_evidence_note: draftForm.payout_evidence_note.trim(),
            reason: draftForm.reason.trim(),
          },
        });
        return { ok: response.ok, status: response.status, code: errorCodeFromBody(error) };
      },
      ["Draft agreement created.", "تم حفظ مسودة الاتفاقية."],
    );
  };

  const handleUpdate = (item: TermsRecord) => {
    const d = getRowDraft(item);
    void runMutation(
      `update:${item.id}`,
      async csrfToken => {
        const { error, response } = await client.POST("/staff/terms/update", {
          params: { header: { "X-CSRFToken": csrfToken, "X-Identity-ID": session.id } },
          body: {
            grant_id: activeGrant.id,
            terms_id: item.id,
            revision: item.revision,
            commission_rate_percent: d.rate.trim(),
            rounding_policy: d.rounding,
            reason: d.updateReason.trim(),
          },
        });
        return { ok: response.ok, status: response.status, code: errorCodeFromBody(error) };
      },
      ["Draft updated; re-sign payout evidence before approval.", "تم تحديث المسودة؛ يرجى إعادة توقيع الإثبات قبل الاعتماد."],
    );
  };

  const handleSignOff = (item: TermsRecord) => {
    const d = getRowDraft(item);
    void runMutation(
      `sign:${item.id}`,
      async csrfToken => {
        const { error, response } = await client.POST("/staff/terms/sign-off", {
          params: { header: { "X-CSRFToken": csrfToken, "X-Identity-ID": session.id } },
          body: {
            grant_id: activeGrant.id,
            terms_id: item.id,
            revision: item.revision,
            payout_evidence_ref: d.evRef.trim(),
            payout_evidence_note: d.evNote.trim(),
            reason: d.signReason.trim(),
          },
        });
        return { ok: response.ok, status: response.status, code: errorCodeFromBody(error) };
      },
      ["Payout evidence signed off.", "تم توقيع إثبات الدفع."],
    );
  };

  const confirmApprove = () => {
    if (!pendingApprove) return;
    const { item, reason } = pendingApprove;
    void runMutation(
      `approve:${item.id}`,
      async csrfToken => {
        const { error, response } = await client.POST("/staff/terms/approve", {
          params: { header: { "X-CSRFToken": csrfToken, "X-Identity-ID": session.id } },
          body: {
            grant_id: activeGrant.id,
            terms_id: item.id,
            revision: item.revision,
            reason: reason.trim(),
          },
        });
        return { ok: response.ok, status: response.status, code: errorCodeFromBody(error) };
      },
      ["Agreement approved and locked as immutable.", "تم اعتماد الاتفاقية وتثبيتها."],
    );
  };

  const checkOrderEligibility = useCallback(
    async (reference: string) => {
      setCheckResult(null);
      setBusyKey(`check:${reference}`);
      try {
        const res = await client.GET("/staff/terms/settlement-check", {
          params: {
            header: { "X-Identity-ID": session.id },
            query: { reference },
          },
        });
        if (res.response.status === 401) {
          redirectToSignIn();
          return;
        }
        if (res.response.status === 403) {
          setPhase("denied");
          return;
        }
        if (res.response.ok && res.data) {
          setCheckResult({
            eligible: true,
            reference: res.data.reference,
            termsId: res.data.snapshot.terms_id,
          });
          return;
        }
        if (res.response.status === 409 && res.error && "reason" in res.error) {
          const reason = typeof res.error.reason === "string" ? res.error.reason : "settlement_ineligible";
          setCheckResult({ eligible: false, reference, reason });
          return;
        }
        const pair = ERROR_COPY[errorCodeFromBody(res.error)] ?? ERROR_COPY.invalid;
        setBanner({ kind: "error", en: pair[0], ar: pair[1] });
      } catch {
        setBanner({ kind: "uncertain" });
      } finally {
        setBusyKey(null);
      }
    },
    [session.id, redirectToSignIn],
  );

  if (!canFinance || phase === "denied") {
    return (
      <AccessDeniedState
        title={en ? "Finance permission required" : "مطلوب صلاحية المالية"}
        description={
          en
            ? "An MFA-verified platform session with finance access is required to inspect or manage commercial terms."
            : "يلزم توفر جلسة منصة موثّقة بالمصادقة الثنائية مع صلاحية المالية لعرض الشروط التجارية أو إدارتها."
        }
        code="forbidden"
        action={
          <Link href="/admin">
            <Button variant="outline" size="md" width="content">
              {en ? "Back to overview" : "العودة للنظرة العامة"}
            </Button>
          </Link>
        }
      />
    );
  }

  if (phase === "loading") {
    return <LoadingState label={en ? "Loading commercial terms…" : "جارٍ تحميل الشروط التجارية…"} rows={4} />;
  }

  if (phase === "error" || !termsData) {
    const pair = ERROR_COPY[errorCode] ?? [
      "Could not load commercial terms. Try again.",
      "تعذّر تحميل الشروط التجارية. حاول مرة أخرى.",
    ];
    return (
      <ErrorRetryState
        title={en ? "Unable to load terms" : "تعذّر تحميل الشروط"}
        description={en ? pair[0] : pair[1]}
        errorCode={errorCode}
        retryLabel={en ? "Retry" : "إعادة المحاولة"}
        onRetry={refresh}
      />
    );
  }

  const applicableId = termsData.applicable?.id ?? null;
  const termsColumns: DataTableColumn<TermsRecord>[] = [
    {
      key: "restaurant",
      header: en ? "Version / Restaurant" : "الإصدار / المطعم",
      rowHeader: true,
      cell: row => (
        <div className={styles.badges}>
          <LtrValue mono>{shortId(row.id)}</LtrValue>
          <LtrValue>{row.restaurant_slug}</LtrValue>
          {applicableId === row.id && (
            <StatusBadge tone="brand">{en ? "Applicable" : "سارية"}</StatusBadge>
          )}
        </div>
      ),
    },
    {
      key: "status",
      header: en ? "Status" : "الحالة",
      cell: row => (
        <div className={styles.badges}>
          <StatusBadge tone={row.status === "approved" ? "success" : "warning"}>
            {row.status === "approved"
              ? (en ? "Approved · Immutable" : "معتمدة · ثابتة")
              : (en ? `Draft · v${row.revision}` : `مسودة · v${row.revision}`)}
          </StatusBadge>
          <StatusBadge tone={row.payout_evidence_signed_off_at ? "success" : "error"}>
            {row.payout_evidence_signed_off_at
              ? (en ? "Signed off" : "موقّعة")
              : (en ? "Sign-off needed" : "بانتظار التوقيع")}
          </StatusBadge>
        </div>
      ),
    },
    {
      key: "rate",
      header: en ? "Rate & basis" : "النسبة والأساس",
      cell: row => (
        <LtrValue mono>
          {row.currency} · {row.commission_rate_percent}% · {row.commission_basis}
        </LtrValue>
      ),
    },
    {
      key: "policy",
      header: en ? "Delivery / Fee / Discount / Round" : "التوصيل / الرسوم / الخصم / التقريب",
      cell: row => (
        <LtrValue>
          {row.delivery_responsibility} · {row.fee_allocation} · {row.discount_funding} ({row.discount_platform_share_percent}%) · {row.rounding_policy}
        </LtrValue>
      ),
    },
    {
      key: "window",
      header: en ? "Effective window (UTC)" : "فترة السريان (UTC)",
      dir: "ltr",
      cell: row => (
        <LtrValue mono>
          {row.effective_immediately && !row.effective_from ? "Immediate" : fmtUtc(row.effective_from)} → {fmtUtc(row.effective_to)}
        </LtrValue>
      ),
    },
    {
      key: "evidence",
      header: en ? "Evidence & approved at" : "الإثبات والاعتماد",
      cell: row => (
        <div className={styles.badges}>
          <LtrValue mono>{row.payout_evidence_ref || "—"}</LtrValue>
          <span className={styles.meta}>
            <LtrValue mono>{fmtUtc(row.approved_at)}</LtrValue>
          </span>
        </div>
      ),
    },
  ];

  const orderColumns: DataTableColumn<TermsSnapshot>[] = [
    {
      key: "order",
      header: en ? "Order" : "الطلب",
      rowHeader: true,
      dir: "ltr",
      cell: row => <LtrValue mono>{row.reference}</LtrValue>,
    },
    {
      key: "eligibility",
      header: en ? "Settlement" : "التسوية",
      cell: row => (
        <StatusBadge tone={row.settlement_eligible ? "success" : "error"}>
          {row.settlement_eligible
            ? (en ? "Eligible" : "مؤهل")
            : `${en ? "Ineligible" : "غير مؤهل"}: ${row.ineligible_reason}`}
        </StatusBadge>
      ),
    },
    {
      key: "terms",
      header: en ? "Frozen version" : "الإصدار المجمّد",
      dir: "ltr",
      cell: row => <LtrValue mono>{shortId(row.terms_id)}</LtrValue>,
    },
    {
      key: "rate",
      header: en ? "Rate / Basis" : "النسبة / الأساس",
      dir: "ltr",
      cell: row =>
        row.commission_rate_percent ? (
          <LtrValue mono>
            {row.commission_rate_percent}% · {row.commission_basis}
          </LtrValue>
        ) : "—",
    },
    {
      key: "total",
      header: en ? "Total" : "الإجمالي",
      align: "end",
      cell: row => <Money value={row.total} currency={row.currency} />,
    },
    {
      key: "commission",
      header: en ? "Commission" : "العمولة",
      align: "end",
      cell: row => <Money value={row.platform_commission} currency={row.currency} fallback="—" />,
    },
    {
      key: "restNet",
      header: en ? "Restaurant net" : "صافي المطعم",
      align: "end",
      cell: row => <Money value={row.restaurant_net_amount} currency={row.currency} fallback="—" />,
    },
    {
      key: "platNet",
      header: en ? "Platform net" : "صافي المنصة",
      align: "end",
      cell: row => <Money value={row.platform_net_amount} currency={row.currency} fallback="—" />,
    },
    {
      key: "captured",
      header: en ? "Captured (UTC)" : "وقت الالتقاط (UTC)",
      dir: "ltr",
      cell: row => <LtrValue mono>{fmtUtc(row.captured_at)}</LtrValue>,
    },
    {
      key: "check",
      header: en ? "Verify" : "التحقق",
      cell: row => (
        <Button
          variant="outline"
          size="md"
          width="content"
          loading={busyKey === `check:${row.reference}`}
          onClick={() => void checkOrderEligibility(row.reference)}
        >
          {en ? "Check" : "فحص"}
        </Button>
      ),
    },
  ];

  const drafts = termsData.terms.filter(t => t.status === "draft");

  return (
    <div className={styles.stack}>
      <div className={styles.headerRow}>
        <div className={styles.headingBlock}>
          <h1 className={styles.title}>{en ? "Commercial terms" : "الشروط التجارية"}</h1>
          <p className={styles.subtitle}>
            {en
              ? "Prepare drafts, sign off payout evidence, compare effective windows, and verify historical order snapshots."
              : "إعداد المسودات وتوقيع إثبات الدفع ومقارنة فترات السريان والتحقق من لقطات الطلبات التاريخية."}
          </p>
        </div>
        <div className={styles.badges}>
          <Button variant="outline" size="md" width="content" onClick={refresh}>
            {en ? "Refresh" : "تحديث"}
          </Button>
          <a href={buildTermsHref(termsQuery, "/api/v1/staff/console/terms/list")} className={shellStyles.utilityLink}>
            {en ? "Terms JSON" : "الشروط (JSON)"}
          </a>
          <a href={buildTermsHref(ordersQuery, "/api/v1/staff/console/terms/orders")} className={shellStyles.utilityLink}>
            {en ? "Snapshots JSON" : "اللقطات (JSON)"}
          </a>
          <Link href="/api/v1/staff/console/terms?legacy=1" prefetch={false} className={shellStyles.utilityLink}>
            {en ? "Legacy view" : "الواجهة القديمة"}
          </Link>
        </div>
      </div>

      {hasInvalidParam && (
        <NoticeBanner tone="warning">
          {en
            ? "Unsupported query parameters were ignored; only safe filters are applied."
            : "تم تجاهل معلمات رابط غير مدعومة وتطبيق المرشحات الآمنة فقط."}
        </NoticeBanner>
      )}

      {banner?.kind === "success" && (
        <NoticeBanner tone="success">{en ? banner.en : banner.ar}</NoticeBanner>
      )}
      {banner?.kind === "error" && (
        <NoticeBanner tone="error">{en ? banner.en : banner.ar}</NoticeBanner>
      )}
      {banner?.kind === "conflict" && (
        <ConflictBanner
          title={en ? "Conflict detected" : "تم رصد تعارض"}
          description={en ? banner.en : banner.ar}
          actionLabel={en ? "Refresh data" : "تحديث البيانات"}
          onAction={refresh}
        />
      )}
      {banner?.kind === "uncertain" && (
        <NoticeBanner
          tone="warning"
          title={en ? "Write status uncertain" : "حالة الحفظ غير مؤكدة"}
          action={
            <Button variant="outline" size="md" width="content" onClick={refresh}>
              {en ? "Recheck now" : "إعادة الفحص"}
            </Button>
          }
        >
          {en
            ? "The server did not confirm the request. It was not retried automatically; refresh and verify version state before retrying."
            : "لم يؤكد الخادم الطلب ولم تتم إعادة إرساله تلقائيًا. حدّث الصفحة وتحقق من حالة الإصدار قبل إعادة المحاولة."}
        </NoticeBanner>
      )}

      <DetailGrid
        columns={3}
        items={[
          { key: "total", label: en ? "Total versions" : "إجمالي الإصدارات", value: termsData.summary.total },
          { key: "approved", label: en ? "Approved" : "معتمدة", value: termsData.summary.approved },
          {
            key: "draft",
            label: en ? "Drafts (awaiting sign-off)" : "مسودات (بانتظار التوقيع)",
            value: `${termsData.summary.draft} (${termsData.summary.pending_signoff})`,
          },
        ]}
      />

      <FilterBar
        ariaLabel={en ? "Filter terms and snapshots" : "تصفية الشروط واللقطات"}
        applyLabel={en ? "Apply" : "تطبيق"}
        clearLabel={en ? "Reset" : "إعادة تعيين"}
        onSubmit={() => router.push(buildTermsHref(filterInputs))}
        onReset={() => router.push("/admin/finance/terms")}
      >
        <FilterField id="f-rest" label={en ? "Restaurant" : "المطعم"}>
          <select
            id="f-rest"
            className={styles.select}
            value={filterInputs.restaurant_id}
            onChange={e => updateFilter({ restaurant_id: e.target.value })}
          >
            <option value="">{en ? "All restaurants" : "جميع المطاعم"}</option>
            {termsData.restaurants.map(r => (
              <option key={r.id} value={r.id}>
                {(en ? r.name_en : r.name_ar) || r.slug} ({r.slug})
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField id="f-curr" label={en ? "Currency" : "العملة"}>
          <select
            id="f-curr"
            className={styles.select}
            value={filterInputs.currency}
            onChange={e => updateFilter({ currency: e.target.value })}
          >
            <option value="">{en ? "All" : "الكل"}</option>
            {termsData.currencies.map(code => (
              <option key={code} value={code}>{code}</option>
            ))}
          </select>
        </FilterField>
        <FilterField id="f-status" label={en ? "Status" : "الحالة"}>
          <select
            id="f-status"
            className={styles.select}
            value={filterInputs.status}
            onChange={e => updateFilter({ status: e.target.value })}
          >
            <option value="">{en ? "All" : "الكل"}</option>
            <option value="draft">{en ? "Draft" : "مسودة"}</option>
            <option value="approved">{en ? "Approved" : "معتمدة"}</option>
          </select>
        </FilterField>
        <FilterField id="f-at" label={en ? "Applicable at (UTC ISO)" : "السريان في (UTC ISO)"}>
          <input
            id="f-at"
            dir="ltr"
            className={styles.input}
            placeholder="2027-01-15T00:00:00Z"
            value={filterInputs.at}
            onChange={e => updateFilter({ at: e.target.value })}
          />
        </FilterField>
        <FilterField id="f-ref" label={en ? "Order reference" : "مرجع الطلب"}>
          <input
            id="f-ref"
            dir="ltr"
            maxLength={24}
            className={styles.input}
            placeholder="BB-XXXXXXXX"
            value={filterInputs.reference}
            onChange={e => updateFilter({ reference: e.target.value })}
          />
        </FilterField>
        <FilterField id="f-elig" label={en ? "Eligibility" : "أهلية التسوية"}>
          <select
            id="f-elig"
            className={styles.select}
            value={filterInputs.settlement_eligible}
            onChange={e => updateFilter({ settlement_eligible: e.target.value })}
          >
            <option value="">{en ? "All" : "الكل"}</option>
            <option value="true">{en ? "Eligible" : "مؤهل"}</option>
            <option value="false">{en ? "Ineligible" : "غير مؤهل"}</option>
          </select>
        </FilterField>
      </FilterBar>

      {applied.at && (
        <NoticeBanner tone={termsData.applicable ? "info" : "warning"}>
          {termsData.applicable ? (
            <>
              {en ? "Applicable approved version at " : "النسخة المعتمدة السارية في "}
              <LtrValue mono>{fmtUtc(applied.at)}</LtrValue>:{" "}
              <LtrValue mono>{shortId(termsData.applicable.id)}</LtrValue> (
              <LtrValue mono>{termsData.applicable.commission_rate_percent}%</LtrValue>)
            </>
          ) : (
            <>
              {en ? "No approved agreement covers " : "لا توجد اتفاقية معتمدة تغطي "}
              <LtrValue mono>{fmtUtc(applied.at)}</LtrValue>.
            </>
          )}
        </NoticeBanner>
      )}

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>{en ? "Agreement versions" : "إصدارات الاتفاقيات"}</h2>
        {termsData.truncated && (
          <NoticeBanner tone="info">
            {en
              ? "Showing the latest 100 matching agreements. Narrow your filters to inspect more."
              : "يتم عرض أحدث 100 اتفاقية مطابقة. ضيّق المرشحات لعرض المزيد."}
          </NoticeBanner>
        )}
        <DataTable
          caption={en ? "Commercial terms versions" : "إصدارات الشروط التجارية"}
          hideCaptionVisually
          wide
          scrollHint={en ? "Scroll horizontally to compare all columns" : "مرّر أفقيًا لمقارنة جميع الأعمدة"}
          columns={termsColumns}
          rows={termsData.terms}
          getRowKey={r => r.id}
          emptyState={
            <EmptyState
              title={en ? "No terms versions found" : "لا توجد إصدارات شروط"}
              description={
                en
                  ? "Create a draft agreement below or adjust the active filters."
                  : "أنشئ مسودة اتفاقية أدناه أو عدّل المرشحات الحالية."
              }
            />
          }
        />
      </section>

      {drafts.length > 0 && (
        <section className={styles.section}>
          <h2 className={styles.sectionTitle}>{en ? "Draft approvals" : "إدارة المسودات والاعتماد"}</h2>
          {drafts.map(item => {
            const d = getRowDraft(item);
            return (
              <article key={item.id} className={styles.actionCard}>
                <div className={styles.actionHeader}>
                  <strong>
                    <LtrValue>{item.restaurant_slug}</LtrValue> · <LtrValue mono>{shortId(item.id)}</LtrValue> · v{item.revision}
                  </strong>
                  <div className={styles.badges}>
                    <StatusBadge tone={item.payout_evidence_signed_off_at ? "success" : "error"}>
                      {item.payout_evidence_signed_off_at
                        ? (en ? "Evidence signed off" : "تم توقيع الإثبات")
                        : (en ? "Evidence sign-off required" : "مطلوب توقيع الإثبات")}
                    </StatusBadge>
                  </div>
                </div>
                <div className={styles.actionGrid}>
                  <form
                    className={styles.inlineForm}
                    onSubmit={e => {
                      e.preventDefault();
                      handleUpdate(item);
                    }}
                  >
                    <h3 className={styles.inlineTitle}>{en ? "Update draft" : "تحديث المسودة"}</h3>
                    <FormField id={`rate-${item.id}`} label={en ? "Rate (%)" : "النسبة (%)"}>
                      {p => (
                        <input
                          {...p}
                          dir="ltr"
                          className={styles.input}
                          value={d.rate}
                          onChange={e => patchRowDraft(item.id, { rate: e.target.value })}
                        />
                      )}
                    </FormField>
                    <FormField id={`round-${item.id}`} label={en ? "Rounding" : "التقريب"}>
                      {p => (
                        <select
                          {...p}
                          className={styles.select}
                          value={d.rounding}
                          onChange={e => patchRowDraft(item.id, { rounding: e.target.value as TermsRoundingPolicy })}
                        >
                          {(["HALF_EVEN", "HALF_UP", "DOWN", "HALF_DOWN"] as const).map(v => (
                            <option key={v} value={v}>{v}</option>
                          ))}
                        </select>
                      )}
                    </FormField>
                    <FormField id={`up-reason-${item.id}`} label={en ? "Update reason" : "سبب التعديل"} required>
                      {p => (
                        <input
                          {...p}
                          className={styles.input}
                          maxLength={500}
                          value={d.updateReason}
                          onChange={e => patchRowDraft(item.id, { updateReason: e.target.value })}
                        />
                      )}
                    </FormField>
                    <Button type="submit" variant="secondary" size="md" width="content" loading={busyKey === `update:${item.id}`}>
                      {en ? "Update draft" : "تحديث المسودة"}
                    </Button>
                  </form>

                  <form
                    className={styles.inlineForm}
                    onSubmit={e => {
                      e.preventDefault();
                      handleSignOff(item);
                    }}
                  >
                    <h3 className={styles.inlineTitle}>{en ? "Sign off evidence" : "توقيع إثبات الدفع"}</h3>
                    <FormField id={`ev-ref-${item.id}`} label={en ? "Evidence reference" : "مرجع الإثبات"} required>
                      {p => (
                        <input
                          {...p}
                          dir="ltr"
                          className={styles.input}
                          maxLength={255}
                          value={d.evRef}
                          onChange={e => patchRowDraft(item.id, { evRef: e.target.value })}
                        />
                      )}
                    </FormField>
                    <FormField id={`ev-note-${item.id}`} label={en ? "Evidence note" : "ملاحظة الإثبات"}>
                      {p => (
                        <input
                          {...p}
                          className={styles.input}
                          maxLength={500}
                          value={d.evNote}
                          onChange={e => patchRowDraft(item.id, { evNote: e.target.value })}
                        />
                      )}
                    </FormField>
                    <FormField id={`sign-reason-${item.id}`} label={en ? "Sign-off reason" : "سبب التوقيع"} required>
                      {p => (
                        <input
                          {...p}
                          className={styles.input}
                          maxLength={500}
                          value={d.signReason}
                          onChange={e => patchRowDraft(item.id, { signReason: e.target.value })}
                        />
                      )}
                    </FormField>
                    <Button type="submit" variant="secondary" size="md" width="content" loading={busyKey === `sign:${item.id}`}>
                      {en ? "Sign off" : "توقيع الإثبات"}
                    </Button>
                  </form>

                  <form
                    className={styles.inlineForm}
                    onSubmit={e => {
                      e.preventDefault();
                      setPendingApprove({ item, reason: d.approveReason });
                    }}
                  >
                    <h3 className={styles.inlineTitle}>{en ? "Approve & lock" : "اعتماد وتثبيت"}</h3>
                    <p className={styles.meta}>
                      {en
                        ? "Approved terms become permanently immutable and apply to future checkout snapshots."
                        : "تصبح الشروط المعتمدة غير قابلة للتعديل وتُطبق على الطلبات المستقبلية."}
                    </p>
                    <FormField id={`app-reason-${item.id}`} label={en ? "Approval reason" : "سبب الاعتماد"} required>
                      {p => (
                        <input
                          {...p}
                          className={styles.input}
                          maxLength={500}
                          value={d.approveReason}
                          onChange={e => patchRowDraft(item.id, { approveReason: e.target.value })}
                        />
                      )}
                    </FormField>
                    <Button
                      type="submit"
                      variant="primary"
                      size="md"
                      width="content"
                      loading={busyKey === `approve:${item.id}`}
                    >
                      {en ? "Approve terms" : "اعتماد الشروط"}
                    </Button>
                  </form>
                </div>
              </article>
            );
          })}
        </section>
      )}

      <FormCard
        title={en ? "New draft agreement" : "مسودة اتفاقية جديدة"}
        description={
          en
            ? "New drafts require payout evidence sign-off before they can be approved."
            : "تتطلب المسودات الجديدة توقيع إثبات الدفع قبل الاعتماد."
        }
        busy={busyKey === "create"}
        onSubmit={handleCreate}
        actions={
          <Button type="submit" variant="primary" size="md" width="content" loading={busyKey === "create"}>
            {en ? "Create draft" : "إنشاء مسودة"}
          </Button>
        }
      >
        <FormField id="c-rest" label={en ? "Restaurant" : "المطعم"} required>
          {p => (
            <select
              {...p}
              className={styles.select}
              value={draftForm.restaurant_id}
              onChange={e => setDraftForm(f => ({ ...f, restaurant_id: e.target.value }))}
            >
              {termsData.restaurants.map(r => (
                <option key={r.id} value={r.id}>
                  {(en ? r.name_en : r.name_ar) || r.slug} ({r.slug})
                </option>
              ))}
            </select>
          )}
        </FormField>
        <FormField id="c-curr" label={en ? "Currency" : "العملة"} required>
          {p => (
            <select
              {...p}
              className={styles.select}
              value={draftForm.currency}
              onChange={e => setDraftForm(f => ({ ...f, currency: e.target.value }))}
            >
              {termsData.currencies.map(code => (
                <option key={code} value={code}>{code}</option>
              ))}
            </select>
          )}
        </FormField>
        <FormField id="c-basis" label={en ? "Commission basis" : "أساس العمولة"} required>
          {p => (
            <select
              {...p}
              className={styles.select}
              value={draftForm.commission_basis}
              onChange={e => setDraftForm(f => ({ ...f, commission_basis: e.target.value as TermsCommissionBasis }))}
            >
              <option value="merchandise_subtotal">merchandise_subtotal</option>
              <option value="net_merchandise">net_merchandise</option>
              <option value="subtotal_plus_fee">subtotal_plus_fee</option>
            </select>
          )}
        </FormField>
        <FormField id="c-rate" label={en ? "Commission rate (%)" : "نسبة العمولة (%)"} required>
          {p => (
            <input
              {...p}
              dir="ltr"
              inputMode="decimal"
              className={styles.input}
              value={draftForm.commission_rate_percent}
              onChange={e => setDraftForm(f => ({ ...f, commission_rate_percent: e.target.value }))}
            />
          )}
        </FormField>
        <FormField id="c-del" label={en ? "Delivery responsibility" : "مسؤولية التوصيل"} required>
          {p => (
            <select
              {...p}
              className={styles.select}
              value={draftForm.delivery_responsibility}
              onChange={e => setDraftForm(f => ({ ...f, delivery_responsibility: e.target.value as TermsDeliveryResp }))}
            >
              <option value="merchant">merchant</option>
              <option value="platform">platform</option>
              <option value="fulfillment_mode">fulfillment_mode</option>
            </select>
          )}
        </FormField>
        <FormField id="c-fee" label={en ? "Fee allocation" : "توزيع الرسوم"} required>
          {p => (
            <select
              {...p}
              className={styles.select}
              value={draftForm.fee_allocation}
              onChange={e => setDraftForm(f => ({ ...f, fee_allocation: e.target.value as TermsFeeAllocation }))}
            >
              <option value="delivery_owner">delivery_owner</option>
              <option value="platform">platform</option>
              <option value="restaurant">restaurant</option>
              <option value="driver">driver</option>
            </select>
          )}
        </FormField>
        <FormField id="c-disc" label={en ? "Discount funding" : "تمويل الخصم"} required>
          {p => (
            <select
              {...p}
              className={styles.select}
              value={draftForm.discount_funding}
              onChange={e => {
                const next = e.target.value as TermsDiscountFunding;
                const share = next === "platform" ? "100.0000" : next === "restaurant" ? "0.0000" : "50.0000";
                setDraftForm(f => ({ ...f, discount_funding: next, discount_platform_share_percent: share }));
              }}
            >
              <option value="restaurant">restaurant</option>
              <option value="platform">platform</option>
              <option value="shared">shared</option>
            </select>
          )}
        </FormField>
        <FormField id="c-share" label={en ? "Platform discount share (%)" : "حصة المنصة من الخصم (%)"}>
          {p => (
            <input
              {...p}
              dir="ltr"
              inputMode="decimal"
              className={styles.input}
              value={draftForm.discount_platform_share_percent}
              onChange={e => setDraftForm(f => ({ ...f, discount_platform_share_percent: e.target.value }))}
            />
          )}
        </FormField>
        <FormField id="c-round" label={en ? "Rounding policy" : "سياسة التقريب"} required>
          {p => (
            <select
              {...p}
              className={styles.select}
              value={draftForm.rounding_policy}
              onChange={e => setDraftForm(f => ({ ...f, rounding_policy: e.target.value as TermsRoundingPolicy }))}
            >
              {(["HALF_EVEN", "HALF_UP", "DOWN", "HALF_DOWN"] as const).map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>
          )}
        </FormField>
        <FormField id="c-from" label={en ? "Effective from (UTC ISO)" : "بدء السريان (UTC ISO)"}>
          {p => (
            <input
              {...p}
              dir="ltr"
              disabled={draftForm.effective_immediately}
              className={styles.input}
              placeholder="2027-01-01T00:00:00Z"
              value={draftForm.effective_from}
              onChange={e => setDraftForm(f => ({ ...f, effective_from: e.target.value }))}
            />
          )}
        </FormField>
        <FormField id="c-to" label={en ? "Effective to (UTC ISO, optional)" : "انتهاء السريان (UTC ISO، اختياري)"}>
          {p => (
            <input
              {...p}
              dir="ltr"
              className={styles.input}
              placeholder="2028-01-01T00:00:00Z"
              value={draftForm.effective_to}
              onChange={e => setDraftForm(f => ({ ...f, effective_to: e.target.value }))}
            />
          )}
        </FormField>
        <label className={styles.checkboxRow}>
          <input
            type="checkbox"
            className={styles.checkbox}
            checked={draftForm.effective_immediately}
            onChange={e => setDraftForm(f => ({ ...f, effective_immediately: e.target.checked }))}
          />
          {en ? "Activate immediately on approval" : "التفعيل فور الاعتماد"}
        </label>
        <FormField id="c-ev-ref" label={en ? "Evidence ref (optional)" : "مرجع الإثبات (اختياري)"}>
          {p => (
            <input
              {...p}
              dir="ltr"
              maxLength={255}
              className={styles.input}
              value={draftForm.payout_evidence_ref}
              onChange={e => setDraftForm(f => ({ ...f, payout_evidence_ref: e.target.value }))}
            />
          )}
        </FormField>
        <FormField id="c-reason" label={en ? "Reason" : "السبب"} required span="full">
          {p => (
            <input
              {...p}
              maxLength={500}
              className={styles.input}
              value={draftForm.reason}
              onChange={e => setDraftForm(f => ({ ...f, reason: e.target.value }))}
            />
          )}
        </FormField>
      </FormCard>

      <section className={styles.section}>
        <h2 className={styles.sectionTitle}>{en ? "Checkout terms snapshots" : "لقطات الشروط عند الطلب"}</h2>
        {checkResult && (
          <NoticeBanner tone={checkResult.eligible ? "success" : "warning"}>
            <LtrValue mono>{checkResult.reference}</LtrValue>{" "}
            {checkResult.eligible ? (
              <>
                {en ? "is eligible for settlement (version " : "مؤهل للتسوية (الإصدار "}
                <LtrValue mono>{shortId(checkResult.termsId)}</LtrValue>)
              </>
            ) : (
              <>
                {en ? "is ineligible for settlement: " : "غير مؤهل للتسوية: "}
                <LtrValue mono>{checkResult.reason}</LtrValue>
              </>
            )}
          </NoticeBanner>
        )}
        <DataTable
          caption={en ? "Order terms snapshots" : "لقطات شروط الطلبات"}
          hideCaptionVisually
          wide
          scrollHint={en ? "Scroll horizontally to see all snapshot columns" : "مرّر أفقيًا لعرض جميع الأعمدة"}
          columns={orderColumns}
          rows={orders}
          getRowKey={o => o.order_id}
          emptyState={
            <EmptyState
              title={en ? "No order snapshots match" : "لا توجد لقطات طلبات مطابقة"}
              description={
                en
                  ? "Orders capture frozen terms at checkout."
                  : "تُجمّد الشروط تلقائيًا لكل طلب عند إتمام الشراء."
              }
            />
          }
        />
      </section>

      <ConfirmDialog
        open={pendingApprove !== null}
        role="alertdialog"
        variant="primary"
        title={en ? "Approve and lock agreement?" : "اعتماد وتثبيت الاتفاقية؟"}
        description={
          en
            ? "Approved terms become permanently immutable and cannot be edited retroactively."
            : "تصبح الاتفاقية المعتمدة غير قابلة للتعديل نهائيًا ولا يمكن تغييرها بأثر رجعي."
        }
        confirmLabel={en ? "Approve terms" : "اعتماد الشروط"}
        cancelLabel={en ? "Cancel" : "إلغاء"}
        closeAriaLabel={en ? "Close dialog" : "إغلاق النافذة"}
        busy={pendingApprove !== null && busyKey === `approve:${pendingApprove.item.id}`}
        onConfirm={confirmApprove}
        onClose={() => setPendingApprove(null)}
      />
    </div>
  );
}
