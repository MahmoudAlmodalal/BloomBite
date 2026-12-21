"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { clearDevice } from "@/components/identity/api";
import { useAdminShell } from "./admin-shell";
import {
  buildIdentityScopeKey,
  buildRestaurantDetailReadKey,
  isAbortError,
  QUEUE_DEFAULT_PAGE_SIZE,
  QUEUE_MAX_PAGE,
  QUEUE_MAX_PAGE_SIZE,
  readStaffRestaurant,
  RequestError,
  type StaffRestaurantDetail,
  type StaffRestaurantState,
} from "./api";
import { DetailGrid, LtrValue, StatusBadge, type StatusTone } from "./detail";
import {
  AccessDeniedState,
  EmptyState,
  ErrorRetryState,
  LoadingState,
  NoticeBanner,
} from "./feedback";
import styles from "./shell-views.module.css";
import baseStyles from "./dashboard.module.css";

const STATE_TONES: Record<StaffRestaurantState, StatusTone> = {
  draft: "neutral",
  submitted: "info",
  returned: "warning",
  approved: "success",
};

const VALID_STATES = new Set(["draft", "submitted", "returned", "approved"]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function buildBackHref(searchParams: URLSearchParams): string {
  const sp = new URLSearchParams();
  const state = searchParams.get("state") ?? "";
  const page = searchParams.get("page") ?? "";
  const pageSize = searchParams.get("page_size") ?? "";
  if (VALID_STATES.has(state)) sp.set("state", state);
  if (/^\d+$/.test(page) && Number(page) > 1 && Number(page) <= QUEUE_MAX_PAGE) sp.set("page", page);
  if (
    /^\d+$/.test(pageSize) &&
    Number(pageSize) >= 1 &&
    Number(pageSize) <= QUEUE_MAX_PAGE_SIZE &&
    pageSize !== String(QUEUE_DEFAULT_PAGE_SIZE)
  ) {
    sp.set("page_size", pageSize);
  }
  const qs = sp.toString();
  return qs ? `/admin/restaurants?${qs}` : "/admin/restaurants";
}

function formatUtcTimestamp(iso: string): string {
  return iso.replace("T", " ").replace(/\.\d+Z$/, "Z");
}

export function RestaurantDetail() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const { session, overview, reads, en } = useAdminShell();

  const restaurantId = typeof params?.id === "string" ? params.id : "";
  const canReview = overview.capabilities.operations;
  const scopeKey = buildIdentityScopeKey(session.id, session.grant_id);
  const resourceKey = buildRestaurantDetailReadKey(restaurantId);
  const backHref = useMemo(() => buildBackHref(searchParams), [searchParams]);
  const backHrefRef = useRef(backHref);
  useEffect(() => {
    backHrefRef.current = backHref;
  }, [backHref]);

  const [refreshTick, setRefreshTick] = useState(0);
  const [loaded, setLoaded] = useState<{
    scopeKey: string;
    restaurantId: string;
    data: StaffRestaurantDetail;
  } | null>(null);
  const [failure, setFailure] = useState<{
    scopeKey: string;
    restaurantId: string;
    status: number | null;
  } | null>(null);

  const epochRef = useRef(0);
  const isValidUuid = UUID_PATTERN.test(restaurantId);

  useEffect(() => {
    if (!canReview || !isValidUuid) return;
    const controller = new AbortController();
    const epoch = ++epochRef.current;

    async function run() {
      try {
        const data = await reads.read(
          scopeKey,
          resourceKey,
          signal => readStaffRestaurant(restaurantId, session.id, signal),
          controller.signal,
        );
        if (controller.signal.aborted || epoch !== epochRef.current) return;
        setFailure(null);
        setLoaded({ scopeKey, restaurantId, data });
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted || epoch !== epochRef.current) return;
        if (error instanceof RequestError && error.status === 401) {
          const latestBack = backHrefRef.current;
          const queryIndex = latestBack.indexOf("?");
          const query = queryIndex === -1 ? "" : latestBack.slice(queryIndex);
          clearDevice();
          window.location.replace(
            `/sign-in?returnTo=${encodeURIComponent(`/admin/restaurants/${restaurantId}${query}`)}`,
          );
          return;
        }
        setLoaded(null);
        setFailure({
          scopeKey,
          restaurantId,
          status: error instanceof RequestError ? error.status : null,
        });
      }
    }

    void run();
    return () => {
      controller.abort();
      epochRef.current += 1;
    };
  }, [canReview, isValidUuid, reads, resourceKey, restaurantId, session.id, scopeKey, refreshTick]);

  const detail =
    loaded && loaded.scopeKey === scopeKey && loaded.restaurantId === restaurantId
      ? loaded.data
      : null;
  const activeError =
    failure && failure.scopeKey === scopeKey && failure.restaurantId === restaurantId
      ? failure
      : null;
  const isLoading = canReview && isValidUuid && !detail && !activeError;
  if (!canReview) {
    return (
      <AccessDeniedState
        title={en ? "Operations permission required" : "مطلوب صلاحية العمليات"}
        description={
          en
            ? "Your platform role does not allow viewing restaurant onboarding applications."
            : "صلاحية المنصة الخاصة بك لا تسمح بعرض طلبات تسجيل المطاعم."
        }
        code="403"
        action={
          <Link className={styles.utilityLink} href="/admin">
            {en ? "Back to admin overview" : "العودة إلى لوحة الإدارة"}
          </Link>
        }
      />
    );
  }

  if (!isValidUuid || activeError?.status === 404) {
    return (
      <EmptyState
        title={en ? "Restaurant not found" : "المطعم غير موجود"}
        description={
          en
            ? "The requested restaurant onboarding record could not be found."
            : "تعذّر العثور على سجل انضمام المطعم المطلوب."
        }
        action={
          <Link className={styles.utilityLink} href={backHref}>
            {en ? "Back to queue" : "العودة إلى القائمة"}
          </Link>
        }
      />
    );
  }

  return (
    <div className={styles.stack}>
      <div className={styles.metaRow}>
        <Link className={styles.utilityLink} href={backHref}>
          {en ? "Back to queue" : "العودة إلى القائمة"}
        </Link>
        {detail && (
          <a className={styles.utilityLink} href={detail.service_links.legacy_detail_href}>
            {en ? "Open in legacy console (actions)" : "فتح في اللوحة الحالية (إجراءات)"}
          </a>
        )}
      </div>

      {isLoading && (
        <LoadingState
          label={en ? "Loading restaurant details…" : "جارٍ تحميل تفاصيل المطعم…"}
        />
      )}

      {activeError && activeError.status === 403 && (
        <AccessDeniedState
          title={en ? "Access denied" : "تم رفض الوصول"}
          description={
            en
              ? "You do not have permission to view this restaurant record."
              : "لا تملك صلاحية عرض سجل هذا المطعم."
          }
          code="403"
          action={
            <Link className={styles.utilityLink} href={backHref}>
              {en ? "Back to queue" : "العودة إلى القائمة"}
            </Link>
          }
        />
      )}

      {activeError && activeError.status !== 403 && activeError.status !== 404 && (
        <ErrorRetryState
          title={en ? "Unable to load restaurant" : "تعذّر تحميل بيانات المطعم"}
          description={
            en
              ? "The detail service could not be reached right now. Retry when ready."
              : "تعذّر الاتصال بالخدمة حاليًا. أعد المحاولة."
          }
          errorCode={activeError.status ? String(activeError.status) : undefined}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={() => {
            reads.invalidate(scopeKey, resourceKey);
            setFailure(null);
            setRefreshTick(tick => tick + 1);
          }}
        />
      )}

      {detail && (
        <>
          <section className={baseStyles.surfaceCard}>
            <div className={styles.metaRow}>
              <div className={baseStyles.cardHeader}>
                <h2 className={baseStyles.cardTitle}>{detail.title}</h2>
                <p className={baseStyles.cardDescription}>
                  <LtrValue mono>{`/${detail.slug}`}</LtrValue>
                </p>
              </div>
              <div className={styles.badgeRow}>
                <StatusBadge tone={STATE_TONES[detail.state]}>{detail.state_label}</StatusBadge>
                {detail.suspended && (
                  <StatusBadge tone="error">{en ? "Suspended" : "موقوف"}</StatusBadge>
                )}
                <StatusBadge tone={detail.published ? "success" : "neutral"}>
                  {detail.published
                    ? en
                      ? "Published"
                      : "منشور"
                    : en
                      ? "Private"
                      : "خاص"}
                </StatusBadge>
                {detail.pending_publication && !detail.suspended && (
                  <StatusBadge tone="info">
                    {en ? "Pending publication" : "بانتظار النشر"}
                  </StatusBadge>
                )}
              </div>
            </div>
            {detail.reason && (
              <NoticeBanner
                tone={detail.state === "returned" ? "warning" : "success"}
                title={en ? "Review feedback" : "ملاحظات المراجعة"}
              >
                {detail.reason}
              </NoticeBanner>
            )}
          </section>

          <DetailGrid
            title={en ? "Authorized profile details" : "تفاصيل الملف المصرّح بها"}
            description={
              en
                ? "Read-only view for onboarding review. Editing, approval, and publication actions stay in the legacy console until migrated."
                : "عرض للقراءة فقط لمراجعة الانضمام. تبقى إجراءات التعديل والاعتماد والنشر في اللوحة الحالية حتى اكتمال النقل."
            }
            columns={3}
            items={[
              {
                key: "revision",
                label: en ? "Revision" : "الإصدار",
                value: <LtrValue mono>{String(detail.revision)}</LtrValue>,
              },
              {
                key: "updated",
                label: en ? "Updated (UTC)" : "آخر تحديث (UTC)",
                value: <LtrValue mono>{formatUtcTimestamp(detail.updated_at)}</LtrValue>,
              },
              {
                key: "email",
                label: en ? "Contact email" : "البريد الإلكتروني للتواصل",
                value: detail.email ? <LtrValue>{detail.email}</LtrValue> : "—",
              },
              {
                key: "phone",
                label: en ? "Contact phone" : "الهاتف للتواصل",
                value: detail.phone ? <LtrValue mono>{detail.phone}</LtrValue> : "—",
              },
              {
                key: "name-en",
                label: en ? "English name" : "الاسم بالإنجليزية",
                value: detail.name_en ? <LtrValue>{detail.name_en}</LtrValue> : "—",
              },
              {
                key: "name-ar",
                label: en ? "Arabic name" : "الاسم بالعربية",
                value: detail.name_ar ? <span dir="rtl">{detail.name_ar}</span> : "—",
              },
              {
                key: "desc-en",
                label: en ? "English description" : "الوصف بالإنجليزية",
                span: "full",
                value: detail.description_en ? <LtrValue>{detail.description_en}</LtrValue> : "—",
              },
              {
                key: "desc-ar",
                label: en ? "Arabic description" : "الوصف بالعربية",
                span: "full",
                value: detail.description_ar ? <span dir="rtl">{detail.description_ar}</span> : "—",
              },
            ]}
          />

          <section className={baseStyles.surfaceCard}>
            <div className={baseStyles.cardHeader}>
              <h2 className={baseStyles.cardTitle}>
                {en ? "Setup and services" : "الإعداد والخدمات"}
              </h2>
            </div>
            {detail.warnings.length > 0 ? (
              <ul className={styles.detailList}>
                {detail.warnings.map(warning => (
                  <li key={warning.code} className={styles.detailListItem}>
                    <span>{warning.label}</span>
                    <StatusBadge tone="warning">
                      <LtrValue mono>{warning.code}</LtrValue>
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={baseStyles.cardDescription}>
                {en ? "No setup warnings reported." : "لا توجد تنبيهات إعداد."}
              </p>
            )}
            <div className={styles.compactActions}>
              <a className={styles.utilityLink} href={detail.service_links.delivery_href}>
                {en ? "Delivery zones and fees" : "مناطق التوصيل والرسوم"}
              </a>
              <a className={styles.utilityLink} href={detail.service_links.drivers_href}>
                {en ? "Restaurant drivers" : "سائقو المطعم"}
              </a>
            </div>
          </section>

          <section className={baseStyles.surfaceCard}>
            <div className={baseStyles.cardHeader}>
              <h2 className={baseStyles.cardTitle}>
                {en ? "Active owners" : "الملاك النشطون"}
              </h2>
            </div>
            {detail.owners.length > 0 ? (
              <ul className={styles.detailList}>
                {detail.owners.map(owner => (
                  <li key={owner.id} className={styles.detailListItem}>
                    <LtrValue>{owner.email}</LtrValue>
                    <StatusBadge tone="neutral">
                      <LtrValue mono>{`rev ${owner.revision}`}</LtrValue>
                    </StatusBadge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className={baseStyles.cardDescription}>
                {en ? "No active owner assigned yet." : "لا يوجد مالك نشط بعد."}
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
