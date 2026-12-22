"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import createClient from "openapi-fetch";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Button } from "@/components/ui/button";
import { clearDevice } from "@/components/identity/api";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { isAbortError, RequestError } from "@/components/dashboard/api";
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
import { buildDashboardSectionHref } from "@/components/dashboard/paths";
import type { components, paths } from "@/lib/api.generated";
import shellStyles from "@/components/dashboard/shell-views.module.css";
import styles from "./cash-reimbursements.module.css";

type ReimbursementItem = components["schemas"]["StaffCashReimbursementItem"];
type ReimbursementList = components["schemas"]["StaffCashReimbursementList"];
type ReimbursementEligibility = components["schemas"]["StaffCashReimbursementEligibility"];
type ReimbursementStatus = components["schemas"]["StaffCashReimbursementStatus"];
type TransitionAction = components["schemas"]["StaffCashReimbursementTransitionAction"];
type ActionRequest = components["schemas"]["StaffCashReimbursementActionRequest"];
type ActionResponse = components["schemas"]["StaffCashReimbursementActionResponse"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const CLAIM_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const AMOUNT_RE = /^[0-9]{1,8}(?:\.[0-9]{1,2})?$/;
const PAGE_SIZE_OPTIONS = ["10", "25", "50"] as const;

const STATUS_OPTIONS = [
  { value: "", en: "All statuses", ar: "جميع الحالات" },
  { value: "pending", en: "Pending", ar: "قيد الانتظار" },
  { value: "failed", en: "Failed", ar: "تعذّر الدفع" },
  { value: "completed", en: "Completed", ar: "مكتمل" },
] as const;

type BannerState =
  | { kind: "success"; en: string; ar: string }
  | { kind: "conflict"; claim?: string }
  | { kind: "uncertain"; claim: string }
  | { kind: "error"; en: string; ar: string };

type ApproveDraft = {
  reference: string;
  claim: string;
  amount: string;
  lineAllocations: string;
  reason: string;
  evidence: string;
};

const EMPTY_APPROVE_DRAFT: ApproveDraft = {
  reference: "",
  claim: "",
  amount: "",
  lineAllocations: "",
  reason: "",
  evidence: "",
};

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function statusTone(status: ReimbursementStatus): StatusTone {
  if (status === "completed") return "success";
  if (status === "failed") return "error";
  return "warning";
}

function eligibilityReasonText(code: string | null, en: boolean): string {
  const map: Record<string, [string, string]> = {
    not_cash_on_delivery: [
      "This order was not paid with cash on delivery.",
      "لم يُدفع هذا الطلب نقدًا عند الاستلام.",
    ],
    not_paid: [
      "This order is not marked as paid yet.",
      "لم يُسجَّل هذا الطلب كمدفوع بعد.",
    ],
    no_cash_collected: [
      "No collected cash delivery proof is recorded for this order.",
      "لا يوجد إثبات تسليم نقدي محصّل لهذا الطلب.",
    ],
    currency_mismatch: [
      "Delivery proof currency does not match the order currency.",
      "عملة إثبات التسليم لا تطابق عملة الطلب.",
    ],
    no_available_cash: [
      "The collected cash balance is already fully reserved or reimbursed.",
      "الرصيد النقدي المحصّل محجوز أو معوّض بالكامل بالفعل.",
    ],
  };
  if (!code) {
    return en
      ? "Eligible for cash reimbursement within the available collected balance."
      : "مؤهّل للتعويض النقدي ضمن الرصيد المحصّل المتاح.";
  }
  return (map[code] ?? [
    "This order is not currently eligible for cash reimbursement.",
    "هذا الطلب غير مؤهل حاليًا للتعويض النقدي.",
  ])[en ? 0 : 1];
}

function listErrorText(code: string, en: boolean): string {
  const map: Record<string, [string, string]> = {
    invalid_status: ["The selected status filter is invalid.", "فلتر الحالة غير صالح."],
    invalid_reference: ["The order reference filter is invalid.", "مرجع الطلب غير صالح."],
    invalid_claim: ["The claim reference filter is invalid.", "مرجع المطالبة غير صالح."],
    invalid_page: ["The requested page number is invalid.", "رقم الصفحة غير صالح."],
    invalid_page_size: [
      "Page size must be between 1 and 50.",
      "يجب أن يكون حجم الصفحة بين 1 و50.",
    ],
    invalid_query: [
      "Unsupported filter parameters were supplied.",
      "تم تمرير معاملات تصفية غير مدعومة.",
    ],
  };
  return (map[code] ?? [
    "Unable to load cash reimbursements right now.",
    "تعذّر تحميل التعويضات النقدية حاليًا.",
  ])[en ? 0 : 1];
}

function buildListHref(params: {
  q?: string;
  status?: string;
  reference?: string;
  claim?: string;
  page?: string;
  page_size?: string;
}): string {
  const sp = new URLSearchParams();
  if (params.q?.trim()) sp.set("q", params.q.trim());
  if (params.status) sp.set("status", params.status);
  if (params.reference?.trim()) sp.set("reference", params.reference.trim().toUpperCase());
  if (params.claim?.trim()) sp.set("claim", params.claim.trim().toUpperCase());
  if (params.page && params.page !== "1") sp.set("page", params.page);
  if (params.page_size && params.page_size !== "25") sp.set("page_size", params.page_size);
  const qs = sp.toString();
  return qs ? `/admin/cash-reimbursements?${qs}` : "/admin/cash-reimbursements";
}

function buildListReadKey(params: {
  q: string;
  status: string;
  reference: string;
  claim: string;
  page: string;
  pageSize: string;
}): string {
  const sp = new URLSearchParams();
  sp.set("q", params.q);
  sp.set("status", params.status);
  sp.set("reference", params.reference);
  sp.set("claim", params.claim);
  sp.set("page", params.page || "1");
  sp.set("page_size", params.pageSize || "25");
  return `cash-reimbursements?${sp.toString()}`;
}

function formatUtc(iso: string): string {
  return iso.replace("T", " ").replace(/\.\d+(?=Z|\+00:00$)/, "").replace("+00:00", " UTC").replace("Z", " UTC");
}

function redirectToSignIn(returnTo: string): void {
  clearDevice();
  window.location.replace(`/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
}

export function CashReimbursementsView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, overview, activeGrant, scopeKey, reads, en } = useAdminShell();
  const canFinance = Boolean(overview.capabilities.finance);

  const qParam = searchParams.get("q") ?? "";
  const statusParam = searchParams.get("status") ?? "";
  const referenceParam = searchParams.get("reference") ?? "";
  const claimParam = searchParams.get("claim") ?? "";
  const pageParam = searchParams.get("page") ?? "1";
  const pageSizeParam = searchParams.get("page_size") ?? "25";

  const currentHref = useMemo(
    () =>
      buildListHref({
        q: qParam,
        status: statusParam,
        reference: referenceParam,
        claim: claimParam,
        page: pageParam,
        page_size: pageSizeParam,
      }),
    [qParam, statusParam, referenceParam, claimParam, pageParam, pageSizeParam],
  );

  const readKey = useMemo(
    () =>
      buildListReadKey({
        q: qParam,
        status: statusParam,
        reference: referenceParam,
        claim: claimParam,
        page: pageParam,
        pageSize: pageSizeParam,
      }),
    [qParam, statusParam, referenceParam, claimParam, pageParam, pageSizeParam],
  );

  const ledgerSection = useMemo(
    () => overview.sections.find(section => section.key === "ledger") ?? null,
    [overview.sections],
  );

  // Filter inputs
  const filterQId = useId();
  const filterStatusId = useId();
  const filterRefId = useId();
  const filterClaimId = useId();
  const filterPageSizeId = useId();

  const urlFilterKey = `${qParam}\0${statusParam}\0${referenceParam}\0${claimParam}\0${pageSizeParam}`;
  const [filterEdit, setFilterEdit] = useState<{
    key: string;
    q: string;
    status: string;
    reference: string;
    claim: string;
    pageSize: string;
  } | null>(null);
  const currentFilters = useMemo(
    () =>
      filterEdit && filterEdit.key === urlFilterKey
        ? filterEdit
        : {
            key: urlFilterKey,
            q: qParam,
            status: statusParam,
            reference: referenceParam,
            claim: claimParam,
            pageSize: pageSizeParam,
          },
    [filterEdit, urlFilterKey, qParam, statusParam, referenceParam, claimParam, pageSizeParam],
  );
  const updateFilter = useCallback(
    (patch: Partial<{ q: string; status: string; reference: string; claim: string; pageSize: string }>) => {
      setFilterEdit(prev => {
        const base =
          prev && prev.key === urlFilterKey
            ? prev
            : {
                key: urlFilterKey,
                q: qParam,
                status: statusParam,
                reference: referenceParam,
                claim: claimParam,
                pageSize: pageSizeParam,
              };
        return { ...base, ...patch };
      });
    },
    [urlFilterKey, qParam, statusParam, referenceParam, claimParam, pageSizeParam],
  );

  // List state
  const [loaded, setLoaded] = useState<{
    scopeKey: string;
    readKey: string;
    data: ReimbursementList;
  } | null>(null);
  const [failure, setFailure] = useState<{
    scopeKey: string;
    readKey: string;
    status: number | null;
    code: string;
  } | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const epochRef = useRef(0);

  // Eligibility checker state
  const eligRefId = useId();
  const [eligInput, setEligInput] = useState(referenceParam);
  const [eligBusy, setEligBusy] = useState(false);
  const [eligData, setEligData] = useState<ReimbursementEligibility | null>(null);
  const [eligError, setEligError] = useState<{ en: string; ar: string } | null>(null);

  // Approve form state
  const approveRefId = useId();
  const approveClaimId = useId();
  const approveAmountId = useId();
  const approveLinesId = useId();
  const approveReasonId = useId();
  const approveEvidenceId = useId();
  const [approveDraft, setApproveDraft] = useState<ApproveDraft>(() => ({
    ...EMPTY_APPROVE_DRAFT,
    reference: referenceParam,
  }));
  const [approveError, setApproveError] = useState<{ en: string; ar: string } | null>(null);

  // Transition drafts & mutation busy state
  const [evidenceByClaim, setEvidenceByClaim] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [banner, setBanner] = useState<BannerState | null>(null);

  useEffect(() => {
    if (!canFinance) return;
    const controller = new AbortController();
    const epoch = ++epochRef.current;

    async function run() {
      try {
        const query: Record<string, string | number> = {};
        if (qParam) query.q = qParam;
        if (statusParam) query.status = statusParam;
        if (referenceParam) query.reference = referenceParam;
        if (claimParam) query.claim = claimParam;
        if (pageParam && pageParam !== "1") {
          const parsed = Number(pageParam);
          query.page = Number.isInteger(parsed) && parsed > 0 ? parsed : (pageParam as unknown as number);
        }
        if (pageSizeParam) {
          const parsed = Number(pageSizeParam);
          query.page_size =
            Number.isInteger(parsed) && parsed > 0
              ? parsed
              : (pageSizeParam as unknown as number);
        }

        const data = await reads.read(
          scopeKey,
          readKey,
          async signal => {
            const { data: payload, error, response } = await client.GET(
              "/staff/cash-reimbursements",
              {
                params: {
                  query: query as paths["/staff/cash-reimbursements"]["get"]["parameters"]["query"],
                  header: { "X-Identity-ID": session.id },
                },
                signal,
              },
            );
            if (!response.ok) {
              throw new RequestError(response.status, errorCodeFromBody(error), error ?? undefined);
            }
            if (!payload) throw new Error("Unexpected response");
            return payload as ReimbursementList;
          },
          controller.signal,
        );

        if (controller.signal.aborted || epoch !== epochRef.current) return;
        setFailure(null);
        setLoaded({ scopeKey, readKey, data });
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted || epoch !== epochRef.current) return;
        if (err instanceof RequestError && err.status === 401) {
          redirectToSignIn(currentHref);
          return;
        }
        setLoaded(null);
        setFailure({
          scopeKey,
          readKey,
          status: err instanceof RequestError ? err.status : null,
          code: err instanceof RequestError ? err.message : "unavailable",
        });
      }
    }

    void run();
    return () => {
      controller.abort();
      epochRef.current += 1;
    };
  }, [
    canFinance,
    scopeKey,
    readKey,
    qParam,
    statusParam,
    referenceParam,
    claimParam,
    pageParam,
    pageSizeParam,
    session.id,
    currentHref,
    reads,
    refreshTick,
  ]);

  const activeData =
    loaded && loaded.scopeKey === scopeKey && loaded.readKey === readKey ? loaded.data : null;
  const activeFailure =
    failure && failure.scopeKey === scopeKey && failure.readKey === readKey ? failure : null;
  const isLoading = canFinance && !activeData && !activeFailure;

  const reloadList = useCallback(() => {
    reads.invalidate(scopeKey, "cash-reimbursements?");
    setFailure(null);
    setRefreshTick(tick => tick + 1);
  }, [reads, scopeKey]);

  const checkEligibility = useCallback(
    async (rawReference: string) => {
      const ref = rawReference.trim().toUpperCase();
      setEligInput(ref);
      setEligError(null);
      setEligData(null);
      if (!ref || ref.length > 24) {
        setEligError({
          en: "Enter a valid order reference (1 to 24 characters).",
          ar: "أدخل مرجع طلب صالحًا (من 1 إلى 24 حرفًا).",
        });
        return;
      }
      setEligBusy(true);
      try {
        const { data, error, response } = await client.GET(
          "/staff/cash-reimbursements/eligibility",
          {
            params: {
              query: { reference: ref },
              header: { "X-Identity-ID": session.id },
            },
          },
        );
        if (response.status === 401) {
          redirectToSignIn(currentHref);
          return;
        }
        if (response.status === 404) {
          setEligError({
            en: "Order reference not found.",
            ar: "لم يتم العثور على مرجع الطلب.",
          });
          return;
        }
        if (!response.ok || !data) {
          const code = errorCodeFromBody(error);
          setEligError({
            en:
              code === "invalid_reference"
                ? "Enter a valid order reference."
                : "Could not check order eligibility right now.",
            ar:
              code === "invalid_reference"
                ? "أدخل مرجع طلب صالحًا."
                : "تعذّر التحقق من أهلية الطلب حاليًا.",
          });
          return;
        }
        setEligData(data as ReimbursementEligibility);
      } catch {
        setEligError({
          en: "Could not reach the server to verify order eligibility.",
          ar: "تعذّر الاتصال بالخادم للتحقق من أهلية الطلب.",
        });
      } finally {
        setEligBusy(false);
      }
    },
    [session.id, currentHref],
  );

  const submitAction = useCallback(
    async (
      key: string,
      payload: ActionRequest,
      onSuccess: (response: ActionResponse) => void,
    ) => {
      if (busyKey !== null) return;
      setBusyKey(key);
      setBanner(null);
      try {
        const csrfResponse = await fetch("/api/v1/auth/csrf", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!csrfResponse.ok) {
          setBanner({ kind: "uncertain", claim: payload.claim.trim().toUpperCase() });
          return;
        }
        const csrfData = (await csrfResponse.json()) as { csrfToken?: string };
        if (!csrfData.csrfToken) {
          setBanner({ kind: "uncertain", claim: payload.claim.trim().toUpperCase() });
          return;
        }

        const { data, error, response } = await client.POST(
          "/staff/cash-reimbursements/actions",
          {
            params: {
              header: {
                "X-Identity-ID": session.id,
                "X-CSRFToken": csrfData.csrfToken,
              },
            },
            body: payload,
          },
        );

        if (response.status === 401) {
          redirectToSignIn(currentHref);
          return;
        }
        if (response.status === 403) {
          setBanner({
            kind: "error",
            en: "You do not have permission to record cash reimbursements.",
            ar: "لا تملك صلاحية تسجيل التعويضات النقدية.",
          });
          return;
        }
        if (response.status === 409) {
          setBanner({ kind: "conflict", claim: payload.claim.trim().toUpperCase() });
          return;
        }
        if (response.status >= 500) {
          setBanner({ kind: "uncertain", claim: payload.claim.trim().toUpperCase() });
          return;
        }
        if (!response.ok || !data) {
          const code = errorCodeFromBody(error);
          setBanner({
            kind: "error",
            en:
              code === "invalid_action"
                ? "Unsupported action requested."
                : "Check all fields, exact amount, and evidence before submitting.",
            ar:
              code === "invalid_action"
                ? "الإجراء المطلوب غير مدعوم."
                : "تحقق من جميع الحقول والمبلغ الدقيق وإثبات التسوية قبل الإرسال.",
          });
          return;
        }

        onSuccess(data as ActionResponse);
      } catch {
        setBanner({ kind: "uncertain", claim: payload.claim.trim().toUpperCase() });
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, session.id, currentHref],
  );

  const handleApproveSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setApproveError(null);
      const reference = approveDraft.reference.trim().toUpperCase();
      const claim = approveDraft.claim.trim().toUpperCase();
      const amount = approveDraft.amount.trim();
      const reason = approveDraft.reason.trim();
      const evidence = approveDraft.evidence.trim();
      const lineAllocations = approveDraft.lineAllocations.trim();

      if (!reference || reference.length > 24) {
        setApproveError({
          en: "Enter an order reference (up to 24 characters).",
          ar: "أدخل مرجع الطلب (حتى 24 حرفًا).",
        });
        return;
      }
      if (!CLAIM_RE.test(claim)) {
        setApproveError({
          en: "Enter a valid claim reference (letters, digits, dot, underscore, hyphen).",
          ar: "أدخل مرجع مطالبة صالحًا (أحرف إنجليزية وأرقام ونقطة وشرطة).",
        });
        return;
      }
      if (!AMOUNT_RE.test(amount) || !/[1-9]/.test(amount)) {
        setApproveError({
          en: "Enter a positive amount with up to two decimal places.",
          ar: "أدخل مبلغًا موجبًا بحد أقصى منزلتين عشريتين.",
        });
        return;
      }
      if (!reason || reason.length > 500 || !evidence || evidence.length > 500) {
        setApproveError({
          en: "Enter both a reason and approval evidence (up to 500 characters each).",
          ar: "أدخل السبب وإثبات الموافقة (حتى 500 حرف لكل منهما).",
        });
        return;
      }

      const payload: ActionRequest = {
        grant_id: activeGrant.id,
        action: "approve",
        reference,
        claim,
        amount,
        reason,
        evidence,
        ...(lineAllocations ? { line_allocations: lineAllocations } : {}),
      };

      void submitAction("approve", payload, () => {
        setApproveDraft({ ...EMPTY_APPROVE_DRAFT, reference });
        setEligData(null);
        setBanner({
          kind: "success",
          en: "Recorded. No money was transferred by BloomBite.",
          ar: "تم التسجيل. لم يتم تحويل المال عبر بلوم بايت.",
        });
        reloadList();
      });
    },
    [approveDraft, activeGrant.id, submitAction, reloadList],
  );

  const handleTransition = useCallback(
    (item: ReimbursementItem, action: TransitionAction) => {
      const evidence = (evidenceByClaim[item.claim] ?? "").trim();
      if (!evidence || evidence.length > 500) {
        setBanner({
          kind: "error",
          en: "Provide reconciliation evidence (up to 500 characters) before recording this transition.",
          ar: "أرفق إثبات التسوية (حتى 500 حرف) قبل تسجيل هذا الانتقال.",
        });
        return;
      }
      const payload: ActionRequest = {
        grant_id: activeGrant.id,
        action,
        claim: item.claim,
        revision: item.revision,
        evidence,
      };
      void submitAction(`${item.claim}:${action}`, payload, result => {
        setEvidenceByClaim(prev => ({ ...prev, [item.claim]: "" }));
        setLoaded(prev => {
          if (!prev || prev.scopeKey !== scopeKey || prev.readKey !== readKey) return prev;
          return {
            ...prev,
            data: {
              ...prev.data,
              items: prev.data.items.map(existing =>
                existing.id === result.item.id ? result.item : existing,
              ),
            },
          };
        });
        setBanner({
          kind: "success",
          en: "Recorded. No money was transferred by BloomBite.",
          ar: "تم التسجيل. لم يتم تحويل المال عبر بلوم بايت.",
        });
        reloadList();
      });
    },
    [evidenceByClaim, activeGrant.id, submitAction, scopeKey, readKey, reloadList],
  );

  const handleFilterSubmit = useCallback(() => {
    router.push(
      buildListHref({
        q: currentFilters.q,
        status: currentFilters.status,
        reference: currentFilters.reference,
        claim: currentFilters.claim,
        page: "1",
        page_size: currentFilters.pageSize,
      }),
    );
  }, [router, currentFilters]);

  const handleFilterReset = useCallback(() => {
    setFilterEdit(null);
    router.push("/admin/cash-reimbursements");
  }, [router]);

  const recheckClaim = useCallback(
    (claim: string) => {
      const target = buildListHref({ claim, page: "1", page_size: pageSizeParam });
      if (target === currentHref) {
        reloadList();
      } else {
        router.push(target);
      }
    },
    [pageSizeParam, currentHref, reloadList, router],
  );

  if (!canFinance) {
    return (
      <AccessDeniedState
        title={
          en
            ? "Finance permission required"
            : "مطلوب صلاحية الشؤون المالية"
        }
        description={
          en
            ? "Only platform finance staff with verified MFA can view or record cash reimbursements."
            : "يُسمح فقط لموظفي المالية بعد التحقق الثنائي بعرض أو تسجيل التعويضات النقدية."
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

  return (
    <div className={styles.stack}>
      <header className={shellStyles.metaRow}>
        <div className={styles.headerLead}>
          <h1 className={styles.pageHeading}>
            {en ? "Cash reimbursements" : "التعويضات النقدية"}
          </h1>
          <p className={styles.pageSubtitle}>
            {en
              ? "Verify cash-on-delivery eligibility, approve documented claims, and track payout reconciliation history. No money is transferred by BloomBite."
              : "تحقّق من أهلية الدفع عند الاستلام، واعتمد المطالبات الموثّقة، وتابع سجل تسوية الصرف. لا يتم تحويل المال عبر بلوم بايت."}
          </p>
        </div>
        <div className={shellStyles.compactActions}>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Django renders this fallback. */}
          <a
            className={shellStyles.utilityLink}
            href="/api/v1/staff/console/cash-reimbursements?legacy=1"
          >
            {en ? "Legacy console" : "الواجهة السابقة"}
          </a>
        </div>
      </header>

      {banner?.kind === "success" && (
        <NoticeBanner tone="success">{en ? banner.en : banner.ar}</NoticeBanner>
      )}
      {banner?.kind === "error" && (
        <NoticeBanner tone="error">{en ? banner.en : banner.ar}</NoticeBanner>
      )}
      {banner?.kind === "conflict" && (
        <ConflictBanner
          title={
            en
              ? "Claim or balance changed"
              : "تغيّرت حالة المطالبة أو الرصيد"
          }
          description={
            en
              ? "Check the order, available cash, and latest claim history before retrying."
              : "راجع الطلب والمبلغ المتاح وآخر سجل للمطالبة قبل إعادة المحاولة."
          }
          actionLabel={en ? "Refresh claim history" : "تحديث سجل المطالبات"}
          onAction={() => {
            if (banner.claim) recheckClaim(banner.claim);
            else reloadList();
          }}
        />
      )}
      {banner?.kind === "uncertain" && (
        <NoticeBanner
          tone="warning"
          role="alert"
          title={
            en
              ? "Outcome could not be confirmed"
              : "تعذّر تأكيد نتيجة الإجراء"
          }
          action={
            <Button
              variant="outline"
              size="md"
              width="content"
              type="button"
              onClick={() => recheckClaim(banner.claim)}
            >
              {en ? "Recheck claim history" : "إعادة فحص سجل المطالبة"}
            </Button>
          }
        >
          {en
            ? "Do not retry blindly. Recheck the latest claim history to verify whether this update was already recorded."
            : "لا تُعد المحاولة قبل التحقق. افحص آخر سجل للمطالبة للتأكد مما إذا كان الإجراء قد سُجّل بالفعل."}
        </NoticeBanner>
      )}

      {activeData && (
        <section
          className={styles.summaryGrid}
          aria-label={en ? "Reimbursement summary" : "ملخص التعويضات"}
        >
          {(
            [
              { key: "", label: en ? "All claims" : "كل المطالبات", value: activeData.summary.total },
              { key: "pending", label: en ? "Pending" : "قيد الانتظار", value: activeData.summary.pending },
              { key: "failed", label: en ? "Failed" : "تعذّر الدفع", value: activeData.summary.failed },
              { key: "completed", label: en ? "Completed" : "مكتمل", value: activeData.summary.completed },
            ] as const
          ).map(card => {
            const active = statusParam === card.key;
            return (
              <Link
                key={card.key || "all"}
                href={buildListHref({ status: card.key, page: "1", page_size: pageSizeParam })}
                className={[styles.summaryCard, active && styles.summaryCardActive]
                  .filter(Boolean)
                  .join(" ")}
              >
                <span className={styles.summaryLabel}>{card.label}</span>
                <span className={styles.summaryCount}>{card.value}</span>
              </Link>
            );
          })}
        </section>
      )}

      <section className={styles.panel} aria-labelledby="eligibility-heading">
        <h2 id="eligibility-heading" className={styles.panelTitle}>
          {en ? "Check order eligibility" : "التحقق من أهلية الطلب"}
        </h2>
        <form
          className={styles.inlineForm}
          onSubmit={event => {
            event.preventDefault();
            void checkEligibility(eligInput);
          }}
        >
          <div className={styles.inlineField}>
            <label htmlFor={eligRefId} className={styles.label}>
              {en ? "Order reference" : "مرجع الطلب"}
            </label>
            <input
              id={eligRefId}
              className={styles.input}
              dir="ltr"
              maxLength={24}
              value={eligInput}
              onChange={event => setEligInput(event.target.value)}
              placeholder="BB-XXXXXXXX"
            />
          </div>
          <Button
            variant="secondary"
            size="md"
            width="content"
            type="submit"
            loading={eligBusy}
          >
            {en ? "Check eligibility" : "تحقق من الأهلية"}
          </Button>
        </form>

        {eligError && (
          <p role="alert" className={styles.fieldError}>
            {en ? eligError.en : eligError.ar}
          </p>
        )}

        {eligData && (
          <div className={styles.eligibilityBox} role="region" aria-live="polite">
            <div className={styles.claimHeader}>
              <div className={styles.badgeRow}>
                <StatusBadge tone={eligData.eligible ? "success" : "warning"}>
                  {eligData.eligible
                    ? en
                      ? "Eligible"
                      : "مؤهّل"
                    : en
                      ? "Not eligible"
                      : "غير مؤهّل"}
                </StatusBadge>
                <LtrValue mono>{eligData.order.reference}</LtrValue>
              </div>
              {eligData.eligible && (
                <Button
                  variant="outline"
                  size="md"
                  width="content"
                  type="button"
                  onClick={() =>
                    setApproveDraft(prev => ({
                      ...prev,
                      reference: eligData.order.reference,
                    }))
                  }
                >
                  {en ? "Use this order" : "استخدم هذا الطلب"}
                </Button>
              )}
            </div>
            <p className={styles.hint}>{eligibilityReasonText(eligData.reason_code, en)}</p>
            <dl className={styles.metaGrid}>
              <div className={styles.metaItem}>
                <dt className={styles.metaTerm}>{en ? "Order total" : "إجمالي الطلب"}</dt>
                <dd className={styles.metaValue}>
                  <Money value={eligData.order.total} currency={eligData.order.currency} />
                </dd>
              </div>
              <div className={styles.metaItem}>
                <dt className={styles.metaTerm}>{en ? "Cash collected" : "النقد المحصّل"}</dt>
                <dd className={styles.metaValue}>
                  <Money
                    value={eligData.order.cash_collected}
                    currency={eligData.order.currency}
                    fallback="—"
                  />
                </dd>
              </div>
              <div className={styles.metaItem}>
                <dt className={styles.metaTerm}>{en ? "Reserved / reimbursed" : "المحجوز / المعوّض"}</dt>
                <dd className={styles.metaValue}>
                  <Money value={eligData.order.reserved_amount} currency={eligData.order.currency} />
                </dd>
              </div>
              <div className={styles.metaItem}>
                <dt className={styles.metaTerm}>{en ? "Available cash" : "الرصيد المتاح"}</dt>
                <dd className={styles.metaValue}>
                  <Money
                    value={eligData.order.available_amount}
                    currency={eligData.order.currency}
                    fallback="—"
                  />
                </dd>
              </div>
            </dl>
            {eligData.promotion_lines.length > 0 && (
              <div className={styles.compactStack}>
                <p className={styles.label}>
                  {en
                    ? "Promotion line caps (net paid / reserved / remaining)"
                    : "حدود بنود العرض (صافي المدفوع / المحجوز / المتبقي)"}
                </p>
                <ul className={styles.promoList}>
                  {eligData.promotion_lines.map(line => (
                    <li key={String(line.index)}>
                      <LtrValue mono>
                        {String(line.index)}: {line.paid} / {line.already_reserved} / {line.remaining}{" "}
                        {eligData.order.currency}
                      </LtrValue>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {eligData.existing_reimbursements.length > 0 && (
              <p className={styles.hint}>
                {en
                  ? `Existing claims on this order: ${eligData.existing_reimbursements.map(c => `${c.claim} (${c.amount} ${eligData.order.currency}, ${c.status_label})`).join(" · ")}`
                  : `المطالبات الحالية على هذا الطلب: ${eligData.existing_reimbursements.map(c => `${c.claim} (${c.amount} ${eligData.order.currency}، ${c.status_label})`).join(" · ")}`}
              </p>
            )}
          </div>
        )}
      </section>

      <section className={styles.panel} aria-labelledby="approve-heading">
        <h2 id="approve-heading" className={styles.panelTitle}>
          {en ? "Approve a claim" : "الموافقة على مطالبة"}
        </h2>
        <form className={styles.formGrid} onSubmit={handleApproveSubmit}>
          <div className={styles.field}>
            <label htmlFor={approveRefId} className={styles.label}>
              {en ? "Order reference" : "مرجع الطلب"}
            </label>
            <input
              id={approveRefId}
              className={styles.input}
              dir="ltr"
              required
              maxLength={24}
              value={approveDraft.reference}
              onChange={event =>
                setApproveDraft(prev => ({ ...prev, reference: event.target.value }))
              }
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={approveClaimId} className={styles.label}>
              {en ? "Unique claim reference" : "مرجع المطالبة الفريد"}
            </label>
            <input
              id={approveClaimId}
              className={styles.input}
              dir="ltr"
              required
              maxLength={64}
              value={approveDraft.claim}
              onChange={event =>
                setApproveDraft(prev => ({ ...prev, claim: event.target.value }))
              }
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={approveAmountId} className={styles.label}>
              {en ? "Amount in order currency" : "المبلغ بعملة الطلب"}
            </label>
            <input
              id={approveAmountId}
              className={styles.input}
              dir="ltr"
              inputMode="decimal"
              required
              placeholder="0.00"
              value={approveDraft.amount}
              onChange={event =>
                setApproveDraft(prev => ({ ...prev, amount: event.target.value }))
              }
            />
          </div>
          <div className={styles.field}>
            <label htmlFor={approveLinesId} className={styles.label}>
              {en
                ? "Affected lines for partial promotion refund (optional)"
                : "البنود المشمولة بالاسترداد الجزئي لطلب عليه عرض (اختياري)"}
            </label>
            <input
              id={approveLinesId}
              className={styles.input}
              dir="ltr"
              maxLength={2000}
              placeholder='[{"index":0,"amount":"3.50"}]'
              value={approveDraft.lineAllocations}
              onChange={event =>
                setApproveDraft(prev => ({ ...prev, lineAllocations: event.target.value }))
              }
            />
          </div>
          <div className={[styles.field, styles.fieldFull].join(" ")}>
            <label htmlFor={approveReasonId} className={styles.label}>
              {en ? "Reason" : "السبب"}
            </label>
            <textarea
              id={approveReasonId}
              className={styles.textarea}
              required
              maxLength={500}
              value={approveDraft.reason}
              onChange={event =>
                setApproveDraft(prev => ({ ...prev, reason: event.target.value }))
              }
            />
          </div>
          <div className={[styles.field, styles.fieldFull].join(" ")}>
            <label htmlFor={approveEvidenceId} className={styles.label}>
              {en ? "Approval evidence" : "إثبات الموافقة"}
            </label>
            <textarea
              id={approveEvidenceId}
              className={styles.textarea}
              required
              maxLength={500}
              value={approveDraft.evidence}
              onChange={event =>
                setApproveDraft(prev => ({ ...prev, evidence: event.target.value }))
              }
            />
          </div>
          {approveError && (
            <p role="alert" className={[styles.fieldError, styles.fieldFull].join(" ")}>
              {en ? approveError.en : approveError.ar}
            </p>
          )}
          <div className={[styles.actionsRow, styles.fieldFull].join(" ")}>
            <Button
              variant="primary"
              size="md"
              width="content"
              type="submit"
              loading={busyKey === "approve"}
              disabled={busyKey !== null}
            >
              {en ? "Approve reimbursement" : "الموافقة على التعويض"}
            </Button>
          </div>
        </form>
      </section>

      <FilterBar
        ariaLabel={en ? "Filter cash reimbursements" : "تصفية التعويضات النقدية"}
        applyLabel={en ? "Apply filter" : "تطبيق الفلتر"}
        clearLabel={en ? "Reset filters" : "إعادة ضبط الفلاتر"}
        onSubmit={handleFilterSubmit}
        onReset={handleFilterReset}
      >
        <FilterField id={filterQId} label={en ? "Search" : "بحث"}>
          <input
            id={filterQId}
            className={styles.input}
            value={currentFilters.q}
            maxLength={120}
            onChange={event => updateFilter({ q: event.target.value })}
            placeholder={en ? "Claim, order reference, or reason" : "المطالبة أو مرجع الطلب أو السبب"}
          />
        </FilterField>
        <FilterField id={filterStatusId} label={en ? "Status" : "الحالة"}>
          <select
            id={filterStatusId}
            className={styles.select}
            value={currentFilters.status}
            onChange={event => updateFilter({ status: event.target.value })}
          >
            {STATUS_OPTIONS.map(option => (
              <option key={option.value || "all"} value={option.value}>
                {en ? option.en : option.ar}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField id={filterRefId} label={en ? "Order reference" : "مرجع الطلب"}>
          <input
            id={filterRefId}
            className={styles.input}
            dir="ltr"
            maxLength={24}
            value={currentFilters.reference}
            onChange={event => updateFilter({ reference: event.target.value })}
          />
        </FilterField>
        <FilterField id={filterClaimId} label={en ? "Claim reference" : "مرجع المطالبة"}>
          <input
            id={filterClaimId}
            className={styles.input}
            dir="ltr"
            maxLength={64}
            value={currentFilters.claim}
            onChange={event => updateFilter({ claim: event.target.value })}
          />
        </FilterField>
        <FilterField id={filterPageSizeId} label={en ? "Per page" : "في الصفحة"}>
          <select
            id={filterPageSizeId}
            className={styles.select}
            value={currentFilters.pageSize}
            onChange={event => updateFilter({ pageSize: event.target.value })}
          >
            {PAGE_SIZE_OPTIONS.map(size => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </FilterField>
      </FilterBar>

      {isLoading && (
        <LoadingState
          label={en ? "Loading cash reimbursements…" : "جارٍ تحميل التعويضات النقدية…"}
        />
      )}

      {activeFailure?.status === 403 && (
        <AccessDeniedState
          title={en ? "Finance permission required" : "مطلوب صلاحية الشؤون المالية"}
          code="403"
          description={
            en
              ? "Your current grant cannot read cash reimbursements."
              : "صلاحيتك الحالية لا تسمح بقراءة التعويضات النقدية."
          }
        />
      )}

      {activeFailure && activeFailure.status !== 403 && (
        <ErrorRetryState
          title={en ? "Unable to load cash reimbursements" : "تعذّر تحميل التعويضات النقدية"}
          description={listErrorText(activeFailure.code, en)}
          errorCode={activeFailure.status ? String(activeFailure.status) : undefined}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={reloadList}
          secondaryAction={
            <Link className={shellStyles.utilityLink} href="/admin/cash-reimbursements">
              {en ? "Reset filters" : "إعادة ضبط الفلاتر"}
            </Link>
          }
        />
      )}

      {activeData && activeData.items.length === 0 && (
        <EmptyState
          title={
            en
              ? "No cash reimbursements match this filter"
              : "لا توجد تعويضات نقدية مطابقة لهذا الفلتر"
          }
          description={
            en
              ? "Approve an eligible cash-on-delivery claim above or reset your filters."
              : "اعتمد مطالبة دفع عند الاستلام مؤهّلة أعلاه أو أعد ضبط الفلاتر."
          }
          action={
            <Link className={shellStyles.utilityLink} href="/admin/cash-reimbursements">
              {en ? "Show all claims" : "عرض جميع المطالبات"}
            </Link>
          }
        />
      )}

      {activeData && activeData.items.length > 0 && (
        <section
          className={styles.claimList}
          aria-label={en ? "Recorded cash reimbursements" : "سجل التعويضات النقدية"}
        >
          {activeData.items.map(item => {
            const evId = `evidence-${item.claim}`;
            const ledgerHref = ledgerSection
              ? `${buildDashboardSectionHref(
                  ledgerSection,
                  overview.rollout_groups,
                  session.grant_id,
                )}?reference=${encodeURIComponent(item.order.reference)}`
              : null;

            return (
              <article key={item.id} className={styles.panel}>
                <div className={styles.claimHeader}>
                  <div className={styles.compactStack}>
                    <h3 className={styles.claimHeading}>
                      <LtrValue mono>{item.claim}</LtrValue> ·{" "}
                      <LtrValue mono>{item.order.reference}</LtrValue>
                    </h3>
                    <p className={styles.hint}>
                      <Money value={item.amount} currency={item.currency} size="md" /> ·{" "}
                      <span dir="auto">{item.reason}</span>
                    </p>
                  </div>
                  <div className={styles.badgeRow}>
                    <StatusBadge tone={statusTone(item.status)}>{item.status_label}</StatusBadge>
                    <StatusBadge tone="neutral">
                      <LtrValue mono>{`rev ${item.revision}`}</LtrValue>
                    </StatusBadge>
                  </div>
                </div>

                <dl className={styles.metaGrid}>
                  <div className={styles.metaItem}>
                    <dt className={styles.metaTerm}>{en ? "Cash collected" : "النقد المحصّل"}</dt>
                    <dd className={styles.metaValue}>
                      <Money
                        value={item.order.cash_collected}
                        currency={item.currency}
                        fallback="—"
                      />
                    </dd>
                  </div>
                  <div className={styles.metaItem}>
                    <dt className={styles.metaTerm}>{en ? "Reserved" : "المحجوز"}</dt>
                    <dd className={styles.metaValue}>
                      <Money value={item.order.reserved_amount} currency={item.currency} />
                    </dd>
                  </div>
                  <div className={styles.metaItem}>
                    <dt className={styles.metaTerm}>{en ? "Available" : "المتاح"}</dt>
                    <dd className={styles.metaValue}>
                      <Money
                        value={item.order.available_amount}
                        currency={item.currency}
                        fallback="—"
                      />
                    </dd>
                  </div>
                  {item.ledger_entry_reference && (
                    <div className={styles.metaItem}>
                      <dt className={styles.metaTerm}>{en ? "Ledger entry" : "قيد الدفتر"}</dt>
                      <dd className={styles.metaValue}>
                        <LtrValue mono>{item.ledger_entry_reference}</LtrValue>
                      </dd>
                    </div>
                  )}
                </dl>

                {item.line_allocations.length > 0 && (
                  <p className={styles.hint}>
                    {en ? "Line allocations: " : "توزيع البنود: "}
                    <LtrValue mono>
                      {item.line_allocations
                        .map(line => `${String(line.index)}: ${line.amount} ${item.currency}`)
                        .join(", ")}
                    </LtrValue>
                  </p>
                )}

                <ol className={styles.timeline}>
                  {item.events.map(event => (
                    <li key={event.id} className={styles.timelineItem}>
                      <span className={styles.timelineMeta}>
                        <time dateTime={event.created_at}>
                          <LtrValue mono>{formatUtc(event.created_at)}</LtrValue>
                        </time>{" "}
                        · <LtrValue>{event.actor_email}</LtrValue> · {event.status_label}
                      </span>{" "}
                      · <span dir="auto">{event.evidence}</span>
                    </li>
                  ))}
                </ol>

                <div className={shellStyles.compactActions}>
                  {ledgerHref && (
                    <a className={shellStyles.utilityLink} href={ledgerHref}>
                      {en ? "Inspect ledger" : "عرض دفتر الحسابات"}
                    </a>
                  )}
                  <Button
                    variant="outline"
                    size="md"
                    width="content"
                    type="button"
                    onClick={() => void checkEligibility(item.order.reference)}
                  >
                    {en ? "Check order balance" : "فحص رصيد الطلب"}
                  </Button>
                </div>

                {item.allowed_actions.length > 0 && (
                  <div className={styles.compactStack}>
                    <div className={styles.field}>
                      <label htmlFor={evId} className={styles.label}>
                        {en ? "Reconciliation evidence" : "إثبات التسوية"}
                      </label>
                      <textarea
                        id={evId}
                        className={styles.textarea}
                        maxLength={500}
                        value={evidenceByClaim[item.claim] ?? ""}
                        onChange={event =>
                          setEvidenceByClaim(prev => ({
                            ...prev,
                            [item.claim]: event.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className={styles.actionsRow}>
                      {item.allowed_actions.includes("complete") && (
                        <Button
                          variant="primary"
                          size="md"
                          width="content"
                          type="button"
                          loading={busyKey === `${item.claim}:complete`}
                          disabled={busyKey !== null}
                          onClick={() => handleTransition(item, "complete")}
                        >
                          {en ? "Confirm cash paid" : "تأكيد دفع النقد"}
                        </Button>
                      )}
                      {item.allowed_actions.includes("fail") && (
                        <Button
                          variant="outline"
                          size="md"
                          width="content"
                          type="button"
                          loading={busyKey === `${item.claim}:fail`}
                          disabled={busyKey !== null}
                          onClick={() => handleTransition(item, "fail")}
                        >
                          {en ? "Record failed payout" : "تسجيل تعذّر الدفع"}
                        </Button>
                      )}
                      {item.allowed_actions.includes("retry") && (
                        <Button
                          variant="secondary"
                          size="md"
                          width="content"
                          type="button"
                          loading={busyKey === `${item.claim}:retry`}
                          disabled={busyKey !== null}
                          onClick={() => handleTransition(item, "retry")}
                        >
                          {en ? "Reopen for another attempt" : "إعادة فتح المطالبة لمحاولة أخرى"}
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </article>
            );
          })}

          {activeData.total_pages > 1 && (
            <nav
              className={styles.paginationBar}
              aria-label={en ? "Pagination" : "التنقل بين الصفحات"}
            >
              <span className={styles.hint}>
                {en
                  ? `Page ${activeData.page} of ${activeData.total_pages} (${activeData.total_count} claims)`
                  : `صفحة ${activeData.page} من ${activeData.total_pages} (${activeData.total_count} مطالبة)`}
              </span>
              <div className={styles.paginationLinks}>
                {activeData.has_previous && (
                  <Link
                    className={shellStyles.utilityLink}
                    href={buildListHref({
                      q: qParam,
                      status: statusParam,
                      reference: referenceParam,
                      claim: claimParam,
                      page: String(activeData.page - 1),
                      page_size: pageSizeParam,
                    })}
                  >
                    {en ? "Previous" : "السابق"}
                  </Link>
                )}
                {activeData.has_next && (
                  <Link
                    className={shellStyles.utilityLink}
                    href={buildListHref({
                      q: qParam,
                      status: statusParam,
                      reference: referenceParam,
                      claim: claimParam,
                      page: String(activeData.page + 1),
                      page_size: pageSizeParam,
                    })}
                  >
                    {en ? "Next" : "التالي"}
                  </Link>
                )}
              </div>
            </nav>
          )}
        </section>
      )}
    </div>
  );
}
