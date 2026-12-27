"use client";

import createClient from "openapi-fetch";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { clearDevice, RequestError } from "@/components/identity/api";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { isAbortError } from "@/components/dashboard/api";
import {
  AccessDeniedState,
  ConflictBanner,
  EmptyState,
  ErrorRetryState,
  LoadingState,
  NoticeBanner,
} from "@/components/dashboard/feedback";
import { FilterBar, FilterField } from "@/components/dashboard/filters";
import { LtrValue, StatusBadge } from "@/components/dashboard/detail";
import type { components, paths } from "@/lib/api.generated";
import shellStyles from "@/components/dashboard/shell-views.module.css";
import styles from "./dispatch-console.module.css";

type ZonesPayload = components["schemas"]["StaffDeliveryZonesPayload"];
type ZoneRecord = components["schemas"]["StaffDeliveryZone"];
type ZoneSaveRequest = components["schemas"]["StaffDeliveryZoneSaveRequest"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

type ZoneDraft = {
  name: string;
  priority: string;
  enabled: boolean;
  south: string;
  north: string;
  west: string;
  east: string;
  platformEnabled: boolean;
  platformFee: string;
  platformMin: string;
  platformCurrency: string;
  merchantEnabled: boolean;
  merchantFee: string;
  merchantMin: string;
  merchantCurrency: string;
};

type BannerState =
  | { kind: "success"; en: string; ar: string }
  | { kind: "conflict"; en: string; ar: string }
  | { kind: "uncertain" }
  | { kind: "error"; en: string; ar: string };

function errorCode(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function emptyDraft(currency: string): ZoneDraft {
  return {
    name: "",
    priority: "1",
    enabled: false,
    south: "",
    north: "",
    west: "",
    east: "",
    platformEnabled: false,
    platformFee: "",
    platformMin: "",
    platformCurrency: currency,
    merchantEnabled: false,
    merchantFee: "",
    merchantMin: "",
    merchantCurrency: currency,
  };
}

function draftFromZone(zone: ZoneRecord): ZoneDraft {
  return {
    name: zone.name,
    priority: String(zone.priority),
    enabled: zone.enabled,
    south: zone.south,
    north: zone.north,
    west: zone.west,
    east: zone.east,
    platformEnabled: zone.options.platform.enabled,
    platformFee: zone.options.platform.fee,
    platformMin: zone.options.platform.minimum_subtotal,
    platformCurrency: zone.options.platform.currency,
    merchantEnabled: zone.options.merchant.enabled,
    merchantFee: zone.options.merchant.fee,
    merchantMin: zone.options.merchant.minimum_subtotal,
    merchantCurrency: zone.options.merchant.currency,
  };
}

function buildZonesHref(restaurantId: string, q: string): string {
  const sp = new URLSearchParams({ tab: "zones" });
  if (restaurantId) sp.set("restaurant_id", restaurantId);
  if (q) sp.set("q", q);
  return `/admin/delivery?${sp.toString()}`;
}

function ZoneFormCard({
  zone,
  currencies,
  en,
  busy,
  onSave,
}: {
  zone: ZoneRecord | null;
  currencies: readonly string[];
  en: boolean;
  busy: boolean;
  onSave: (draft: ZoneDraft, zone: ZoneRecord | null) => Promise<void>;
}) {
  const defaultCurrency = currencies[0] ?? "ILS";
  const [draft, setDraft] = useState<ZoneDraft>(() =>
    zone ? draftFromZone(zone) : emptyDraft(defaultCurrency),
  );

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void onSave(draft, zone);
  }

  return (
    <form className={styles.tripCard} onSubmit={handleSubmit}>
      <div className={styles.tripRow}>
        <h3 className={styles.heading}>
          {zone ? zone.name : en ? "Add a zone" : "إضافة منطقة"}
        </h3>
        {zone && (
          <div className={styles.metaCluster}>
            <StatusBadge tone={zone.enabled ? "success" : "neutral"}>
              {zone.enabled ? (en ? "Enabled" : "مفعّلة") : en ? "Disabled" : "معطّلة"}
            </StatusBadge>
            <StatusBadge tone="info">
              {en ? `Rev ${zone.revision}` : `مراجعة ${zone.revision}`}
            </StatusBadge>
          </div>
        )}
      </div>

      <div className={styles.formGrid}>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{en ? "Name" : "الاسم"}</span>
          <input
            className={styles.input}
            required
            maxLength={100}
            value={draft.name}
            onChange={e => setDraft(prev => ({ ...prev, name: e.target.value }))}
          />
        </label>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{en ? "Priority" : "الأولوية"}</span>
          <input
            className={styles.input}
            type="number"
            min={0}
            required
            value={draft.priority}
            onChange={e => setDraft(prev => ({ ...prev, priority: e.target.value }))}
          />
        </label>
        <label className={styles.checkboxLabel}>
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={e => setDraft(prev => ({ ...prev, enabled: e.target.checked }))}
          />
          {en ? "Enable zone" : "تفعيل المنطقة"}
        </label>
      </div>

      <div className={styles.formGrid}>
        {(
          [
            ["south", "South latitude", "خط العرض الجنوبي"],
            ["north", "North latitude", "خط العرض الشمالي"],
            ["west", "West longitude", "خط الطول الغربي"],
            ["east", "East longitude", "خط الطول الشرقي"],
          ] as const
        ).map(([key, labelEn, labelAr]) => (
          <label key={key} className={styles.field}>
            <span className={styles.fieldLabel}>{en ? labelEn : labelAr}</span>
            <input
              className={styles.input}
              dir="ltr"
              required
              value={draft[key]}
              onChange={e => setDraft(prev => ({ ...prev, [key]: e.target.value }))}
            />
          </label>
        ))}
      </div>

      {(["platform", "merchant"] as const).map(mode => {
        const enabledKey = mode === "platform" ? "platformEnabled" : "merchantEnabled";
        const feeKey = mode === "platform" ? "platformFee" : "merchantFee";
        const minKey = mode === "platform" ? "platformMin" : "merchantMin";
        const curKey = mode === "platform" ? "platformCurrency" : "merchantCurrency";
        return (
          <div key={mode} className={styles.optionGroup}>
            <label className={styles.checkboxLabel}>
              <input
                type="checkbox"
                checked={draft[enabledKey]}
                onChange={e => setDraft(prev => ({ ...prev, [enabledKey]: e.target.checked }))}
              />
              {mode === "platform"
                ? en
                  ? "Allow platform delivery"
                  : "السماح بالتوصيل عبر المنصة"
                : en
                  ? "Allow merchant delivery"
                  : "السماح بالتوصيل عبر المطعم"}
            </label>
            <div className={styles.formGrid}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{en ? "Delivery fee" : "رسوم التوصيل"}</span>
                <input
                  className={styles.input}
                  dir="ltr"
                  value={draft[feeKey]}
                  onChange={e => setDraft(prev => ({ ...prev, [feeKey]: e.target.value }))}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>
                  {en ? "Minimum subtotal" : "الحد الأدنى للطلب"}
                </span>
                <input
                  className={styles.input}
                  dir="ltr"
                  value={draft[minKey]}
                  onChange={e => setDraft(prev => ({ ...prev, [minKey]: e.target.value }))}
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>{en ? "Currency" : "العملة"}</span>
                <input
                  className={styles.input}
                  dir="ltr"
                  maxLength={3}
                  value={draft[curKey]}
                  onChange={e => setDraft(prev => ({ ...prev, [curKey]: e.target.value }))}
                />
              </label>
            </div>
          </div>
        );
      })}

      <div className={shellStyles.compactActions}>
        <Button type="submit" width="content" size="md" loading={busy}>
          {en ? "Save zone" : "حفظ المنطقة"}
        </Button>
      </div>
    </form>
  );
}

export function DeliveryZonesPanel({
  restaurantId,
  query,
}: {
  restaurantId: string;
  query: string;
}) {
  const router = useRouter();
  const searchFieldId = useId();
  const restaurantFieldId = useId();
  const { session, activeGrant, en } = useAdminShell();
  const [phase, setPhase] = useState<"loading" | "ready" | "denied" | "error">("loading");
  const [payload, setPayload] = useState<ZonesPayload | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | undefined>(undefined);
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [searchDraft, setSearchDraft] = useState(query);
  const [syncedQuery, setSyncedQuery] = useState(query);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [reloadCount, setReloadCount] = useState(0);

  if (syncedQuery !== query) {
    setSyncedQuery(query);
    setSearchDraft(query);
  }

  useEffect(() => {
    const controller = new AbortController();
    const requestQuery: { restaurant_id?: string; q?: string } = {};
    if (restaurantId) requestQuery.restaurant_id = restaurantId;
    if (query) requestQuery.q = query;

    void (async () => {
      try {
        const { data, error, response } = await client.GET("/staff/delivery-zones", {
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
            `/sign-in?returnTo=${encodeURIComponent(buildZonesHref(restaurantId, query))}`,
          );
          return;
        }
        if (response.status === 403) {
          setErrorMsg(errorCode(error));
          setPhase("denied");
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
  }, [restaurantId, query, session.id, reloadCount]);

  function refresh() {
    setPhase("loading");
    setBanner(null);
    setReloadCount(c => c + 1);
  }

  async function saveZone(draft: ZoneDraft, zone: ZoneRecord | null) {
    if (!payload?.restaurant) return;
    const priority = Number.parseInt(draft.priority, 10);
    if (!Number.isInteger(priority) || priority < 0) {
      setBanner({
        kind: "error",
        en: "Enter a valid non-negative integer priority.",
        ar: "أدخل أولوية صحيحة غير سالبة.",
      });
      return;
    }
    const key = zone ? `zone-${zone.id}` : "new";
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
      const body: ZoneSaveRequest = {
        grant_id: activeGrant.id,
        restaurant_id: payload.restaurant.id,
        name: draft.name,
        priority,
        enabled: draft.enabled,
        south: draft.south,
        north: draft.north,
        west: draft.west,
        east: draft.east,
        options: {
          platform: {
            enabled: draft.platformEnabled,
            fee: draft.platformFee,
            minimum_subtotal: draft.platformMin,
            currency: draft.platformCurrency,
          },
          merchant: {
            enabled: draft.merchantEnabled,
            fee: draft.merchantFee,
            minimum_subtotal: draft.merchantMin,
            currency: draft.merchantCurrency,
          },
        },
      };
      if (zone) {
        body.zone_id = zone.id;
        body.revision = zone.revision;
      }
      const { data, error, response } = await client.POST("/staff/delivery-zones", {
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
          `/sign-in?returnTo=${encodeURIComponent(buildZonesHref(restaurantId, query))}`,
        );
        return;
      }
      if (response.status === 409) {
        const code = errorCode(error);
        setBanner({
          kind: "conflict",
          en:
            code === "duplicate_priority"
              ? "Choose a different priority for each zone."
              : "This zone changed in another session. Refresh before retrying.",
          ar:
            code === "duplicate_priority"
              ? "اختر أولوية مختلفة لكل منطقة."
              : "تغيّرت هذه المنطقة في جلسة أخرى. حدّث الصفحة قبل إعادة المحاولة.",
        });
        return;
      }
      if (!response.ok || !data) {
        if (response.status >= 500) {
          setBanner({ kind: "uncertain" });
        } else {
          setBanner({
            kind: "error",
            en: "Check the zone coordinates and complete the terms for each enabled mode.",
            ar: "تحقق من إحداثيات المنطقة وأكمل الشروط لكل طريقة مفعّلة.",
          });
        }
        return;
      }
      setPayload(data);
      setBanner({ kind: "success", en: "Zone saved.", ar: "حُفظت المنطقة." });
    } catch {
      setBanner({ kind: "uncertain" });
    } finally {
      setBusyKey(null);
    }
  }

  if (phase === "loading") {
    return <LoadingState label={en ? "Loading delivery zones…" : "جارٍ تحميل مناطق التوصيل…"} />;
  }
  if (phase === "denied") {
    return (
      <AccessDeniedState
        title={en ? "Delivery zones access denied" : "تم رفض الوصول لمناطق التوصيل"}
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
        title={en ? "Could not load delivery zones" : "تعذر تحميل مناطق التوصيل"}
        errorCode={errorMsg}
        retryLabel={en ? "Retry" : "إعادة المحاولة"}
        onRetry={refresh}
      />
    );
  }

  return (
    <div className={shellStyles.stack}>
      <FilterBar
        ariaLabel={en ? "Filter restaurants" : "تصفية المطاعم"}
        applyLabel={en ? "Filter" : "تصفية"}
        summary={
          <Button type="button" variant="secondary" width="content" size="md" onClick={refresh}>
            {en ? "Refresh" : "تحديث"}
          </Button>
        }
        onSubmit={() => {
          router.push(buildZonesHref(restaurantId, searchDraft.trim()));
        }}
      >
        <FilterField id={searchFieldId} label={en ? "Search restaurants" : "البحث عن مطعم"}>
          <input
            id={searchFieldId}
            className={styles.input}
            maxLength={80}
            value={searchDraft}
            onChange={e => setSearchDraft(e.target.value)}
            placeholder={en ? "Slug or name" : "المعرّف أو الاسم"}
          />
        </FilterField>
        <FilterField id={restaurantFieldId} label={en ? "Restaurant" : "المطعم"}>
          <select
            id={restaurantFieldId}
            className={styles.select}
            value={restaurantId}
            onChange={e => router.push(buildZonesHref(e.target.value, searchDraft.trim()))}
          >
            <option value="">{en ? "Select a restaurant…" : "اختر مطعمًا…"}</option>
            {payload.restaurants.map(item => (
              <option key={item.id} value={item.id}>
                {(en ? item.name_en : item.name_ar) || item.slug} ({item.slug})
              </option>
            ))}
          </select>
        </FilterField>
      </FilterBar>

      {banner?.kind === "success" && (
        <NoticeBanner tone="success">{en ? banner.en : banner.ar}</NoticeBanner>
      )}
      {banner?.kind === "conflict" && (
        <ConflictBanner
          title={en ? "Zone update conflicted" : "تعارض في تحديث المنطقة"}
          description={en ? banner.en : banner.ar}
          actionLabel={en ? "Refresh zones" : "تحديث المناطق"}
          onAction={refresh}
        />
      )}
      {banner?.kind === "uncertain" && (
        <ConflictBanner
          title={en ? "Write status uncertain" : "حالة الحفظ غير مؤكدة"}
          description={
            en
              ? "Refresh to check the saved zones before trying again."
              : "حدّث الصفحة للتحقق من المناطق المحفوظة قبل إعادة المحاولة."
          }
          actionLabel={en ? "Refresh zones" : "تحديث المناطق"}
          onAction={refresh}
        />
      )}
      {banner?.kind === "error" && (
        <NoticeBanner tone="error">{en ? banner.en : banner.ar}</NoticeBanner>
      )}

      {!payload.restaurant ? (
        <EmptyState
          title={en ? "Select a restaurant" : "اختر مطعمًا"}
          description={
            en
              ? "Choose a restaurant above to review and configure its delivery zones and fees."
              : "اختر مطعمًا أعلاه لمراجعة مناطق التوصيل والرسوم وإعدادها."
          }
        />
      ) : (
        <div className={styles.tripList}>
          <div className={styles.tripRow}>
            <div className={styles.metaCluster}>
              <h2 className={styles.heading}>
                {(en ? payload.restaurant.name_en : payload.restaurant.name_ar) ||
                  payload.restaurant.slug}
              </h2>
              <LtrValue mono>{payload.restaurant.slug}</LtrValue>
            </div>
            {payload.links.legacy_delivery_href && (
              <a className={shellStyles.utilityLink} href={payload.links.legacy_delivery_href + "&legacy=1"}>
                {en ? "Open legacy zones console" : "فتح واجهة المناطق السابقة"}
              </a>
            )}
          </div>
          <p className={styles.muted}>
            {en
              ? "Zone edges are included. Higher priorities win where zones overlap. Owners and managers select a mode for each enabled zone."
              : "تُحتسب حدود المنطقة ضمنها. تُطبق الأولوية الأعلى عند التداخل. يختار المالك أو المدير طريقة التوصيل لكل منطقة مفعّلة."}
          </p>

          {payload.zones.map(zone => (
            <ZoneFormCard
              key={`${zone.id}-${zone.revision}`}
              zone={zone}
              currencies={payload.currencies}
              en={en}
              busy={busyKey === `zone-${zone.id}`}
              onSave={saveZone}
            />
          ))}
          <ZoneFormCard
            key={`new-${payload.restaurant.id}-${payload.zones.length}`}
            zone={null}
            currencies={payload.currencies}
            en={en}
            busy={busyKey === "new"}
            onSave={saveZone}
          />
        </div>
      )}
    </div>
  );
}
