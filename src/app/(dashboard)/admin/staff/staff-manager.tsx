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
import { buildDashboardSectionHref } from "@/components/dashboard/paths";
import type { components, paths } from "@/lib/api.generated";
import shellStyles from "@/components/dashboard/shell-views.module.css";
import baseStyles from "@/components/dashboard/dashboard.module.css";
import styles from "./staff-manager.module.css";

type StaffPermissions = components["schemas"]["StaffPermissions"];
type StaffTeamMember = components["schemas"]["StaffTeamMember"];
type StaffTeamList = components["schemas"]["StaffTeamList"];
type StaffTeamUpdateRequest = components["schemas"]["StaffTeamUpdateRequest"];
type StaffTeamUpdateResponse = components["schemas"]["StaffTeamUpdateResponse"];
type PermissionKey = keyof StaffPermissions;

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const PERMISSION_FIELDS: readonly { key: PermissionKey; en: string; ar: string }[] = [
  { key: "can_manage", en: "Administrator", ar: "مسؤول المنصة" },
  { key: "operations", en: "Restaurant operations", ar: "عمليات المطاعم" },
  { key: "support", en: "Support", ar: "الدعم" },
  { key: "finance", en: "Finance", ar: "الشؤون المالية" },
  { key: "cashier", en: "Cashier", ar: "أمين الصندوق" },
  { key: "provider_reconcile", en: "Provider reconciliation", ar: "مطابقة مزود الدفع" },
  { key: "settlement_prepare", en: "Prepare settlements", ar: "إعداد التسويات" },
  { key: "settlement_review", en: "Review settlements", ar: "مراجعة التسويات" },
  { key: "payout_record", en: "Record payouts", ar: "تسجيل الدفعات" },
  { key: "payout_reconcile", en: "Reconcile payouts", ar: "مطابقة الدفعات" },
];

const STATUS_OPTIONS = [
  { value: "", en: "All staff", ar: "جميع الموظفين" },
  { value: "active", en: "Active", ar: "نشط" },
  { value: "suspended", en: "Suspended", ar: "موقوف" },
] as const;

const PAGE_SIZE_OPTIONS = ["10", "20", "30", "50"] as const;

type PendingDialogState = {
  member: StaffTeamMember;
  action: "suspend" | "restore";
  reason: string;
};

type BannerState =
  | { kind: "success"; en: string; ar: string }
  | { kind: "conflict" }
  | { kind: "uncertain" }
  | { kind: "error"; en: string; ar: string };

type MemberDraft = {
  revision: number;
  permissions: StaffPermissions;
  reason: string;
  reasonError: string | null;
};

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function buildStaffHref(params: { status?: string; page?: string; page_size?: string }): string {
  const sp = new URLSearchParams();
  if (params.status) sp.set("status", params.status);
  if (params.page && params.page !== "1") sp.set("page", params.page);
  if (params.page_size && params.page_size !== "30") sp.set("page_size", params.page_size);
  const qs = sp.toString();
  return qs ? `/admin/staff?${qs}` : "/admin/staff";
}

function filterErrorText(code: string, en: boolean): string {
  if (code === "invalid_status") {
    return en
      ? "The selected account status filter is invalid. Choose a valid status or reset filters."
      : "فلتر حالة الحساب غير صالح. اختر حالة صالحة أو أعد ضبط الفلاتر.";
  }
  if (code === "invalid_page") {
    return en ? "The requested page number is invalid." : "رقم الصفحة المطلوب غير صالح.";
  }
  if (code === "invalid_page_size") {
    return en
      ? "The requested page size must be between 1 and 50."
      : "عدد العناصر في الصفحة يجب أن يكون بين 1 و50.";
  }
  if (code === "invalid_query") {
    return en
      ? "Unsupported filter parameters were supplied."
      : "تم تمرير معاملات تصفية غير مدعومة.";
  }
  return en ? "The platform staff list could not be loaded." : "تعذّر تحميل فريق المنصة.";
}

function mutationErrorText(code: string): { en: string; ar: string } {
  if (code === "invalid_reason") {
    return {
      en: "Enter a printable reason of up to 500 characters.",
      ar: "أدخل سببًا واضحًا لا يزيد عن 500 حرف.",
    };
  }
  if (code === "invalid_change") {
    return {
      en: "Access unchanged. Select a different permission or status for this staff member.",
      ar: "لم تتغير الصلاحيات. اختر تعديلًا مختلفًا لهذا الموظف.",
    };
  }
  if (code === "forbidden") {
    return {
      en: "This change is not allowed for your account or the selected staff grant.",
      ar: "هذا التغيير غير مسموح به لحسابك أو لصلاحية الموظف المحددة.",
    };
  }
  return {
    en: "Access unchanged. Check the staff member, change, and reason.",
    ar: "لم تتغير الصلاحيات. تحقّق من الموظف والتغيير والسبب.",
  };
}

function permissionsEqual(a: StaffPermissions, b: StaffPermissions): boolean {
  return PERMISSION_FIELDS.every(field => a[field.key] === b[field.key]);
}

function validateReasonInput(raw: string, en: boolean): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return en ? "Enter a reason for this change." : "أدخل سببًا لهذا التغيير.";
  }
  if (trimmed.length > 500) {
    return en ? "Reason must be 500 characters or fewer." : "يجب ألا يتجاوز السبب 500 حرف.";
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) {
    return en ? "Reason contains unsupported characters." : "يحتوي السبب على أحرف غير مدعومة.";
  }
  return null;
}

function getDraft(drafts: Record<number, MemberDraft>, member: StaffTeamMember): MemberDraft {
  const existing = drafts[member.id];
  if (existing && existing.revision === member.revision) return existing;
  return {
    revision: member.revision,
    permissions: { ...member.permissions },
    reason: "",
    reasonError: null,
  };
}

export function StaffTeamManager() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, overview, en } = useAdminShell();
  const statusSelectId = useId();
  const pageSizeSelectId = useId();

  const canManage = overview.capabilities.can_manage;
  const scopeKey = `${session.id}:${session.grant_id ?? "none"}`;

  const statusParam = searchParams.get("status") ?? "";
  const pageParam = searchParams.get("page") ?? "1";
  const pageSizeParam = searchParams.get("page_size") ?? "30";
  const queryKey = `${statusParam}|${pageParam}|${pageSizeParam}`;

  const [statusDraftOverride, setStatusDraftOverride] = useState<{
    forQuery: string;
    value: string;
  } | null>(null);
  const [sizeDraftOverride, setSizeDraftOverride] = useState<{
    forQuery: string;
    value: string;
  } | null>(null);

  const selectedStatus =
    statusDraftOverride && statusDraftOverride.forQuery === queryKey
      ? statusDraftOverride.value
      : statusParam;
  const selectedPageSize =
    sizeDraftOverride && sizeDraftOverride.forQuery === queryKey
      ? sizeDraftOverride.value
      : PAGE_SIZE_OPTIONS.includes(pageSizeParam as (typeof PAGE_SIZE_OPTIONS)[number])
        ? pageSizeParam
        : "30";

  const [refreshTick, setRefreshTick] = useState(0);
  const [loaded, setLoaded] = useState<{
    scopeKey: string;
    queryKey: string;
    data: StaffTeamList;
  } | null>(null);
  const [failure, setFailure] = useState<{
    scopeKey: string;
    queryKey: string;
    status: number | null;
    code: string;
  } | null>(null);

  const [drafts, setDrafts] = useState<Record<number, MemberDraft>>({});
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [busyMemberId, setBusyMemberId] = useState<number | null>(null);
  const [pendingDialog, setPendingDialog] = useState<PendingDialogState | null>(null);

  const epochRef = useRef(0);
  const auditSection = useMemo(
    () => overview.sections.find(section => section.key === "audit") ?? null,
    [overview.sections],
  );
  const auditHref = auditSection
    ? buildDashboardSectionHref(auditSection, overview.rollout_groups, session.grant_id ?? null)
    : "/api/v1/staff/console/audit";

  const triggerReload = useCallback(() => {
    setBanner(null);
    setPendingDialog(null);
    setDrafts({});
    setFailure(null);
    setLoaded(null);
    setRefreshTick(tick => tick + 1);
  }, []);

  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    const epoch = ++epochRef.current;

    async function run() {
      try {
        const query: {
          status?: "" | "active" | "suspended";
          page?: number;
          page_size?: number;
        } = {};
        if (statusParam) {
          query.status = statusParam as "" | "active" | "suspended";
        }
        if (pageParam && pageParam !== "1") {
          query.page = Number(pageParam);
        }
        if (pageSizeParam && pageSizeParam !== "30") {
          query.page_size = Number(pageSizeParam);
        }

        const { data, error, response } = await client.GET("/staff/team", {
          params: {
            query: query as paths["/staff/team"]["get"]["parameters"]["query"],
            header: { "X-Identity-ID": session.id },
          },
          signal: controller.signal,
        });
        if (controller.signal.aborted || epoch !== epochRef.current) return;

        if (!response.ok) {
          const code = errorCodeFromBody(error);
          if (response.status === 401) {
            clearDevice();
            window.location.replace(
              `/sign-in?returnTo=${encodeURIComponent(
                buildStaffHref({
                  status: statusParam,
                  page: pageParam,
                  page_size: pageSizeParam,
                }),
              )}`,
            );
            return;
          }
          setLoaded(null);
          setFailure({ scopeKey, queryKey, status: response.status, code });
          return;
        }
        if (!data) {
          throw new Error("Unexpected response");
        }
        setFailure(null);
        setLoaded({ scopeKey, queryKey, data });
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted || epoch !== epochRef.current) return;
        setLoaded(null);
        setFailure({
          scopeKey,
          queryKey,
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
  }, [canManage, statusParam, pageParam, pageSizeParam, session.id, scopeKey, queryKey, refreshTick]);

  const applyFilter = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const href = buildStaffHref({
        status: selectedStatus || undefined,
        page: "1",
        page_size: selectedPageSize,
      });
      setBanner(null);
      router.push(href);
    },
    [router, selectedStatus, selectedPageSize],
  );

  const updateDraft = useCallback(
    (member: StaffTeamMember, updater: (prev: MemberDraft) => MemberDraft) => {
      setDrafts(prev => ({
        ...prev,
        [member.id]: updater(getDraft(prev, member)),
      }));
    },
    [],
  );

  const submitUpdate = useCallback(
    async (member: StaffTeamMember, payload: StaffTeamUpdateRequest) => {
      if (busyMemberId !== null) return;
      setBusyMemberId(member.id);
      setBanner(null);
      try {
        const csrfResponse = await fetch("/api/v1/auth/csrf", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!csrfResponse.ok) {
          setBanner({ kind: "uncertain" });
          return;
        }
        const csrfData = (await csrfResponse.json()) as { csrfToken?: string };
        if (!csrfData.csrfToken) {
          setBanner({ kind: "uncertain" });
          return;
        }

        const { data, error, response } = await client.POST("/staff/team", {
          params: {
            header: {
              "X-Identity-ID": session.id,
              "X-CSRFToken": csrfData.csrfToken,
            },
          },
          body: payload,
        });

        if (response.status === 401) {
          clearDevice();
          window.location.replace(
            `/sign-in?returnTo=${encodeURIComponent(
              buildStaffHref({
                status: statusParam,
                page: pageParam,
                page_size: pageSizeParam,
              }),
            )}`,
          );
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
          const msg = mutationErrorText(errorCodeFromBody(error));
          setBanner({ kind: "error", en: msg.en, ar: msg.ar });
          return;
        }
        if (!data) {
          setBanner({ kind: "uncertain" });
          return;
        }

        const result = data as StaffTeamUpdateResponse;
        if (statusParam && (statusParam === "active") !== result.item.active) {
          // Django owns page membership, counts and ordering after a status change.
          setRefreshTick(tick => tick + 1);
        }
        setLoaded(prev => {
          if (!prev || prev.scopeKey !== scopeKey || prev.queryKey !== queryKey) return prev;
          return {
            ...prev,
            data: {
              ...prev.data,
              items: prev.data.items.map(item =>
                item.id === result.item.id ? result.item : item,
              ),
            },
          };
        });
        setDrafts(prev => {
          const next = { ...prev };
          delete next[result.item.id];
          return next;
        });
        setBanner({
          kind: "success",
          en: "Staff access updated.",
          ar: "تم تحديث صلاحيات الموظف.",
        });
      } catch {
        // Network failure or interrupted response: outcome is uncertain; never auto-retry.
        setBanner({ kind: "uncertain" });
      } finally {
        setBusyMemberId(null);
      }
    },
    [busyMemberId, pageParam, pageSizeParam, queryKey, scopeKey, session.id, statusParam],
  );

  const handleSavePermissions = useCallback(
    (event: FormEvent<HTMLFormElement>, member: StaffTeamMember) => {
      event.preventDefault();
      const draft = getDraft(drafts, member);
      const reasonErr = validateReasonInput(draft.reason, en);
      if (reasonErr) {
        updateDraft(member, prev => ({ ...prev, reasonError: reasonErr }));
        return;
      }
      if (permissionsEqual(draft.permissions, member.permissions)) {
        setBanner({
          kind: "error",
          en: "Access unchanged. Select a different permission or status for this staff member.",
          ar: "لم تتغير الصلاحيات. اختر تعديلًا مختلفًا لهذا الموظف.",
        });
        return;
      }
      const grantId = session.grant_id;
      if (typeof grantId !== "number") return;
      void submitUpdate(member, {
        grant_id: grantId,
        target: member.id,
        revision: member.revision,
        action: "permissions",
        reason: draft.reason.trim(),
        permissions: draft.permissions,
      });
    },
    [drafts, en, session.grant_id, submitUpdate, updateDraft],
  );

  const requestStatusDialog = useCallback(
    (member: StaffTeamMember, action: "suspend" | "restore") => {
      const draft = getDraft(drafts, member);
      const reasonErr = validateReasonInput(draft.reason, en);
      if (reasonErr) {
        updateDraft(member, prev => ({ ...prev, reasonError: reasonErr }));
        return;
      }
      setPendingDialog({ member, action, reason: draft.reason.trim() });
    },
    [drafts, en, updateDraft],
  );

  const confirmPendingDialog = useCallback(() => {
    if (!pendingDialog) return;
    const grantId = session.grant_id;
    if (typeof grantId !== "number") return;
    const { member, action, reason } = pendingDialog;
    setPendingDialog(null);
    void submitUpdate(member, {
      grant_id: grantId,
      target: member.id,
      revision: member.revision,
      action,
      reason,
    });
  }, [pendingDialog, session.grant_id, submitUpdate]);

  if (!canManage) {
    return (
      <AccessDeniedState
        title={
          en
            ? "Platform administrator permission required"
            : "تتطلب هذه الصفحة صلاحية مسؤول المنصة"
        }
        code="403"
        description={
          en
            ? "Only platform administrators can view or change staff permissions and access."
            : "يمكن لمسؤولي المنصة فقط عرض صلاحيات الموظفين أو تعديلها."
        }
        action={
          <Link href="/admin" className={shellStyles.utilityLink}>
            {en ? "Back to admin overview" : "العودة إلى لوحة الإدارة"}
          </Link>
        }
      />
    );
  }

  const activeData =
    loaded && loaded.scopeKey === scopeKey && loaded.queryKey === queryKey ? loaded.data : null;
  const activeFailure =
    failure && failure.scopeKey === scopeKey && failure.queryKey === queryKey ? failure : null;

  const isLoading = !activeData && !activeFailure;
  const prevHref =
    activeData && activeData.has_previous
      ? buildStaffHref({
          status: statusParam || undefined,
          page: String(activeData.page - 1),
          page_size: String(activeData.page_size),
        })
      : null;
  const nextHref =
    activeData && activeData.has_next
      ? buildStaffHref({
          status: statusParam || undefined,
          page: String(activeData.page + 1),
          page_size: String(activeData.page_size),
        })
      : null;

  return (
    <div className={shellStyles.stack}>
      <div className={shellStyles.metaRow}>
        <div className={styles.headerLead}>
          <h1 className={styles.pageHeading}>{en ? "Platform staff" : "فريق المنصة"}</h1>
          <p className={styles.pageSubtitle}>
            {en
              ? "Changes sign the staff member out of every device and require fresh MFA. Administrators also have restaurant operations access."
              : "تؤدي التغييرات إلى تسجيل خروج الموظف من جميع الأجهزة وتتطلب التحقق بخطوتين مجددًا. يملك مسؤولو المنصة أيضًا صلاحيات عمليات المطاعم."}
          </p>
        </div>
        <div className={shellStyles.compactActions}>
          <a href={auditHref} className={shellStyles.utilityLink}>
            {en ? "Audit history" : "سجل التدقيق"}
          </a>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- Django renders this fallback. */}
          <a href="/api/v1/staff/console/admin?legacy=1" className={shellStyles.utilityLink}>
            {en ? "Legacy console" : "اللوحة التقليدية"}
          </a>
        </div>
      </div>

      <FilterBar
        ariaLabel={en ? "Filter platform staff" : "تصفية فريق المنصة"}
        onSubmit={applyFilter}
        showActions={false}
        summary={
          <>
            <Button type="submit" variant="primary" size="md" width="content">
              {en ? "Apply filter" : "تطبيق الفلتر"}
            </Button>
            {(statusParam || pageSizeParam !== "30") && (
              <Link href="/admin/staff" className={shellStyles.utilityLink}>
                {en ? "Reset filters" : "إعادة ضبط الفلاتر"}
              </Link>
            )}
          </>
        }
      >
        <FilterField id={statusSelectId} label={en ? "Account status" : "حالة الحساب"}>
          <select
            id={statusSelectId}
            value={selectedStatus}
            onChange={event =>
              setStatusDraftOverride({ forQuery: queryKey, value: event.target.value })
            }
          >
            {STATUS_OPTIONS.map(option => (
              <option key={option.value || "all"} value={option.value}>
                {en ? option.en : option.ar}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField id={pageSizeSelectId} label={en ? "Per page" : "في الصفحة"}>
          <select
            id={pageSizeSelectId}
            value={selectedPageSize}
            onChange={event =>
              setSizeDraftOverride({ forQuery: queryKey, value: event.target.value })
            }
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
        <NoticeBanner tone="success" role="status">
          {en ? banner.en : banner.ar}
        </NoticeBanner>
      )}
      {banner?.kind === "conflict" && (
        <ConflictBanner
          title={en ? "Staff access changed elsewhere" : "تغيّرت صلاحيات الموظف"}
          description={
            en
              ? "Review the latest permissions before saving again."
              : "راجع الصلاحيات الحالية قبل الحفظ مجددًا."
          }
          actionLabel={en ? "Refresh staff access" : "تحديث بيانات الفريق"}
          onAction={triggerReload}
        />
      )}
      {banner?.kind === "uncertain" && (
        <NoticeBanner
          tone="warning"
          role="alert"
          title={en ? "Outcome could not be confirmed" : "تعذّر تأكيد نتيجة التغيير"}
          action={
            <Button
              type="button"
              variant="outline"
              size="md"
              width="content"
              onClick={triggerReload}
            >
              {en ? "Recheck current access" : "إعادة فحص الصلاحيات الحالية"}
            </Button>
          }
        >
          {en
            ? "The request did not receive a clear server confirmation. Do not retry blindly—recheck current access first."
            : "لم يصل تأكيد واضح من الخادم. لا تعد المحاولة مباشرة—تحقّق من الصلاحيات الحالية أولًا."}
        </NoticeBanner>
      )}
      {banner?.kind === "error" && (
        <NoticeBanner tone="error" role="alert">
          {en ? banner.en : banner.ar}
        </NoticeBanner>
      )}

      {isLoading && (
        <LoadingState label={en ? "Loading platform staff…" : "جارٍ تحميل فريق المنصة…"} rows={4} />
      )}

      {activeFailure?.status === 403 && (
        <AccessDeniedState
          title={
            en
              ? "Platform administrator permission required"
              : "تتطلب هذه الصفحة صلاحية مسؤول المنصة"
          }
          code="403"
          description={
            en
              ? "Your current platform grant cannot manage staff permissions."
              : "صلاحية المنصة الحالية لا تسمح بإدارة صلاحيات الموظفين."
          }
        />
      )}

      {activeFailure?.status === 400 && (
        <NoticeBanner
          tone="error"
          role="alert"
          title={en ? "Invalid filter" : "فلتر غير صالح"}
          action={
            <Link href="/admin/staff" className={shellStyles.utilityLink}>
              {en ? "Reset filters" : "إعادة ضبط الفلاتر"}
            </Link>
          }
        >
          {filterErrorText(activeFailure.code, en)}
        </NoticeBanner>
      )}

      {activeFailure && activeFailure.status !== 400 && activeFailure.status !== 403 && (
        <ErrorRetryState
          title={en ? "Unable to load platform staff" : "تعذّر تحميل فريق المنصة"}
          errorCode={activeFailure.status ? String(activeFailure.status) : activeFailure.code}
          description={
            en
              ? "Check your connection and retry to load current grants."
              : "تحقّق من الاتصال وأعد المحاولة لتحميل الصلاحيات الحالية."
          }
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={triggerReload}
        />
      )}

      {activeData && activeData.items.length === 0 && (
        <EmptyState
          title={en ? "No staff match this filter" : "لا يوجد موظفون يطابقون هذا الفلتر"}
          description={
            en
              ? "Adjust the account status filter or reset filters to view all platform staff."
              : "غيّر فلتر حالة الحساب أو أعد ضبط الفلاتر لعرض جميع موظفي المنصة."
          }
          action={
            <Link href="/admin/staff" className={shellStyles.utilityLink}>
              {en ? "Reset filters" : "إعادة ضبط الفلاتر"}
            </Link>
          }
        />
      )}

      {activeData && activeData.items.length > 0 && (
        <>
          <div className={styles.memberList}>
            {activeData.items.map(member => {
              const draft = getDraft(drafts, member);
              const reasonInputId = `staff-reason-${member.id}`;
              const reasonErrorId = `staff-reason-error-${member.id}`;
              const isBusy = busyMemberId !== null || banner?.kind === "uncertain" || banner?.kind === "conflict";

              return (
                <section key={member.id} className={styles.memberCard}>
                  <div className={styles.memberHeader}>
                    <div className={styles.memberIdentity}>
                      <h2 className={styles.memberEmail}>
                        <LtrValue>{member.email}</LtrValue>
                      </h2>
                      <p className={styles.memberMeta}>
                        <LtrValue mono>
                          {`#${member.id} · rev ${member.revision}`}
                        </LtrValue>
                      </p>
                    </div>
                    <div className={shellStyles.badgeRow}>
                      {member.is_self && (
                        <StatusBadge tone="brand">{en ? "You" : "أنت"}</StatusBadge>
                      )}
                      <StatusBadge tone={member.active ? "success" : "error"}>
                        {member.active
                          ? en
                            ? "Active"
                            : "نشط"
                          : en
                            ? "Suspended"
                            : "موقوف"}
                      </StatusBadge>
                    </div>
                  </div>

                  {member.is_self ? (
                    <>
                      <div className={shellStyles.badgeRow}>
                        {PERMISSION_FIELDS.filter(field => member.permissions[field.key]).map(
                          field => (
                            <StatusBadge key={field.key} tone="neutral">
                              {en ? field.en : field.ar}
                            </StatusBadge>
                          ),
                        )}
                      </div>
                      <p className={styles.readonlyNotice}>
                        {en
                          ? "You cannot modify or suspend your own platform grant."
                          : "لا يمكنك تعديل صلاحياتك أو إيقاف وصول حسابك بنفسك."}
                      </p>
                    </>
                  ) : (
                    <form
                      noValidate
                      className={styles.memberForm}
                      onSubmit={event => handleSavePermissions(event, member)}
                    >
                      <fieldset
                        className={styles.permissionFieldset}
                        disabled={!member.active || isBusy}
                      >
                        <legend className={styles.permissionLegend}>
                          {en ? "Permissions" : "الصلاحيات"}
                        </legend>
                        <div className={styles.permissionGrid}>
                          {PERMISSION_FIELDS.map(field => {
                            const checkboxId = `staff-${member.id}-${field.key}`;
                            return (
                              <label
                                key={field.key}
                                htmlFor={checkboxId}
                                className={styles.checkboxRow}
                              >
                                <input
                                  id={checkboxId}
                                  type="checkbox"
                                  className={styles.checkboxInput}
                                  checked={draft.permissions[field.key]}
                                  onChange={event => {
                                    const checked = event.target.checked;
                                    updateDraft(member, prev => ({
                                      ...prev,
                                      permissions: {
                                        ...prev.permissions,
                                        [field.key]: checked,
                                      },
                                    }));
                                  }}
                                />
                                <span>{en ? field.en : field.ar}</span>
                              </label>
                            );
                          })}
                        </div>
                      </fieldset>

                      <div className={baseStyles.formField}>
                        <label htmlFor={reasonInputId} className={baseStyles.formLabel}>
                          {en ? "Reason for change" : "سبب التغيير"}
                          <span className={baseStyles.requiredMark} aria-hidden="true">
                            *
                          </span>
                        </label>
                        <div className={baseStyles.formControl}>
                          <input
                            id={reasonInputId}
                            name="reason"
                            type="text"
                            maxLength={500}
                            required
                            disabled={isBusy}
                            aria-invalid={draft.reasonError ? true : undefined}
                            aria-describedby={draft.reasonError ? reasonErrorId : undefined}
                            value={draft.reason}
                            onChange={event => {
                              const value = event.target.value;
                              updateDraft(member, prev => ({
                                ...prev,
                                reason: value,
                                reasonError: null,
                              }));
                            }}
                          />
                        </div>
                        {draft.reasonError && (
                          <p id={reasonErrorId} role="alert" className={baseStyles.fieldError}>
                            {draft.reasonError}
                          </p>
                        )}
                      </div>

                      <div className={styles.cardActions}>
                        {member.active ? (
                          <>
                            <Button
                              type="submit"
                              variant="primary"
                              size="md"
                              width="content"
                              loading={busyMemberId === member.id}
                              disabled={isBusy}
                            >
                              {en ? "Save permissions" : "حفظ الصلاحيات"}
                            </Button>
                            <Button
                              type="button"
                              variant="destructive"
                              size="md"
                              width="content"
                              disabled={isBusy}
                              onClick={() => requestStatusDialog(member, "suspend")}
                            >
                              {en ? "Suspend platform access" : "إيقاف الوصول إلى المنصة"}
                            </Button>
                          </>
                        ) : (
                          <Button
                            type="button"
                            variant="primary"
                            size="md"
                            width="content"
                            loading={busyMemberId === member.id}
                            disabled={isBusy}
                            onClick={() => requestStatusDialog(member, "restore")}
                          >
                            {en ? "Restore platform access" : "استعادة الوصول إلى المنصة"}
                          </Button>
                        )}
                      </div>
                    </form>
                  )}
                </section>
              );
            })}
          </div>

          {activeData.total_pages > 1 && (
            <nav
              aria-label={en ? "Pagination" : "التنقل بين الصفحات"}
              className={shellStyles.paginationBar}
            >
              <p className={shellStyles.paginationInfo}>
                {`${activeData.page} / ${activeData.total_pages}`}
              </p>
              <div className={shellStyles.compactActions}>
                {prevHref && (
                  <Link href={prevHref} className={shellStyles.utilityLink}>
                    {en ? "Previous" : "السابق"}
                  </Link>
                )}
                {nextHref && (
                  <Link href={nextHref} className={shellStyles.utilityLink}>
                    {en ? "Next" : "التالي"}
                  </Link>
                )}
              </div>
            </nav>
          )}
        </>
      )}

      <ConfirmDialog
        open={pendingDialog !== null}
        role={pendingDialog?.action === "suspend" ? "alertdialog" : "dialog"}
        variant={pendingDialog?.action === "suspend" ? "destructive" : "primary"}
        title={
          pendingDialog?.action === "suspend"
            ? en
              ? "Suspend platform access?"
              : "إيقاف الوصول إلى المنصة؟"
            : en
              ? "Restore platform access?"
              : "استعادة الوصول إلى المنصة؟"
        }
        description={
          pendingDialog?.action === "suspend"
            ? en
              ? `Suspending ${pendingDialog.member.email} signs them out of every device and revokes pending platform invitations.`
              : `إيقاف ${pendingDialog?.member.email ?? ""} يسجّل خروجه من جميع الأجهزة ويلغي دعوات المنصة المعلّقة.`
            : en
              ? `Restoring ${pendingDialog?.member.email ?? ""} re-enables their platform grant. They must sign in again and verify MFA.`
              : `استعادة ${pendingDialog?.member.email ?? ""} تعيد تفعيل صلاحية المنصة. سيلزم تسجيل الدخول والتحقق بخطوتين مجددًا.`
        }
        confirmLabel={
          pendingDialog?.action === "suspend"
            ? en
              ? "Confirm suspension"
              : "تأكيد الإيقاف"
            : en
              ? "Confirm restoration"
              : "تأكيد الاستعادة"
        }
        cancelLabel={en ? "Cancel" : "إلغاء"}
        closeAriaLabel={en ? "Close dialog" : "إغلاق النافذة"}
        busy={busyMemberId !== null}
        onConfirm={confirmPendingDialog}
        onClose={() => setPendingDialog(null)}
      />
    </div>
  );
}
