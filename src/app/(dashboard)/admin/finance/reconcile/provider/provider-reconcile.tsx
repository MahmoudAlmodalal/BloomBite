"use client";

import createClient from "openapi-fetch";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import type { components, paths } from "@/lib/api.generated";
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
import { FormCard, FormField } from "@/components/dashboard/form";
import { dashboardPathFromLocation } from "@/components/dashboard/paths";
import { DataTable, type DataTableColumn } from "@/components/dashboard/table";
import styles from "./provider-reconcile.module.css";

type ReconResponse = components["schemas"]["ProviderReconResponse"];
type ReconRecord = components["schemas"]["ProviderReconRecord"];
type ReconReport = components["schemas"]["ProviderReconReport"];
type ReconUnreported = components["schemas"]["ProviderReconUnreportedItem"];
type ReconCurrencyTotals = components["schemas"]["ProviderReconCurrencyTotals"];
type ReconImportRow = components["schemas"]["ProviderReconImportRow"];
type ReconDecision = components["schemas"]["ProviderReconResolutionChoice"];
type ReconStatusFilter = components["schemas"]["ProviderReconStatusFilter"];
type ReconRecordType = components["schemas"]["ProviderReconRecordType"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const BASE_PATH = "/admin/finance/reconcile/provider";
const LEGACY_URL = "/api/v1/staff/console/provider";
const ALLOWED_PARAMS = new Set([
  "start",
  "end",
  "currency",
  "status",
  "record_type",
  "reference",
  "report_id",
  "page",
]);

const STATUS_LABELS: Record<string, [string, string]> = {
  matched: ["Matched", "مطابق"],
  missing: ["Missing", "مفقود"],
  duplicated: ["Duplicated", "مكرر"],
  mismatched: ["Mismatched", "غير مطابق"],
  disputed: ["Disputed", "متنازع عليه"],
  unresolved: ["Unresolved", "غير محلول"],
  resolved: ["Resolved", "محلول"],
};

const TYPE_LABELS: Record<string, [string, string]> = {
  payment: ["Payment", "دفعة"],
  refund: ["Refund", "استرداد"],
};

const DECISION_LABELS: Record<ReconDecision, [string, string]> = {
  release: ["Release payout", "السماح بالصرف"],
  dismiss: ["Dismiss record", "استبعاد السجل"],
  hold: ["Keep held / dispute", "إبقاء التعليق / نزاع"],
};

const DETAIL_LABELS: Record<string, [string, string]> = {
  amount_mismatch: ["Amount mismatch", "اختلاف المبلغ"],
  currency_mismatch: ["Currency mismatch", "اختلاف العملة"],
  missing_from_report: ["Missing from report", "مفقود من التقرير"],
  missing_local: ["Missing in payment timeline", "غير موجود في سجل الدفع"],
  duplicate_in_report: ["Duplicate line in report", "سطر مكرر في التقرير"],
  duplicate_prior_report: ["Already reported previously", "مسجل في تقرير سابق"],
  provider_disputed: ["Disputed by provider", "متنازع عليه لدى المزود"],
  payment_event_review: ["Payment event needs review", "حدث دفع يحتاج مراجعة"],
  status_mismatch: ["Status mismatch", "اختلاف الحالة"],
  order_attempt_mismatch: ["Order and attempt disagree", "تعارض الطلب مع المحاولة"],
  unexpected_cod: ["Unexpected cash-on-delivery reference", "مرجع دفع عند الاستلام غير متوقع"],
  wrong_record_type: ["Record type mismatch", "اختلاف نوع السجل"],
};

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
};

function labelPair(map: Record<string, [string, string]>, key: string, en: boolean): string {
  const pair = map[key];
  return pair ? (en ? pair[0] : pair[1]) : key;
}

function statusTone(status: string): StatusTone {
  if (status === "matched" || status === "resolved") return "success";
  if (status === "disputed" || status === "mismatched" || status === "missing") return "error";
  return "warning";
}

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function errorMessage(code: string, en: boolean): string {
  const messages: Record<string, [string, string]> = {
    invalid: ["Check the submitted fields.", "تحقق من الحقول المرسلة."],
    invalid_query: ["Unsupported or duplicate query parameters.", "معاملات البحث غير مدعومة أو مكررة."],
    invalid_records: ["Check the provider report JSON records.", "تحقق من بيانات تقرير المزود بصيغة JSON."],
    report_conflict: [
      "This report key already exists with different content.",
      "مفتاح التقرير موجود مسبقًا بمحتوى مختلف.",
    ],
    record_not_found: ["Provider record not found.", "سجل المزود غير موجود."],
    stale_revision: [
      "This record changed. Refresh before retrying.",
      "تم تعديل السجل. حدّث الصفحة قبل إعادة المحاولة.",
    ],
    already_resolved: [
      "This record is already matched or resolved.",
      "هذا السجل مطابق أو محلول بالفعل.",
    ],
    conflict: ["Conflict detected. Refresh and review first.", "حدث تعارض. حدّث الصفحة وراجع أولًا."],
    retry: ["Concurrent update detected. Refresh and retry.", "حدث تحديث متزامن. حدّث الصفحة وأعد المحاولة."],
    forbidden: [
      "You do not have permission to access provider reconciliation.",
      "ليست لديك صلاحية للوصول إلى مطابقة مزود الدفع.",
    ],
  };
  const pair = messages[code];
  return pair
    ? en
      ? pair[0]
      : pair[1]
    : en
      ? "Could not load provider reconciliation. Retry in a moment."
      : "تعذّر تحميل مطابقة مزود الدفع. أعد المحاولة بعد قليل.";
}

type FilterState = {
  start: string;
  end: string;
  currency: string;
  status: string;
  record_type: string;
  reference: string;
  report_id: string;
  page: string;
};

function buildHref(base: string, filters: Partial<FilterState>): string {
  const sp = new URLSearchParams();
  for (const key of ALLOWED_PARAMS) {
    const val = filters[key as keyof FilterState];
    if (!val) continue;
    if (key === "page" && val === "1") continue;
    sp.set(key, val);
  }
  const qs = sp.toString();
  return qs ? `${base}?${qs}` : base;
}

type ResolveDraft = {
  decision: ReconDecision;
  evidence: string;
  reason: string;
};

type TotalsRow = ReconCurrencyTotals & { currency: string };

type ActionBanner =
  | { kind: "notice"; tone: "success" | "warning" | "info"; text: string }
  | { kind: "conflict"; code: string }
  | { kind: "error"; text: string };

type PendingResolve = {
  recordId: string;
  revision: number;
  providerRef: string;
  decision: ReconDecision;
  evidence: string;
  reason: string;
};

async function fetchCsrfToken(): Promise<string> {
  const res = await fetch("/api/v1/auth/csrf", {
    method: "GET",
    credentials: "same-origin",
    cache: "no-store",
  });
  if (!res.ok) throw new RequestError(res.status, "csrf_failed");
  const json = (await res.json()) as { csrfToken?: string };
  if (!json.csrfToken) throw new RequestError(500, "csrf_failed");
  return json.csrfToken;
}

export function ProviderReconcile() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const rawSearch = searchParams.toString();
  const { session, activeGrant, scopeKey, reads, en } = useAdminShell();
  const canAccess = Boolean(activeGrant.provider_reconcile);
  const idPrefix = useId();

  const currentFilters = useMemo<FilterState>(
    () => ({
      start: searchParams.get("start") ?? "",
      end: searchParams.get("end") ?? "",
      currency: searchParams.get("currency") ?? "",
      status: searchParams.get("status") ?? "",
      record_type: searchParams.get("record_type") ?? "",
      reference: searchParams.get("reference") ?? "",
      report_id: searchParams.get("report_id") ?? "",
      page: searchParams.get("page") ?? "1",
    }),
    [searchParams],
  );

  const hasInvalidQueryParam = useMemo(() => {
    const keys = [...searchParams.keys()];
    return (
      keys.some(k => !ALLOWED_PARAMS.has(k)) ||
      new Set(keys).size !== keys.length
    );
  }, [searchParams]);

  const [phase, setPhase] = useState<"loading" | "ready" | "denied" | "error">("loading");
  const [data, setData] = useState<ReconResponse | null>(null);
  const [loadErrorCode, setLoadErrorCode] = useState("failed");
  const [reloadTick, setReloadTick] = useState(0);
  const [banner, setBanner] = useState<ActionBanner | null>(null);

  const [filterDraft, setFilterDraft] = useState<{ key: string; value: FilterState }>({
    key: rawSearch,
    value: currentFilters,
  });
  const activeFilterDraft = filterDraft.key === rawSearch ? filterDraft.value : currentFilters;

  const [importForm, setImportForm] = useState({
    start: currentFilters.start,
    end: currentFilters.end,
    currency: currentFilters.currency || "ILS",
    report_key: "",
    provider_name: "simulator",
    records_json: "",
  });
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const [drafts, setDrafts] = useState<Record<string, ResolveDraft>>({});
  const [resolveErrors, setResolveErrors] = useState<Record<string, string>>({});
  const [busyRecordId, setBusyRecordId] = useState<string | null>(null);
  const [pendingResolve, setPendingResolve] = useState<PendingResolve | null>(null);
  const requestVersionRef = useRef(0);

  const handleUnauthorized = useCallback(() => {
    clearDevice();
    const returnTo = dashboardPathFromLocation(
      window.location.pathname,
      window.location.search,
      "/admin",
    );
    window.location.replace(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  }, []);

  const refresh = useCallback(() => {
    setReloadTick(t => t + 1);
  }, []);

  useEffect(() => {
    if (!canAccess) return;
    const version = ++requestVersionRef.current;
    const controller = new AbortController();
    const queryKey = `provider-recon:${rawSearch || "default"}:${reloadTick}`;

    const run = async () => {
      setPhase("loading");
      try {
        let payload: ReconResponse;
        if (hasInvalidQueryParam) {
          const res = await fetch(`/api/v1/staff/provider-reconciliation?${rawSearch}`, {
            method: "GET",
            credentials: "same-origin",
            cache: "no-store",
            headers: { "X-Identity-ID": String(session.id) },
            signal: controller.signal,
          });
          const json = (await res.json().catch(() => null)) as unknown;
          if (!res.ok) throw new RequestError(res.status, errorCodeFromBody(json));
          payload = json as ReconResponse;
        } else {
          const query: NonNullable<
            paths["/staff/provider-reconciliation"]["get"]["parameters"]["query"]
          > = {};
          if (currentFilters.start) query.start = currentFilters.start;
          if (currentFilters.end) query.end = currentFilters.end;
          if (currentFilters.currency) query.currency = currentFilters.currency;
          if (currentFilters.status) query.status = currentFilters.status as ReconStatusFilter;
          if (currentFilters.record_type) query.record_type = currentFilters.record_type as ReconRecordType;
          if (currentFilters.reference) query.reference = currentFilters.reference;
          if (currentFilters.report_id) query.report_id = currentFilters.report_id;
          const parsedPage = Number.parseInt(currentFilters.page, 10);
          if (Number.isFinite(parsedPage) && parsedPage >= 1) query.page = parsedPage;

          payload = await reads.read(
            scopeKey,
            queryKey,
            async signal => {
              const { data: body, error, response } = await client.GET(
                "/staff/provider-reconciliation",
                {
                  params: { query },
                  headers: { "X-Identity-ID": String(session.id) },
                  signal,
                },
              );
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
        setData(payload);
        setPhase("ready");
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted || version !== requestVersionRef.current) {
          return;
        }
        if (err instanceof RequestError) {
          if (err.status === 401) {
            handleUnauthorized();
            return;
          }
          if (err.status === 403) {
            setLoadErrorCode(err.message);
            setPhase("denied");
            return;
          }
          setLoadErrorCode(err.message);
        } else {
          setLoadErrorCode("unavailable");
        }
        setPhase("error");
      }
    };

    void run();
    return () => {
      controller.abort();
    };
  }, [
    canAccess,
    hasInvalidQueryParam,
    rawSearch,
    currentFilters,
    reloadTick,
    reads,
    scopeKey,
    session.id,
    handleUnauthorized,
  ]);

  const updateFilterDraft = (patch: Partial<FilterState>) => {
    setFilterDraft({ key: rawSearch, value: { ...activeFilterDraft, ...patch } });
  };

  const handleFilterSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBanner(null);
    router.push(
      buildHref(BASE_PATH, {
        ...activeFilterDraft,
        currency: activeFilterDraft.currency.trim().toUpperCase(),
        reference: activeFilterDraft.reference.trim(),
        page: "1",
      }),
    );
  };

  const handleClearFilters = () => {
    setBanner(null);
    router.push(BASE_PATH);
  };

  const handleImportSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setImportError(null);
    setBanner(null);
    let parsedRecords: unknown;
    try {
      parsedRecords = JSON.parse(importForm.records_json);
    } catch {
      setImportError(errorMessage("invalid_records", en));
      return;
    }
    if (!Array.isArray(parsedRecords)) {
      setImportError(errorMessage("invalid_records", en));
      return;
    }
    setImporting(true);
    try {
      const csrfToken = await fetchCsrfToken();
      const body: paths["/staff/provider-reconciliation/import"]["post"]["requestBody"]["content"]["application/json"] = {
        grant_id: activeGrant.id,
        start: importForm.start.trim(),
        end: importForm.end.trim(),
        currency: importForm.currency.trim().toUpperCase(),
        records: parsedRecords as ReconImportRow[],
      };
      if (importForm.report_key.trim()) body.report_key = importForm.report_key.trim();
      if (importForm.provider_name.trim()) body.provider_name = importForm.provider_name.trim();

      const { data: respData, error, response } = await client.POST(
        "/staff/provider-reconciliation/import",
        {
          params: {
            header: {
              "X-CSRFToken": csrfToken,
              "X-Identity-ID": session.id,
            },
          },
          body,
        },
      );
      if (response.status === 401) {
        handleUnauthorized();
        return;
      }
      if (response.status === 409) {
        setBanner({ kind: "conflict", code: errorCodeFromBody(error) });
        return;
      }
      if (response.status >= 500) {
        setBanner({
          kind: "notice",
          tone: "warning",
          text: en
            ? "Import result is uncertain. Refresh imported reports and records before retrying."
            : "نتيجة الاستيراد غير مؤكدة. حدّث التقارير والسجلات قبل إعادة المحاولة.",
        });
        return;
      }
      if (!response.ok || !respData) {
        setImportError(errorMessage(errorCodeFromBody(error), en));
        return;
      }
      setData(respData);
      setPhase("ready");
      setBanner({
        kind: "notice",
        tone: "success",
        text:
          respData.notice === "reprocessed"
            ? en
              ? "Report already processed; totals unchanged."
              : "تمت معالجة التقرير مسبقًا؛ الإجماليات دون تغيير."
            : en
              ? "Report imported and reconciled."
              : "تم استيراد التقرير ومطابقته.",
      });
      setImportForm(prev => ({ ...prev, records_json: "" }));
      router.replace(
        buildHref(BASE_PATH, {
          start: currentFilters.start,
          end: currentFilters.end,
          currency: currentFilters.currency,
          report_id: respData.report.id,
          page: "1",
        }),
      );
    } catch (err) {
      if (isAbortError(err)) return;
      setBanner({
        kind: "notice",
        tone: "warning",
        text: en
          ? "Network error while importing. Recheck imported reports before retrying."
          : "خطأ في الشبكة أثناء الاستيراد. أعد فحص التقارير المستوردة قبل إعادة المحاولة.",
      });
    } finally {
      setImporting(false);
    }
  };

  const getDraft = useCallback(
    (recordId: string): ResolveDraft =>
      drafts[recordId] ?? { decision: "hold", evidence: "", reason: "" },
    [drafts],
  );

  const updateResolveDraft = (recordId: string, patch: Partial<ResolveDraft>) => {
    setDrafts(prev => {
      const existing = prev[recordId] ?? { decision: "hold", evidence: "", reason: "" };
      return { ...prev, [recordId]: { ...existing, ...patch } };
    });
  };

  const executeResolve = useCallback(
    async (pending: PendingResolve) => {
      setPendingResolve(null);
      setBusyRecordId(pending.recordId);
      setBanner(null);
      setResolveErrors(prev => {
        const next = { ...prev };
        delete next[pending.recordId];
        return next;
      });
      try {
        const csrfToken = await fetchCsrfToken();
        const { data: respData, error, response } = await client.POST(
          "/staff/provider-reconciliation/resolve",
          {
            params: {
              query: {
                ...(currentFilters.start ? { start: currentFilters.start } : {}),
                ...(currentFilters.end ? { end: currentFilters.end } : {}),
                ...(currentFilters.currency ? { currency: currentFilters.currency } : {}),
                ...(currentFilters.status
                  ? { status: currentFilters.status as ReconStatusFilter }
                  : {}),
                ...(currentFilters.record_type
                  ? { record_type: currentFilters.record_type as ReconRecordType }
                  : {}),
                ...(currentFilters.reference ? { reference: currentFilters.reference } : {}),
                ...(currentFilters.report_id ? { report_id: currentFilters.report_id } : {}),
                ...(currentFilters.page && currentFilters.page !== "1"
                  ? { page: Number(currentFilters.page) }
                  : {}),
              },
              header: {
                "X-CSRFToken": csrfToken,
                "X-Identity-ID": session.id,
              },
            },
            body: {
              grant_id: activeGrant.id,
              record_id: pending.recordId,
              revision: pending.revision,
              decision: pending.decision,
              evidence: pending.evidence,
              reason: pending.reason,
            },
          },
        );
        if (response.status === 401) {
          handleUnauthorized();
          return;
        }
        if (response.status === 409) {
          setBanner({ kind: "conflict", code: errorCodeFromBody(error) });
          return;
        }
        if (response.status >= 500) {
          setBanner({
            kind: "notice",
            tone: "warning",
            text: en
              ? "Decision status is uncertain. Refresh records before retrying."
              : "حالة القرار غير مؤكدة. حدّث السجلات قبل إعادة المحاولة.",
          });
          return;
        }
        if (!response.ok || !respData) {
          setResolveErrors(prev => ({
            ...prev,
            [pending.recordId]: errorMessage(errorCodeFromBody(error), en),
          }));
          return;
        }
        setData(respData);
        setPhase("ready");
        setDrafts(prev => {
          const next = { ...prev };
          delete next[pending.recordId];
          return next;
        });
        setBanner({
          kind: "notice",
          tone: "success",
          text: en ? "Decision recorded." : "تم تسجيل القرار.",
        });
      } catch (err) {
        if (isAbortError(err)) return;
        setBanner({
          kind: "notice",
          tone: "warning",
          text: en
            ? "Network error while recording decision. Refresh records before retrying."
            : "خطأ في الشبكة أثناء تسجيل القرار. حدّث السجلات قبل إعادة المحاولة.",
        });
      } finally {
        setBusyRecordId(null);
      }
    },
    [activeGrant.id, currentFilters, en, handleUnauthorized, session.id],
  );

  const handleResolveSubmit = (event: FormEvent<HTMLFormElement>, record: ReconRecord) => {
    event.preventDefault();
    const draft = getDraft(record.id);
    const evidence = draft.evidence.trim();
    const reason = draft.reason.trim();
    if (!evidence || !reason || evidence.length > 255 || reason.length > 500) {
      setResolveErrors(prev => ({
        ...prev,
        [record.id]: en
          ? "Enter evidence reference (up to 255 chars) and reason (up to 500 chars)."
          : "أدخل مرجع الإثبات (حتى 255 حرفًا) والسبب (حتى 500 حرف).",
      }));
      return;
    }
    const pending: PendingResolve = {
      recordId: record.id,
      revision: record.revision,
      providerRef: record.provider_reference,
      decision: draft.decision,
      evidence,
      reason,
    };
    if (draft.decision === "release" || draft.decision === "dismiss") {
      setPendingResolve(pending);
    } else {
      void executeResolve(pending);
    }
  };

  if (!canAccess) {
    return (
      <AccessDeniedState
        title={
          en
            ? "Provider reconciliation permission required"
            : "يتطلب صلاحية مطابقة مزود الدفع"
        }
        description={
          en
            ? "Ask a platform administrator to grant provider reconciliation access."
            : "اطلب من مسؤول المنصة منحك صلاحية مطابقة مزود الدفع."
        }
        code="provider_reconcile"
      />
    );
  }

  const legacyBaseHref = buildHref(data?.legacy_url ?? LEGACY_URL, currentFilters);
  const [legacyPath, legacyQuery = ""] = legacyBaseHref.split("?");
  const legacyParams = new URLSearchParams(legacyQuery);
  const jsonParams = new URLSearchParams(legacyQuery);
  jsonParams.set("format", "json");
  legacyParams.set("legacy", "1");
  const legacyHref = `${legacyPath}?${legacyParams.toString()}`;

  const totalsRows: TotalsRow[] = data
    ? Object.entries(data.totals_by_currency).map(([currency, vals]) => ({
        currency,
        ...vals,
      }))
    : [];

  const totalsColumns: DataTableColumn<TotalsRow>[] = [
    {
      key: "currency",
      header: en ? "Currency" : "العملة",
      rowHeader: true,
      dir: "ltr",
      cell: row => <LtrValue mono>{row.currency}</LtrValue>,
    },
    {
      key: "expected_payments",
      header: en ? "Expected payments" : "المدفوعات المتوقعة",
      dir: "ltr",
      cell: row => <Money value={row.expected_payments} />,
    },
    {
      key: "reported_payments",
      header: en ? "Reported payments" : "المدفوعات المبلّغة",
      dir: "ltr",
      cell: row => <Money value={row.reported_payments} />,
    },
    {
      key: "expected_refunds",
      header: en ? "Expected refunds" : "الاستردادات المتوقعة",
      dir: "ltr",
      cell: row => <Money value={row.expected_refunds} />,
    },
    {
      key: "reported_refunds",
      header: en ? "Reported refunds" : "الاستردادات المبلّغة",
      dir: "ltr",
      cell: row => <Money value={row.reported_refunds} />,
    },
    {
      key: "expected_net",
      header: en ? "Expected net" : "الصافي المتوقع",
      dir: "ltr",
      cell: row => <Money value={row.expected_net} />,
    },
    {
      key: "reported_net",
      header: en ? "Reported net" : "الصافي المبلّغ",
      dir: "ltr",
      cell: row => <Money value={row.reported_net} />,
    },
    {
      key: "variance",
      header: en ? "Variance" : "الفرق",
      dir: "ltr",
      cell: row => <Money value={row.variance} />,
    },
    {
      key: "unresolved",
      header: en ? "Unresolved" : "غير محلول",
      dir: "ltr",
      cell: row => <LtrValue mono>{row.unresolved_count}</LtrValue>,
    },
  ];

  const recordColumns: DataTableColumn<ReconRecord>[] = [
    {
      key: "ref",
      header: en ? "Type & ref" : "النوع والمرجع",
      rowHeader: true,
      cell: row => (
        <div className={styles.compactStack}>
          <span>{labelPair(TYPE_LABELS, row.record_type, en)}</span>
          <LtrValue mono>{row.provider_reference}</LtrValue>
        </div>
      ),
    },
    {
      key: "order",
      header: en ? "Order drill-down" : "تفاصيل الطلب",
      cell: row =>
        row.order_reference && row.links ? (
          <div className={styles.compactStack}>
            <LtrValue mono>{row.order_reference}</LtrValue>
            <div className={styles.linkGroup}>
              <a href={row.links.order_timeline} className={styles.inlineLink}>
                {en ? "Order timeline" : "سجل الطلب"}
              </a>
              <a href={row.links.payment_timeline} className={styles.inlineLink}>
                {en ? "Payment timeline" : "سجل الدفع"}
              </a>
              {data?.can_view_ledger && row.links.ledger_order && (
                <a href={row.links.ledger_order} className={styles.inlineLink}>
                  {en ? "Ledger" : "الدفتر"}
                </a>
              )}
            </div>
          </div>
        ) : (
          <span className={styles.mutedText}>—</span>
        ),
    },
    {
      key: "expected",
      header: en ? "Expected" : "المتوقع",
      dir: "ltr",
      cell: row => (
        <Money
          value={row.expected_amount}
          currency={row.expected_currency}
          fallback={<span className={styles.mutedText}>—</span>}
        />
      ),
    },
    {
      key: "reported",
      header: en ? "Reported" : "المبلّغ",
      dir: "ltr",
      cell: row => (
        <Money
          value={row.reported_amount}
          currency={row.reported_currency}
          fallback={<span className={styles.mutedText}>—</span>}
        />
      ),
    },
    {
      key: "match",
      header: en ? "Match" : "المطابقة",
      cell: row => (
        <div className={styles.compactStack}>
          <StatusBadge tone={statusTone(row.status)}>
            {labelPair(STATUS_LABELS, row.status, en)}
          </StatusBadge>
          {row.detail_code && (
            <span className={styles.mutedText}>
              {labelPair(DETAIL_LABELS, row.detail_code, en)}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "payout",
      header: en ? "Payout" : "الصرف",
      cell: row =>
        row.order_reference ? (
          <div className={styles.compactStack}>
            <StatusBadge tone={row.payout_eligible ? "success" : "error"}>
              {row.payout_eligible
                ? en
                  ? "Eligible"
                  : "مؤهل"
                : en
                  ? "Held"
                  : "معلّق"}
            </StatusBadge>
            {!row.payout_eligible && row.hold_reason && (
              <span className={styles.mutedText}>
                {labelPair(HOLD_LABELS, row.hold_reason, en)}
              </span>
            )}
          </div>
        ) : (
          <span className={styles.mutedText}>—</span>
        ),
    },
    {
      key: "resolution",
      header: en ? "History & resolution" : "السجل والقرار",
      cell: row => {
        const canResolve =
          row.resolved_at === null &&
          (row.status !== "matched" || row.resolution === "hold");
        const draft = getDraft(row.id);
        const busy = busyRecordId === row.id;
        return (
          <div className={styles.compactStack}>
            {row.decisions.length > 0 && (
              <ul className={styles.decisionList}>
                {row.decisions.map(d => (
                  <li key={d.id}>
                    <strong>{labelPair(DECISION_LABELS, d.decision, en)}</strong>{" "}
                    <LtrValue mono>({d.evidence})</LtrValue> — {d.reason}
                  </li>
                ))}
              </ul>
            )}
            {canResolve && (
              <form
                onSubmit={event => handleResolveSubmit(event, row)}
                className={styles.resolveForm}
                noValidate
              >
                <select
                  aria-label={en ? "Decision" : "القرار"}
                  value={draft.decision}
                  onChange={e =>
                    updateResolveDraft(row.id, { decision: e.target.value as ReconDecision })
                  }
                  className={styles.controlSelect}
                  disabled={busy}
                >
                  {(Object.keys(DECISION_LABELS) as ReconDecision[]).map(value => (
                    <option key={value} value={value}>
                      {labelPair(DECISION_LABELS, value, en)}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  maxLength={255}
                  aria-label={en ? "Evidence reference" : "مرجع الإثبات"}
                  placeholder={en ? "Evidence ref" : "مرجع الإثبات"}
                  value={draft.evidence}
                  onChange={e => updateResolveDraft(row.id, { evidence: e.target.value })}
                  className={styles.controlInput}
                  disabled={busy}
                />
                <input
                  type="text"
                  maxLength={500}
                  aria-label={en ? "Resolution reason" : "سبب القرار"}
                  placeholder={en ? "Resolution reason" : "سبب القرار"}
                  value={draft.reason}
                  onChange={e => updateResolveDraft(row.id, { reason: e.target.value })}
                  className={styles.controlInput}
                  disabled={busy}
                />
                {resolveErrors[row.id] && (
                  <p className={styles.errorText} role="alert">
                    {resolveErrors[row.id]}
                  </p>
                )}
                <Button type="submit" variant="primary" size="md" disabled={busy}>
                  {busy
                    ? en
                      ? "Saving…"
                      : "جارٍ الحفظ…"
                    : en
                      ? "Record decision"
                      : "تسجيل القرار"}
                </Button>
              </form>
            )}
          </div>
        );
      },
    },
  ];

  const unreportedColumns: DataTableColumn<ReconUnreported>[] = [
    {
      key: "ref",
      header: en ? "Type & ref" : "النوع والمرجع",
      rowHeader: true,
      cell: row => (
        <div className={styles.compactStack}>
          <span>{labelPair(TYPE_LABELS, row.record_type, en)}</span>
          <LtrValue mono>{row.provider_reference}</LtrValue>
        </div>
      ),
    },
    {
      key: "order",
      header: en ? "Order" : "الطلب",
      cell: row => (
        <div className={styles.compactStack}>
          <LtrValue mono>{row.order_reference}</LtrValue>
          <div className={styles.linkGroup}>
            <a href={row.links.order_timeline} className={styles.inlineLink}>
              {en ? "Order timeline" : "سجل الطلب"}
            </a>
            <a href={row.links.payment_timeline} className={styles.inlineLink}>
              {en ? "Payment timeline" : "سجل الدفع"}
            </a>
            {data?.can_view_ledger && row.links.ledger_order && (
              <a href={row.links.ledger_order} className={styles.inlineLink}>
                {en ? "Ledger" : "الدفتر"}
              </a>
            )}
          </div>
        </div>
      ),
    },
    {
      key: "expected",
      header: en ? "Expected" : "المتوقع",
      dir: "ltr",
      cell: row => <Money value={row.expected_amount} currency={row.currency} />,
    },
    {
      key: "payout",
      header: en ? "Payout" : "الصرف",
      cell: row => (
        <div className={styles.compactStack}>
          <StatusBadge tone={row.payout_eligible ? "success" : "error"}>
            {row.payout_eligible
              ? en
                ? "Eligible"
                : "مؤهل"
              : en
                ? "Held"
                : "معلّق"}
          </StatusBadge>
          {!row.payout_eligible && row.hold_reason && (
            <span className={styles.mutedText}>
              {labelPair(HOLD_LABELS, row.hold_reason, en)}
            </span>
          )}
        </div>
      ),
    },
  ];

  const reportColumns: DataTableColumn<ReconReport>[] = [
    {
      key: "key",
      header: en ? "Report key" : "مفتاح التقرير",
      rowHeader: true,
      dir: "ltr",
      cell: row => (
        <button
          type="button"
          className={styles.reportFilterBtn}
          onClick={() =>
            router.push(buildHref(BASE_PATH, { ...currentFilters, report_id: row.id, page: "1" }))
          }
        >
          <LtrValue mono>{row.report_key}</LtrValue>
        </button>
      ),
    },
    {
      key: "window",
      header: en ? "Window (UTC)" : "الفترة (UTC)",
      dir: "ltr",
      cell: row => (
        <LtrValue mono>
          {row.period_start} — {row.period_end}
        </LtrValue>
      ),
    },
    {
      key: "currency",
      header: en ? "Currency" : "العملة",
      dir: "ltr",
      cell: row => <LtrValue mono>{row.currency}</LtrValue>,
    },
    {
      key: "rows",
      header: en ? "Rows" : "السطور",
      dir: "ltr",
      cell: row => <LtrValue mono>{row.row_count}</LtrValue>,
    },
  ];

  return (
    <div className={styles.stack}>
      <header className={styles.pageHeader}>
        <div className={styles.pageHeaderText}>
          <h1 className={styles.pageTitle}>
            {en ? "Provider reconciliation" : "مطابقة مزود الدفع"}
          </h1>
          <p className={styles.pageSubtitle}>
            {en
              ? "Trace unmatched provider records to payment references and review discrepancies."
              : "تتبّع سجلات مزود الدفع غير المطابقة إلى مراجع الدفع وراجع الفروقات."}
          </p>
        </div>
        <div className={styles.linkGroup}>
          <Button type="button" variant="outline" size="md" width="content" onClick={refresh}>
            {en ? "Refresh" : "تحديث"}
          </Button>
          <a href={`${LEGACY_URL}?${jsonParams}`} className={styles.inlineLink}>
            {en ? "Provider JSON" : "تقرير المزود (JSON)"}
          </a>
          <a href={legacyHref} className={styles.inlineLink}>
            {en ? "Legacy console" : "الواجهة السابقة"}
          </a>
        </div>
      </header>

      {banner?.kind === "notice" && (
        <NoticeBanner tone={banner.tone}>{banner.text}</NoticeBanner>
      )}
      {banner?.kind === "conflict" && (
        <ConflictBanner
          title={en ? "Conflict detected" : "تم اكتشاف تعارض"}
          description={errorMessage(banner.code, en)}
          actionLabel={en ? "Refresh records" : "تحديث السجلات"}
          onAction={() => {
            setBanner(null);
            refresh();
          }}
        />
      )}

      <FilterBar
        ariaLabel={en ? "Filter period (UTC)" : "تصفية الفترة (UTC)"}
        onSubmit={handleFilterSubmit}
        onReset={handleClearFilters}
        applyLabel={en ? "Filter" : "تصفية"}
        clearLabel={en ? "Clear" : "مسح"}
      >
        <FilterField id={`${idPrefix}-start`} label={en ? "Start (ISO)" : "البداية (ISO)"}>
          <input
            id={`${idPrefix}-start`}
            name="start"
            dir="ltr"
            placeholder="2026-12-01"
            value={activeFilterDraft.start}
            onChange={e => updateFilterDraft({ start: e.target.value })}
            className={styles.controlInput}
          />
        </FilterField>
        <FilterField id={`${idPrefix}-end`} label={en ? "End (ISO)" : "النهاية (ISO)"}>
          <input
            id={`${idPrefix}-end`}
            name="end"
            dir="ltr"
            placeholder="2026-12-02"
            value={activeFilterDraft.end}
            onChange={e => updateFilterDraft({ end: e.target.value })}
            className={styles.controlInput}
          />
        </FilterField>
        <FilterField id={`${idPrefix}-currency`} label={en ? "Currency" : "العملة"}>
          <input
            id={`${idPrefix}-currency`}
            name="currency"
            dir="ltr"
            maxLength={3}
            placeholder="ILS"
            value={activeFilterDraft.currency}
            onChange={e => updateFilterDraft({ currency: e.target.value })}
            className={styles.controlInput}
          />
        </FilterField>
        <FilterField id={`${idPrefix}-status`} label={en ? "Status" : "الحالة"}>
          <select
            id={`${idPrefix}-status`}
            name="status"
            value={activeFilterDraft.status}
            onChange={e => updateFilterDraft({ status: e.target.value })}
            className={styles.controlSelect}
          >
            <option value="">{en ? "All" : "الكل"}</option>
            {Object.keys(STATUS_LABELS).map(value => (
              <option key={value} value={value}>
                {labelPair(STATUS_LABELS, value, en)}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField id={`${idPrefix}-type`} label={en ? "Type" : "النوع"}>
          <select
            id={`${idPrefix}-type`}
            name="record_type"
            value={activeFilterDraft.record_type}
            onChange={e => updateFilterDraft({ record_type: e.target.value })}
            className={styles.controlSelect}
          >
            <option value="">{en ? "All" : "الكل"}</option>
            {Object.keys(TYPE_LABELS).map(value => (
              <option key={value} value={value}>
                {labelPair(TYPE_LABELS, value, en)}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField
          id={`${idPrefix}-ref`}
          label={en ? "Order or provider ref" : "مرجع الطلب أو المزود"}
        >
          <input
            id={`${idPrefix}-ref`}
            name="reference"
            dir="ltr"
            maxLength={128}
            value={activeFilterDraft.reference}
            onChange={e => updateFilterDraft({ reference: e.target.value })}
            className={styles.controlInput}
          />
        </FilterField>
      </FilterBar>

      {phase === "loading" && (
        <LoadingState
          label={en ? "Loading provider reconciliation…" : "جارٍ تحميل مطابقة مزود الدفع…"}
        />
      )}

      {phase === "denied" && (
        <AccessDeniedState
          title={
            en
              ? "Provider reconciliation permission required"
              : "يتطلب صلاحية مطابقة مزود الدفع"
          }
          description={errorMessage(loadErrorCode, en)}
          code={loadErrorCode}
        />
      )}

      {phase === "error" && (
        <ErrorRetryState
          title={en ? "Unable to load provider records" : "تعذّر تحميل سجلات المزود"}
          description={errorMessage(loadErrorCode, en)}
          errorCode={loadErrorCode}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={refresh}
        />
      )}

      {phase === "ready" && data && (
        <>
          {totalsRows.length > 0 && (
            <section className={styles.sectionCard}>
              <h2 className={styles.sectionHeading}>
                {en ? "Totals by currency" : "الإجماليات حسب العملة"}
              </h2>
              <DataTable
                caption={en ? "Totals by currency" : "الإجماليات حسب العملة"}
                hideCaptionVisually
                wide
                columns={totalsColumns}
                rows={totalsRows}
                getRowKey={row => row.currency}
              />
            </section>
          )}

          <section className={styles.sectionCard}>
            <h2 className={styles.sectionHeading}>
              {en ? "Reconciled records" : "السجلات المطابقة"}
            </h2>
            <DataTable
              caption={en ? "Reconciled records" : "السجلات المطابقة"}
              hideCaptionVisually
              wide
              columns={recordColumns}
              rows={data.records}
              getRowKey={row => row.id}
              emptyState={
                <EmptyState
                  title={en ? "No provider records found." : "لا توجد سجلات مزود."}
                  description={
                    en
                      ? "Adjust your filters or import a provider settlement report below."
                      : "عدّل عوامل التصفية أو استورد تقرير تسوية المزود أدناه."
                  }
                />
              }
            />
            {(data.has_previous || data.has_next) && (
              <nav
                className={styles.paginationBar}
                aria-label={en ? "Pagination" : "التنقل بين الصفحات"}
              >
                <span className={styles.mutedText}>
                  {en
                    ? `Page ${data.page} of ${data.total_pages}`
                    : `صفحة ${data.page} من ${data.total_pages}`}
                </span>
                <div className={styles.linkGroup}>
                  {data.has_previous && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      onClick={() =>
                        router.push(
                          buildHref(BASE_PATH, {
                            ...currentFilters,
                            page: String(data.page - 1),
                          }),
                        )
                      }
                    >
                      {en ? "Previous" : "السابق"}
                    </Button>
                  )}
                  {data.has_next && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="md"
                      onClick={() =>
                        router.push(
                          buildHref(BASE_PATH, {
                            ...currentFilters,
                            page: String(data.page + 1),
                          }),
                        )
                      }
                    >
                      {en ? "Next" : "التالي"}
                    </Button>
                  )}
                </div>
              </nav>
            )}
          </section>

          {data.unreported_expected.length > 0 && (
            <section className={styles.sectionCard}>
              <h2 className={styles.sectionHeading}>
                {en
                  ? "Expected prepaid records not yet reported"
                  : "مدفوعات واستردادات متوقعة غير واردة بعد"}
              </h2>
              <DataTable
                caption={
                  en
                    ? "Expected prepaid records not yet reported"
                    : "مدفوعات واستردادات متوقعة غير واردة بعد"
                }
                hideCaptionVisually
                wide
                columns={unreportedColumns}
                rows={data.unreported_expected}
                getRowKey={row => `${row.record_type}:${row.provider_reference}`}
              />
            </section>
          )}

          {data.reports.length > 0 && (
            <section className={styles.sectionCard}>
              <h2 className={styles.sectionHeading}>
                {en ? "Imported reports" : "التقارير المستوردة"}
              </h2>
              <DataTable
                caption={en ? "Imported reports" : "التقارير المستوردة"}
                hideCaptionVisually
                wide
                columns={reportColumns}
                rows={data.reports}
                getRowKey={row => row.id}
              />
            </section>
          )}
        </>
      )}

      <FormCard
        title={en ? "Import provider report" : "استيراد تقرير المزود"}
        description={
          en
            ? "Submit a JSON array of provider lines to reconcile against expected prepaid payments and refunds."
            : "أرسل مصفوفة JSON لسطور المزود لمطابقتها مع المدفوعات والاستردادات المتوقعة."
        }
        onSubmit={handleImportSubmit}
        busy={importing}
        actions={
          <Button type="submit" variant="primary" width="content" loading={importing}>
            {importing
              ? en
                ? "Reconciling…"
                : "جارٍ المطابقة…"
              : en
                ? "Reconcile report"
                : "مطابقة التقرير"}
          </Button>
        }
      >
        <FormField
          id={`${idPrefix}-imp-start`}
          label={en ? "Start (UTC ISO)" : "البداية (UTC ISO)"}
          required
        >
          {controlProps => (
            <input
              {...controlProps}
              dir="ltr"
              placeholder="2026-12-01"
              value={importForm.start}
              onChange={e => setImportForm(prev => ({ ...prev, start: e.target.value }))}
              className={styles.controlInput}
            />
          )}
        </FormField>
        <FormField
          id={`${idPrefix}-imp-end`}
          label={en ? "End (UTC ISO)" : "النهاية (UTC ISO)"}
          required
        >
          {controlProps => (
            <input
              {...controlProps}
              dir="ltr"
              placeholder="2026-12-02"
              value={importForm.end}
              onChange={e => setImportForm(prev => ({ ...prev, end: e.target.value }))}
              className={styles.controlInput}
            />
          )}
        </FormField>
        <FormField
          id={`${idPrefix}-imp-cur`}
          label={en ? "Currency" : "العملة"}
          required
        >
          {controlProps => (
            <input
              {...controlProps}
              dir="ltr"
              maxLength={3}
              value={importForm.currency}
              onChange={e => setImportForm(prev => ({ ...prev, currency: e.target.value }))}
              className={styles.controlInput}
            />
          )}
        </FormField>
        <FormField
          id={`${idPrefix}-imp-key`}
          label={en ? "Report key (optional)" : "مفتاح التقرير (اختياري)"}
        >
          {controlProps => (
            <input
              {...controlProps}
              dir="ltr"
              maxLength={128}
              value={importForm.report_key}
              onChange={e => setImportForm(prev => ({ ...prev, report_key: e.target.value }))}
              className={styles.controlInput}
            />
          )}
        </FormField>
        <FormField
          id={`${idPrefix}-imp-prov`}
          label={en ? "Provider" : "المزود"}
        >
          {controlProps => (
            <input
              {...controlProps}
              dir="ltr"
              maxLength={64}
              value={importForm.provider_name}
              onChange={e => setImportForm(prev => ({ ...prev, provider_name: e.target.value }))}
              className={styles.controlInput}
            />
          )}
        </FormField>
        <FormField
          id={`${idPrefix}-imp-json`}
          label={en ? "Records JSON" : "سجلات التقرير بصيغة JSON"}
          required
          span="full"
          error={importError ?? undefined}
        >
          {controlProps => (
            <textarea
              {...controlProps}
              dir="ltr"
              rows={4}
              placeholder='[{"record_type":"payment","provider_reference":"...","amount":"100.00","currency":"ILS","status":"settled"}]'
              value={importForm.records_json}
              onChange={e => setImportForm(prev => ({ ...prev, records_json: e.target.value }))}
              className={styles.controlTextarea}
            />
          )}
        </FormField>
      </FormCard>

      <ConfirmDialog
        open={pendingResolve !== null}
        role="alertdialog"
        variant={pendingResolve?.decision === "dismiss" ? "destructive" : "primary"}
        title={
          en ? "Confirm reconciliation decision" : "تأكيد قرار المطابقة"
        }
        description={
          pendingResolve
            ? en
              ? `Record "${labelPair(DECISION_LABELS, pendingResolve.decision, true)}" for ${pendingResolve.providerRef}? This updates audit history and payout clearance.`
              : `هل تريد تسجيل "${labelPair(DECISION_LABELS, pendingResolve.decision, false)}" للسجل ${pendingResolve.providerRef}؟ سيتم تحديث سجل التدقيق وحالة الصرف.`
            : ""
        }
        confirmLabel={en ? "Confirm decision" : "تأكيد القرار"}
        cancelLabel={en ? "Cancel" : "إلغاء"}
        closeAriaLabel={en ? "Close dialog" : "إغلاق النافذة"}
        busy={busyRecordId !== null}
        onClose={() => setPendingResolve(null)}
        onConfirm={() => {
          if (pendingResolve) void executeResolve(pendingResolve);
        }}
      />
    </div>
  );
}
