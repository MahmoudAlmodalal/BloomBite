"use client";

import createClient from "openapi-fetch";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import type { components, paths } from "@/lib/api.generated";
import { clearDevice } from "@/components/identity/api";
import {
  AccessDeniedState,
  ConflictBanner,
  DataTable,
  DetailGrid,
  EmptyState,
  ErrorRetryState,
  FilterBar,
  FilterField,
  FormCard,
  FormField,
  LoadingState,
  LtrValue,
  Money,
  NoticeBanner,
  StatusBadge,
  useAdminShell,
  type DataTableColumn,
  type StatusTone,
} from "@/components/dashboard";
import { isAbortError, RequestError } from "@/components/dashboard/api";
import baseStyles from "@/components/dashboard/dashboard.module.css";
import shellStyles from "@/components/dashboard/shell-views.module.css";
import { Button } from "@/components/ui/button";
import styles from "./refunds-console.module.css";

type RefundList = components["schemas"]["StaffRefundListResponse"];
type RefundItem = components["schemas"]["StaffRefundItem"];
type RefundOrderDetail = components["schemas"]["StaffRefundOrderDetail"];
type RefundLedgerEntry = components["schemas"]["StaffRefundLedgerEntry"];
type RefundCustomerReturn = components["schemas"]["StaffRefundCustomerReturn"];
type RefundPromoLine = components["schemas"]["StaffRefundPromotionLine"];
type RefundIssueResponse = components["schemas"]["StaffRefundIssueResponse"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const DEFAULT_PAGE_SIZE = "25";
const PAGE_SIZE_OPTIONS = ["10", "25", "50"] as const;
const VALID_STATUSES = ["", "completed", "pending", "failed"] as const;
const VALID_SORTS = ["updated_desc", "updated_asc", "created_desc", "created_asc"] as const;
const AMOUNT_RE = /^[0-9]{1,8}(?:\.[0-9]{1,2})?$/;

type RefundFilters = {
  q: string;
  reference: string;
  status: string;
  currency: string;
  sort: string;
  page: string;
  page_size: string;
};

type IssueFormState = {
  reference: string;
  claim: string;
  amount: string;
  reason: string;
  evidence: string;
  line_allocations: string;
};

const EMPTY_FORM: IssueFormState = {
  reference: "",
  claim: "",
  amount: "",
  reason: "",
  evidence: "",
  line_allocations: "",
};

function parseFilters(params: URLSearchParams): RefundFilters {
  const q = (params.get("q") ?? "").trim().slice(0, 64);
  const reference = (params.get("reference") ?? "").trim().toUpperCase().slice(0, 24);
  const rawStatus = params.get("status") ?? "";
  const status = (VALID_STATUSES as readonly string[]).includes(rawStatus) ? rawStatus : "";
  const rawCurrency = (params.get("currency") ?? "").trim().toUpperCase();
  const currency = /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : "";
  const rawSort = params.get("sort") ?? "";
  const sort = (VALID_SORTS as readonly string[]).includes(rawSort) ? rawSort : "updated_desc";
  const rawPage = params.get("page") ?? "";
  const page = /^[1-9]\d{0,4}$/.test(rawPage) && Number(rawPage) <= 10_000 ? rawPage : "1";
  const rawSize = params.get("page_size") ?? "";
  const page_size = (PAGE_SIZE_OPTIONS as readonly string[]).includes(rawSize)
    ? rawSize
    : DEFAULT_PAGE_SIZE;
  return { q, reference, status, currency, sort, page, page_size };
}

function buildRefundsHref(filters: Partial<RefundFilters>): string {
  const sp = new URLSearchParams();
  if (filters.q) sp.set("q", filters.q);
  if (filters.reference) sp.set("reference", filters.reference);
  if (filters.status) sp.set("status", filters.status);
  if (filters.currency) sp.set("currency", filters.currency);
  if (filters.sort && filters.sort !== "updated_desc") sp.set("sort", filters.sort);
  if (filters.page && filters.page !== "1") sp.set("page", filters.page);
  if (filters.page_size && filters.page_size !== DEFAULT_PAGE_SIZE) {
    sp.set("page_size", filters.page_size);
  }
  const qs = sp.toString();
  return qs ? `/admin/refunds?${qs}` : "/admin/refunds";
}

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function formatUtc(iso: string | null | undefined): string {
  if (!iso) return "—";
  return iso.replace("T", " ").replace(/\.\d+Z$/, "Z");
}

function statusTone(status: string): StatusTone {
  if (status === "completed" || status === "refunded") return "success";
  if (status === "pending" || status === "partial" || status === "partially_refunded") {
    return "warning";
  }
  if (status === "failed") return "error";
  return "neutral";
}

function statusLabel(status: string, en: boolean): string {
  const labels: Record<string, [string, string]> = {
    completed: ["Completed", "مكتمل"],
    pending: ["Pending confirmation", "بانتظار التأكيد"],
    failed: ["Failed", "فشل"],
    partial: ["Partial", "جزئي"],
  };
  return (labels[status] ?? [status, status])[en ? 0 : 1];
}

function ineligibleMessage(code: string | null, en: boolean): string {
  const labels: Record<string, [string, string]> = {
    cash_on_delivery: [
      "Cash-on-delivery orders cannot be refunded electronically. Use cash reimbursements.",
      "لا يمكن استرداد طلبات الدفع عند الاستلام إلكترونياً. استخدم المبالغ النقدية المستردة.",
    ],
    no_captured_payment: [
      "No captured electronic payment attempt was found for this order.",
      "لم يتم العثور على محاولة دفع إلكتروني محصّلة لهذا الطلب.",
    ],
    amount_mismatch: [
      "Captured payment amount does not match the order total.",
      "مبلغ الدفع المحصّل لا يطابق إجمالي الطلب.",
    ],
    currency_mismatch: [
      "Captured payment currency does not match the order currency.",
      "عملة الدفع المحصّل لا تطابق عملة الطلب.",
    ],
    fully_refunded: [
      "This order has already been fully refunded.",
      "تم استرداد كامل مبلغ هذا الطلب بالفعل.",
    ],
    reserved_by_open_refunds: [
      "The remaining balance is reserved by pending or failed refund claims.",
      "الرصيد المتبقي محجوز بمطالبات استرداد معلقة أو فاشلة.",
    ],
  };
  if (!code) return "";
  return (labels[code] ?? [code, code])[en ? 0 : 1];
}

function issueErrorText(code: string, en: boolean): string {
  const map: Record<string, [string, string]> = {
    excess_amount: [
      "The requested amount exceeds the remaining collected balance.",
      "المبلغ المطلوب يتجاوز الرصيد المحصّل المتبقي.",
    ],
    excess_line_refund: [
      "One or more line allocations exceed the remaining net amount for that line.",
      "أحد مبالغ البنود يتجاوز الرصيد الصافي المتبقي لذلك البند.",
    ],
    line_allocation_mismatch: [
      "Line allocations must sum exactly to the requested refund amount.",
      "يجب أن يساوي مجموع مبالغ البنود مبلغ الاسترداد المطلوب بالضبط.",
    ],
    invalid_line_allocations: [
      "Check the line_allocations JSON format. Partial refunds on promotion orders require per-line allocations.",
      "تحقق من صيغة JSON لحقل توزيع البنود. الاسترداد الجزئي لطلبات العروض يتطلب تحديد البنود.",
    ],
    invalid_payload: [
      "Fill in every required field and enter a valid positive amount.",
      "أكمل جميع الحقول المطلوبة وأدخل مبلغاً موجباً صالحاً.",
    ],
    invalid: [
      "Enter a positive amount and a claim ID that does not start with auto:.",
      "أدخل مبلغاً موجباً ومعرّف مطالبة لا يبدأ بـ auto:.",
    ],
    conflict: [
      "Check the claim, order, and remaining collected balance before retrying. Use the same claim ID and details for retries.",
      "تحقق من المطالبة والطلب والرصيد المحصل المتبقي قبل إعادة المحاولة. استخدم نفس معرّف المطالبة والتفاصيل عند إعادة المحاولة.",
    ],
  };
  return (map[code] ?? [
    "Unable to confirm the refund outcome. Recheck the order and prior refunds before retrying.",
    "تعذّر تأكيد نتيجة الاسترداد. أعد التحقق من الطلب والاستردادات السابقة قبل المحاولة مجدداً.",
  ])[en ? 0 : 1];
}

function ledgerKindLabel(kind: string, en: boolean): string {
  if (kind === "sale") return en ? "Sale" : "بيع";
  if (kind === "refund") return en ? "Refund" : "استرداد";
  if (kind === "adjustment") return en ? "Adjustment" : "تسوية";
  return kind;
}

export function RefundsConsole() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, overview, activeGrant, reads, en, reload } = useAdminShell();
  const canFinance = overview.capabilities.finance;
  const scopeKey = `${session.id}:${activeGrant.id}`;

  const rawSearch = searchParams.toString();
  const filters = useMemo(() => parseFilters(new URLSearchParams(rawSearch)), [rawSearch]);
  const cleanHref = useMemo(() => buildRefundsHref(filters), [filters]);

  // Scrub unknown or sensitive query params without causing extra fetches.
  useEffect(() => {
    const current = window.location.pathname + window.location.search;
    if (current !== cleanHref) {
      window.history.replaceState(null, "", cleanHref);
    }
  }, [cleanHref]);

  const filterKey = `${filters.q}|${filters.status}|${filters.currency}|${filters.sort}|${filters.page_size}`;
  const [trackedFilterKey, setTrackedFilterKey] = useState(filterKey);
  const [filterDraft, setFilterDraft] = useState({
    q: filters.q,
    status: filters.status,
    currency: filters.currency,
    sort: filters.sort,
    page_size: filters.page_size,
  });
  if (trackedFilterKey !== filterKey) {
    setTrackedFilterKey(filterKey);
    setFilterDraft({
      q: filters.q,
      status: filters.status,
      currency: filters.currency,
      sort: filters.sort,
      page_size: filters.page_size,
    });
  }

  const [listReloadKey, setListReloadKey] = useState(0);
  const listReadKey = `${scopeKey}:refunds:${buildRefundsHref(filters)}:${listReloadKey}`;
  const [listResult, setListResult] = useState<{
    key: string;
    status: "ready" | "error";
    data: RefundList | null;
    error: string;
  }>({ key: "", status: "ready", data: null, error: "" });
  const listState: "loading" | "ready" | "error" =
    listResult.key !== listReadKey ? "loading" : listResult.status;
  const listData = listResult.key === listReadKey ? listResult.data : null;
  const listError = listResult.key === listReadKey ? listResult.error : "";

  const [trackedRef, setTrackedRef] = useState(filters.reference);
  const [lookupInput, setLookupInput] = useState(filters.reference);
  const [orderReloadKey, setOrderReloadKey] = useState(0);
  const orderReadKey = `${scopeKey}:refund-order:${filters.reference}:${orderReloadKey}`;
  const [orderResult, setOrderResult] = useState<{
    key: string;
    status: "ready" | "not_found" | "error";
    data: RefundOrderDetail | null;
    error: string;
  }>({ key: "", status: "ready", data: null, error: "" });
  const orderState: "idle" | "loading" | "ready" | "not_found" | "error" = !filters.reference
    ? "idle"
    : orderResult.key !== orderReadKey
      ? "loading"
      : orderResult.status;
  const orderData =
    filters.reference && orderResult.key === orderReadKey ? orderResult.data : null;
  const orderError =
    filters.reference && orderResult.key === orderReadKey ? orderResult.error : "";

  const [form, setForm] = useState<IssueFormState>({
    ...EMPTY_FORM,
    reference: filters.reference,
  });
  if (trackedRef !== filters.reference) {
    setTrackedRef(filters.reference);
    setLookupInput(filters.reference);
    if (filters.reference && !form.reference) {
      setForm(prev => ({ ...prev, reference: filters.reference }));
    }
  }
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formNotice, setFormNotice] = useState<string | null>(null);
  const [conflictCode, setConflictCode] = useState<string | null>(null);
  const [uncertainWrite, setUncertainWrite] = useState(false);
  const [rechecking, setRechecking] = useState(false);
  const formHeadingRef = useRef<HTMLDivElement | null>(null);

  const lookupInputId = useId();
  const qInputId = useId();
  const statusInputId = useId();
  const currencyInputId = useId();
  const sortInputId = useId();
  const pageSizeInputId = useId();
  const refFieldId = useId();
  const claimFieldId = useId();
  const amountFieldId = useId();
  const reasonFieldId = useId();
  const evidenceFieldId = useId();
  const linesFieldId = useId();

  // Bounded list fetch (deduplicated per scope + query).
  useEffect(() => {
    if (!canFinance) return;
    let active = true;
    const controller = new AbortController();

    const queryParams: Record<string, string | number> = {
      sort: filters.sort,
      page: Number(filters.page),
      page_size: Number(filters.page_size),
    };
    if (filters.q) queryParams.q = filters.q;
    if (filters.reference) queryParams.reference = filters.reference;
    if (filters.status) queryParams.status = filters.status;
    if (filters.currency) queryParams.currency = filters.currency;

    reads
      .read(
        scopeKey,
        `refunds:${buildRefundsHref(filters)}:${listReloadKey}`,
        async signal => {
          const { data, error, response } = await client.GET("/staff/refunds", {
            params: {
              query: queryParams as paths["/staff/refunds"]["get"]["parameters"]["query"],
            },
            headers: { "X-Identity-ID": String(session.id) },
            signal,
          });
          if (!response.ok) {
            throw new RequestError(response.status, errorCodeFromBody(error));
          }
          if (!data) throw new Error("Unexpected response");
          return data;
        },
        controller.signal,
      )
      .then(data => {
        if (!active) return;
        setListResult({ key: listReadKey, status: "ready", data, error: "" });
      })
      .catch(err => {
        if (!active || isAbortError(err)) return;
        if (err instanceof RequestError && err.status === 401) {
          clearDevice();
          reload();
          return;
        }
        setListResult({
          key: listReadKey,
          status: "error",
          data: null,
          error: err instanceof RequestError ? err.message : "failed",
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [canFinance, filters, listReadKey, listReloadKey, reads, reload, scopeKey, session.id]);

  // Bounded order inspection fetch (only when reference filter is explicitly set).
  useEffect(() => {
    if (!canFinance || !filters.reference) return;
    let active = true;
    const controller = new AbortController();

    reads
      .read(
        scopeKey,
        `refund-order:${filters.reference}:${orderReloadKey}`,
        async signal => {
          const { data, error, response } = await client.GET("/staff/refunds/order", {
            params: { query: { reference: filters.reference } },
            headers: { "X-Identity-ID": String(session.id) },
            signal,
          });
          if (!response.ok) {
            throw new RequestError(response.status, errorCodeFromBody(error));
          }
          if (!data) throw new Error("Unexpected response");
          return data;
        },
        controller.signal,
      )
      .then(data => {
        if (!active) return;
        setOrderResult({ key: orderReadKey, status: "ready", data, error: "" });
      })
      .catch(err => {
        if (!active || isAbortError(err)) return;
        if (err instanceof RequestError && err.status === 401) {
          clearDevice();
          reload();
          return;
        }
        if (err instanceof RequestError && err.status === 404) {
          setOrderResult({ key: orderReadKey, status: "not_found", data: null, error: "" });
          return;
        }
        setOrderResult({
          key: orderReadKey,
          status: "error",
          data: null,
          error: err instanceof RequestError ? err.message : "failed",
        });
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [canFinance, filters.reference, orderReadKey, orderReloadKey, reads, reload, scopeKey, session.id]);

  const applyFilters = useCallback(
    (next: Partial<RefundFilters>) => {
      router.push(buildRefundsHref({ ...filters, ...next }));
    },
    [filters, router],
  );

  const handleFilterSubmit = (event: FormEvent) => {
    event.preventDefault();
    applyFilters({
      q: filterDraft.q.trim(),
      status: filterDraft.status,
      currency: filterDraft.currency.trim().toUpperCase(),
      sort: filterDraft.sort,
      page_size: filterDraft.page_size,
      page: "1",
    });
  };

  const handleResetFilters = () => {
    router.push("/admin/refunds");
  };

  const handleLookupSubmit = (event: FormEvent) => {
    event.preventDefault();
    const ref = lookupInput.trim().toUpperCase();
    setForm(prev => ({ ...prev, reference: ref }));
    applyFilters({ reference: ref, page: "1" });
  };

  const prefillRetry = useCallback((item: RefundItem) => {
    setForm({
      reference: item.order_reference,
      claim: item.claim,
      amount: item.amount,
      reason: item.reason,
      evidence: item.evidence,
      line_allocations:
        item.line_allocations.length > 0 ? JSON.stringify(item.line_allocations) : "",
    });
    setFormError(null);
    setConflictCode(null);
    setUncertainWrite(false);
    setFormNotice(
      en
        ? `Loaded claim ${item.claim} for safe retry. Keep the exact claim ID and details.`
        : `تم تحميل المطالبة ${item.claim} لإعادة المحاولة الآمنة. احتفظ بنفس المعرّف والتفاصيل.`,
    );
    formHeadingRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [en]);

  const recheckState = useCallback(async () => {
    const ref = form.reference.trim().toUpperCase() || filters.reference;
    setRechecking(true);
    try {
      setListReloadKey(k => k + 1);
      if (ref) {
        const { data, error, response } = await client.GET("/staff/refunds/order", {
          params: { query: { reference: ref } },
          headers: { "X-Identity-ID": String(session.id) },
        });
        if (!response.ok) {
          throw new RequestError(response.status, errorCodeFromBody(error));
        }
        if (data) {
          setOrderResult({ key: orderReadKey, status: "ready", data, error: "" });
        }
      }
      setUncertainWrite(false);
      setFormNotice(
        en
          ? "Latest order and refund state reloaded. If the claim is pending or failed, retry using the exact same claim ID and details."
          : "تم تحديث حالة الطلب والاستردادات. إذا كانت المطالبة معلقة أو فاشلة، أعد المحاولة بنفس المعرّف والتفاصيل.",
      );
    } catch (err) {
      if (err instanceof RequestError && err.status === 401) {
        clearDevice();
        reload();
        return;
      }
      setFormError(
        en
          ? "Could not verify the latest state. Try rechecking again before submitting."
          : "تعذّر التحقق من آخر حالة. حاول إعادة الفحص قبل الإرسال.",
      );
    } finally {
      setRechecking(false);
    }
  }, [en, filters.reference, form.reference, orderReadKey, reload, session.id]);

  const handleIssueSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitting || uncertainWrite) return;

    const reference = form.reference.trim().toUpperCase();
    const claim = form.claim.trim();
    const amount = form.amount.trim();
    const reason = form.reason.trim();
    const evidence = form.evidence.trim();
    const lineAllocations = form.line_allocations.trim();

    if (
      !reference ||
      !claim ||
      claim.startsWith("auto:") ||
      !AMOUNT_RE.test(amount) ||
      !/[1-9]/.test(amount) ||
      !reason ||
      !evidence
    ) {
      setFormError(issueErrorText("invalid", en));
      setConflictCode(null);
      setFormNotice(null);
      return;
    }

    setSubmitting(true);
    setFormError(null);
    setConflictCode(null);
    setFormNotice(null);

    try {
      const csrfRes = await fetch("/api/v1/auth/csrf", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!csrfRes.ok) {
        setFormError(
          en ? "Could not obtain a security token. Please retry." : "تعذّر الحصول على رمز الأمان. أعد المحاولة.",
        );
        return;
      }
      const csrfBody = (await csrfRes.json()) as { csrfToken?: string };
      if (!csrfBody.csrfToken) {
        setFormError(
          en ? "Could not obtain a security token. Please retry." : "تعذّر الحصول على رمز الأمان. أعد المحاولة.",
        );
        return;
      }

      const body: components["schemas"]["StaffRefundIssueRequest"] = {
        grant_id: activeGrant.id,
        reference,
        claim,
        amount,
        reason,
        evidence,
        ...(lineAllocations ? { line_allocations: lineAllocations } : {}),
      };

      const { data, error, response } = await client.POST("/staff/refunds/issue", {
        params: {
          header: {
            "X-CSRFToken": csrfBody.csrfToken,
            "X-Identity-ID": session.id,
          },
        },
        body,
      });

      if (response.status >= 500) {
        setUncertainWrite(true);
        setConflictCode("uncertain");
        setFormError(
          en
            ? "The server response was interrupted. Do not create a new claim — recheck the order and refunds first."
            : "انقطعت استجابة الخادم. لا تنشئ مطالبة جديدة — أعد التحقق من الطلب والاستردادات أولاً.",
        );
        return;
      }

      if (!response.ok) {
        const code = errorCodeFromBody(error);
        if (response.status === 401) {
          clearDevice();
          reload();
          return;
        }
        if (response.status === 409) {
          setConflictCode(code);
          setFormError(issueErrorText(code, en));
          return;
        }
        setFormError(issueErrorText(code, en));
        return;
      }

      if (!data) {
        setUncertainWrite(true);
        setFormError(issueErrorText("failed", en));
        return;
      }

      const issued = data as RefundIssueResponse;
      const resultText =
        issued.refund.status === "completed"
          ? issued.replayed
            ? en
              ? `Claim ${issued.refund.claim} confirmed (${issued.refund.amount} ${issued.currency}, previous status: ${issued.previous_status ?? "none"}). No duplicate created.`
              : `تم تأكيد المطالبة ${issued.refund.claim} (${issued.refund.amount} ${issued.currency}). لم يتم إنشاء سجل مكرر.`
            : en
              ? `Refund ${issued.refund.claim} issued for ${issued.refund.amount} ${issued.currency}. Remaining refundable: ${issued.remaining_refundable} ${issued.currency}.`
              : `تم إصدار الاسترداد ${issued.refund.claim} بمبلغ ${issued.refund.amount} ${issued.currency}. الرصيد المتبقي: ${issued.remaining_refundable} ${issued.currency}.`
          : en
            ? `Claim ${issued.refund.claim} recorded as ${statusLabel(issued.refund.status, true)}. Recheck and retry with the exact same claim ID and details.`
            : `تم تسجيل المطالبة ${issued.refund.claim} بحالة ${statusLabel(issued.refund.status, false)}. أعد الفحص وحاول مجدداً بنفس المعرّف والتفاصيل.`;

      setFormNotice(resultText);
      setListReloadKey(k => k + 1);
      if (filters.reference === reference) {
        setOrderReloadKey(k => k + 1);
      } else {
        applyFilters({ reference, page: "1" });
      }
    } catch {
      setUncertainWrite(true);
      setConflictCode("uncertain");
      setFormError(
        en
          ? "Network error while sending the refund request. Do not submit a new claim — recheck the order first."
          : "حدث خطأ في الشبكة أثناء إرسال طلب الاسترداد. لا ترسل مطالبة جديدة — أعد التحقق من الطلب أولاً.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!canFinance) {
    return (
      <AccessDeniedState
        code="403 · finance"
        title={en ? "Finance permission required" : "صلاحية المالية مطلوبة"}
        description={
          en
            ? "Only MFA-verified platform staff with the finance permission can view or issue electronic refunds."
            : "يمكن فقط لموظفي المنصة المتحققين بالمصادقة الثنائية ولديهم صلاحية المالية عرض أو إصدار الاستردادات الإلكترونية."
        }
        action={
          <Link href="/admin" className={shellStyles.utilityLink}>
            {en ? "Back to overview" : "العودة إلى النظرة العامة"}
          </Link>
        }
      />
    );
  }

  const refundColumns: readonly DataTableColumn<RefundItem>[] = [
    {
      key: "order",
      header: en ? "Order" : "الطلب",
      rowHeader: true,
      cell: item => (
        <div className={styles.compactStack}>
          <LtrValue mono>{item.order_reference}</LtrValue>
          <span className={styles.mutedText}>
            <LtrValue mono>{item.id.slice(0, 8)}…</LtrValue>
          </span>
        </div>
      ),
    },
    {
      key: "claim",
      header: en ? "Claim" : "المطالبة",
      cell: item => (
        <div className={styles.compactStack}>
          <LtrValue mono>{item.claim}</LtrValue>
          <span className={styles.mutedText}>{item.actor_email ?? (en ? "System" : "النظام")}</span>
        </div>
      ),
    },
    {
      key: "amount",
      header: en ? "Amount" : "المبلغ",
      align: "end",
      cell: item => <Money value={item.amount} currency={item.currency} />,
    },
    {
      key: "status",
      header: en ? "Status" : "الحالة",
      cell: item => (
        <div className={styles.compactStack}>
          <StatusBadge tone={statusTone(item.status)}>{statusLabel(item.status, en)}</StatusBadge>
          {item.status === "pending" && (
            <span className={styles.mutedText}>
              {en ? "Processor confirmed; awaiting sync" : "مؤكد من المزوّد؛ بانتظار المزامنة"}
            </span>
          )}
        </div>
      ),
    },
    {
      key: "details",
      header: en ? "Reason & evidence" : "السبب والإثبات",
      priority: "secondary",
      cell: item => (
        <div className={styles.compactStack}>
          <span>{item.reason}</span>
          <span className={styles.mutedText}>{item.evidence}</span>
        </div>
      ),
    },
    {
      key: "updated",
      header: en ? "Updated (UTC)" : "آخر تحديث (UTC)",
      priority: "secondary",
      cell: item => <LtrValue mono>{formatUtc(item.updated_at)}</LtrValue>,
    },
    {
      key: "actions",
      header: en ? "Actions" : "إجراءات",
      cell: item => (
        <div className={styles.actionRow}>
          <Link
            href={buildRefundsHref({ ...filters, reference: item.order_reference, page: "1" })}
            className={styles.touchLink}
          >
            {en ? "Inspect" : "فحص"}
          </Link>
          {item.status !== "completed" && !item.is_system && (
            <Button
              type="button"
              variant="outline"
              size="md"
              width="content"
              onClick={() => prefillRetry(item)}
            >
              {en ? "Load retry" : "تحميل الإعادة"}
            </Button>
          )}
        </div>
      ),
    },
  ];

  const ledgerColumns: readonly DataTableColumn<RefundLedgerEntry>[] = [
    {
      key: "kind",
      header: en ? "Entry" : "القيد",
      rowHeader: true,
      cell: entry => (
        <div className={styles.compactStack}>
          <span>{ledgerKindLabel(entry.kind, en)}</span>
          <span className={styles.mutedText}>
            <LtrValue mono>{entry.reference}</LtrValue>
          </span>
        </div>
      ),
    },
    {
      key: "processor",
      header: en ? "Processor" : "المزوّد",
      align: "end",
      cell: entry => <Money value={entry.processor} currency={entry.currency} />,
    },
    {
      key: "restaurant",
      header: en ? "Restaurant" : "المطعم",
      align: "end",
      cell: entry => <Money value={entry.restaurant} currency={entry.currency} />,
    },
    {
      key: "platform",
      header: en ? "Platform" : "المنصة",
      align: "end",
      cell: entry => <Money value={entry.platform} currency={entry.currency} />,
    },
    {
      key: "driver",
      header: en ? "Driver" : "السائق",
      align: "end",
      priority: "secondary",
      cell: entry => <Money value={entry.driver_amount} currency={entry.currency} />,
    },
    {
      key: "posted",
      header: en ? "Posted (UTC)" : "الترحيل (UTC)",
      priority: "secondary",
      cell: entry => <LtrValue mono>{formatUtc(entry.posted_at)}</LtrValue>,
    },
  ];

  const customerReturnColumns: readonly DataTableColumn<RefundCustomerReturn>[] = [
    {
      key: "status",
      header: en ? "Customer status" : "حالة العميل",
      rowHeader: true,
      cell: row => <StatusBadge tone={statusTone(row.status)}>{statusLabel(row.status, en)}</StatusBadge>,
    },
    {
      key: "amount",
      header: en ? "Amount" : "المبلغ",
      align: "end",
      cell: row => <Money value={row.amount} currency={row.currency} />,
    },
    {
      key: "created",
      header: en ? "Created (UTC)" : "تاريخ الإنشاء (UTC)",
      cell: row => <LtrValue mono>{formatUtc(row.created_at)}</LtrValue>,
    },
  ];

  const promoColumns: readonly DataTableColumn<RefundPromoLine>[] = [
    {
      key: "index",
      header: en ? "Line" : "البند",
      rowHeader: true,
      cell: line => <LtrValue mono>{String(line.index)}</LtrValue>,
    },
    {
      key: "paid",
      header: en ? "Net paid" : "صافي المدفوع",
      align: "end",
      cell: line => <Money value={line.paid} currency={orderData?.currency} />,
    },
    {
      key: "reserved",
      header: en ? "Reserved" : "محجوز",
      align: "end",
      cell: line => <Money value={line.reserved} currency={orderData?.currency} />,
    },
    {
      key: "remaining",
      header: en ? "Remaining" : "المتبقي",
      align: "end",
      cell: line => <Money value={line.remaining} currency={orderData?.currency} />,
    },
  ];

  return (
    <div className={styles.stack}>
      <header className={baseStyles.pageHeader}>
        <div className={baseStyles.pageHeaderCopy}>
          <h1 className={baseStyles.pageTitle}>
            {en ? "Electronic refunds" : "المبالغ المستردة إلكترونياً"}
          </h1>
          <p className={baseStyles.pageSubtitle}>
            {en
              ? "Inspect prior refunds, verify order ledger and customer-visible confirmations, and issue approved refund claims once."
              : "راجع الاستردادات السابقة وتحقق من دفتر الحسابات وتأكيد العميل وأصدر مطالبات الاسترداد المعتمدة مرة واحدة."}
          </p>
        </div>
        <div className={baseStyles.pageActions}>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Django renders this fallback. */}
          <a
            href="/api/v1/staff/console/refunds?legacy=1"
            className={shellStyles.utilityLink}
          >
            {en ? "Legacy console" : "الواجهة القديمة"}
          </a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Django renders this legacy view. */}
          <a
            href="/api/v1/staff/console/ledger"
            className={shellStyles.utilityLink}
          >
            {en ? "Ledger" : "دفتر الحسابات"}
          </a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Django renders this legacy view. */}
          <a
            href="/api/v1/staff/console/finance-refunds"
            className={shellStyles.utilityLink}
          >
            {en ? "Support requests" : "طلبات الدعم"}
          </a>
        </div>
      </header>

      {listData && (
        <section
          aria-label={en ? "Refund status summary" : "ملخص حالات الاسترداد"}
          className={styles.summaryGrid}
        >
          {(
            [
              ["", en ? "All refunds" : "جميع الاستردادات", listData.summary.total],
              ["completed", en ? "Completed" : "مكتمل", listData.summary.completed],
              ["pending", en ? "Pending" : "بانتظار التأكيد", listData.summary.pending],
              ["failed", en ? "Failed" : "فشل", listData.summary.failed],
            ] as const
          ).map(([key, label, count]) => (
            <Link
              key={key || "all"}
              href={buildRefundsHref({ ...filters, status: key, page: "1" })}
              className={[
                styles.summaryCard,
                filters.status === key ? styles.summaryCardActive : "",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <span className={styles.summaryLabel}>{label}</span>
              <span className={styles.summaryCount}>{count}</span>
            </Link>
          ))}
        </section>
      )}

      <section className={baseStyles.surfaceCard}>
        <div className={baseStyles.cardHeader}>
          <h2 className={baseStyles.cardTitle}>
            {en ? "Inspect order before refunding" : "فحص الطلب قبل الاسترداد"}
          </h2>
          <p className={baseStyles.cardDescription}>
            {en
              ? "Check the remaining refundable balance, provider net capture, ledger entries, and customer-visible confirmation."
              : "تحقق من الرصيد القابل للاسترداد وصافي التحصيل وقيود دفتر الحسابات وتأكيد العميل."}
          </p>
        </div>
        <form onSubmit={handleLookupSubmit} className={styles.lookupForm}>
          <div className={styles.lookupField}>
            <label htmlFor={lookupInputId} className={baseStyles.formLabel}>
              {en ? "Order reference" : "مرجع الطلب"}
            </label>
            <input
              id={lookupInputId}
              className={styles.lookupInput}
              dir="ltr"
              maxLength={24}
              value={lookupInput}
              onChange={e => setLookupInput(e.target.value)}
              placeholder="BB-1A2B3C4D"
            />
          </div>
          <Button type="submit" variant="secondary" size="md" width="content">
            {en ? "Inspect order" : "فحص الطلب"}
          </Button>
          {filters.reference && (
            <Button
              type="button"
              variant="outline"
              size="md"
              width="content"
              onClick={() => {
                setLookupInput("");
                applyFilters({ reference: "", page: "1" });
              }}
            >
              {en ? "Clear order" : "مسح الطلب"}
            </Button>
          )}
        </form>

        {orderState === "loading" && (
          <LoadingState label={en ? "Loading order refund state…" : "جارٍ تحميل حالة استرداد الطلب…"} rows={2} />
        )}
        {orderState === "not_found" && (
          <NoticeBanner tone="warning" role="alert">
            {en ? "No order matched that reference." : "لم يتم العثور على طلب بهذا المرجع."}
          </NoticeBanner>
        )}
        {orderState === "error" && (
          <ErrorRetryState
            title={en ? "Could not load order details" : "تعذّر تحميل تفاصيل الطلب"}
            errorCode={orderError}
            retryLabel={en ? "Retry" : "إعادة المحاولة"}
            onRetry={() => setOrderReloadKey(k => k + 1)}
          />
        )}
        {orderState === "ready" && orderData && (
          <div className={styles.stack}>
            <DetailGrid
              title={`${orderData.reference} · ${orderData.payment_status}`}
              columns={3}
              items={[
                {
                  key: "eligibility",
                  label: en ? "Eligibility" : "الأهلية",
                  value: (
                    <StatusBadge tone={orderData.eligible ? "success" : "warning"}>
                      {orderData.eligible
                        ? en ? "Eligible" : "مؤهل"
                        : en ? "Not eligible" : "غير مؤهل"}
                    </StatusBadge>
                  ),
                },
                {
                  key: "captured",
                  label: en ? "Captured amount" : "المبلغ المحصّل",
                  value: <Money value={orderData.captured_amount} currency={orderData.currency} />,
                },
                {
                  key: "net_captured",
                  label: en ? "Provider net capture" : "صافي التحصيل لدى المزوّد",
                  value: (
                    <Money
                      value={orderData.attempt?.net_captured ?? "0.00"}
                      currency={orderData.currency}
                    />
                  ),
                },
                {
                  key: "completed",
                  label: en ? "Completed refunds" : "الاستردادات المكتملة",
                  value: (
                    <Money value={orderData.completed_refunded_amount} currency={orderData.currency} />
                  ),
                },
                {
                  key: "reserved",
                  label: en ? "Reserved (incl. open/failed)" : "المحجوز (شامل المعلق/الفاشل)",
                  value: (
                    <Money value={orderData.reserved_refunded_amount} currency={orderData.currency} />
                  ),
                },
                {
                  key: "remaining",
                  label: en ? "Remaining refundable" : "المتبقي للاسترداد",
                  value: (
                    <Money
                      size="md"
                      value={orderData.remaining_refundable}
                      currency={orderData.currency}
                    />
                  ),
                },
              ]}
            />

            {!orderData.eligible && orderData.ineligible_reason && (
              <NoticeBanner tone="warning">
                {ineligibleMessage(orderData.ineligible_reason, en)}
              </NoticeBanner>
            )}

            <div className={styles.actionRow}>
              <a href={orderData.links.ledger_order} className={styles.touchLink}>
                {en ? "Order ledger" : "دفتر الطلب"}
              </a>
              <a href={orderData.links.finance_history} className={styles.touchLink}>
                {en ? "Payment timeline" : "سجل الدفع"}
              </a>
              <a href={orderData.links.adjustments_order} className={styles.touchLink}>
                {en ? "Adjustments" : "التسويات"}
              </a>
              <Link href={orderData.links.orders_detail} className={styles.touchLink}>
                {en ? "Order detail" : "تفاصيل الطلب"}
              </Link>
            </div>

            <DataTable
              caption={en ? "Customer-visible confirmation" : "التأكيد الظاهر للعميل"}
              columns={customerReturnColumns}
              rows={orderData.customer_returns}
              getRowKey={row => `${row.kind}-${row.created_at}-${row.amount}-${row.status}`}
              mobileStacked
              emptyState={
                <p className={styles.mutedText}>
                  {en
                    ? "No electronic return is visible to the customer yet. Internal claim IDs, reasons, evidence, and staff emails are never exposed."
                    : "لا يوجد استرداد إلكتروني ظاهر للعميل بعد. لا تُعرض معرّفات المطالبة أو الأسباب أو الإثباتات أو بريد الموظف للعميل."}
                </p>
              }
            />

            {orderData.ledger_totals && (
              <DetailGrid
                title={en ? "Ledger totals" : "إجماليات دفتر الحسابات"}
                columns={3}
                items={[
                  {
                    key: "sale_proc",
                    label: en ? "Sale (processor)" : "البيع (المزوّد)",
                    value: (
                      <Money
                        value={orderData.ledger_totals.sale_processor}
                        currency={orderData.ledger_totals.currency}
                      />
                    ),
                  },
                  {
                    key: "ref_proc",
                    label: en ? "Refunded (processor)" : "المسترد (المزوّد)",
                    value: (
                      <Money
                        value={orderData.ledger_totals.refunded_processor}
                        currency={orderData.ledger_totals.currency}
                      />
                    ),
                  },
                  {
                    key: "net_proc",
                    label: en ? "Net processor" : "صافي المزوّد",
                    value: (
                      <Money
                        value={orderData.ledger_totals.net_processor}
                        currency={orderData.ledger_totals.currency}
                      />
                    ),
                  },
                  {
                    key: "net_rest",
                    label: en ? "Net restaurant" : "صافي المطعم",
                    value: (
                      <Money
                        value={orderData.ledger_totals.net_restaurant}
                        currency={orderData.ledger_totals.currency}
                      />
                    ),
                  },
                  {
                    key: "net_plat",
                    label: en ? "Net platform" : "صافي المنصة",
                    value: (
                      <Money
                        value={orderData.ledger_totals.net_platform}
                        currency={orderData.ledger_totals.currency}
                      />
                    ),
                  },
                  {
                    key: "net_drv",
                    label: en ? "Net driver" : "صافي السائق",
                    value: (
                      <Money
                        value={orderData.ledger_totals.net_driver}
                        currency={orderData.ledger_totals.currency}
                      />
                    ),
                  },
                ]}
              />
            )}

            <DataTable
              caption={en ? "Order ledger entries" : "قيود دفتر حسابات الطلب"}
              columns={ledgerColumns}
              rows={orderData.ledger_entries}
              getRowKey={entry => entry.id}
              mobileStacked
              emptyState={
                <p className={styles.mutedText}>
                  {en
                    ? "No ledger entries posted yet (pre-delivery orders post after delivery)."
                    : "لا توجد قيود مرحّلة بعد (تُرحّل القيود للطلبات بعد التسليم)."}
                </p>
              }
            />

            {orderData.has_promotion && orderData.promotion_lines.length > 0 && (
              <DataTable
                caption={
                  en
                    ? `Promotion line breakdown${orderData.promotion_code ? ` (${orderData.promotion_code})` : ""}`
                    : `توزيع بنود العرض${orderData.promotion_code ? ` (${orderData.promotion_code})` : ""}`
                }
                columns={promoColumns}
                rows={orderData.promotion_lines}
                getRowKey={line => String(line.index)}
                mobileStacked
              />
            )}
          </div>
        )}
      </section>

      <div ref={formHeadingRef}>
        <FormCard
          title={en ? "Issue or retry refund" : "إصدار أو إعادة محاولة استرداد"}
          description={
            en
              ? "Use the same claim ID and details for retries. Never create a new claim after an uncertain response."
              : "استخدم نفس معرّف المطالبة والتفاصيل عند إعادة المحاولة. لا تنشئ مطالبة جديدة بعد استجابة غير مؤكدة."
          }
          busy={submitting || rechecking}
          onSubmit={handleIssueSubmit}
          notice={
            <>
              {conflictCode && (
                <ConflictBanner
                  title={
                    uncertainWrite
                      ? en ? "Uncertain outcome — recheck before retrying" : "نتيجة غير مؤكدة — أعد التحقق قبل المحاولة"
                      : en ? "Refund rejected" : "تم رفض الاسترداد"
                  }
                  description={formError ?? undefined}
                  actionLabel={en ? "Recheck order & refunds" : "إعادة التحقق من الطلب والاستردادات"}
                  busy={rechecking}
                  onAction={recheckState}
                />
              )}
              {!conflictCode && formError && (
                <NoticeBanner tone="error" role="alert">
                  {formError}
                </NoticeBanner>
              )}
              {formNotice && (
                <NoticeBanner tone="success">{formNotice}</NoticeBanner>
              )}
            </>
          }
          actions={
            <>
              <Button
                type="submit"
                variant="primary"
                size="md"
                width="content"
                loading={submitting}
                disabled={uncertainWrite}
              >
                {en ? "Issue refund" : "إصدار الاسترداد"}
              </Button>
              {uncertainWrite && (
                <Button
                  type="button"
                  variant="secondary"
                  size="md"
                  width="content"
                  loading={rechecking}
                  onClick={recheckState}
                >
                  {en ? "Recheck before retrying" : "أعد التحقق قبل الإعادة"}
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="md"
                width="content"
                onClick={() => {
                  setForm({ ...EMPTY_FORM, reference: filters.reference });
                  setFormError(null);
                  setConflictCode(null);
                  setFormNotice(null);
                  setUncertainWrite(false);
                }}
              >
                {en ? "Reset form" : "إعادة ضبط النموذج"}
              </Button>
            </>
          }
        >
          <FormField
            id={refFieldId}
            label={en ? "Order reference" : "مرجع الطلب"}
            required
          >
            {controlProps => (
              <input
                {...controlProps}
                dir="ltr"
                maxLength={24}
                value={form.reference}
                onChange={e => setForm(prev => ({ ...prev, reference: e.target.value }))}
                placeholder="BB-1A2B3C4D"
              />
            )}
          </FormField>

          <FormField
            id={claimFieldId}
            label={en ? "Approved claim ID" : "معرّف المطالبة المعتمدة"}
            hint={en ? "Must not start with auto:" : "يجب ألا يبدأ بـ auto:"}
            required
          >
            {controlProps => (
              <input
                {...controlProps}
                dir="ltr"
                maxLength={64}
                value={form.claim}
                onChange={e => setForm(prev => ({ ...prev, claim: e.target.value }))}
                placeholder="CASE-42"
              />
            )}
          </FormField>

          <FormField
            id={amountFieldId}
            label={en ? "Amount in order currency" : "المبلغ بعملة الطلب"}
            hint={
              orderData?.reference === form.reference.trim().toUpperCase()
                ? en
                  ? `Remaining: ${orderData.remaining_refundable} ${orderData.currency}`
                  : `المتبقي: ${orderData.remaining_refundable} ${orderData.currency}`
                : undefined
            }
            required
          >
            {controlProps => (
              <input
                {...controlProps}
                dir="ltr"
                inputMode="decimal"
                maxLength={11}
                value={form.amount}
                onChange={e => setForm(prev => ({ ...prev, amount: e.target.value }))}
                placeholder="50.00"
              />
            )}
          </FormField>

          <FormField
            id={reasonFieldId}
            label={en ? "Refund reason" : "سبب الاسترداد"}
            span="full"
            required
          >
            {controlProps => (
              <input
                {...controlProps}
                maxLength={500}
                value={form.reason}
                onChange={e => setForm(prev => ({ ...prev, reason: e.target.value }))}
              />
            )}
          </FormField>

          <FormField
            id={evidenceFieldId}
            label={en ? "Reconciliation evidence" : "إثبات التسوية"}
            span="full"
            required
          >
            {controlProps => (
              <input
                {...controlProps}
                maxLength={500}
                value={form.evidence}
                onChange={e => setForm(prev => ({ ...prev, evidence: e.target.value }))}
              />
            )}
          </FormField>

          <FormField
            id={linesFieldId}
            label={
              en
                ? "Affected lines for a partial promotion refund"
                : "البنود المشمولة بالاسترداد الجزئي لطلب عليه عرض"
            }
            hint={
              en
                ? 'Enter the net refund per line. The first line is 0. Use "fee" for delivery. Leave blank for other orders.'
                : 'أدخل صافي الاسترداد لكل بند. يبدأ الترقيم من 0. استخدم "fee" للتوصيل. اتركه فارغاً للطلبات الأخرى.'
            }
            span="full"
          >
            {controlProps => (
              <input
                {...controlProps}
                dir="ltr"
                maxLength={2000}
                value={form.line_allocations}
                onChange={e => setForm(prev => ({ ...prev, line_allocations: e.target.value }))}
                placeholder='[{"index":0,"amount":"3.50"}]'
              />
            )}
          </FormField>
        </FormCard>
      </div>

      <FilterBar
        ariaLabel={en ? "Filter refund history" : "تصفية سجل الاستردادات"}
        onSubmit={handleFilterSubmit}
        onReset={handleResetFilters}
        applyLabel={en ? "Apply" : "تطبيق"}
        clearLabel={en ? "Reset" : "إعادة ضبط"}
      >
        <FilterField id={qInputId} label={en ? "Search claim, order, or ID" : "بحث بالمطالبة أو الطلب أو المعرّف"}>
          <input
            id={qInputId}
            dir="ltr"
            maxLength={64}
            value={filterDraft.q}
            onChange={e => setFilterDraft(prev => ({ ...prev, q: e.target.value }))}
          />
        </FilterField>

        <FilterField id={statusInputId} label={en ? "Status" : "الحالة"}>
          <select
            id={statusInputId}
            value={filterDraft.status}
            onChange={e => setFilterDraft(prev => ({ ...prev, status: e.target.value }))}
          >
            <option value="">{en ? "All statuses" : "كل الحالات"}</option>
            <option value="completed">{en ? "Completed" : "مكتمل"}</option>
            <option value="pending">{en ? "Pending confirmation" : "بانتظار التأكيد"}</option>
            <option value="failed">{en ? "Failed" : "فشل"}</option>
          </select>
        </FilterField>

        <FilterField id={currencyInputId} label={en ? "Currency" : "العملة"}>
          <select
            id={currencyInputId}
            value={filterDraft.currency}
            onChange={e => setFilterDraft(prev => ({ ...prev, currency: e.target.value }))}
          >
            <option value="">{en ? "All currencies" : "كل العملات"}</option>
            {(listData?.currencies ?? []).map(cur => (
              <option key={cur} value={cur}>
                {cur}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField id={sortInputId} label={en ? "Sort" : "الترتيب"}>
          <select
            id={sortInputId}
            value={filterDraft.sort}
            onChange={e => setFilterDraft(prev => ({ ...prev, sort: e.target.value }))}
          >
            <option value="updated_desc">{en ? "Recently updated" : "الأحدث تحديثاً"}</option>
            <option value="updated_asc">{en ? "Oldest updated" : "الأقدم تحديثاً"}</option>
            <option value="created_desc">{en ? "Newest created" : "الأحدث إنشاءً"}</option>
            <option value="created_asc">{en ? "Oldest created" : "الأقدم إنشاءً"}</option>
          </select>
        </FilterField>

        <FilterField id={pageSizeInputId} label={en ? "Rows" : "الصفوف"}>
          <select
            id={pageSizeInputId}
            value={filterDraft.page_size}
            onChange={e => setFilterDraft(prev => ({ ...prev, page_size: e.target.value }))}
          >
            {PAGE_SIZE_OPTIONS.map(size => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </FilterField>
      </FilterBar>

      {listState === "loading" && (
        <LoadingState label={en ? "Loading refunds…" : "جارٍ تحميل الاستردادات…"} rows={4} />
      )}
      {listState === "error" && (
        <ErrorRetryState
          title={en ? "Could not load refunds" : "تعذّر تحميل الاستردادات"}
          errorCode={listError}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={() => setListReloadKey(k => k + 1)}
        />
      )}
      {listState === "ready" && listData && (
        <div className={styles.stack}>
          <DataTable
            caption={en ? "Electronic refunds" : "سجل الاستردادات الإلكترونية"}
            columns={refundColumns}
            rows={listData.items}
            getRowKey={item => item.id}
            mobileStacked
            emptyState={
              <EmptyState
                title={en ? "No refunds match these filters" : "لا توجد استردادات مطابقة للتصفية"}
                description={
                  en
                    ? "Issued electronic refunds will appear here. Try clearing your filters or inspect an order above."
                    : "ستظهر الاستردادات الإلكترونية الصادرة هنا. جرّب مسح التصفية أو فحص طلب أعلاه."
                }
                action={
                  <Button type="button" variant="outline" size="md" width="content" onClick={handleResetFilters}>
                    {en ? "Reset filters" : "إعادة ضبط التصفية"}
                  </Button>
                }
              />
            }
          />
          {listData.total_count > 0 && (
            <nav
              aria-label={en ? "Pagination" : "ترقيم الصفحات"}
              className={styles.paginationBar}
            >
              <span className={styles.mutedText}>
                {en
                  ? `Page ${listData.page} of ${listData.total_pages} (${listData.total_count} total)`
                  : `صفحة ${listData.page} من ${listData.total_pages} (${listData.total_count} إجمالي)`}
              </span>
              <div className={styles.actionRow}>
                {listData.has_previous && (
                  <Link
                    href={buildRefundsHref({ ...filters, page: String(listData.page - 1) })}
                    className={shellStyles.utilityLink}
                  >
                    {en ? "Previous" : "السابق"}
                  </Link>
                )}
                {listData.has_next && (
                  <Link
                    href={buildRefundsHref({ ...filters, page: String(listData.page + 1) })}
                    className={shellStyles.utilityLink}
                  >
                    {en ? "Next" : "التالي"}
                  </Link>
                )}
              </div>
            </nav>
          )}
        </div>
      )}
    </div>
  );
}
