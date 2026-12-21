"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { clearDevice } from "@/components/identity/api";
import { useAdminShell } from "./admin-shell";
import {
  buildIdentityScopeKey,
  buildRestaurantsReadKey,
  isAbortError,
  QUEUE_DEFAULT_PAGE_SIZE,
  QUEUE_MAX_PAGE_SIZE,
  readStaffRestaurants,
  RequestError,
  type StaffRestaurantQueue,
  type StaffRestaurantQueueItem,
  type StaffRestaurantState,
} from "./api";
import { LtrValue, StatusBadge, type StatusTone } from "./detail";
import {
  AccessDeniedState,
  EmptyState,
  ErrorRetryState,
  LoadingState,
  NoticeBanner,
} from "./feedback";
import { FilterBar, FilterField } from "./filters";
import { DataTable, type DataTableColumn } from "./table";
import styles from "./shell-views.module.css";
import baseStyles from "./dashboard.module.css";

const VALID_STATES: readonly StaffRestaurantState[] = [
  "draft",
  "submitted",
  "returned",
  "approved",
];

const STATE_TONES: Record<StaffRestaurantState, StatusTone> = {
  draft: "neutral",
  submitted: "info",
  returned: "warning",
  approved: "success",
};

const DEFAULT_PAGE_SIZE = String(QUEUE_DEFAULT_PAGE_SIZE);
const PAGE_SIZE_OPTIONS = ["10", "20", "30", "50"] as const;

function buildQueueHref(params: { state?: string; page?: string; page_size?: string }): string {
  const sp = new URLSearchParams();
  if (params.state) sp.set("state", params.state);
  if (params.page && params.page !== "1") sp.set("page", params.page);
  if (params.page_size && params.page_size !== DEFAULT_PAGE_SIZE) sp.set("page_size", params.page_size);
  const qs = sp.toString();
  return qs ? `/admin/restaurants?${qs}` : "/admin/restaurants";
}

function buildDetailHref(
  id: string,
  params: { state?: string; page?: string; page_size?: string },
): string {
  const sp = new URLSearchParams();
  if (params.state) sp.set("state", params.state);
  if (params.page && params.page !== "1") sp.set("page", params.page);
  if (params.page_size && params.page_size !== DEFAULT_PAGE_SIZE) sp.set("page_size", params.page_size);
  const qs = sp.toString();
  return qs ? `/admin/restaurants/${encodeURIComponent(id)}?${qs}` : `/admin/restaurants/${encodeURIComponent(id)}`;
}

function formatUtcTimestamp(iso: string): string {
  return iso.replace("T", " ").replace(/\.\d+Z$/, "Z");
}

function stateLabel(value: StaffRestaurantState, en: boolean): string {
  const labels: Record<StaffRestaurantState, [string, string]> = {
    draft: ["Draft", "مسودة"],
    submitted: ["Submitted", "قيد المراجعة"],
    returned: ["Returned", "معادة للتعديل"],
    approved: ["Approved", "معتمدة"],
  };
  return labels[value][en ? 0 : 1];
}

function errorMessage(code: string, en: boolean): string {
  if (code === "invalid_state") {
    return en
      ? "The selected review status filter is invalid. Choose a valid status or clear filters."
      : "فلتر حالة المراجعة غير صالح. اختر حالة صالحة أو امسح الفلاتر.";
  }
  if (code === "invalid_page") {
    return en
      ? "The requested page number is invalid."
      : "رقم الصفحة المطلوب غير صالح.";
  }
  if (code === "invalid_page_size") {
    return en
      ? `The requested page size must be between 1 and ${QUEUE_MAX_PAGE_SIZE}.`
      : `عدد العناصر في الصفحة يجب أن يكون بين 1 و${QUEUE_MAX_PAGE_SIZE}.`;
  }
  if (code === "invalid_query") {
    return en
      ? "Unsupported filter parameters were supplied."
      : "تم تمرير معاملات تصفية غير مدعومة.";
  }
  return en
    ? "The onboarding queue could not be loaded."
    : "تعذّر تحميل قائمة مراجعة المطاعم.";
}

export function RestaurantsQueue() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, overview, reads, en } = useAdminShell();
  const stateSelectId = useId();
  const pageSizeSelectId = useId();

  const canReview = overview.capabilities.operations;
  const scopeKey = buildIdentityScopeKey(session.id, session.grant_id);

  const stateParam = searchParams.get("state") ?? "";
  const pageParam = searchParams.get("page") ?? "1";
  const pageSizeParam = searchParams.get("page_size") ?? DEFAULT_PAGE_SIZE;
  const queryKey = `${stateParam}|${pageParam}|${pageSizeParam}`;
  const [stateDraftOverride, setStateDraftOverride] = useState<{
    forQuery: string;
    value: string;
  } | null>(null);
  const [sizeDraftOverride, setSizeDraftOverride] = useState<{
    forQuery: string;
    value: string;
  } | null>(null);

  const selectedState =
    stateDraftOverride && stateDraftOverride.forQuery === queryKey
      ? stateDraftOverride.value
      : stateParam;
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
    data: StaffRestaurantQueue;
  } | null>(null);
  const [failure, setFailure] = useState<{
    scopeKey: string;
    queryKey: string;
    status: number | null;
    code: string;
  } | null>(null);

  const epochRef = useRef(0);

  useEffect(() => {
    if (!canReview) return;
    const controller = new AbortController();
    const epoch = ++epochRef.current;

    async function run() {
      const requestQuery = {
        state: stateParam || undefined,
        page: pageParam && pageParam !== "1" ? pageParam : undefined,
        page_size:
          pageSizeParam && pageSizeParam !== DEFAULT_PAGE_SIZE ? pageSizeParam : undefined,
      };
      const resourceKey = buildRestaurantsReadKey(requestQuery);
      try {
        const data = await reads.read(
          scopeKey,
          resourceKey,
          signal => readStaffRestaurants(requestQuery, session.id, signal),
          controller.signal,
        );
        if (controller.signal.aborted || epoch !== epochRef.current) return;
        setFailure(null);
        setLoaded({ scopeKey, queryKey, data });
      } catch (error) {
        if (isAbortError(error) || controller.signal.aborted || epoch !== epochRef.current) return;
        if (error instanceof RequestError && error.status === 401) {
          clearDevice();
          window.location.replace(
            `/sign-in?returnTo=${encodeURIComponent(buildQueueHref({ state: stateParam, page: pageParam, page_size: pageSizeParam }))}`,
          );
          return;
        }
        setLoaded(null);
        setFailure({
          scopeKey,
          queryKey,
          status: error instanceof RequestError ? error.status : null,
          code: error instanceof RequestError ? error.message : "failed",
        });
      }
    }

    void run();
    return () => {
      controller.abort();
      epochRef.current += 1;
    };
  }, [canReview, reads, session.id, scopeKey, stateParam, pageParam, pageSizeParam, queryKey, refreshTick]);

  const queue =
    loaded && loaded.scopeKey === scopeKey && loaded.queryKey === queryKey ? loaded.data : null;
  const activeError =
    failure && failure.scopeKey === scopeKey && failure.queryKey === queryKey ? failure : null;
  const isLoading = canReview && !queue && !activeError;

  const preservedParams = useMemo(
    () => ({
      state: stateParam || undefined,
      page: pageParam || "1",
      page_size: pageSizeParam || "30",
    }),
    [stateParam, pageParam, pageSizeParam],
  );

  const columns: readonly DataTableColumn<StaffRestaurantQueueItem>[] = useMemo(
    () => [
      {
        key: "restaurant",
        header: en ? "Restaurant" : "المطعم",
        rowHeader: true,
        priority: "primary",
        cell: row => (
          <Link className={styles.tableLink} href={buildDetailHref(row.id, preservedParams)}>
            {row.title}
          </Link>
        ),
      },
      {
        key: "slug",
        header: en ? "Slug" : "معرّف الرابط",
        priority: "primary",
        dir: "ltr",
        cell: row => <LtrValue mono>{`/${row.slug}`}</LtrValue>,
      },
      {
        key: "state",
        header: en ? "Review status" : "حالة المراجعة",
        priority: "primary",
        cell: row => (
          <StatusBadge tone={STATE_TONES[row.state]}>{row.state_label}</StatusBadge>
        ),
      },
      {
        key: "visibility",
        header: en ? "Visibility" : "الظهور",
        priority: "secondary",
        cell: row =>
          row.suspended ? (
            <StatusBadge tone="error">{en ? "Suspended" : "موقوف"}</StatusBadge>
          ) : row.published ? (
            <StatusBadge tone="success">{en ? "Published" : "منشور"}</StatusBadge>
          ) : (
            <StatusBadge tone="neutral">{en ? "Private" : "خاص"}</StatusBadge>
          ),
      },
      {
        key: "updated",
        header: en ? "Updated (UTC)" : "آخر تحديث (UTC)",
        priority: "secondary",
        dir: "ltr",
        cell: row => <LtrValue mono>{formatUtcTimestamp(row.updated_at)}</LtrValue>,
      },
    ],
    [en, preservedParams],
  );

  if (!canReview) {
    return (
      <AccessDeniedState
        title={en ? "Operations permission required" : "مطلوب صلاحية العمليات"}
        description={
          en
            ? "Your platform role does not allow reviewing restaurant onboarding applications."
            : "صلاحية المنصة الخاصة بك لا تسمح بمراجعة طلبات تسجيل المطاعم."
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

  return (
    <div className={styles.stack}>
      <div className={styles.metaRow}>
        <div>
          <h2 className={baseStyles.cardTitle}>
            {en ? "Restaurant onboarding queue" : "قائمة مراجعة تسجيل المطاعم"}
          </h2>
          <p className={baseStyles.cardDescription}>
            {en
              ? "Filter submitted and draft applications, inspect details, and return to the same page."
              : "صفِّ الطلبات المرسلة والمسودات، وراجع التفاصيل، ثم عد إلى نفس الصفحة."}
          </p>
        </div>
        <div className={styles.compactActions}>
          <Link className={styles.utilityLink} href="/admin">
            {en ? "Admin overview" : "لوحة الإدارة"}
          </Link>
          {/* Full-page navigation required for Django-proxied HTML (never RSC-prefetch). */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className={styles.utilityLink} href="/api/v1/staff/console">
            {en ? "Legacy console (writes)" : "اللوحة الحالية (تعديل)"}
          </a>
        </div>
      </div>

      <FilterBar
        ariaLabel={en ? "Filter restaurants" : "تصفية المطاعم"}
        applyLabel={en ? "Apply filter" : "تطبيق التصفية"}
        clearLabel={en ? "Clear" : "مسح"}
        summary={
          queue ? (
            <span className={styles.paginationInfo}>
              {en
                ? `${queue.total_count} matching restaurant${queue.total_count === 1 ? "" : "s"}`
                : `عدد المطاعم المطابقة: ${queue.total_count}`}
            </span>
          ) : undefined
        }
        onSubmit={() => {
          router.push(
            buildQueueHref({
              state: selectedState || undefined,
              page: "1",
              page_size: selectedPageSize,
            }),
          );
        }}
        onReset={() => {
          setStateDraftOverride(null);
          setSizeDraftOverride(null);
          router.push("/admin/restaurants");
        }}
      >
        <FilterField id={stateSelectId} label={en ? "Review status" : "حالة المراجعة"}>
          <select
            id={stateSelectId}
            value={
              selectedState === "" ||
              VALID_STATES.includes(selectedState as StaffRestaurantState)
                ? selectedState
                : ""
            }
            onChange={event =>
              setStateDraftOverride({ forQuery: queryKey, value: event.target.value })
            }
          >
            <option value="">{en ? "All" : "الكل"}</option>
            {VALID_STATES.map(value => (
              <option key={value} value={value}>
                {stateLabel(value, en)}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField id={pageSizeSelectId} label={en ? "Per page" : "في كل صفحة"}>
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

      {isLoading && (
        <LoadingState
          label={en ? "Loading onboarding queue…" : "جارٍ تحميل قائمة المطاعم…"}
        />
      )}

      {activeError && activeError.status === 403 && (
        <AccessDeniedState
          title={en ? "Access denied" : "تم رفض الوصول"}
          description={
            en
              ? "You do not have operations permission to read restaurant onboarding records."
              : "لا تملك صلاحية العمليات لقراءة سجلات انضمام المطاعم."
          }
          code="403"
          action={
            <Link className={styles.utilityLink} href="/admin">
              {en ? "Back to admin overview" : "العودة إلى لوحة الإدارة"}
            </Link>
          }
        />
      )}

      {activeError && activeError.status === 400 && (
        <NoticeBanner
          tone="error"
          role="alert"
          title={en ? "Invalid filter" : "فلتر غير صالح"}
          action={
            <Link className={styles.utilityLink} href="/admin/restaurants">
              {en ? "Reset filters" : "إعادة ضبط الفلاتر"}
            </Link>
          }
        >
          {errorMessage(activeError.code, en)}
        </NoticeBanner>
      )}

      {activeError && activeError.status !== 403 && activeError.status !== 400 && (
        <ErrorRetryState
          title={en ? "Unable to load restaurants" : "تعذّر تحميل المطاعم"}
          description={errorMessage(activeError.code, en)}
          errorCode={activeError.status ? String(activeError.status) : undefined}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={() => {
            reads.invalidate(scopeKey, "restaurants?");
            setFailure(null);
            setRefreshTick(tick => tick + 1);
          }}
        />
      )}

      {queue && (
        <>
          <DataTable
            caption={en ? "Restaurant review queue" : "قائمة مراجعة المطاعم"}
            columns={columns}
            rows={queue.items}
            getRowKey={row => row.id}
            wide
            scrollHint={
              en
                ? "Scroll horizontally to view all columns."
                : "مرّر أفقيًا لعرض جميع الأعمدة."
            }
            emptyState={
              <EmptyState
                title={
                  en ? "No restaurants match this filter" : "لا توجد مطاعم تطابق هذا الفلتر"
                }
                description={
                  stateParam || pageParam !== "1"
                    ? en
                      ? "Clear filters or return to page 1 to inspect other applications."
                      : "امسح الفلاتر أو عد إلى الصفحة الأولى لعرض الطلبات الأخرى."
                    : en
                      ? "No restaurant onboarding records exist yet."
                      : "لا توجد سجلات انضمام مطاعم بعد."
                }
                action={
                  <div className={styles.compactActions}>
                    {(stateParam || pageParam !== "1") && (
                      <Link className={styles.utilityLink} href="/admin/restaurants">
                        {en ? "Clear filters" : "مسح الفلاتر"}
                      </Link>
                    )}
                    {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
                    <a className={styles.utilityLink} href="/api/v1/staff/console">
                      {en ? "Create draft in legacy console" : "إنشاء مسودة في اللوحة الحالية"}
                    </a>
                  </div>
                }
              />
            }
          />

          {queue.total_pages > 1 && (
            <nav
              className={styles.paginationBar}
              aria-label={en ? "Queue pagination" : "التنقل بين صفحات القائمة"}
            >
              <div>
                {queue.has_previous ? (
                  <Link
                    className={styles.utilityLink}
                    href={buildQueueHref({
                      state: stateParam || undefined,
                      page: String(queue.page - 1),
                      page_size: pageSizeParam,
                    })}
                  >
                    {en ? "Previous" : "السابق"}
                  </Link>
                ) : (
                  <span className={styles.paginationInfo}>
                    {en ? "Previous" : "السابق"}
                  </span>
                )}
              </div>
              <p className={styles.paginationInfo}>
                <LtrValue mono>{`${queue.page} / ${queue.total_pages}`}</LtrValue>
              </p>
              <div>
                {queue.has_next ? (
                  <Link
                    className={styles.utilityLink}
                    href={buildQueueHref({
                      state: stateParam || undefined,
                      page: String(queue.page + 1),
                      page_size: pageSizeParam,
                    })}
                  >
                    {en ? "Next" : "التالي"}
                  </Link>
                ) : (
                  <span className={styles.paginationInfo}>{en ? "Next" : "التالي"}</span>
                )}
              </div>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
