"use client";

import createClient from "openapi-fetch";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { components, paths } from "@/lib/api.generated";
import {
  AccessDeniedState,
  ConflictBanner,
  DetailGrid,
  EmptyState,
  ErrorRetryState,
  FormCard,
  FormField,
  LoadingState,
  LtrValue,
  Money,
  NoticeBanner,
  StatusBadge,
} from "@/components/dashboard";
import shellStyles from "@/components/dashboard/shell-views.module.css";
import { Button } from "@/components/ui/button";
import { replaceSession, RequestError, type Grant, type Session } from "./api";

export type DeliveryZoneOption = components["schemas"]["WorkspaceDeliveryOption"];
export type DeliveryZone = components["schemas"]["WorkspaceDeliveryZone"];
type DeliveryZoneMode = DeliveryZone["selected_mode"];
type ZonesResponse = components["schemas"]["WorkspaceDeliveryResponse"];
type DeliveryZoneSelectRequest = components["schemas"]["WorkspaceDeliverySelectRequest"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

function toRequestError(status: number, body: unknown): RequestError {
  const details = body && typeof body === "object" ? (body as Record<string, unknown>) : undefined;
  const code = details && typeof details.error === "string" ? details.error : "failed";
  return new RequestError(status, code, details);
}

async function fetchCsrfToken(): Promise<string> {
  const response = await fetch("/api/v1/auth/csrf", {
    method: "GET",
    cache: "no-store",
    credentials: "same-origin",
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw toRequestError(response.status, payload);
  }
  if (
    !payload ||
    typeof payload !== "object" ||
    !("csrfToken" in payload) ||
    typeof payload.csrfToken !== "string" ||
    !payload.csrfToken
  ) {
    throw new Error("Unexpected response");
  }
  return payload.csrfToken;
}

async function readZones(grantId: number, userId: number): Promise<ZonesResponse> {
  const { data, error, response } = await client.GET("/workspace/delivery", {
    params: {
      query: { grant_id: grantId },
      header: { "X-Identity-ID": userId },
    },
  });
  if (!response.ok) {
    throw toRequestError(response.status, error);
  }
  if (!data || !Array.isArray(data.zones)) {
    throw new RequestError(502, "invalid_response");
  }
  return data;
}

async function saveZoneSelection(
  body: DeliveryZoneSelectRequest,
  userId: number,
): Promise<ZonesResponse> {
  const csrfToken = await fetchCsrfToken();
  const { data, error, response } = await client.POST("/workspace/delivery", {
    params: {
      header: {
        "X-Identity-ID": userId,
        "X-CSRFToken": csrfToken,
      },
    },
    body,
  });
  if (!response.ok) {
    throw toRequestError(response.status, error);
  }
  if (!data || !Array.isArray(data.zones)) {
    throw new RequestError(502, "invalid_response");
  }
  return data;
}

type LoadPhase = "loading" | "ready" | "denied" | "error";

const SIGN_IN_RETURN = "/sign-in?returnTo=%2Fworkspace%2Fzones";

function modeLabel(mode: string, en: boolean): string {
  if (mode === "merchant") return en ? "Restaurant delivery" : "توصيل المطعم";
  if (mode === "platform") return en ? "Platform delivery" : "توصيل المنصة";
  return en ? "No delivery" : "بدون توصيل";
}

function ZoneSelectionCard({
  zone,
  en,
  busy,
  onSave,
  onEdit,
}: {
  zone: DeliveryZone;
  en: boolean;
  busy: boolean;
  onSave: (zone: DeliveryZone, mode: DeliveryZoneMode) => void;
  onEdit: () => void;
}) {
  const selectId = useId();
  const [mode, setMode] = useState<DeliveryZoneMode>(zone.selected_mode);
  const terms = zone.options.find(option => option.mode === mode);
  const savedTone = zone.selected_mode ? "success" : "neutral";

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSave(zone, mode);
  }

  return (
    <FormCard
      title={zone.name}
      description={
        en
          ? "Changes apply immediately to new checkout coverage checks."
          : "تُطبّق التغييرات فورًا على فحوصات تغطية الدفع الجديدة."
      }
      busy={busy}
      noValidate
      onSubmit={handleSubmit}
      actions={
        <Button type="submit" variant="primary" size="md" loading={busy} disabled={busy}>
          {en ? "Save delivery" : "حفظ التوصيل"}
        </Button>
      }
    >
      <div className={shellStyles.badgeRow}>
        <StatusBadge tone={savedTone}>{modeLabel(zone.selected_mode, en)}</StatusBadge>
        <StatusBadge tone="neutral">
          <LtrValue mono>{`r${zone.revision}`}</LtrValue>
        </StatusBadge>
      </div>

      <FormField id={selectId} label={zone.name}>
        {controlProps => (
          <select
            {...controlProps}
            className={shellStyles.switcherSelect}
            value={mode}
            onChange={event => {
              onEdit();
              setMode(event.target.value as DeliveryZoneMode);
            }}
          >
            <option value="">{modeLabel("", en)}</option>
            {zone.options.map(option => (
              <option key={option.mode} value={option.mode}>
                {modeLabel(option.mode, en)}
              </option>
            ))}
          </select>
        )}
      </FormField>

      {terms && (
        <p className={shellStyles.paginationInfo}>
          {en ? "Fee " : "الرسوم "}
          <Money value={terms.fee} currency={terms.currency} />
          {" · "}
          {en ? "Minimum " : "الحد الأدنى "}
          <Money value={terms.minimum_subtotal} currency={terms.currency} />
        </p>
      )}
    </FormCard>
  );
}

export function DeliveryZonesEditor({
  user,
  grant,
  accountHref,
}: {
  user: Session;
  grant: Grant;
  accountHref?: string;
}) {
  const en = user.language === "en";
  const canSelectMode = grant.role === "restaurant" &&
    (grant.member_role === "owner" || grant.member_role === "manager");

  const [phase, setPhase] = useState<LoadPhase>(canSelectMode ? "loading" : "denied");
  const [zones, setZones] = useState<DeliveryZone[]>([]);
  const [loadErrorCode, setLoadErrorCode] = useState<string | undefined>(undefined);
  const [refreshTick, setRefreshTick] = useState(0);

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<string | null>(null);
  const [uncertainWrite, setUncertainWrite] = useState(false);

  const loadSeqRef = useRef(0);
  const savingRef = useRef(false);

  const clearFeedback = useCallback(() => {
    setNotice(null);
    setError(null);
    setConflict(null);
    setUncertainWrite(false);
  }, []);

  const reloadZones = useCallback(
    (preserveBanner = false) => {
      if (!canSelectMode) return;
      if (!preserveBanner) clearFeedback();
      setLoadErrorCode(undefined);
      setPhase("loading");
      setRefreshTick(tick => tick + 1);
    },
    [canSelectMode, clearFeedback],
  );

  useEffect(() => {
    if (!canSelectMode) return;
    let active = true;
    const seq = ++loadSeqRef.current;

    readZones(grant.id, user.id)
      .then(data => {
        if (!active || seq !== loadSeqRef.current) return;
        setZones(data.zones);
        setLoadErrorCode(undefined);
        setPhase("ready");
      })
      .catch(reason => {
        if (!active || seq !== loadSeqRef.current) return;
        if (reason instanceof RequestError && reason.status === 401) {
          replaceSession(SIGN_IN_RETURN);
          return;
        }
        if (reason instanceof RequestError && reason.status === 403) {
          setZones([]);
          setLoadErrorCode("403");
          setPhase("denied");
          return;
        }
        setZones([]);
        setLoadErrorCode(reason instanceof RequestError ? String(reason.status) : undefined);
        setPhase("error");
      });

    return () => {
      active = false;
      loadSeqRef.current += 1;
    };
  }, [canSelectMode, grant.id, user.id, refreshTick]);

  const handleSave = useCallback(
    async (zone: DeliveryZone, mode: DeliveryZoneMode) => {
      if (!canSelectMode || savingRef.current) return;
      savingRef.current = true;
      clearFeedback();
      setBusy(true);
      const seq = ++loadSeqRef.current;

      try {
        const result = await saveZoneSelection(
          {
            grant_id: grant.id,
            zone_id: zone.id,
            revision: zone.revision,
            mode,
          },
          user.id,
        );
        if (seq !== loadSeqRef.current) return;
        setZones(result.zones);
        setNotice(en ? "Delivery saved." : "تم حفظ إعدادات التوصيل.");
      } catch (reason) {
        if (seq !== loadSeqRef.current) return;
        if (reason instanceof RequestError) {
          if (reason.status === 401) {
            replaceSession(SIGN_IN_RETURN);
            return;
          }
          if (reason.status === 403) {
            setZones([]);
            setLoadErrorCode("403");
            setPhase("denied");
            return;
          }
          if (reason.status === 409) {
            const unavailable = reason.message === "delivery_unavailable";
            setConflict(
              unavailable
                ? en
                  ? "This delivery option is no longer available."
                  : "خيار التوصيل هذا لم يعد متاحًا."
                : en
                  ? "Delivery settings changed while you were editing. Review the latest version before retrying."
                  : "تغيّرت إعدادات التوصيل أثناء التعديل. راجع النسخة الحالية قبل إعادة المحاولة.",
            );
            try {
              const latest = await readZones(grant.id, user.id);
              if (seq === loadSeqRef.current) {
                setZones(latest.zones);
              }
            } catch (reloadError) {
              if (seq !== loadSeqRef.current) return;
              if (reloadError instanceof RequestError && reloadError.status === 401) {
                replaceSession(SIGN_IN_RETURN);
                return;
              }
              if (reloadError instanceof RequestError && reloadError.status === 403) {
                setZones([]);
                setLoadErrorCode("403");
                setPhase("denied");
                return;
              }
              setUncertainWrite(true);
            }
            return;
          }
          if (reason.status === 404) {
            setError(
              en
                ? "This delivery area is not available for the active restaurant."
                : "منطقة التوصيل هذه غير متاحة للمطعم النشط.",
            );
            return;
          }
          if (reason.status === 429) {
            setError(
              en
                ? "Too many attempts. Wait and try again."
                : "محاولات كثيرة. انتظر ثم حاول مجددًا.",
            );
            return;
          }
          if (reason.status >= 500) {
            setUncertainWrite(true);
            setError(
              en
                ? "The save outcome could not be confirmed. Please recheck saved areas before retrying."
                : "تعذّر تأكيد نتيجة الحفظ. يرجى إعادة فحص المناطق المحفوظة قبل إعادة المحاولة.",
            );
            return;
          }
          setError(
            en
              ? "Check your delivery selection and try again."
              : "تحقق من اختيار التوصيل وحاول مجددًا.",
          );
          return;
        }
        setUncertainWrite(true);
        setError(
          en
            ? "Connection interrupted. Please recheck saved areas before retrying."
            : "انقطع الاتصال. يرجى إعادة فحص المناطق المحفوظة قبل إعادة المحاولة.",
        );
      } finally {
        savingRef.current = false;
        setBusy(false);
      }
    },
    [canSelectMode, grant.id, user.id, en, clearFeedback],
  );

  if (phase === "denied") {
    return (
      <AccessDeniedState
        title={en ? "Owner or manager access required" : "تتطلب صلاحية المالك أو المدير"}
        code={loadErrorCode ?? "403"}
        description={
          en
            ? "Only owners and managers can select an approved delivery mode."
            : "يمكن لمالك المطعم أو مديره فقط اختيار طريقة توصيل معتمدة."
        }
        action={
          <div className={shellStyles.compactActions}>
            <Link className={shellStyles.utilityLink} href="/workspace">
              {en ? "Workspace overview" : "نظرة عامة على مساحة العمل"}
            </Link>
            {accountHref && (
              <a className={shellStyles.utilityLink} href={accountHref}>
                {en ? "Back to account" : "العودة إلى حسابي"}
              </a>
            )}
          </div>
        }
      />
    );
  }

  if (phase === "loading") {
    return (
      <LoadingState
        label={en ? "Loading delivery areas…" : "جارٍ تحميل مناطق التوصيل…"}
      />
    );
  }

  if (phase === "error") {
    return (
      <ErrorRetryState
        title={en ? "Unable to load delivery areas" : "تعذّر تحميل مناطق التوصيل"}
        description={
          en
            ? "Delivery areas could not be loaded right now. Retry when ready."
            : "تعذّر تحميل مناطق التوصيل حاليًا. أعد المحاولة."
        }
        errorCode={loadErrorCode}
        retryLabel={en ? "Retry" : "إعادة المحاولة"}
        onRetry={() => reloadZones(false)}
      />
    );
  }

  return (
    <div className={shellStyles.stack}>
      <DetailGrid
        title={en ? "Delivery areas" : "مناطق التوصيل"}
        description={
          en
            ? "Choose an approved delivery mode for each active area of this restaurant. Zone boundaries, priorities, and fees are managed by platform operations."
            : "اختر طريقة توصيل معتمدة لكل منطقة نشطة لهذا المطعم. تتم إدارة حدود المناطق والأولويات والرسوم من قِبل عمليات المنصة."
        }
        columns={3}
        items={[
          {
            key: "restaurant",
            label: en ? "Active restaurant" : "المطعم النشط",
            value: grant.restaurant_name ?? (en ? "Restaurant" : "مطعم"),
          },
          {
            key: "count",
            label: en ? "Approved areas" : "المناطق المعتمدة",
            value: <LtrValue mono>{String(zones.length)}</LtrValue>,
          },
          {
            key: "active",
            label: en ? "Serving now" : "مفعّلة حاليًا",
            value: (
              <LtrValue mono>
                {String(zones.filter(zone => Boolean(zone.selected_mode)).length)}
              </LtrValue>
            ),
          },
        ]}
      />

      {notice && <NoticeBanner tone="success">{notice}</NoticeBanner>}

      {conflict && (
        <ConflictBanner
          title={en ? "Delivery settings updated" : "تم تحديث إعدادات التوصيل"}
          description={conflict}
          actionLabel={en ? "Recheck saved areas" : "إعادة فحص المناطق المحفوظة"}
          busy={busy}
          onAction={() => reloadZones(false)}
        />
      )}

      {error && (
        <NoticeBanner
          tone="error"
          role="alert"
          action={
            uncertainWrite ? (
              <Button
                type="button"
                variant="secondary"
                size="md"
                width="content"
                disabled={busy}
                onClick={() => reloadZones(false)}
              >
                {en ? "Recheck saved areas" : "إعادة فحص المناطق المحفوظة"}
              </Button>
            ) : undefined
          }
        >
          {error}
        </NoticeBanner>
      )}

      {zones.length === 0 ? (
        <EmptyState
          title={en ? "No approved delivery areas." : "لا توجد مناطق توصيل معتمدة."}
          description={
            en
              ? "Platform operations must approve at least one delivery area and mode before this restaurant can serve deliveries."
              : "يجب أن تعتمد عمليات المنصة منطقة توصيل واحدة وطريقة واحدة على الأقل قبل أن يتمكن المطعم من تقديم التوصيل."
          }
          action={
            <Link className={shellStyles.utilityLink} href="/workspace">
              {en ? "Workspace overview" : "نظرة عامة على مساحة العمل"}
            </Link>
          }
        />
      ) : (
        <div className={shellStyles.cardsGrid}>
          {zones.map(zone => (
            <ZoneSelectionCard
              key={`${zone.id}-${zone.revision}`}
              zone={zone}
              en={en}
              busy={busy}
              onEdit={clearFeedback}
              onSave={(target, selectedMode) => {
                void handleSave(target, selectedMode);
              }}
            />
          ))}
        </div>
      )}

      <div className={shellStyles.compactActions}>
        <Link className={shellStyles.utilityLink} href="/workspace">
          {en ? "Workspace overview" : "نظرة عامة على مساحة العمل"}
        </Link>
        {accountHref && (
          <a className={shellStyles.utilityLink} href={accountHref}>
            {en ? "Back to account" : "العودة إلى حسابي"}
          </a>
        )}
      </div>
    </div>
  );
}
