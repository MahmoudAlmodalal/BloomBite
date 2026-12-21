"use client";

import createClient from "openapi-fetch";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { components, paths } from "@/lib/api.generated";
import { clearDevice } from "@/components/identity/api";
import { useAdminShell } from "@/components/dashboard/admin-shell";
import { isAbortError, RequestError } from "@/components/dashboard/api";
import { LtrValue, StatusBadge } from "@/components/dashboard/detail";
import {
  AccessDeniedState,
  EmptyState,
  ErrorRetryState,
  LoadingState,
  NoticeBanner,
} from "@/components/dashboard/feedback";
import { FilterBar, FilterField } from "@/components/dashboard/filters";
import { DataTable, type DataTableColumn } from "@/components/dashboard/table";
import styles from "@/components/dashboard/shell-views.module.css";
import baseStyles from "@/components/dashboard/dashboard.module.css";

type StaffAuditPage = components["schemas"]["StaffAuditPage"];
type StaffAuditEvent = components["schemas"]["StaffAuditEvent"];
type StaffAuditEntry = components["schemas"]["StaffAuditEntry"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

const PAGE_SIZE_OPTIONS = ["10", "20", "30", "50"] as const;
const ACTION_PATTERN = /^[a-z0-9_]{1,32}$/;

type FilterDraft = {
  action: string;
  outcome: string;
  status: string;
  operator_id: string;
  target_user_id: string;
  target_session_id: string;
  restaurant_id: string;
  date_from: string;
  date_to: string;
  page_size: string;
};

function buildAuditHref(
  params: Partial<FilterDraft> & { page?: string },
): string {
  const sp = new URLSearchParams();
  if (params.action) sp.set("action", params.action);
  if (params.outcome) sp.set("outcome", params.outcome);
  if (params.status) sp.set("status", params.status);
  if (params.operator_id) sp.set("operator_id", params.operator_id);
  if (params.target_user_id) sp.set("target_user_id", params.target_user_id);
  if (params.target_session_id) sp.set("target_session_id", params.target_session_id);
  if (params.restaurant_id) sp.set("restaurant_id", params.restaurant_id);
  if (params.date_from) sp.set("date_from", params.date_from);
  if (params.date_to) sp.set("date_to", params.date_to);
  if (params.page && params.page !== "1") sp.set("page", params.page);
  if (params.page_size && params.page_size !== "30") sp.set("page_size", params.page_size);
  const qs = sp.toString();
  return qs ? `/admin/audit?${qs}` : "/admin/audit";
}

function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

function formatUtcTimestamp(iso: string): string {
  return iso.replace("T", " ").replace(/\.\d+Z$/, "Z");
}

function errorMessage(code: string, en: boolean): string {
  const messages: Record<string, [string, string]> = {
    invalid_action: [
      "The action filter must contain only lowercase letters, digits, and underscores.",
      "فلتر الحدث يجب أن يحتوي على أحرف إنجليزية صغيرة وأرقام وشرطة سفلية فقط.",
    ],
    invalid_outcome: [
      "The outcome filter is invalid. Choose Success, Failed, or All.",
      "فلتر النتيجة غير صالح. اختر ناجح أو فاشل أو الكل.",
    ],
    invalid_status: [
      "The HTTP status filter must be an integer between 100 and 599.",
      "فلتر حالة HTTP يجب أن يكون رقمًا بين 100 و599.",
    ],
    invalid_operator_id: [
      "The actor user ID must be a positive integer.",
      "معرّف المنفّذ يجب أن يكون رقمًا صحيحًا موجبًا.",
    ],
    invalid_target_user_id: [
      "The target user ID must be a positive integer.",
      "معرّف المستخدم الهدف يجب أن يكون رقمًا صحيحًا موجبًا.",
    ],
    invalid_target_session_id: [
      "The target session ID must be a positive integer.",
      "معرّف الجلسة الهدف يجب أن يكون رقمًا صحيحًا موجبًا.",
    ],
    invalid_restaurant_id: [
      "The restaurant ID must be a valid UUID.",
      "معرّف المطعم يجب أن يكون UUID صالحًا.",
    ],
    invalid_date: [
      "Dates must use the YYYY-MM-DD format.",
      "يجب أن تكون التواريخ بصيغة YYYY-MM-DD.",
    ],
    invalid_date_range: [
      "The start date cannot be later than the end date.",
      "تاريخ البداية لا يمكن أن يكون بعد تاريخ النهاية.",
    ],
    invalid_page: [
      "The requested page number is invalid.",
      "رقم الصفحة المطلوب غير صالح.",
    ],
    invalid_page_size: [
      "The requested page size must be between 1 and 50.",
      "عدد العناصر في الصفحة يجب أن يكون بين 1 و50.",
    ],
    invalid_query: [
      "Unsupported or duplicate filter parameters were supplied.",
      "تم تمرير معاملات تصفية غير مدعومة أو مكررة.",
    ],
  };
  return (
    messages[code]?.[en ? 0 : 1] ??
    (en ? "The audit history could not be loaded." : "تعذّر تحميل سجل التدقيق.")
  );
}

function renderEntries(entries: readonly StaffAuditEntry[]) {
  if (entries.length === 0) return <span>—</span>;
  return (
    <LtrValue mono>
      {entries.map(entry => (
        <div key={entry.key}>{`${entry.key} = ${entry.value}`}</div>
      ))}
    </LtrValue>
  );
}

export function AuditHistory() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, overview, en } = useAdminShell();

  const actionId = useId();
  const outcomeId = useId();
  const statusId = useId();
  const operatorIdInput = useId();
  const targetUserIdInput = useId();
  const targetSessionIdInput = useId();
  const restaurantIdInput = useId();
  const dateFromId = useId();
  const dateToId = useId();
  const pageSizeId = useId();

  const canManage = overview.capabilities.can_manage;
  const canOpenRestaurants = overview.capabilities.operations;
  const scopeKey = `${session.id}:${session.grant_id ?? "none"}`;
  const rawQuery = searchParams.toString();

  const urlFilters = useMemo<FilterDraft & { page: string }>(
    () => ({
      action: searchParams.get("action") ?? "",
      outcome: searchParams.get("outcome") ?? "",
      status: searchParams.get("status") ?? "",
      operator_id: searchParams.get("operator_id") ?? "",
      target_user_id: searchParams.get("target_user_id") ?? "",
      target_session_id: searchParams.get("target_session_id") ?? "",
      restaurant_id: searchParams.get("restaurant_id") ?? "",
      date_from: searchParams.get("date_from") ?? "",
      date_to: searchParams.get("date_to") ?? "",
      page: searchParams.get("page") ?? "1",
      page_size: searchParams.get("page_size") ?? "30",
    }),
    [searchParams],
  );

  const [draftOverride, setDraftOverride] = useState<{
    forQuery: string;
    values: FilterDraft;
  } | null>(null);

  const draft: FilterDraft =
    draftOverride && draftOverride.forQuery === rawQuery
      ? draftOverride.values
      : {
          action: urlFilters.action,
          outcome: urlFilters.outcome,
          status: urlFilters.status,
          operator_id: urlFilters.operator_id,
          target_user_id: urlFilters.target_user_id,
          target_session_id: urlFilters.target_session_id,
          restaurant_id: urlFilters.restaurant_id,
          date_from: urlFilters.date_from,
          date_to: urlFilters.date_to,
          page_size: PAGE_SIZE_OPTIONS.includes(
            urlFilters.page_size as (typeof PAGE_SIZE_OPTIONS)[number],
          )
            ? urlFilters.page_size
            : "30",
        };

  const updateDraft = (patch: Partial<FilterDraft>) => {
    setDraftOverride({ forQuery: rawQuery, values: { ...draft, ...patch } });
  };

  const [refreshTick, setRefreshTick] = useState(0);
  const [loaded, setLoaded] = useState<{
    scopeKey: string;
    queryKey: string;
    data: StaffAuditPage;
  } | null>(null);
  const [failure, setFailure] = useState<{
    scopeKey: string;
    queryKey: string;
    status: number | null;
    code: string;
  } | null>(null);

  const epochRef = useRef(0);

  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    const epoch = ++epochRef.current;

    async function run() {
      try {
        const { data, error, response } = await client.GET("/staff/audit", {
          params: { query: {} },
          // Forward the exact URL query string so Django rejects private/duplicate params.
          querySerializer: () => rawQuery,
          headers: { "X-Identity-ID": String(session.id) },
          signal: controller.signal,
        });
        if (controller.signal.aborted || epoch !== epochRef.current) return;
        if (!response.ok) {
          if (response.status === 401) {
            clearDevice();
            window.location.replace(
              `/sign-in?returnTo=${encodeURIComponent(buildAuditHref(urlFilters))}`,
            );
            return;
          }
          setLoaded(null);
          setFailure({
            scopeKey,
            queryKey: rawQuery,
            status: response.status,
            code: errorCodeFromBody(error),
          });
          return;
        }
        if (!data) {
          throw new Error("Unexpected response");
        }
        setFailure(null);
        setLoaded({ scopeKey, queryKey: rawQuery, data });
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted || epoch !== epochRef.current) return;
        if (err instanceof RequestError && err.status === 401) {
          clearDevice();
          window.location.replace(
            `/sign-in?returnTo=${encodeURIComponent(buildAuditHref(urlFilters))}`,
          );
          return;
        }
        setLoaded(null);
        setFailure({
          scopeKey,
          queryKey: rawQuery,
          status: err instanceof RequestError ? err.status : null,
          code: err instanceof RequestError ? err.message : "failed",
        });
      }
    }

    void run();
    return () => {
      controller.abort();
      epochRef.current += 1;
    };
  }, [canManage, session.id, scopeKey, rawQuery, urlFilters, refreshTick]);

  const auditPage =
    loaded && loaded.scopeKey === scopeKey && loaded.queryKey === rawQuery ? loaded.data : null;
  const activeError =
    failure && failure.scopeKey === scopeKey && failure.queryKey === rawQuery ? failure : null;
  const isLoading = canManage && !auditPage && !activeError;

  const actionOptions = useMemo(() => {
    const names = new Set<string>(auditPage?.actions ?? []);
    if (draft.action && ACTION_PATTERN.test(draft.action)) {
      names.add(draft.action);
    }
    return Array.from(names).sort();
  }, [auditPage?.actions, draft.action]);

  const hasActiveFilters = Boolean(
    urlFilters.action ||
      urlFilters.outcome ||
      urlFilters.status ||
      urlFilters.operator_id ||
      urlFilters.target_user_id ||
      urlFilters.target_session_id ||
      urlFilters.restaurant_id ||
      urlFilters.date_from ||
      urlFilters.date_to ||
      urlFilters.page !== "1",
  );

  const columns: readonly DataTableColumn<StaffAuditEvent>[] = useMemo(
    () => [
      {
        key: "event",
        header: en ? "Event" : "الحدث",
        rowHeader: true,
        priority: "primary",
        cell: row => (
          <div data-audit-id={String(row.id)}>
            <div>
              <LtrValue mono>{row.action}</LtrValue>
            </div>
            <div>
              <LtrValue mono>{formatUtcTimestamp(row.created_at)}</LtrValue>
            </div>
            <StatusBadge tone={row.outcome === "success" ? "success" : "error"}>
              <LtrValue mono>{`HTTP ${row.status}`}</LtrValue>
            </StatusBadge>
          </div>
        ),
      },
      {
        key: "actor",
        header: en ? "Actor" : "المنفّذ",
        priority: "primary",
        cell: row =>
          row.operator_id !== null ? (
            <span>
              {en ? "User" : "مستخدم"} <LtrValue mono>{`#${row.operator_id}`}</LtrValue>
            </span>
          ) : (
            <span>—</span>
          ),
      },
      {
        key: "target",
        header: en ? "Target" : "الهدف",
        priority: "primary",
        cell: row => {
          const hasAny =
            row.restaurant_id !== null ||
            row.target_user_id !== null ||
            row.target_session_id !== null;
          if (!hasAny) return <span>—</span>;
          return (
            <div>
              {row.restaurant_id !== null && (
                <div>
                  {en ? "Restaurant " : "مطعم "}
                  {canOpenRestaurants ? (
                    <Link
                      className={styles.tableLink}
                      href={`/admin/restaurants/${encodeURIComponent(row.restaurant_id)}`}
                    >
                      <LtrValue mono>{row.restaurant_id}</LtrValue>
                    </Link>
                  ) : (
                    <LtrValue mono>{row.restaurant_id}</LtrValue>
                  )}
                </div>
              )}
              {row.target_user_id !== null && (
                <div>
                  {en ? "User " : "مستخدم "}
                  <LtrValue mono>{`#${row.target_user_id}`}</LtrValue>
                </div>
              )}
              {row.target_session_id !== null && (
                <div>
                  {en ? "Session " : "جلسة "}
                  <LtrValue mono>{`#${row.target_session_id}`}</LtrValue>
                </div>
              )}
            </div>
          );
        },
      },
      {
        key: "before",
        header: en ? "Before" : "قبل",
        priority: "secondary",
        dir: "ltr",
        cell: row => renderEntries(row.before),
      },
      {
        key: "after",
        header: en ? "After" : "بعد",
        priority: "secondary",
        dir: "ltr",
        cell: row => renderEntries(row.after),
      },
      {
        key: "reason",
        header: en ? "Reason" : "السبب",
        priority: "secondary",
        cell: row => (row.reason ? <span dir="auto">{row.reason}</span> : <span>—</span>),
      },
    ],
    [en, canOpenRestaurants],
  );

  if (!canManage) {
    return (
      <AccessDeniedState
        title={en ? "Admin permission required" : "مطلوب صلاحية الإدارة"}
        description={
          en
            ? "Your platform role does not allow inspecting platform audit history."
            : "صلاحية المنصة الخاصة بك لا تسمح بالاطلاع على سجل تدقيق المنصة."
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
            {en ? "Platform audit history" : "سجل تدقيق المنصة"}
          </h2>
          <p className={baseStyles.cardDescription}>
            {en
              ? "Filter operator activity and trace each action to its actor, UTC time, target IDs, and outcome."
              : "صفِّ نشاط المشغّلين وتتبّع كل إجراء إلى المنفّذ والوقت (UTC) والأهداف والنتيجة."}
          </p>
        </div>
        <div className={styles.compactActions}>
          <Link className={styles.utilityLink} href="/admin">
            {en ? "Admin overview" : "لوحة الإدارة"}
          </Link>
          {/* Full-page navigation required for Django-proxied HTML (never RSC-prefetch). */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className={styles.utilityLink} href="/api/v1/staff/console/audit?legacy=1">
            {en ? "Legacy audit view" : "العرض الحالي للسجل"}
          </a>
        </div>
      </div>

      <FilterBar
        ariaLabel={en ? "Filter audit events" : "تصفية أحداث التدقيق"}
        applyLabel={en ? "Apply filter" : "تطبيق التصفية"}
        clearLabel={en ? "Clear" : "مسح"}
        summary={
          auditPage ? (
            <span className={styles.paginationInfo}>
              {en
                ? `${auditPage.total_count} matching event${auditPage.total_count === 1 ? "" : "s"}`
                : `عدد الأحداث المطابقة: ${auditPage.total_count}`}
            </span>
          ) : undefined
        }
        onSubmit={() => {
          router.push(
            buildAuditHref({
              ...draft,
              action: draft.action.trim(),
              status: draft.status.trim(),
              operator_id: draft.operator_id.trim(),
              target_user_id: draft.target_user_id.trim(),
              target_session_id: draft.target_session_id.trim(),
              restaurant_id: draft.restaurant_id.trim(),
              date_from: draft.date_from.trim(),
              date_to: draft.date_to.trim(),
              page: "1",
            }),
          );
        }}
        onReset={() => {
          setDraftOverride(null);
          router.push("/admin/audit");
        }}
      >
        <FilterField id={actionId} label={en ? "Action" : "الحدث"}>
          <select
            id={actionId}
            value={ACTION_PATTERN.test(draft.action) ? draft.action : ""}
            onChange={event => updateDraft({ action: event.target.value })}
          >
            <option value="">{en ? "All" : "الكل"}</option>
            {actionOptions.map(name => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField id={outcomeId} label={en ? "Outcome" : "النتيجة"}>
          <select
            id={outcomeId}
            value={
              draft.outcome === "" || draft.outcome === "success" || draft.outcome === "failed"
                ? draft.outcome
                : ""
            }
            onChange={event => updateDraft({ outcome: event.target.value })}
          >
            <option value="">{en ? "All" : "الكل"}</option>
            <option value="success">{en ? "Success" : "ناجح"}</option>
            <option value="failed">{en ? "Failed" : "فاشل"}</option>
          </select>
        </FilterField>

        <FilterField id={statusId} label={en ? "HTTP status" : "حالة HTTP"}>
          <input
            id={statusId}
            type="number"
            inputMode="numeric"
            min={100}
            max={599}
            dir="ltr"
            placeholder="200"
            value={draft.status}
            onChange={event => updateDraft({ status: event.target.value })}
          />
        </FilterField>

        <FilterField id={operatorIdInput} label={en ? "Actor user ID" : "معرّف المنفّذ"}>
          <input
            id={operatorIdInput}
            type="text"
            inputMode="numeric"
            dir="ltr"
            value={draft.operator_id}
            onChange={event => updateDraft({ operator_id: event.target.value })}
          />
        </FilterField>

        <FilterField id={targetUserIdInput} label={en ? "Target user ID" : "معرّف المستخدم الهدف"}>
          <input
            id={targetUserIdInput}
            type="text"
            inputMode="numeric"
            dir="ltr"
            value={draft.target_user_id}
            onChange={event => updateDraft({ target_user_id: event.target.value })}
          />
        </FilterField>

        <FilterField
          id={targetSessionIdInput}
          label={en ? "Target session ID" : "معرّف الجلسة الهدف"}
        >
          <input
            id={targetSessionIdInput}
            type="text"
            inputMode="numeric"
            dir="ltr"
            value={draft.target_session_id}
            onChange={event => updateDraft({ target_session_id: event.target.value })}
          />
        </FilterField>

        <FilterField id={restaurantIdInput} label={en ? "Restaurant UUID" : "معرّف المطعم (UUID)"}>
          <input
            id={restaurantIdInput}
            type="text"
            dir="ltr"
            value={draft.restaurant_id}
            onChange={event => updateDraft({ restaurant_id: event.target.value })}
          />
        </FilterField>

        <FilterField id={dateFromId} label={en ? "From date (UTC)" : "من تاريخ (UTC)"}>
          <input
            id={dateFromId}
            type="date"
            dir="ltr"
            value={draft.date_from}
            onChange={event => updateDraft({ date_from: event.target.value })}
          />
        </FilterField>

        <FilterField id={dateToId} label={en ? "To date (UTC)" : "إلى تاريخ (UTC)"}>
          <input
            id={dateToId}
            type="date"
            dir="ltr"
            value={draft.date_to}
            onChange={event => updateDraft({ date_to: event.target.value })}
          />
        </FilterField>

        <FilterField id={pageSizeId} label={en ? "Per page" : "في كل صفحة"}>
          <select
            id={pageSizeId}
            value={draft.page_size}
            onChange={event => updateDraft({ page_size: event.target.value })}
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
          label={en ? "Loading audit history…" : "جارٍ تحميل سجل التدقيق…"}
        />
      )}

      {activeError && activeError.status === 403 && (
        <AccessDeniedState
          title={en ? "Access denied" : "تم رفض الوصول"}
          description={
            en
              ? "You do not have admin permission to read platform audit logs."
              : "لا تملك صلاحية الإدارة لقراءة سجلات تدقيق المنصة."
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
            <Link className={styles.utilityLink} href="/admin/audit">
              {en ? "Reset filters" : "إعادة ضبط الفلاتر"}
            </Link>
          }
        >
          {errorMessage(activeError.code, en)}
        </NoticeBanner>
      )}

      {activeError && activeError.status !== 403 && activeError.status !== 400 && (
        <ErrorRetryState
          title={en ? "Unable to load audit history" : "تعذّر تحميل سجل التدقيق"}
          description={errorMessage(activeError.code, en)}
          errorCode={activeError.status ? String(activeError.status) : undefined}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={() => {
            setFailure(null);
            setRefreshTick(tick => tick + 1);
          }}
        />
      )}

      {auditPage && (
        <>
          <DataTable
            caption={en ? "Platform audit events" : "أحداث تدقيق المنصة"}
            columns={columns}
            rows={auditPage.items}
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
                  en ? "No matching audit events" : "لا توجد أحداث تدقيق مطابقة"
                }
                description={
                  hasActiveFilters
                    ? en
                      ? "Clear filters or return to page 1 to inspect other audit events."
                      : "امسح الفلاتر أو عد إلى الصفحة الأولى لعرض أحداث أخرى."
                    : en
                      ? "No activity has been recorded yet."
                      : "لا توجد أحداث مسجّلة بعد."
                }
                action={
                  hasActiveFilters ? (
                    <Link className={styles.utilityLink} href="/admin/audit">
                      {en ? "Clear filters" : "مسح الفلاتر"}
                    </Link>
                  ) : undefined
                }
              />
            }
          />

          {auditPage.total_pages > 1 && (
            <nav
              className={styles.paginationBar}
              aria-label={en ? "Audit pagination" : "التنقل بين صفحات سجل التدقيق"}
            >
              <div>
                {auditPage.has_previous ? (
                  <Link
                    className={styles.utilityLink}
                    href={buildAuditHref({
                      ...urlFilters,
                      page: String(auditPage.page - 1),
                    })}
                  >
                    {en ? "Newer events" : "أحداث أحدث"}
                  </Link>
                ) : (
                  <span className={styles.paginationInfo}>
                    {en ? "Newer events" : "أحداث أحدث"}
                  </span>
                )}
              </div>
              <p className={styles.paginationInfo}>
                <LtrValue mono>{`${auditPage.page} / ${auditPage.total_pages}`}</LtrValue>
              </p>
              <div>
                {auditPage.has_next ? (
                  <Link
                    className={styles.utilityLink}
                    href={buildAuditHref({
                      ...urlFilters,
                      page: String(auditPage.page + 1),
                    })}
                  >
                    {en ? "Older events" : "أحداث أقدم"}
                  </Link>
                ) : (
                  <span className={styles.paginationInfo}>
                    {en ? "Older events" : "أحداث أقدم"}
                  </span>
                )}
              </div>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
