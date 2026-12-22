"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { clearDevice, RequestError } from "@/components/identity/api";
import { useAdminShell } from "./admin-shell";
import { LtrValue, Money, StatusBadge } from "./detail";
import { ConfirmDialog } from "./dialog";
import { ConflictBanner, ErrorRetryState, LoadingState, NoticeBanner } from "./feedback";
import { FormField } from "./form";
import { dashboardPathFromLocation } from "./paths";
import baseStyles from "./dashboard.module.css";
import shellStyles from "./shell-views.module.css";

export type OrderActionsProps = {
  orderId: string;
  refresh: () => void;
};

type CaseDecision = "retry" | "approve_cash" | "fail" | "cancel";
type ActionKind = "resolve_case" | "cancel" | "authorize_cash";

type ActionableCase = {
  id: string;
  attempt: number;
  reason: "unreachable" | "failed_handoff" | "cash_discrepancy";
  reason_label: string;
  details: string;
  reported_by_email: string;
  reported_at: string;
  cash_due: string | null;
  cash_offered: string | null;
  can_approve: boolean;
  decisions: CaseDecision[];
};

type OrderActionsState = {
  order_id: string;
  reference: string;
  order_status: string;
  delivery_status: string;
  payment_status: string;
  payment_method: string;
  total: string;
  currency: string;
  updated_at: string;
  actions: {
    cancel: {
      allowed: boolean;
      requires_after_pickup: boolean;
      reason_code: "invalid_transition" | null;
    };
    authorize_cash: {
      allowed: boolean;
      max_exclusive_amount: string | null;
      has_cash_exception: boolean;
      reason_code: "already_authorized" | "not_eligible" | null;
    };
    open_case: ActionableCase | null;
  };
};

type ActionPayload =
  | {
      grant_id: number;
      action: "cancel";
      order_id: string;
      reason: string;
      after_pickup?: "yes";
    }
  | {
      grant_id: number;
      action: "authorize_cash";
      order_id: string;
      amount: string;
      reason: string;
    }
  | {
      grant_id: number;
      action: "resolve_case";
      case_id: string;
      decision: CaseDecision;
      reason: string;
      after_pickup: "yes";
    };

type FetchResult =
  | { status: "ready"; data: OrderActionsState }
  | { status: "denied" }
  | { status: "not_found" }
  | { status: "error"; code: string };

type BannerState =
  | { kind: "success"; code: string }
  | { kind: "conflict"; code: string }
  | { kind: "uncertain" }
  | { kind: "denied" }
  | { kind: "not_found" }
  | { kind: "error"; code: string };

type FieldErrors = {
  decision?: string;
  caseReason?: string;
  casePickup?: string;
  cancelReason?: string;
  cancelPickup?: string;
  cashAmount?: string;
  cashReason?: string;
};

type PendingAction =
  | { kind: "resolve_case"; payload: Extract<ActionPayload, { action: "resolve_case" }> }
  | { kind: "cancel"; payload: Extract<ActionPayload, { action: "cancel" }> }
  | { kind: "authorize_cash"; payload: Extract<ActionPayload, { action: "authorize_cash" }> };

const CASH_PATTERN = /^[0-9]{1,8}(?:\.[0-9]{1,2})?$/;

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function parseCents(raw: string): bigint | null {
  if (!CASH_PATTERN.test(raw)) return null;
  const [whole, frac = ""] = raw.split(".");
  return BigInt(whole) * BigInt(100) + BigInt(frac.padEnd(2, "0"));
}

function formatUtcTimestamp(iso: string): string {
  return iso.replace("T", " ").replace(/\.\d+Z$/, "Z");
}

function redirectUnauthorized() {
  clearDevice();
  const returnTo = dashboardPathFromLocation(
    window.location.pathname,
    window.location.search,
    "/admin",
  );
  window.location.replace(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
}

async function fetchCsrfToken(): Promise<string> {
  let response: Response;
  try {
    response = await fetch("/api/v1/auth/csrf", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    throw new RequestError(0, "csrf_unavailable");
  }
  if (!response.ok) {
    throw new RequestError(response.status, "csrf_failed");
  }
  const payload = (await response.json().catch(() => null)) as { csrfToken?: unknown } | null;
  if (!payload || typeof payload.csrfToken !== "string" || !payload.csrfToken) {
    throw new RequestError(500, "csrf_failed");
  }
  return payload.csrfToken;
}

function successMessage(code: string, en: boolean): string {
  switch (code) {
    case "case_resolved":
      return en ? "Delivery decision recorded." : "تم تسجيل قرار التوصيل.";
    case "cash_authorized":
      return en
        ? "Cash exception authorized. Ask the driver to refresh."
        : "تم اعتماد الاستثناء النقدي. اطلب من السائق التحديث.";
    case "order_cancelled":
      return en ? "Order cancelled." : "تم إلغاء الطلب.";
    default:
      return en ? "Order action recorded." : "تم تسجيل إجراء الطلب.";
  }
}

function errorMessage(code: string, en: boolean): string {
  switch (code) {
    case "reason_required":
      return en
        ? "Enter a cancellation reason of up to 500 characters."
        : "أدخل سبب إلغاء لا يزيد عن 500 حرف.";
    case "invalid_transition":
      return en ? "This order can no longer be cancelled." : "لم يعد بالإمكان إلغاء هذا الطلب.";
    case "conflict":
      return en
        ? "The order changed. Review the latest state before retrying."
        : "تغيّرت حالة الطلب. راجع آخر تحديث قبل إعادة المحاولة.";
    case "order_not_found":
      return en ? "Order not found." : "الطلب غير موجود.";
    default:
      return en ? "Check the submitted details." : "تحقق من التفاصيل المرسلة.";
  }
}

function decisionLabel(decision: CaseDecision, openCase: ActionableCase, currency: string, en: boolean): string {
  switch (decision) {
    case "retry":
      return en ? "Retry delivery" : "إعادة محاولة التوصيل";
    case "approve_cash":
      return en
        ? `Retry and collect only ${openCase.cash_offered ?? ""} ${currency}`
        : `إعادة المحاولة وتحصيل فقط ${openCase.cash_offered ?? ""} ${currency}`;
    case "fail":
      return en ? "Mark delivery failed" : "تسجيل فشل التوصيل";
    case "cancel":
      return en ? "Cancel order" : "إلغاء الطلب";
  }
}

function dialogCopy(pending: PendingAction, openCase: ActionableCase | null, currency: string, en: boolean) {
  if (pending.kind === "cancel") {
    return {
      title: en ? "Cancel order" : "إلغاء الطلب",
      description: pending.payload.after_pickup
        ? en
          ? "This cancels a picked-up order, ends the active trip, and leaves cash on delivery uncollected."
          : "سيؤدي هذا إلى إلغاء طلب تم استلامه وإنهاء الرحلة وإبقاء الدفع عند الاستلام غير محصّل."
        : en
          ? "This cancels the order and leaves cash on delivery uncollected."
          : "سيؤدي هذا إلى إلغاء الطلب وإبقاء الدفع عند الاستلام غير محصّل.",
      confirmLabel: en ? "Confirm cancel" : "تأكيد الإلغاء",
      variant: "destructive" as const,
      role: "alertdialog" as const,
    };
  }
  if (pending.kind === "authorize_cash") {
    return {
      title: en ? "Authorize cash exception" : "اعتماد الاستثناء النقدي",
      description: en
        ? `Authorize collecting ${pending.payload.amount} ${currency} instead of the full order total. This can only be done once per order.`
        : `سيتم اعتماد تحصيل ${pending.payload.amount} ${currency} بدلًا من الإجمالي الكامل. يمكن تنفيذ ذلك مرة واحدة فقط لكل طلب.`,
      confirmLabel: en ? "Confirm authorization" : "تأكيد الاعتماد",
      variant: "primary" as const,
      role: "dialog" as const,
    };
  }
  const decision = pending.payload.decision;
  if (decision === "cancel" || decision === "fail") {
    return {
      title: decision === "cancel" ? (en ? "Cancel order from case" : "إلغاء الطلب من البلاغ") : (en ? "Mark delivery failed" : "تسجيل فشل التوصيل"),
      description: en
        ? "This ends the driver assignment and leaves cash on delivery uncollected."
        : "سيؤدي هذا إلى إنهاء إسناد السائق وإبقاء الدفع عند الاستلام غير محصّل.",
      confirmLabel: en ? "Confirm decision" : "تأكيد القرار",
      variant: "destructive" as const,
      role: "alertdialog" as const,
    };
  }
  if (decision === "approve_cash") {
    return {
      title: en ? "Approve lower cash amount" : "اعتماد مبلغ نقدي أقل",
      description: en
        ? `Waive the remaining balance so the driver collects ${openCase?.cash_offered ?? ""} ${currency}. Verified customer code confirmation is still required.`
        : `إعفاء العميل من الرصيد المتبقي ليحصّل السائق ${openCase?.cash_offered ?? ""} ${currency}. يظل تأكيد التسليم برمز العميل مطلوبًا.`,
      confirmLabel: en ? "Confirm approval" : "تأكيد الاعتماد",
      variant: "primary" as const,
      role: "dialog" as const,
    };
  }
  return {
    title: en ? "Retry delivery" : "إعادة محاولة التوصيل",
    description: en
      ? "The driver will receive a fresh delivery attempt and code to complete handoff."
      : "سيحصل السائق على محاولة تسليم جديدة ورمز جديد لإتمام التسليم.",
    confirmLabel: en ? "Confirm retry" : "تأكيد إعادة المحاولة",
    variant: "primary" as const,
    role: "dialog" as const,
  };
}

export function OrderActions({ orderId, refresh }: OrderActionsProps) {
  const { en, overview, scopeKey, session } = useAdminShell();
  const baseId = useId();

  const [reloadTick, setReloadTick] = useState(0);
  const fetchKey = `${orderId}|${scopeKey}|${reloadTick}`;
  const [fetchResult, setFetchResult] = useState<{ key: string; value: FetchResult } | null>(null);

  const canOperate = Boolean(overview.capabilities.operations);
  const state: { status: "loading" } | FetchResult =
    !canOperate
      ? { status: "denied" }
      : fetchResult?.key === fetchKey
        ? fetchResult.value
        : { status: "loading" };

  const [banner, setBanner] = useState<BannerState | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const inFlightRef = useRef(false);
  const triggerRefs = useRef<Record<ActionKind, HTMLButtonElement | null>>({
    resolve_case: null,
    cancel: null,
    authorize_cash: null,
  });
  const lastTriggerRef = useRef<HTMLElement | null>(null);

  const [draftVersion, setDraftVersion] = useState("");
  const [decision, setDecision] = useState<"" | CaseDecision>("");
  const [caseReason, setCaseReason] = useState("");
  const [caseAfterPickup, setCaseAfterPickup] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelAfterPickup, setCancelAfterPickup] = useState(false);
  const [cashAmount, setCashAmount] = useState("");
  const [cashReason, setCashReason] = useState("");

  useEffect(() => {
    if (!canOperate || !orderId) return;
    const controller = new AbortController();

    fetch(`/api/v1/staff/order-actions?order_id=${encodeURIComponent(orderId)}`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "X-Identity-ID": String(session.id) },
      signal: controller.signal,
    })
      .then(async response => {
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          redirectUnauthorized();
          return;
        }
        if (response.status === 403) {
          setFetchResult({ key: fetchKey, value: { status: "denied" } });
          return;
        }
        if (response.status === 404) {
          setFetchResult({ key: fetchKey, value: { status: "not_found" } });
          return;
        }
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload) {
          setFetchResult({
            key: fetchKey,
            value: { status: "error", code: errorCodeFromBody(payload) },
          });
          return;
        }
        setFetchResult({
          key: fetchKey,
          value: { status: "ready", data: payload as OrderActionsState },
        });
      })
      .catch(error => {
        if (controller.signal.aborted || isAbortError(error)) return;
        setFetchResult({ key: fetchKey, value: { status: "error", code: "unavailable" } });
      });

    return () => controller.abort();
  }, [canOperate, fetchKey, orderId, session.id]);

  if (!canOperate) return null;

  const readyState = state.status === "ready" ? state.data : null;
  const activeVersion = readyState ? `${readyState.order_id}:${readyState.updated_at}` : "";
  const isCurrentDraft = draftVersion === activeVersion;

  const currentDecision = isCurrentDraft ? decision : "";
  const currentCaseReason = isCurrentDraft ? caseReason : "";
  const currentCasePickup = isCurrentDraft ? caseAfterPickup : false;
  const currentCancelReason = isCurrentDraft ? cancelReason : "";
  const currentCancelPickup = isCurrentDraft ? cancelAfterPickup : false;
  const currentCashAmount = isCurrentDraft ? cashAmount : "";
  const currentCashReason = isCurrentDraft ? cashReason : "";
  const activeErrors = isCurrentDraft ? fieldErrors : {};

  function ensureDraftVersion() {
    if (!isCurrentDraft) {
      setDraftVersion(activeVersion);
      setDecision("");
      setCaseReason("");
      setCaseAfterPickup(false);
      setCancelReason("");
      setCancelAfterPickup(false);
      setCashAmount("");
      setCashReason("");
      setFieldErrors({});
    }
  }

  function resetDrafts() {
    setDraftVersion("");
    setDecision("");
    setCaseReason("");
    setCaseAfterPickup(false);
    setCancelReason("");
    setCancelAfterPickup(false);
    setCashAmount("");
    setCashReason("");
    setFieldErrors({});
  }

  const controlsLocked =
    busy ||
    session.grant_id === null ||
    banner?.kind === "conflict" ||
    banner?.kind === "uncertain" ||
    banner?.kind === "denied";

  function handleReload() {
    setBanner(null);
    setPending(null);
    resetDrafts();
    setReloadTick(tick => tick + 1);
    refresh();
  }

  function requestResolveCase() {
    if (!readyState || !readyState.actions.open_case || session.grant_id === null) return;
    ensureDraftVersion();
    const errors: FieldErrors = {};
    if (!currentDecision || !readyState.actions.open_case.decisions.includes(currentDecision)) {
      errors.decision = en ? "Choose a decision." : "اختر القرار.";
    }
    const trimmedReason = currentCaseReason.trim();
    if (!trimmedReason || trimmedReason.length > 500) {
      errors.caseReason = en
        ? "Enter a reason of up to 500 characters."
        : "أدخل سببًا لا يزيد عن 500 حرف.";
    }
    if (!currentCasePickup) {
      errors.casePickup = en
        ? "Confirm that you reviewed this report after driver pickup."
        : "أكّد أنك راجعت البلاغ بعد استلام السائق للطلب.";
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0 || !currentDecision) return;

    lastTriggerRef.current = triggerRefs.current.resolve_case;
    setPending({
      kind: "resolve_case",
      payload: {
        grant_id: session.grant_id,
        action: "resolve_case",
        case_id: readyState.actions.open_case.id,
        decision: currentDecision,
        reason: trimmedReason,
        after_pickup: "yes",
      },
    });
  }

  function requestCancel() {
    if (!readyState || !readyState.actions.cancel.allowed || session.grant_id === null) return;
    ensureDraftVersion();
    const errors: FieldErrors = {};
    const trimmedReason = currentCancelReason.trim();
    if (!trimmedReason || trimmedReason.length > 500) {
      errors.cancelReason = en
        ? "Enter a cancellation reason of up to 500 characters."
        : "أدخل سبب إلغاء لا يزيد عن 500 حرف.";
    }
    if (readyState.actions.cancel.requires_after_pickup && !currentCancelPickup) {
      errors.cancelPickup = en
        ? "Confirm that you reviewed this cancellation after driver pickup."
        : "أكّد أنك راجعت هذا الإلغاء بعد استلام السائق للطلب.";
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    lastTriggerRef.current = triggerRefs.current.cancel;
    const payload: Extract<ActionPayload, { action: "cancel" }> = {
      grant_id: session.grant_id,
      action: "cancel",
      order_id: readyState.order_id,
      reason: trimmedReason,
      ...(readyState.actions.cancel.requires_after_pickup ? { after_pickup: "yes" as const } : {}),
    };
    setPending({ kind: "cancel", payload });
  }

  function requestAuthorizeCash() {
    if (!readyState || !readyState.actions.authorize_cash.allowed || session.grant_id === null) return;
    ensureDraftVersion();
    const errors: FieldErrors = {};
    const amountRaw = currentCashAmount.trim();
    const amountCents = parseCents(amountRaw);
    const totalCents = parseCents(readyState.total);
    if (amountCents === null || (totalCents !== null && amountCents >= totalCents)) {
      errors.cashAmount = en
        ? `Enter a valid amount lower than ${readyState.total} ${readyState.currency}.`
        : `أدخل مبلغًا صالحًا أقل من ${readyState.total} ${readyState.currency}.`;
    }
    const trimmedReason = currentCashReason.trim();
    if (!trimmedReason || trimmedReason.length > 500) {
      errors.cashReason = en
        ? "Enter a waiver reason of up to 500 characters."
        : "أدخل سبب إعفاء لا يزيد عن 500 حرف.";
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    lastTriggerRef.current = triggerRefs.current.authorize_cash;
    setPending({
      kind: "authorize_cash",
      payload: {
        grant_id: session.grant_id,
        action: "authorize_cash",
        order_id: readyState.order_id,
        amount: amountRaw,
        reason: trimmedReason,
      },
    });
  }

  async function submitConfirmed() {
    if (!pending || inFlightRef.current) return;
    inFlightRef.current = true;
    setBusy(true);
    setBanner(null);

    try {
      const csrfToken = await fetchCsrfToken();
      const response = await fetch("/api/v1/staff/order-actions", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          "X-Identity-ID": String(session.id),
          "X-CSRFToken": csrfToken,
        },
        body: JSON.stringify(pending.payload),
      });
      const body = await response.json().catch(() => null);

      if (response.status === 401) {
        redirectUnauthorized();
        return;
      }

      if (response.status === 403) {
        setPending(null);
        setBanner({ kind: "denied" });
        return;
      }

      if (response.status === 404) {
        setPending(null);
        setBanner({ kind: "not_found" });
        return;
      }

      if (response.status === 409) {
        setPending(null);
        setBanner({ kind: "conflict", code: errorCodeFromBody(body) });
        return;
      }

      if (response.status >= 500) {
        setPending(null);
        setBanner({ kind: "uncertain" });
        return;
      }

      if (!response.ok) {
        const code = errorCodeFromBody(body);
        setPending(null);
        if (code === "reason_required" && pending.kind === "cancel") {
          setFieldErrors({ cancelReason: errorMessage(code, en) });
        } else {
          setBanner({ kind: "error", code });
        }
        return;
      }

      const code =
        body && typeof body === "object" && "message_code" in body && typeof body.message_code === "string"
          ? body.message_code
          : "recorded";
      setPending(null);
      resetDrafts();
      setBanner({ kind: "success", code });
      setReloadTick(tick => tick + 1);
      refresh();
    } catch {
      setPending(null);
      setBanner({ kind: "uncertain" });
    } finally {
      setBusy(false);
      inFlightRef.current = false;
    }
  }

  const activeDialog =
    pending && readyState ? dialogCopy(pending, readyState.actions.open_case, readyState.currency, en) : null;

  const hasAnyAction = Boolean(
    readyState &&
      (readyState.actions.open_case ||
        readyState.actions.cancel.allowed ||
        readyState.actions.authorize_cash.allowed),
  );

  return (
    <section
      className={baseStyles.surfaceCard}
      aria-labelledby={`${baseId}-heading`}
    >
      <div className={baseStyles.cardHeader}>
        <h2 id={`${baseId}-heading`} className={baseStyles.cardTitle}>
          {en ? "Order actions" : "إجراءات الطلب"}
        </h2>
        <p className={baseStyles.cardDescription}>
          {en
            ? "Execute authorized operations actions using the same rules and audit trail as the legacy orders console."
            : "تنفيذ إجراءات العمليات المعتمدة بنفس القواعد وسجل التدقيق في لوحة الطلبات التقليدية."}
        </p>
      </div>

      {banner?.kind === "success" && (
        <NoticeBanner tone="success">{successMessage(banner.code, en)}</NoticeBanner>
      )}
      {banner?.kind === "denied" && (
        <NoticeBanner tone="error" role="alert">
          {en
            ? "You do not have operations permission to modify this order."
            : "لا تملك صلاحية العمليات لتعديل هذا الطلب."}
        </NoticeBanner>
      )}
      {banner?.kind === "not_found" && (
        <NoticeBanner tone="error" role="alert">
          {en ? "Order or delivery case could not be found." : "تعذّر العثور على الطلب أو بلاغ التوصيل."}
        </NoticeBanner>
      )}
      {banner?.kind === "error" && (
        <NoticeBanner tone="error" role="alert">
          {errorMessage(banner.code, en)}
        </NoticeBanner>
      )}
      {banner?.kind === "conflict" && (
        <ConflictBanner
          title={en ? "State changed" : "تغيّرت حالة الطلب"}
          description={errorMessage(banner.code, en)}
          actionLabel={en ? "Reload latest state" : "تحديث الحالة"}
          onAction={handleReload}
        />
      )}
      {banner?.kind === "uncertain" && (
        <NoticeBanner
          tone="warning"
          role="alert"
          title={en ? "Unable to confirm result" : "تعذّر تأكيد نتيجة الإجراء"}
          action={
            <Button type="button" variant="outline" size="md" width="content" onClick={handleReload}>
              {en ? "Reload" : "تحديث"}
            </Button>
          }
        >
          {en
            ? "Do not submit again until you reload and inspect the latest order state."
            : "لا تعد الإرسال قبل تحديث الصفحة ومراجعة أحدث حالة للطلب."}
        </NoticeBanner>
      )}

      {state.status === "loading" && (
        <LoadingState label={en ? "Checking available actions…" : "جارٍ التحقق من الإجراءات المتاحة…"} rows={2} />
      )}

      {state.status === "denied" && (
        <NoticeBanner tone="info">
          {en
            ? "Operations permission is required to modify orders."
            : "تتطلب تعديلات الطلبات صلاحية العمليات."}
        </NoticeBanner>
      )}

      {state.status === "not_found" && (
        <NoticeBanner tone="error" role="alert">
          {en ? "Order not found." : "الطلب غير موجود."}
        </NoticeBanner>
      )}

      {state.status === "error" && (
        <ErrorRetryState
          title={en ? "Unable to load order actions" : "تعذّر تحميل إجراءات الطلب"}
          errorCode={state.code}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={() => setReloadTick(tick => tick + 1)}
        />
      )}

      {readyState && (
        <div className={shellStyles.stack}>
          {!hasAnyAction && (
            <NoticeBanner tone="info">
              {readyState.actions.authorize_cash.has_cash_exception
                ? en
                  ? "No further operations actions are available. A cash exception has already been authorized for this order."
                  : "لا توجد إجراءات عمليات أخرى متاحة. تم اعتماد استثناء نقدي لهذا الطلب مسبقًا."
                : en
                  ? "No operations actions are available for this order's current state."
                  : "لا توجد إجراءات عمليات متاحة لحالة هذا الطلب الحالية."}
            </NoticeBanner>
          )}

          {readyState.actions.open_case && (() => {
            const openCase = readyState.actions.open_case;
            return (
              <section
                aria-labelledby={`${baseId}-case-heading`}
                className={baseStyles.surfaceCard}
              >
                <div className={baseStyles.cardHeader}>
                  <div className={shellStyles.badgeRow}>
                    <h3 id={`${baseId}-case-heading`} className={baseStyles.cardTitle}>
                      {en ? "Resolve delivery case" : "معالجة بلاغ التوصيل"}
                    </h3>
                    <StatusBadge tone="warning">
                      {en ? `Attempt #${openCase.attempt}` : `محاولة #${openCase.attempt}`}
                    </StatusBadge>
                  </div>
                  <p className={baseStyles.cardDescription}>
                    <strong>{openCase.reason_label}</strong> · <bdi>{openCase.reported_by_email}</bdi> ·{" "}
                    <LtrValue mono>{formatUtcTimestamp(openCase.reported_at)}</LtrValue>
                  </p>
                </div>

                <p dir="auto">{openCase.details}</p>
                {openCase.cash_due !== null && (
                  <p className={baseStyles.cardDescription}>
                    {en ? "Cash due" : "المطلوب نقدًا"}:{" "}
                    <Money value={openCase.cash_due} currency={readyState.currency} />
                    {openCase.cash_offered !== null && (
                      <>
                        {" · "}
                        {en ? "Offered" : "المبلغ المعروض"}:{" "}
                        <Money value={openCase.cash_offered} currency={readyState.currency} />
                      </>
                    )}
                  </p>
                )}

                <form
                  noValidate
                  className={baseStyles.formFieldset}
                  onSubmit={event => {
                    event.preventDefault();
                    requestResolveCase();
                  }}
                >
                  <fieldset className={baseStyles.formGrid} disabled={controlsLocked}>
                    <FormField
                      id={`${baseId}-case-decision`}
                      label={en ? "Decision" : "القرار"}
                      required
                      error={activeErrors.decision}
                      hint={
                        openCase.can_approve
                          ? en
                            ? "Approving a lower amount waives the balance. The driver must still confirm delivery with the customer code."
                            : "اعتماد مبلغ أقل يعفي العميل من الباقي. يظل تأكيد التسليم برمز العميل مطلوبًا."
                          : undefined
                      }
                    >
                      {controlProps => (
                        <select
                          {...controlProps}
                          value={currentDecision}
                          onChange={event => {
                            ensureDraftVersion();
                            setDecision(event.target.value as "" | CaseDecision);
                          }}
                        >
                          <option value="">{en ? "Choose a decision" : "اختر القرار"}</option>
                          {openCase.decisions.map(option => (
                            <option key={option} value={option}>
                              {decisionLabel(option, openCase, readyState.currency, en)}
                            </option>
                          ))}
                        </select>
                      )}
                    </FormField>

                    <FormField
                      id={`${baseId}-case-reason`}
                      label={en ? "Internal reason for decision" : "سبب القرار الداخلي"}
                      required
                      span="full"
                      error={activeErrors.caseReason}
                    >
                      {controlProps => (
                        <textarea
                          {...controlProps}
                          rows={2}
                          maxLength={500}
                          dir="auto"
                          value={currentCaseReason}
                          onChange={event => {
                            ensureDraftVersion();
                            setCaseReason(event.target.value);
                          }}
                        />
                      )}
                    </FormField>

                    <div className={baseStyles.detailItemFull}>
                      <label htmlFor={`${baseId}-case-pickup`} className={shellStyles.compactActions}>
                        <input
                          id={`${baseId}-case-pickup`}
                          type="checkbox"
                          checked={currentCasePickup}
                          aria-invalid={activeErrors.casePickup ? true : undefined}
                          onChange={event => {
                            ensureDraftVersion();
                            setCaseAfterPickup(event.target.checked);
                          }}
                        />
                        <span>
                          {en
                            ? "I reviewed this report after driver pickup."
                            : "راجعت البلاغ بعد استلام السائق للطلب."}
                        </span>
                      </label>
                      {activeErrors.casePickup && (
                        <p role="alert" className={baseStyles.fieldError}>
                          {activeErrors.casePickup}
                        </p>
                      )}
                    </div>
                  </fieldset>

                  <div className={baseStyles.formActions}>
                    <Button
                      ref={el => {
                        triggerRefs.current.resolve_case = el;
                      }}
                      type="submit"
                      variant="primary"
                      size="md"
                      width="content"
                      disabled={controlsLocked}
                      loading={busy && pending?.kind === "resolve_case"}
                    >
                      {en ? "Record decision" : "تسجيل القرار"}
                    </Button>
                  </div>
                </form>
              </section>
            );
          })()}

          {readyState.actions.cancel.allowed && (
            <section
              aria-labelledby={`${baseId}-cancel-heading`}
              className={baseStyles.surfaceCard}
            >
              <div className={baseStyles.cardHeader}>
                <h3 id={`${baseId}-cancel-heading`} className={baseStyles.cardTitle}>
                  {en ? "Cancel order" : "إلغاء الطلب"}
                </h3>
                <p className={baseStyles.cardDescription}>
                  {en
                    ? "Cancellations require a reason and leave cash on delivery uncollected."
                    : "يتطلب الإلغاء ذكر سبب ويُبقي الدفع عند الاستلام غير محصّل."}
                </p>
              </div>

              <form
                noValidate
                className={baseStyles.formFieldset}
                onSubmit={event => {
                  event.preventDefault();
                  requestCancel();
                }}
              >
                <fieldset className={baseStyles.formGrid} disabled={controlsLocked}>
                  {readyState.actions.cancel.requires_after_pickup && (
                    <div className={baseStyles.detailItemFull}>
                      <label htmlFor={`${baseId}-cancel-pickup`} className={shellStyles.compactActions}>
                        <input
                          id={`${baseId}-cancel-pickup`}
                          type="checkbox"
                          checked={currentCancelPickup}
                          aria-invalid={activeErrors.cancelPickup ? true : undefined}
                          onChange={event => {
                            ensureDraftVersion();
                            setCancelAfterPickup(event.target.checked);
                          }}
                        />
                        <span>
                          {en
                            ? "I reviewed this cancellation after driver pickup."
                            : "راجعت هذا الإلغاء بعد استلام السائق للطلب."}
                        </span>
                      </label>
                      {activeErrors.cancelPickup && (
                        <p role="alert" className={baseStyles.fieldError}>
                          {activeErrors.cancelPickup}
                        </p>
                      )}
                    </div>
                  )}

                  <FormField
                    id={`${baseId}-cancel-reason`}
                    label={en ? "Cancellation reason" : "سبب الإلغاء"}
                    required
                    span="full"
                    error={activeErrors.cancelReason}
                  >
                    {controlProps => (
                      <textarea
                        {...controlProps}
                        rows={2}
                        maxLength={500}
                        dir="auto"
                        value={currentCancelReason}
                        onChange={event => {
                          ensureDraftVersion();
                          setCancelReason(event.target.value);
                        }}
                      />
                    )}
                  </FormField>
                </fieldset>

                <div className={baseStyles.formActions}>
                  <Button
                    ref={el => {
                      triggerRefs.current.cancel = el;
                    }}
                    type="submit"
                    variant="destructive"
                    size="md"
                    width="content"
                    disabled={controlsLocked}
                    loading={busy && pending?.kind === "cancel"}
                  >
                    {en ? "Cancel order" : "إلغاء الطلب"}
                  </Button>
                </div>
              </form>
            </section>
          )}

          {readyState.actions.authorize_cash.allowed && (
            <section
              aria-labelledby={`${baseId}-cash-heading`}
              className={baseStyles.surfaceCard}
            >
              <div className={baseStyles.cardHeader}>
                <h3 id={`${baseId}-cash-heading`} className={baseStyles.cardTitle}>
                  {en ? "Authorize cash exception" : "اعتماد استثناء نقدي"}
                </h3>
                <p className={baseStyles.cardDescription}>
                  {en
                    ? "Authorize a lower collection amount once per order. The remaining balance will be waived."
                    : "يمكن اعتماد مبلغ أقل مرة واحدة لكل طلب. سيتم إعفاء العميل من الرصيد المتبقي."}
                </p>
              </div>

              <form
                noValidate
                className={baseStyles.formFieldset}
                onSubmit={event => {
                  event.preventDefault();
                  requestAuthorizeCash();
                }}
              >
                <fieldset className={baseStyles.formGrid} disabled={controlsLocked}>
                  <FormField
                    id={`${baseId}-cash-amount`}
                    label={
                      en
                        ? `Amount to collect (${readyState.currency})`
                        : `المبلغ المطلوب تحصيله (${readyState.currency})`
                    }
                    required
                    error={activeErrors.cashAmount}
                    hint={
                      en
                        ? `Must be lower than ${readyState.total} ${readyState.currency}.`
                        : `يجب أن يكون أقل من ${readyState.total} ${readyState.currency}.`
                    }
                  >
                    {controlProps => (
                      <input
                        {...controlProps}
                        type="text"
                        inputMode="decimal"
                        dir="ltr"
                        maxLength={11}
                        placeholder="0.00"
                        value={currentCashAmount}
                        onChange={event => {
                          ensureDraftVersion();
                          setCashAmount(event.target.value);
                        }}
                      />
                    )}
                  </FormField>

                  <FormField
                    id={`${baseId}-cash-reason`}
                    label={en ? "Reason for waiver" : "سبب الإعفاء"}
                    required
                    span="full"
                    error={activeErrors.cashReason}
                  >
                    {controlProps => (
                      <textarea
                        {...controlProps}
                        rows={2}
                        maxLength={500}
                        dir="auto"
                        value={currentCashReason}
                        onChange={event => {
                          ensureDraftVersion();
                          setCashReason(event.target.value);
                        }}
                      />
                    )}
                  </FormField>
                </fieldset>

                <div className={baseStyles.formActions}>
                  <Button
                    ref={el => {
                      triggerRefs.current.authorize_cash = el;
                    }}
                    type="submit"
                    variant="primary"
                    size="md"
                    width="content"
                    disabled={controlsLocked}
                    loading={busy && pending?.kind === "authorize_cash"}
                  >
                    {en ? "Authorize cash exception" : "اعتماد الاستثناء النقدي"}
                  </Button>
                </div>
              </form>
            </section>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(pending && activeDialog)}
        title={activeDialog?.title ?? ""}
        description={activeDialog?.description ?? ""}
        confirmLabel={activeDialog?.confirmLabel ?? (en ? "Confirm" : "تأكيد")}
        cancelLabel={en ? "Cancel" : "إلغاء"}
        closeAriaLabel={en ? "Close dialog" : "إغلاق الحوار"}
        variant={activeDialog?.variant ?? "primary"}
        role={activeDialog?.role ?? "dialog"}
        busy={busy}
        returnFocusRef={lastTriggerRef}
        onConfirm={() => void submitConfirmed()}
        onClose={() => {
          if (!busy) setPending(null);
        }}
      />
    </section>
  );
}
