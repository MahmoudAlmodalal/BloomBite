"use client";

import createClient from "openapi-fetch";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { clearDevice, RequestError } from "@/components/identity/api";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { isAbortError } from "@/components/dashboard/api";
import { LtrValue, StatusBadge, type StatusTone } from "@/components/dashboard/detail";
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
import { DeliveryZonesPanel } from "./delivery-zones-panel";
import styles from "./dispatch-console.module.css";

type DispatchQueue = components["schemas"]["StaffDispatchQueue"];
type DispatchTrip = components["schemas"]["StaffDispatchTrip"];
type DispatchActionRequest = components["schemas"]["StaffDispatchActionRequest"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const STATUS_OPTIONS = [
  { value: "", en: "All pre-pickup", ar: "كل الرحلات قبل الاستلام" },
  { value: "unassigned", en: "Unassigned", ar: "غير معيّنة" },
  { value: "offered", en: "Offered", ar: "معروضة" },
  { value: "assigned", en: "Assigned", ar: "معيّنة" },
  { value: "ready", en: "Ready for pickup", ar: "جاهزة للاستلام" },
] as const;

type BannerState =
  | { kind: "success"; en: string; ar: string }
  | { kind: "conflict" }
  | { kind: "uncertain" }
  | { kind: "error"; en: string; ar: string };

function errorCode(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function buildDispatchHref(status: string, q: string): string {
  const sp = new URLSearchParams();
  if (status) sp.set("status", status);
  if (q) sp.set("q", q);
  const qs = sp.toString();
  return qs ? `/admin/delivery?${qs}` : "/admin/delivery";
}

function orderStatusLabel(status: string, en: boolean): { text: string; tone: StatusTone } {
  if (status === "ready") return { text: en ? "Ready for pickup" : "جاهز للاستلام", tone: "success" };
  if (status === "preparing") return { text: en ? "Preparing" : "قيد التحضير", tone: "info" };
  if (status === "out_for_delivery") {
    return { text: en ? "Out for delivery" : "في طريق التوصيل", tone: "info" };
  }
  if (status === "delivery_review") {
    return { text: en ? "Delivery review" : "مراجعة التوصيل", tone: "warning" };
  }
  return { text: en ? "Accepted" : "مقبول", tone: "neutral" };
}

function localizedRestaurant(
  name: { en?: string; ar?: string },
  slug: string,
  en: boolean,
): string {
  return (en ? name.en : name.ar) || slug;
}

function DispatchQueuePanel({ statusFilter, query }: { statusFilter: string; query: string }) {
  const router = useRouter();
  const statusFieldId = useId();
  const searchFieldId = useId();
  const { session, activeGrant, en } = useAdminShell();
  const [phase, setPhase] = useState<"loading" | "ready" | "denied" | "disabled" | "error">(
    "loading",
  );
  const [payload, setPayload] = useState<DispatchQueue | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | undefined>(undefined);
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [searchDraft, setSearchDraft] = useState(query);
  const [syncedQuery, setSyncedQuery] = useState(query);
  const [selectedDrivers, setSelectedDrivers] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

  if (syncedQuery !== query) {
    setSyncedQuery(query);
    setSearchDraft(query);
  }

  useEffect(() => {
    const controller = new AbortController();
    const requestQuery: { status?: "" | "unassigned" | "offered" | "assigned" | "ready"; q?: string } =
      {};
    if (statusFilter) {
      requestQuery.status = statusFilter as "" | "unassigned" | "offered" | "assigned" | "ready";
    }
    if (query) requestQuery.q = query;

    void (async () => {
      try {
        const { data, error, response } = await client.GET("/staff/dispatch", {
          params: {
            query: requestQuery,
            header: { "X-Identity-ID": session.id },
          },
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          clearDevice();
          window.location.replace(
            `/sign-in?returnTo=${encodeURIComponent(buildDispatchHref(statusFilter, query))}`,
          );
          return;
        }
        if (response.status === 403) {
          const code = errorCode(error);
          setErrorMsg(code);
          setPhase(code === "dispatch_disabled" ? "disabled" : "denied");
          return;
        }
        if (!response.ok || !data) {
          setErrorMsg(errorCode(error));
          setPhase("error");
          return;
        }
        setPayload(data);
        setPhase("ready");
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted) return;
        setErrorMsg(err instanceof RequestError ? err.message : "unavailable");
        setPhase("error");
      }
    })();

    return () => controller.abort();
  }, [statusFilter, query, session.id, reloadCount]);

  function refresh() {
    setPhase("loading");
    setBanner(null);
    setReloadCount(c => c + 1);
  }

  async function runAction(
    trip: DispatchTrip,
    action: DispatchActionRequest["action"],
    options: { offerId?: string; driverId?: number } = {},
  ) {
    const key = `${trip.id}:${action}:${options.offerId ?? ""}`;
    setBusyKey(key);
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
      const body: DispatchActionRequest = {
        grant_id: activeGrant.id,
        trip_id: trip.id,
        action,
      };
      if (options.offerId) body.offer_id = options.offerId;
      if (options.driverId !== undefined) body.driver_id = options.driverId;

      const { data, error, response } = await client.POST("/staff/dispatch", {
        params: {
          header: {
            "X-Identity-ID": session.id,
            "X-CSRFToken": csrfData.csrfToken,
          },
        },
        body,
      });
      if (response.status === 401) {
        clearDevice();
        window.location.replace(
          `/sign-in?returnTo=${encodeURIComponent(buildDispatchHref(statusFilter, query))}`,
        );
        return;
      }
      if (response.status === 409) {
        setBanner({ kind: "conflict" });
        return;
      }
      if (response.status === 403) {
        const code = errorCode(error);
        setErrorMsg(code);
        setPhase(code === "dispatch_disabled" ? "disabled" : "denied");
        return;
      }
      if (!response.ok || !data) {
        if (response.status >= 500) {
          setBanner({ kind: "uncertain" });
        } else {
          setBanner({
            kind: "error",
            en: "Could not update dispatch. Check the driver and trip and try again.",
            ar: "تعذر تحديث التوصيل. تحقق من السائق والرحلة وحاول مجددًا.",
          });
        }
        return;
      }
      setPayload({
        current_grant_id: data.current_grant_id,
        platform_enabled: data.platform_enabled,
        status: data.status,
        q: data.q,
        trips: data.trips,
        in_progress: data.in_progress,
        drivers: data.drivers,
        links: data.links,
      });
      setSelectedDrivers(prev => {
        const next = { ...prev };
        delete next[trip.id];
        return next;
      });
      setBanner({
        kind: "success",
        en: "Dispatch updated from authoritative order and delivery state.",
        ar: "تم تحديث التوصيل وفق الحالة المعتمدة للطلب والرحلة.",
      });
    } catch {
      setBanner({ kind: "uncertain" });
    } finally {
      setBusyKey(null);
    }
  }

  if (phase === "loading") {
    return <LoadingState label={en ? "Loading dispatch queue…" : "جارٍ تحميل قائمة التوصيل…"} />;
  }
  if (phase === "disabled") {
    return (
      <NoticeBanner
        tone="warning"
        title={en ? "Platform dispatch is paused" : "إدارة توصيل المنصة متوقفة مؤقتًا"}
        action={
          <Link className={shellStyles.utilityLink} href="/admin/delivery?tab=zones">
            {en ? "Configure delivery zones" : "إعداد مناطق التوصيل"}
          </Link>
        }
      >
        {en
          ? "Platform driver offers are disabled by runtime configuration. Delivery zones remain editable."
          : "عروض سائقي المنصة معطّلة حاليًا. يمكنك متابعة تعديل مناطق التوصيل."}
      </NoticeBanner>
    );
  }
  if (phase === "denied") {
    return (
      <AccessDeniedState
        title={en ? "Dispatch access denied" : "تم رفض الوصول لإدارة التوصيل"}
        code={errorMsg}
        description={
          en
            ? "An operations staff session with verified MFA is required."
            : "يتطلب هذا القسم صلاحية عمليات مع مصادقة ثنائية."
        }
      />
    );
  }
  if (phase === "error" || !payload) {
    return (
      <ErrorRetryState
        title={en ? "Could not load dispatch queue" : "تعذر تحميل قائمة التوصيل"}
        errorCode={errorMsg}
        retryLabel={en ? "Retry" : "إعادة المحاولة"}
        onRetry={refresh}
      />
    );
  }

  return (
    <div className={shellStyles.stack}>
      <div className={shellStyles.metaRow}>
        <p className={styles.muted}>
          {en
            ? `${payload.drivers.length} available platform drivers`
            : `${payload.drivers.length} سائق متاح على المنصة`}
        </p>
        <div className={shellStyles.compactActions}>
          <a className={shellStyles.utilityLink} href={payload.links.drivers_href}>
            {en ? "Drivers roster" : "قائمة السائقين"}
          </a>
          <a className={shellStyles.utilityLink} href={payload.links.legacy_dispatch_href + "?legacy=1"}>
            {en ? "Legacy dispatch" : "الواجهة السابقة"}
          </a>
        </div>
      </div>

      <FilterBar
        ariaLabel={en ? "Filter dispatch queue" : "تصفية قائمة التوصيل"}
        applyLabel={en ? "Apply" : "تطبيق"}
        summary={
          <Button type="button" variant="secondary" width="content" size="md" onClick={refresh}>
            {en ? "Refresh" : "تحديث"}
          </Button>
        }
        onSubmit={() => {
          router.push(buildDispatchHref(statusFilter, searchDraft.trim()));
        }}
      >
        <FilterField id={statusFieldId} label={en ? "Queue status" : "حالة القائمة"}>
          <select
            id={statusFieldId}
            className={styles.select}
            value={statusFilter}
            onChange={e => router.push(buildDispatchHref(e.target.value, searchDraft.trim()))}
          >
            {STATUS_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>
                {en ? option.en : option.ar}
              </option>
            ))}
          </select>
        </FilterField>
        <FilterField
          id={searchFieldId}
          label={en ? "Search order or restaurant" : "بحث عن طلب أو مطعم"}
        >
          <input
            id={searchFieldId}
            className={styles.input}
            maxLength={80}
            value={searchDraft}
            onChange={e => setSearchDraft(e.target.value)}
            placeholder={en ? "Reference or restaurant" : "المرجع أو المطعم"}
          />
        </FilterField>
      </FilterBar>

      {banner?.kind === "success" && (
        <NoticeBanner tone="success">{en ? banner.en : banner.ar}</NoticeBanner>
      )}
      {banner?.kind === "conflict" && (
        <ConflictBanner
          title={en ? "Assignment unavailable or changed" : "التعيين غير متاح أو تغيّر"}
          description={
            en
              ? "Another operator or driver changed this trip or driver availability. Refresh before retrying."
              : "قام مشغّل أو سائق آخر بتغيير هذه الرحلة أو توافر السائق. حدّث القائمة قبل إعادة المحاولة."
          }
          actionLabel={en ? "Refresh queue" : "تحديث القائمة"}
          onAction={refresh}
        />
      )}
      {banner?.kind === "uncertain" && (
        <ConflictBanner
          title={en ? "Write status uncertain" : "حالة الإجراء غير مؤكدة"}
          description={
            en
              ? "Refresh the queue to verify the authoritative assignment before retrying."
              : "حدّث القائمة للتحقق من التعيين المعتمد قبل إعادة المحاولة."
          }
          actionLabel={en ? "Refresh queue" : "تحديث القائمة"}
          onAction={refresh}
        />
      )}
      {banner?.kind === "error" && (
        <NoticeBanner tone="error">{en ? banner.en : banner.ar}</NoticeBanner>
      )}

      <section className={styles.tripList} aria-labelledby="dispatch-prepickup-heading">
        <h2 id="dispatch-prepickup-heading" className={styles.heading}>
          {en
            ? `Trips before pickup (${payload.trips.length})`
            : `الرحلات قبل الاستلام (${payload.trips.length})`}
        </h2>
        {payload.trips.length === 0 ? (
          <EmptyState
            title={en ? "No trips waiting for a driver" : "لا توجد رحلات بانتظار سائق"}
            description={
              en
                ? "Eligible pre-pickup platform orders appear here once accepted by the restaurant."
                : "تظهر طلبات المنصة المؤهلة قبل الاستلام هنا بمجرد قبول المطعم لها."
            }
          />
        ) : (
          payload.trips.map(trip => {
            const stage = orderStatusLabel(trip.order_status, en);
            const offeredIds = new Set(trip.offers.map(o => o.driver_id));
            const chosen = selectedDrivers[trip.id] ?? "";
            const hasAssignment = Boolean(trip.assignment);
            return (
              <article key={trip.id} className={styles.tripCard}>
                <div className={styles.tripRow}>
                  <div className={styles.metaCluster}>
                    <Link
                      className={shellStyles.tableLink}
                      href={`${payload.links.orders_href}?order_id=${encodeURIComponent(trip.order_id)}`}
                    >
                      <LtrValue mono>{trip.reference}</LtrValue>
                    </Link>
                    <span>
                      {localizedRestaurant(trip.restaurant_name, trip.restaurant_slug, en)}
                    </span>
                  </div>
                  <div className={styles.metaCluster}>
                    {trip.prep_time_minutes !== null && trip.order_status !== "ready" && (
                      <span className={styles.muted}>
                        {en
                          ? `Prep ${trip.prep_time_minutes} min`
                          : `تحضير ${trip.prep_time_minutes} د`}
                      </span>
                    )}
                    <StatusBadge tone={stage.tone}>{stage.text}</StatusBadge>
                    <StatusBadge tone={hasAssignment ? "success" : "neutral"}>
                      {hasAssignment
                        ? en
                          ? "Assigned"
                          : "تم التعيين"
                        : trip.offers.length > 0
                          ? en
                            ? "Offered"
                            : "معروض"
                          : en
                            ? "Unassigned"
                            : "غير معيّن"}
                    </StatusBadge>
                  </div>
                </div>

                {trip.offers.map(offer => (
                  <div key={offer.id} className={styles.offerRow}>
                    <div className={styles.metaCluster}>
                      <strong>{offer.label}</strong>
                      <span className={styles.muted}>
                        {offer.status === "assigned"
                          ? en
                            ? "Assigned"
                            : "تم التعيين"
                          : en
                            ? `Offered until ${offer.expires_at.slice(11, 19)} UTC`
                            : `العرض حتى ${offer.expires_at.slice(11, 19)} UTC`}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="secondary"
                      width="content"
                      size="sm"
                      loading={
                        busyKey ===
                        `${trip.id}:${hasAssignment ? "release" : "withdraw"}:${offer.id}`
                      }
                      onClick={() =>
                        void runAction(trip, hasAssignment ? "release" : "withdraw", {
                          offerId: offer.id,
                        })
                      }
                    >
                      {hasAssignment
                        ? en
                          ? "Release"
                          : "إلغاء التعيين"
                        : en
                          ? "Withdraw"
                          : "سحب العرض"}
                    </Button>
                  </div>
                ))}

                {payload.drivers.length > 0 ? (
                  <form
                    className={styles.actionRow}
                    onSubmit={e => {
                      e.preventDefault();
                      const driverId = Number.parseInt(chosen, 10);
                      if (!Number.isInteger(driverId) || driverId <= 0) return;
                      void runAction(trip, hasAssignment ? "reassign" : "offer", {
                        driverId,
                        offerId: trip.assignment ?? undefined,
                      });
                    }}
                  >
                    <label className={styles.field}>
                      <span className={styles.fieldLabel}>{en ? "Driver" : "السائق"}</span>
                      <select
                        className={styles.select}
                        required
                        value={chosen}
                        onChange={e =>
                          setSelectedDrivers(prev => ({ ...prev, [trip.id]: e.target.value }))
                        }
                      >
                        <option value="">—</option>
                        {payload.drivers.map(driver => (
                          <option
                            key={driver.id}
                            value={String(driver.id)}
                            disabled={offeredIds.has(driver.id)}
                          >
                            {driver.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button
                      type="submit"
                      width="content"
                      size="md"
                      disabled={!chosen}
                      loading={
                        busyKey ===
                        `${trip.id}:${hasAssignment ? "reassign" : "offer"}:${trip.assignment ?? ""}`
                      }
                    >
                      {hasAssignment
                        ? en
                          ? "Release and offer"
                          : "إلغاء التعيين وإرسال عرض"
                        : en
                          ? "Offer trip"
                          : "عرض الرحلة"}
                    </Button>
                  </form>
                ) : (
                  <p className={styles.muted}>
                    {en ? "No available drivers" : "لا يوجد سائقون متاحون"}
                  </p>
                )}
              </article>
            );
          })
        )}
      </section>

      <section className={styles.tripList} aria-labelledby="dispatch-active-heading">
        <h2 id="dispatch-active-heading" className={styles.heading}>
          {en
            ? `In-progress deliveries (${payload.in_progress.length})`
            : `التوصيلات الجارية (${payload.in_progress.length})`}
        </h2>
        {payload.in_progress.length === 0 ? (
          <p className={styles.muted}>
            {en ? "No picked-up deliveries in progress." : "لا توجد توصيلات مستلمة قيد التنفيذ."}
          </p>
        ) : (
          payload.in_progress.map(item => {
            const stage = orderStatusLabel(item.order_status, en);
            return (
              <article key={item.id} className={styles.offerRow}>
                <div className={styles.metaCluster}>
                  <Link
                    className={shellStyles.tableLink}
                    href={`${payload.links.orders_href}?order_id=${encodeURIComponent(item.order_id)}`}
                  >
                    <LtrValue mono>{item.reference}</LtrValue>
                  </Link>
                  <span>{localizedRestaurant(item.restaurant_name, item.restaurant_slug, en)}</span>
                  {item.driver_label && <strong>{item.driver_label}</strong>}
                </div>
                <div className={styles.metaCluster}>
                  {item.delivery_attempt !== null && (
                    <span className={styles.muted}>
                      {en ? `Attempt ${item.delivery_attempt}` : `محاولة ${item.delivery_attempt}`}
                    </span>
                  )}
                  <StatusBadge tone={stage.tone}>{stage.text}</StatusBadge>
                </div>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}

export function DispatchConsole() {
  const searchParams = useSearchParams();
  const { en } = useAdminShell();
  const restaurantId = searchParams.get("restaurant_id") ?? "";
  const tabParam = searchParams.get("tab");
  const activeTab = tabParam === "zones" || (!tabParam && restaurantId) ? "zones" : "dispatch";
  const statusFilter = searchParams.get("status") ?? "";
  const query = searchParams.get("q") ?? "";

  return (
    <div className={shellStyles.stack}>
      <nav className={styles.tabRow} aria-label={en ? "Delivery sections" : "أقسام التوصيل"}>
        <Link
          className={styles.tabLink}
          href="/admin/delivery"
          aria-current={activeTab === "dispatch" ? "page" : undefined}
        >
          {en ? "Dispatch & progress" : "إدارة التوصيل والمتابعة"}
        </Link>
        <Link
          className={styles.tabLink}
          href={
            restaurantId
              ? `/admin/delivery?tab=zones&restaurant_id=${encodeURIComponent(restaurantId)}`
              : "/admin/delivery?tab=zones"
          }
          aria-current={activeTab === "zones" ? "page" : undefined}
        >
          {en ? "Delivery zones & fees" : "مناطق التوصيل والرسوم"}
        </Link>
      </nav>

      {activeTab === "zones" ? (
        <DeliveryZonesPanel restaurantId={restaurantId} query={query} />
      ) : (
        <DispatchQueuePanel statusFilter={statusFilter} query={query} />
      )}
    </div>
  );
}
