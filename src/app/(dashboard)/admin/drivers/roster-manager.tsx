"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import createClient from "openapi-fetch";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { clearDevice, RequestError } from "@/components/identity/api";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { isAbortError } from "@/components/dashboard/api";
import { ConfirmDialog } from "@/components/dashboard/dialog";
import { DetailGrid, LtrValue, StatusBadge, type StatusTone } from "@/components/dashboard/detail";
import {
  AccessDeniedState,
  ConflictBanner,
  EmptyState,
  ErrorRetryState,
  LoadingState,
  NoticeBanner,
} from "@/components/dashboard/feedback";
import { FilterBar, FilterField } from "@/components/dashboard/filters";
import type { components, paths } from "@/lib/api.generated";
import shellStyles from "@/components/dashboard/shell-views.module.css";
import baseStyles from "@/components/dashboard/dashboard.module.css";
import styles from "./roster-manager.module.css";

type DriverItem = components["schemas"]["StaffRosterDriverItem"];
type DriverList = components["schemas"]["StaffRosterDriverList"];
type FleetOption = components["schemas"]["StaffRosterFleetOption"];
type FleetSummary = components["schemas"]["StaffRosterFleetSummary"];
type FleetList = components["schemas"]["StaffRosterFleetList"];
type RosterUpdateRequest = components["schemas"]["StaffRosterUpdateRequest"];
type RosterView = "drivers" | "fleets";

type BannerState =
  | { kind: "success"; en: string; ar: string }
  | { kind: "conflict" }
  | { kind: "uncertain" }
  | { kind: "error"; en: string; ar: string };

type LoadedState =
  | { view: "drivers"; scopeKey: string; queryKey: string; data: DriverList }
  | { view: "fleets"; scopeKey: string; queryKey: string; data: FleetList };

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const STATUS_OPTIONS = [
  { value: "", en: "All statuses", ar: "جميع الحالات" },
  { value: "pending", en: "Pending approval", ar: "بانتظار الموافقة" },
  { value: "approved", en: "Approved", ar: "معتمد" },
  { value: "suspended", en: "Suspended", ar: "موقوف" },
] as const;

const PAGE_SIZE_OPTIONS = ["10", "20", "30", "50"] as const;

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function buildRosterHref(params: {
  view?: RosterView;
  fleet?: string;
  status?: string;
  page?: string;
  page_size?: string;
}): string {
  const sp = new URLSearchParams();
  if (params.view === "fleets") sp.set("view", "fleets");
  if (params.fleet) sp.set("fleet", params.fleet);
  if (params.view !== "fleets") {
    if (params.status) sp.set("status", params.status);
    if (params.page && params.page !== "1") sp.set("page", params.page);
    if (params.page_size && params.page_size !== "30") sp.set("page_size", params.page_size);
  }
  const qs = sp.toString();
  return qs ? `/admin/drivers?${qs}` : "/admin/drivers";
}

function driverTone(item: DriverItem): StatusTone {
  if (item.state === "pending") return "warning";
  if (item.state === "suspended") return "error";
  return item.available ? "success" : "info";
}

function driverLabel(item: DriverItem, en: boolean): string {
  if (item.state === "pending") return en ? "Pending approval" : "بانتظار الموافقة";
  if (item.state === "suspended") return en ? "Suspended" : "موقوف";
  if (item.available) return en ? "Approved · Available" : "معتمد · متاح";
  return en ? "Approved · Unavailable" : "معتمد · غير متاح";
}

function fleetLabel(fleet: { key: string; name_en: string; name_ar: string; slug: string }, en: boolean): string {
  if (fleet.key === "platform") return en ? "Platform" : "المنصة";
  const name = en ? fleet.name_en : fleet.name_ar;
  return name && name !== fleet.slug ? `${name} (${fleet.slug})` : fleet.slug;
}

function mutationErrorText(code: string): { en: string; ar: string } {
  if (code === "invalid_fleet") {
    return {
      en: "Choose a valid platform or restaurant fleet before saving.",
      ar: "اختر أسطول المنصة أو مطعمًا صالحًا قبل الحفظ.",
    };
  }
  if (code === "invalid_change") {
    return {
      en: "Change rejected. Review the driver's current fleet and approval state before retrying.",
      ar: "رُفض التغيير. راجع الأسطول الحالي وحالة الاعتماد قبل إعادة المحاولة.",
    };
  }
  if (code === "forbidden") {
    return {
      en: "You are not permitted to make this driver or fleet change.",
      ar: "ليست لديك صلاحية تنفيذ هذا التغيير.",
    };
  }
  return {
    en: "The change could not be applied. Refresh and review current roster details.",
    ar: "تعذّر تطبيق التغيير. حدّث القائمة وراجع البيانات الحالية.",
  };
}

function readErrorText(code: string, en: boolean): string {
  if (code === "invalid_fleet") return en ? "The selected fleet filter is invalid." : "فلتر الأسطول المحدد غير صالح.";
  if (code === "fleet_not_found") return en ? "The requested restaurant fleet was not found." : "أسطول المطعم المطلوب غير موجود.";
  if (code === "invalid_status") return en ? "The selected driver status filter is invalid." : "فلتر حالة السائق غير صالح.";
  if (code === "invalid_page") return en ? "The requested page number is invalid." : "رقم الصفحة المطلوب غير صالح.";
  if (code === "invalid_page_size") return en ? "Page size must be between 1 and 50." : "عدد العناصر يجب أن يكون بين 1 و50.";
  if (code === "invalid_query") return en ? "Unsupported or duplicate filter parameters were supplied." : "تم إرسال معاملات تصفية غير مدعومة أو مكررة.";
  return en ? "Could not load the driver and fleet roster." : "تعذّر تحميل قائمة السائقين والأساطيل.";
}

type DriverCardProps = {
  item: DriverItem;
  fleets: readonly FleetOption[];
  selectedFleet: string;
  onFleetChange: (driverId: number, fleet: string) => void;
  onApprove: (item: DriverItem, targetFleet: string) => void;
  onRequestSuspend: (item: DriverItem) => void;
  busy: boolean;
  en: boolean;
  showFleetLink?: boolean;
};

function DriverCard({
  item,
  fleets,
  selectedFleet,
  onFleetChange,
  onApprove,
  onRequestSuspend,
  busy,
  en,
  showFleetLink = false,
}: DriverCardProps) {
  const selectId = useId();
  const currentFleet = item.fleet_key ?? "platform";
  const targetFleet = selectedFleet || currentFleet;
  const unchanged = item.approved && targetFleet === currentFleet;

  return (
    <section className={styles.recordCard} aria-label={item.email}>
      <div className={styles.recordHeader}>
        <div className={styles.recordIdentity}>
          <h3 className={styles.recordTitle}>
            <LtrValue>{item.email}</LtrValue>
          </h3>
          <p className={styles.recordMeta}>
            {en ? "Current fleet:" : "الأسطول الحالي:"}{" "}
            {item.fleet_key ? (
              showFleetLink ? (
                <Link
                  className={shellStyles.utilityLink}
                  href={buildRosterHref({ view: "fleets", fleet: item.fleet_key })}
                >
                  {en ? item.fleet_name_en : item.fleet_name_ar}
                </Link>
              ) : (
                <span>{en ? item.fleet_name_en : item.fleet_name_ar}</span>
              )
            ) : (
              <span>{en ? "Unassigned" : "غير معيّن"}</span>
            )}
            {" · "}
            {en ? `Rev ${item.revision}` : `الإصدار ${item.revision}`}
            {item.approved && !item.eligible && (
              <>
                {" · "}
                {item.available
                  ? en
                    ? "Offers paused"
                    : "العروض متوقفة"
                  : en
                    ? "Offline"
                    : "غير متاح"}
              </>
            )}
          </p>
        </div>
        <div className={shellStyles.badgeRow}>
          {item.is_self && <StatusBadge tone="neutral">{en ? "You" : "أنت"}</StatusBadge>}
          <StatusBadge tone={driverTone(item)}>{driverLabel(item, en)}</StatusBadge>
        </div>
      </div>

      {item.is_self ? (
        <p className={styles.recordMeta}>
          {en
            ? "You cannot modify your own driver roster assignment."
            : "لا يمكنك تعديل تعيينك الشخصي في قائمة السائقين."}
        </p>
      ) : (
        <form
          className={styles.actionForm}
          onSubmit={event => {
            event.preventDefault();
            onApprove(item, targetFleet);
          }}
        >
          <div className={styles.inlineField}>
            <label htmlFor={selectId} className={styles.inlineLabel}>
              {en ? "Fleet" : "الأسطول"}
            </label>
            <select
              id={selectId}
              className={baseStyles.formControl}
              value={targetFleet}
              disabled={busy}
              onChange={event => onFleetChange(item.id, event.target.value)}
            >
              {fleets.map(opt => (
                <option key={opt.key} value={opt.key}>
                  {fleetLabel(opt, en)}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.actionButtons}>
            <Button
              type="submit"
              variant="primary"
              size="md"
              width="content"
              loading={busy}
              disabled={busy || unchanged}
            >
              {item.approved
                ? en
                  ? "Change fleet"
                  : "تغيير الأسطول"
                : en
                  ? "Approve"
                  : "اعتماد"}
            </Button>
            {item.approved && (
              <Button
                type="button"
                variant="destructive"
                size="md"
                width="content"
                disabled={busy}
                onClick={() => onRequestSuspend(item)}
              >
                {en ? "Suspend" : "إيقاف"}
              </Button>
            )}
          </div>
        </form>
      )}
    </section>
  );
}

export function RosterManager() {
  const { session, overview, activeGrant, scopeKey, en } = useAdminShell();
  const router = useRouter();
  const searchParams = useSearchParams();
  const canOperate = Boolean(overview.capabilities.can_manage || overview.capabilities.operations);

  const viewParam: RosterView = searchParams.get("view") === "fleets" ? "fleets" : "drivers";
  const fleetParam = searchParams.get("fleet") ?? "";
  const statusParam = searchParams.get("status") ?? "";
  const pageParam = searchParams.get("page") ?? "1";
  const pageSizeParam = searchParams.get("page_size") ?? "30";
  const queryKey = `${viewParam}|${fleetParam}|${statusParam}|${pageParam}|${pageSizeParam}`;

  const [filterDraft, setFilterDraft] = useState<{
    queryKey: string;
    fleet: string;
    status: string;
    pageSize: string;
  } | null>(null);
  const filterFleet = filterDraft?.queryKey === queryKey ? filterDraft.fleet : fleetParam;
  const filterStatus = filterDraft?.queryKey === queryKey ? filterDraft.status : statusParam;
  const filterPageSize = filterDraft?.queryKey === queryKey ? filterDraft.pageSize : pageSizeParam;
  const [fleetChoices, setFleetChoices] = useState<Record<number, string>>({});
  const [assignDraft, setAssignDraft] = useState<{ queryKey: string; driverId: string } | null>(
    null,
  );
  const assignDriverId = assignDraft?.queryKey === queryKey ? assignDraft.driverId : "";
  const [loaded, setLoaded] = useState<LoadedState | null>(null);
  const [failure, setFailure] = useState<{
    scopeKey: string;
    queryKey: string;
    status: number | null;
    code: string;
  } | null>(null);
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [busyDriverId, setBusyDriverId] = useState<number | null>(null);
  const [pendingSuspend, setPendingSuspend] = useState<DriverItem | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const epochRef = useRef(0);

  const fleetFilterId = useId();
  const statusFilterId = useId();
  const pageSizeFilterId = useId();
  const assignSelectId = useId();

  const currentHref = useMemo(
    () =>
      buildRosterHref({
        view: viewParam,
        fleet: fleetParam || undefined,
        status: statusParam || undefined,
        page: pageParam,
        page_size: pageSizeParam,
      }),
    [viewParam, fleetParam, statusParam, pageParam, pageSizeParam],
  );

  const triggerReload = useCallback(() => {
    setBanner(null);
    setPendingSuspend(null);
    setFailure(null);
    setRefreshTick(tick => tick + 1);
  }, []);

  useEffect(() => {
    if (!canOperate) return;
    const controller = new AbortController();
    const epoch = ++epochRef.current;

    async function run() {
      try {
        if (viewParam === "fleets") {
          const query: paths["/staff/fleets"]["get"]["parameters"]["query"] = {};
          if (fleetParam) query.fleet = fleetParam;
          const { data, error, response } = await client.GET("/staff/fleets", {
            params: { query, header: { "X-Identity-ID": session.id } },
            signal: controller.signal,
          });
          if (controller.signal.aborted || epoch !== epochRef.current) return;
          if (!response.ok) {
            if (response.status === 401) {
              clearDevice();
              window.location.replace(`/sign-in?returnTo=${encodeURIComponent(currentHref)}`);
              return;
            }
            setLoaded(null);
            setFailure({ scopeKey, queryKey, status: response.status, code: errorCodeFromBody(error) });
            return;
          }
          if (!data) throw new Error("Unexpected response");
          setFailure(null);
          setLoaded({ view: "fleets", scopeKey, queryKey, data });
        } else {
          const query: paths["/staff/drivers"]["get"]["parameters"]["query"] = {};
          if (fleetParam) query.fleet = fleetParam;
          if (statusParam) query.status = statusParam as "" | "pending" | "approved" | "suspended";
          if (pageParam && pageParam !== "1") query.page = Number(pageParam);
          if (pageSizeParam && pageSizeParam !== "30") query.page_size = Number(pageSizeParam);
          const { data, error, response } = await client.GET("/staff/drivers", {
            params: { query, header: { "X-Identity-ID": session.id } },
            signal: controller.signal,
          });
          if (controller.signal.aborted || epoch !== epochRef.current) return;
          if (!response.ok) {
            if (response.status === 401) {
              clearDevice();
              window.location.replace(`/sign-in?returnTo=${encodeURIComponent(currentHref)}`);
              return;
            }
            setLoaded(null);
            setFailure({ scopeKey, queryKey, status: response.status, code: errorCodeFromBody(error) });
            return;
          }
          if (!data) throw new Error("Unexpected response");
          setFailure(null);
          setLoaded({ view: "drivers", scopeKey, queryKey, data });
        }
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
  }, [canOperate, viewParam, fleetParam, statusParam, pageParam, pageSizeParam, session.id, scopeKey, queryKey, currentHref, refreshTick]);

  const submitUpdate = useCallback(
    async (item: DriverItem, action: "approve" | "suspend", targetFleet: string) => {
      if (busyDriverId !== null) return;
      setBusyDriverId(item.id);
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

        const payload: RosterUpdateRequest = {
          grant_id: activeGrant.id,
          driver_id: item.id,
          revision: item.revision,
          action,
          fleet: targetFleet,
        };
        const { data, error, response } = await client.POST("/staff/drivers", {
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
          window.location.replace(`/sign-in?returnTo=${encodeURIComponent(currentHref)}`);
          return;
        }
        if (response.status === 409) {
          setPendingSuspend(null);
          setBanner({ kind: "conflict" });
          return;
        }
        if (response.status >= 500) {
          setPendingSuspend(null);
          setBanner({ kind: "uncertain" });
          return;
        }
        if (!response.ok) {
          setPendingSuspend(null);
          const msg = mutationErrorText(errorCodeFromBody(error));
          setBanner({ kind: "error", en: msg.en, ar: msg.ar });
          return;
        }
        if (!data) {
          setPendingSuspend(null);
          setBanner({ kind: "uncertain" });
          return;
        }

        setPendingSuspend(null);
        setAssignDraft(null);
        setFleetChoices(prev => {
          const next = { ...prev };
          delete next[item.id];
          return next;
        });
        setBanner({
          kind: "success",
          en: action === "suspend" ? "Driver suspended and sessions revoked." : "Driver fleet assignment saved.",
          ar: action === "suspend" ? "تم إيقاف السائق وإنهاء جلساته." : "تم حفظ تعيين أسطول السائق.",
        });
        setRefreshTick(tick => tick + 1);
      } catch {
        setPendingSuspend(null);
        setBanner({ kind: "uncertain" });
      } finally {
        setBusyDriverId(null);
      }
    },
    [busyDriverId, activeGrant.id, session.id, currentHref],
  );

  const handleFilterSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setBanner(null);
      router.push(
        buildRosterHref({
          view: "drivers",
          fleet: filterFleet || undefined,
          status: filterStatus || undefined,
          page: "1",
          page_size: filterPageSize,
        }),
      );
    },
    [router, filterFleet, filterStatus, filterPageSize],
  );

  const activeLoaded =
    loaded && loaded.scopeKey === scopeKey && loaded.queryKey === queryKey && loaded.view === viewParam
      ? loaded
      : null;
  const activeFailure =
    failure && failure.scopeKey === scopeKey && failure.queryKey === queryKey ? failure : null;

  const driversData = activeLoaded?.view === "drivers" ? activeLoaded.data : null;
  const fleetsData = activeLoaded?.view === "fleets" ? activeLoaded.data : null;
  const currentData = driversData ?? fleetsData;
  const selectedFleetSummary: FleetSummary | null = fleetsData?.selected_fleet ?? null;
  const assignableCandidates = useMemo(
    () => (fleetsData?.assignable_drivers ?? []).filter(item => !item.is_self),
    [fleetsData],
  );
  const fleetOptions: readonly FleetOption[] = currentData?.fleets ?? [];
  const legacyRosterHref = currentData?.links.legacy_roster ?? "/api/v1/staff/console/drivers";
  const dispatchHref = currentData?.links.dispatch_console ?? "/api/v1/staff/console/dispatch";

  if (!canOperate) {
    return (
      <AccessDeniedState
        title={en ? "Operations access required" : "مطلوب صلاحية العمليات"}
        description={
          en
            ? "Only platform operations staff and administrators can manage drivers and fleets."
            : "يمكن لموظفي عمليات المنصة والمسؤولين فقط إدارة السائقين والأساطيل."
        }
        code="forbidden"
        action={
          <Link className={shellStyles.primaryLink} href="/admin">
            {en ? "Back to overview" : "العودة إلى النظرة العامة"}
          </Link>
        }
      />
    );
  }

  return (
    <div className={shellStyles.stack}>
      <header className={baseStyles.pageHeader}>
        <div className={styles.headerLead}>
          <h1 className={styles.pageHeading}>
            {en ? "Drivers & fleets" : "السائقون والأساطيل"}
          </h1>
          <p className={styles.pageSubtitle}>
            {en
              ? "Approve accepted driver grants, review fleet coverage, and reassign drivers. Changing fleets ends driver sessions and resets availability."
              : "اعتمد دعوات السائقين المقبولة وراجع تغطية الأساطيل وأعد تعيين السائقين. تغيير الأسطول ينهي جلسات السائق ويلغي توافره."}
          </p>
        </div>
        <div className={baseStyles.pageActions}>
          <a className={shellStyles.utilityLink} href={dispatchHref}>
            {en ? "Dispatch console" : "لوحة التوزيع"}
          </a>
          <a className={shellStyles.utilityLink} href={legacyRosterHref + (legacyRosterHref.includes("?") ? "&" : "?") + "legacy=1"}>
            {en ? "Legacy roster" : "القائمة الكلاسيكية"}
          </a>
        </div>
      </header>

      <nav className={styles.viewNav} aria-label={en ? "Roster views" : "طرق عرض القائمة"}>
        <Link
          className={styles.viewTab}
          href={buildRosterHref({ view: "drivers", fleet: fleetParam || undefined })}
          aria-current={viewParam === "drivers" ? "page" : undefined}
        >
          {en ? "Drivers" : "السائقون"}
        </Link>
        <Link
          className={styles.viewTab}
          href={buildRosterHref({ view: "fleets", fleet: fleetParam || undefined })}
          aria-current={viewParam === "fleets" ? "page" : undefined}
        >
          {en ? "Fleets" : "الأساطيل"}
        </Link>
      </nav>

      {currentData && (!currentData.platform_enabled || !currentData.merchant_enabled) && (
        <NoticeBanner tone="warning">
          {!currentData.platform_enabled && (en ? "Platform offers are paused. " : "عروض المنصة متوقفة مؤقتًا. ")}
          {!currentData.merchant_enabled && (en ? "Restaurant offers are paused." : "عروض المطاعم متوقفة مؤقتًا.")}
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
          title={en ? "Driver roster changed elsewhere" : "تغيّرت بيانات السائق في جلسة أخرى"}
          description={
            en
              ? "Another operator updated this driver. Refresh to verify current fleet coverage before retrying."
              : "قام مشغّل آخر بتحديث هذا السائق. حدّث البيانات للتحقق من الأسطول الحالي قبل إعادة المحاولة."
          }
          actionLabel={en ? "Refresh roster" : "تحديث القائمة"}
          onAction={triggerReload}
        />
      )}
      {banner?.kind === "uncertain" && (
        <NoticeBanner
          tone="warning"
          role="alert"
          title={en ? "Outcome uncertain — verify before retrying" : "نتيجة التغيير غير مؤكدة — تحقق قبل إعادة المحاولة"}
          action={
            <Button variant="outline" size="md" width="content" onClick={triggerReload}>
              {en ? "Recheck roster" : "إعادة التحقق"}
            </Button>
          }
        >
          {en
            ? "The request did not confirm cleanly. Refresh the roster to verify the driver's current fleet before submitting again."
            : "لم يصل تأكيد واضح للطلب. حدّث القائمة للتحقق من الأسطول الحالي قبل الإرسال مجددًا."}
        </NoticeBanner>
      )}

      {viewParam === "drivers" && (
        <FilterBar
          ariaLabel={en ? "Filter drivers" : "تصفية السائقين"}
          onSubmit={handleFilterSubmit}
          onReset={() => {
            setFilterDraft(null);
            router.push("/admin/drivers");
          }}
          applyLabel={en ? "Apply filter" : "تطبيق التصفية"}
          clearLabel={en ? "Reset filters" : "إعادة ضبط"}
        >
          <FilterField id={fleetFilterId} label={en ? "Fleet" : "الأسطول"}>
            <select
              id={fleetFilterId}
              className={baseStyles.formControl}
              value={filterFleet}
              onChange={event =>
                setFilterDraft({
                  queryKey,
                  fleet: event.target.value,
                  status: filterStatus,
                  pageSize: filterPageSize,
                })
              }
            >
              <option value="">{en ? "All drivers" : "كل السائقين"}</option>
              <option value="pending">{en ? "Pending approval" : "بانتظار الموافقة"}</option>
              {fleetOptions.map(opt => (
                <option key={opt.key} value={opt.key}>
                  {fleetLabel(opt, en)}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterField id={statusFilterId} label={en ? "Status" : "الحالة"}>
            <select
              id={statusFilterId}
              className={baseStyles.formControl}
              value={filterStatus}
              onChange={event =>
                setFilterDraft({
                  queryKey,
                  fleet: filterFleet,
                  status: event.target.value,
                  pageSize: filterPageSize,
                })
              }
            >
              {STATUS_OPTIONS.map(opt => (
                <option key={opt.value} value={opt.value}>
                  {en ? opt.en : opt.ar}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterField id={pageSizeFilterId} label={en ? "Per page" : "في الصفحة"}>
            <select
              id={pageSizeFilterId}
              className={baseStyles.formControl}
              value={filterPageSize}
              onChange={event =>
                setFilterDraft({
                  queryKey,
                  fleet: filterFleet,
                  status: filterStatus,
                  pageSize: event.target.value,
                })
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
      )}

      {!activeLoaded && !activeFailure && (
        <LoadingState label={en ? "Loading roster…" : "جارٍ تحميل القائمة…"} />
      )}

      {activeFailure && activeFailure.status === 403 && (
        <AccessDeniedState
          title={en ? "Access denied" : "تم رفض الوصول"}
          code={activeFailure.code}
          action={
            <Link className={shellStyles.primaryLink} href="/admin">
              {en ? "Back to overview" : "العودة إلى النظرة العامة"}
            </Link>
          }
        />
      )}

      {activeFailure && activeFailure.status !== 403 && (
        <ErrorRetryState
          title={readErrorText(activeFailure.code, en)}
          errorCode={activeFailure.code}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={triggerReload}
          secondaryAction={
            <Link className={shellStyles.utilityLink} href={viewParam === "fleets" ? "/admin/drivers?view=fleets" : "/admin/drivers"}>
              {en ? "Reset filters" : "إعادة ضبط"}
            </Link>
          }
        />
      )}

      {driversData && (
        driversData.items.length === 0 ? (
          <EmptyState
            title={en ? "No drivers match this filter" : "لا يوجد سائقون مطابقون للتصفية"}
            description={
              en
                ? "Try clearing the fleet or status filter, or wait for accepted driver invitations."
                : "جرّب مسح فلتر الأسطول أو الحالة، أو انتظر قبول دعوات السائقين."
            }
            action={
              <Link className={shellStyles.utilityLink} href="/admin/drivers">
                {en ? "Show all drivers" : "عرض كل السائقين"}
              </Link>
            }
          />
        ) : (
          <>
            <div className={styles.cardList}>
              {driversData.items.map(item => (
                <DriverCard
                  key={item.id}
                  item={item}
                  fleets={driversData.fleets}
                  selectedFleet={fleetChoices[item.id] ?? item.fleet_key ?? "platform"}
                  onFleetChange={(id, value) => setFleetChoices(prev => ({ ...prev, [id]: value }))}
                  onApprove={(row, target) => void submitUpdate(row, "approve", target)}
                  onRequestSuspend={setPendingSuspend}
                  busy={busyDriverId !== null}
                  en={en}
                  showFleetLink
                />
              ))}
            </div>
            <div className={shellStyles.paginationBar}>
              <span className={shellStyles.paginationInfo}>
                {en
                  ? `Page ${driversData.page} of ${driversData.total_pages || 1} (${driversData.total_count} drivers)`
                  : `صفحة ${driversData.page} من ${driversData.total_pages || 1} (${driversData.total_count} سائق)`}
              </span>
              <div className={shellStyles.compactActions}>
                {driversData.has_previous && (
                  <Link
                    className={shellStyles.utilityLink}
                    href={buildRosterHref({
                      view: "drivers",
                      fleet: driversData.fleet || undefined,
                      status: driversData.status || undefined,
                      page: String(driversData.page - 1),
                      page_size: String(driversData.page_size),
                    })}
                  >
                    {en ? "Previous" : "السابق"}
                  </Link>
                )}
                {driversData.has_next && (
                  <Link
                    className={shellStyles.utilityLink}
                    href={buildRosterHref({
                      view: "drivers",
                      fleet: driversData.fleet || undefined,
                      status: driversData.status || undefined,
                      page: String(driversData.page + 1),
                      page_size: String(driversData.page_size),
                    })}
                  >
                    {en ? "Next" : "التالي"}
                  </Link>
                )}
              </div>
            </div>
          </>
        )
      )}

      {fleetsData && (
        <>
          <section aria-label={en ? "Fleet coverage overview" : "ملخص تغطية الأساطيل"} className={styles.fleetGrid}>
            <article className={[styles.recordCard, fleetsData.fleet === "pending" ? styles.recordCardSelected : ""].filter(Boolean).join(" ")}>
              <div className={styles.recordHeader}>
                <div className={styles.recordIdentity}>
                  <h2 className={styles.recordTitle}>{en ? "Pending approval" : "بانتظار الموافقة"}</h2>
                  <p className={styles.recordMeta}>{en ? "Accepted grants awaiting fleet assignment" : "دعوات مقبولة بانتظار التعيين"}</p>
                </div>
                <StatusBadge tone={fleetsData.pending_count > 0 ? "warning" : "neutral"}>
                  {fleetsData.pending_count}
                </StatusBadge>
              </div>
              <div className={styles.actionButtons}>
                <Link className={shellStyles.utilityLink} href={buildRosterHref({ view: "fleets", fleet: "pending" })}>
                  {en ? "Review pending" : "مراجعة المعلّقين"}
                </Link>
              </div>
            </article>

            {fleetsData.fleets.map(fleet => (
              <article
                key={fleet.key}
                className={[styles.recordCard, fleetsData.fleet === fleet.key ? styles.recordCardSelected : ""].filter(Boolean).join(" ")}
              >
                <div className={styles.recordHeader}>
                  <div className={styles.recordIdentity}>
                    <h2 className={styles.recordTitle}>{fleetLabel(fleet, en)}</h2>
                    <p className={styles.recordMeta}>
                      {fleet.mode === "platform" ? (en ? "Platform fleet" : "أسطول المنصة") : (en ? "Merchant fleet" : "أسطول مطعم")}
                    </p>
                  </div>
                  <StatusBadge tone={fleet.enabled ? "success" : "warning"}>
                    {fleet.enabled ? (en ? "Enabled" : "مفعّل") : en ? "Paused" : "متوقف"}
                  </StatusBadge>
                </div>
                <dl className={styles.metricsRow}>
                  <div className={styles.metricItem}>
                    <dt className={styles.metricTerm}>{en ? "Approved" : "معتمد"}</dt>
                    <dd className={styles.metricValue}>{fleet.approved_count}</dd>
                  </div>
                  <div className={styles.metricItem}>
                    <dt className={styles.metricTerm}>{en ? "Eligible" : "مؤهل"}</dt>
                    <dd className={styles.metricValue}>{fleet.eligible_count}</dd>
                  </div>
                  <div className={styles.metricItem}>
                    <dt className={styles.metricTerm}>{en ? "Available" : "متاح"}</dt>
                    <dd className={styles.metricValue}>{fleet.available_count}</dd>
                  </div>
                  <div className={styles.metricItem}>
                    <dt className={styles.metricTerm}>{en ? "Suspended" : "موقوف"}</dt>
                    <dd className={styles.metricValue}>{fleet.suspended_count}</dd>
                  </div>
                </dl>
                <div className={styles.actionButtons}>
                  <Link className={shellStyles.utilityLink} href={buildRosterHref({ view: "fleets", fleet: fleet.key })}>
                    {en ? "Manage fleet" : "إدارة الأسطول"}
                  </Link>
                  {fleet.delivery_console_href && (
                    <a className={shellStyles.utilityLink} href={fleet.delivery_console_href}>
                      {en ? "Delivery zones" : "نطاقات التوصيل"}
                    </a>
                  )}
                </div>
              </article>
            ))}
          </section>

          {fleetsData.fleet && (
            <section className={shellStyles.stack} aria-label={en ? "Selected fleet details" : "تفاصيل الأسطول المحدد"}>
              {selectedFleetSummary ? (
                <DetailGrid
                  title={fleetLabel(selectedFleetSummary, en)}
                  description={
                    selectedFleetSummary.mode === "platform"
                      ? en
                        ? "Manage drivers assigned to the platform fleet."
                        : "إدارة السائقين المعيّنين في أسطول المنصة."
                      : en
                        ? "Manage drivers assigned to this restaurant fleet."
                        : "إدارة السائقين المعيّنين في أسطول هذا المطعم."
                  }
                  items={[
                    { key: "approved", label: en ? "Approved" : "معتمد", value: selectedFleetSummary.approved_count },
                    { key: "available", label: en ? "Available" : "متاح", value: selectedFleetSummary.available_count },
                    { key: "unavailable", label: en ? "Unavailable" : "غير متاح", value: selectedFleetSummary.unavailable_count },
                    { key: "suspended", label: en ? "Suspended" : "موقوف", value: selectedFleetSummary.suspended_count },
                    { key: "eligible", label: en ? "Eligible for dispatch" : "مؤهل للتوزيع", value: selectedFleetSummary.eligible_count },
                    {
                      key: "links",
                      label: en ? "Cross-view" : "روابط",
                      value: (
                        <Link
                          className={shellStyles.utilityLink}
                          href={buildRosterHref({ view: "drivers", fleet: selectedFleetSummary.key })}
                        >
                          {en ? "Open in Drivers view" : "عرض في قائمة السائقين"}
                        </Link>
                      ),
                    },
                  ]}
                />
              ) : (
                <h2 className={styles.sectionHeading}>
                  {en ? "Pending approval drivers" : "سائقون بانتظار الموافقة"}
                </h2>
              )}

              {selectedFleetSummary && (
                <form
                  className={[styles.recordCard, styles.actionForm].join(" ")}
                  onSubmit={event => {
                    event.preventDefault();
                    const picked = assignableCandidates.find(c => String(c.id) === assignDriverId);
                    if (picked) {
                      void submitUpdate(picked, "approve", selectedFleetSummary.key);
                    }
                  }}
                >
                  <div className={styles.inlineField}>
                    <label htmlFor={assignSelectId} className={styles.inlineLabel}>
                      {en ? "Assign driver to this fleet" : "تعيين سائق في هذا الأسطول"}
                    </label>
                    <select
                      id={assignSelectId}
                      className={baseStyles.formControl}
                      value={assignDriverId}
                      disabled={busyDriverId !== null || assignableCandidates.length === 0}
                      onChange={event => setAssignDraft({ queryKey, driverId: event.target.value })}
                    >
                      <option value="">
                        {assignableCandidates.length === 0
                          ? en
                            ? "No other drivers available to assign"
                            : "لا يوجد سائقون آخرون للتعيين"
                          : en
                            ? "Select a driver…"
                            : "اختر سائقًا…"}
                      </option>
                      {assignableCandidates.map(candidate => (
                        <option key={candidate.id} value={String(candidate.id)}>
                          {candidate.email} ({driverLabel(candidate, en)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <Button
                    type="submit"
                    variant="primary"
                    size="md"
                    width="content"
                    disabled={!assignDriverId || busyDriverId !== null}
                    loading={busyDriverId !== null}
                  >
                    {en ? "Assign to fleet" : "تعيين في الأسطول"}
                  </Button>
                </form>
              )}

              {fleetsData.selected_drivers.length === 0 ? (
                <EmptyState
                  title={en ? "No drivers in this fleet" : "لا يوجد سائقون في هذا الأسطول"}
                  description={
                    selectedFleetSummary
                      ? en
                        ? "Assign a pending, suspended, or reassigned driver using the form above."
                        : "عيّن سائقًا معلّقًا أو موقوفًا أو من أسطول آخر عبر النموذج أعلاه."
                      : en
                        ? "No accepted driver invitations are waiting for approval."
                        : "لا توجد دعوات سائقين مقبولة بانتظار الموافقة."
                  }
                />
              ) : (
                <div className={styles.cardList}>
                  {fleetsData.selected_drivers.map(item => (
                    <DriverCard
                      key={item.id}
                      item={item}
                      fleets={fleetsData.fleets}
                      selectedFleet={fleetChoices[item.id] ?? item.fleet_key ?? "platform"}
                      onFleetChange={(id, value) => setFleetChoices(prev => ({ ...prev, [id]: value }))}
                      onApprove={(row, target) => void submitUpdate(row, "approve", target)}
                      onRequestSuspend={setPendingSuspend}
                      busy={busyDriverId !== null}
                      en={en}
                    />
                  ))}
                </div>
              )}
            </section>
          )}
        </>
      )}

      <ConfirmDialog
        open={pendingSuspend !== null}
        role="alertdialog"
        variant="destructive"
        title={en ? "Suspend driver?" : "إيقاف السائق؟"}
        description={
          pendingSuspend
            ? en
              ? `Suspending ${pendingSuspend.email} ends active driver sessions and marks them unavailable.`
              : `إيقاف ${pendingSuspend.email} ينهي جلسات السائق النشطة ويجعله غير متاح.`
            : ""
        }
        confirmLabel={en ? "Confirm suspension" : "تأكيد الإيقاف"}
        cancelLabel={en ? "Cancel" : "إلغاء"}
        closeAriaLabel={en ? "Close dialog" : "إغلاق النافذة"}
        busy={busyDriverId !== null}
        onClose={() => setPendingSuspend(null)}
        onConfirm={() => {
          if (pendingSuspend) {
            void submitUpdate(pendingSuspend, "suspend", pendingSuspend.fleet_key ?? "platform");
          }
        }}
      />
    </div>
  );
}
