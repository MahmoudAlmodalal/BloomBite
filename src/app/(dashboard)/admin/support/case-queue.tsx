"use client";

import Link from "next/link";
import createClient from "openapi-fetch";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { components, paths } from "@/lib/api.generated";
import { clearDevice } from "@/components/identity/api";
import {
  AccessDeniedState,
  DataTable,
  EmptyState,
  ErrorRetryState,
  FilterBar,
  FilterField,
  LoadingState,
  LtrValue,
  StatusBadge,
  useAdminShell,
  type DataTableColumn,
} from "@/components/dashboard";
import { isAbortError, RequestError } from "@/components/dashboard/api";
import baseStyles from "@/components/dashboard/dashboard.module.css";
import styles from "@/components/dashboard/shell-views.module.css";
import { Button } from "@/components/ui/button";
import {
  buildDetailHref,
  buildQueueHref,
  DEFAULT_PAGE_SIZE,
  errorCodeFromBody,
  extractQueueContext,
  formatUtcTimestamp,
  PAGE_SIZE_OPTIONS,
  priorityOptionLabel,
  priorityTone,
  sortOptionLabel,
  statusOptionLabel,
  statusTone,
  topicOptionLabel,
  VALID_PRIORITIES,
  VALID_SORTS,
  VALID_STATUSES,
  VALID_TOPICS,
  type CasePriority,
  type CaseSort,
  type CaseStatus,
  type CaseTopic,
  type QueueContext,
} from "./support-shared";

type QueuePage = components["schemas"]["StaffSupportCaseQueuePage"];
type QueueItem = components["schemas"]["StaffSupportCaseQueueItem"];

const client = createClient<paths>({
  baseUrl: "/api/v1",
  credentials: "same-origin",
  cache: "no-store",
});

function queueErrorText(code: string, en: boolean): string {
  const map: Record<string, [string, string]> = {
    invalid_status: ["Invalid status filter.", "فلتر الحالة غير صالح."],
    invalid_assignment: ["Invalid assignment filter.", "فلتر الإسناد غير صالح."],
    invalid_topic: ["Invalid topic filter.", "فلتر الموضوع غير صالح."],
    invalid_escalated: ["Invalid escalation filter.", "فلتر التصعيد غير صالح."],
    invalid_priority: ["Invalid priority filter.", "فلتر الأولوية غير صالح."],
    invalid_sort: ["Invalid sort order.", "خيار الترتيب غير صالح."],
    invalid_page: ["Invalid page number.", "رقم الصفحة غير صالح."],
    invalid_page_size: ["Invalid page size (1 to 50).", "حجم الصفحة يجب أن يكون بين 1 و50."],
    invalid_query: ["Unsupported filter parameters.", "معاملات التصفية غير مدعومة."],
  };
  return (map[code] ?? [
    "Unable to load support cases right now.",
    "تعذّر تحميل طلبات الدعم حاليًا.",
  ])[en ? 0 : 1];
}

export function CaseQueue() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { session, overview, activeGrant, reads, en } = useAdminShell();

  const refInputId = useId();
  const statusId = useId();
  const assignmentId = useId();
  const topicId = useId();
  const escalatedId = useId();
  const priorityId = useId();
  const sortId = useId();
  const pageSizeId = useId();

  const canSupport = overview.capabilities.support;
  const scopeKey = `${session.id}:${activeGrant.id}`;

  const rawSearch = searchParams.toString();
  const context = useMemo(() => extractQueueContext(new URLSearchParams(rawSearch)), [rawSearch]);
  const cleanHref = useMemo(() => buildQueueHref(context), [context]);

  // Scrub unknown or sensitive query params while preserving safe GET context.
  useEffect(() => {
    const current = window.location.pathname + window.location.search;
    if (rawSearch && current !== cleanHref) {
      window.history.replaceState(null, "", cleanHref);
    }
  }, [rawSearch, cleanHref]);

  const [draft, setDraft] = useState<{ forKey: string; values: QueueContext } | null>(null);
  const queryKey = cleanHref;
  const activeDraft = draft && draft.forKey === queryKey ? draft.values : context;

  const [refreshTick, setRefreshTick] = useState(0);
  const [loaded, setLoaded] = useState<{
    scopeKey: string;
    queryKey: string;
    data: QueuePage;
  } | null>(null);
  const [failure, setFailure] = useState<{
    scopeKey: string;
    queryKey: string;
    status: number | null;
    code: string;
  } | null>(null);

  const epochRef = useRef(0);

  useEffect(() => {
    if (!canSupport || (rawSearch && "/admin/support?" + rawSearch !== cleanHref)) return;
    const controller = new AbortController();
    const epoch = ++epochRef.current;

    const query: Record<string, string> = {};
    if (context.q) query.q = context.q;
    if (context.status) query.status = context.status;
    if (context.assignment && context.assignment !== "all") query.assignment = context.assignment;
    if (context.topic) query.topic = context.topic;
    if (context.escalated === "1") query.escalated = "1";
    if (context.priority) query.priority = context.priority;
    if (context.sort && context.sort !== "updated_desc") query.sort = context.sort;
    if (context.page && context.page !== "1") query.page = context.page;
    if (context.page_size && context.page_size !== DEFAULT_PAGE_SIZE) {
      query.page_size = context.page_size;
    }

    const resourceKey = `support-cases:${queryKey}`;

    async function run() {
      try {
        const data = await reads.read(
          scopeKey,
          resourceKey,
          async signal => {
            const { data: body, error, response } = await client.GET("/staff/support-cases", {
              params: {
                query: query as paths["/staff/support-cases"]["get"]["parameters"]["query"],
              },
              headers: { "X-Identity-ID": String(session.id) },
              signal,
            });
            if (!response.ok) {
              throw new RequestError(response.status, errorCodeFromBody(error));
            }
            if (!body) throw new Error("Unexpected response");
            return body;
          },
          controller.signal,
        );
        if (controller.signal.aborted || epoch !== epochRef.current) return;
        setFailure(null);
        setLoaded({ scopeKey, queryKey, data });
      } catch (err) {
        if (isAbortError(err) || controller.signal.aborted || epoch !== epochRef.current) return;
        if (err instanceof RequestError && err.status === 401) {
          clearDevice();
          window.location.replace(`/sign-in?returnTo=${encodeURIComponent(cleanHref)}`);
          return;
        }
        setLoaded(null);
        setFailure({
          scopeKey,
          queryKey,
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
  }, [canSupport, reads, scopeKey, session.id, rawSearch, context, queryKey, cleanHref, refreshTick]);

  const queue =
    loaded && loaded.scopeKey === scopeKey && loaded.queryKey === queryKey ? loaded.data : null;
  const activeError =
    failure && failure.scopeKey === scopeKey && failure.queryKey === queryKey ? failure : null;
  const isLoading = canSupport && !queue && !activeError;

  const updateDraft = (patch: Partial<QueueContext>) => {
    setDraft({ forKey: queryKey, values: { ...activeDraft, ...patch } });
  };

  const applyFilters = () => {
    const target = buildQueueHref({ ...activeDraft, page: "1" });
    setDraft(null);
    router.push(target);
  };

  const clearFilters = () => {
    setDraft(null);
    router.push("/admin/support");
  };

  const goToPage = (pageNum: number) => {
    const target = buildQueueHref({ ...context, page: String(pageNum) });
    setDraft(null);
    router.push(target);
  };

  const columns: readonly DataTableColumn<QueueItem>[] = useMemo(
    () => [
      {
        key: "reference",
        header: en ? "Case" : "المرجع",
        rowHeader: true,
        priority: "primary",
        dir: "ltr",
        cell: row => (
          <Link className={styles.tableLink} href={buildDetailHref(row.reference, context)}>
            <LtrValue mono>{row.reference}</LtrValue>
          </Link>
        ),
      },
      {
        key: "order",
        header: en ? "Order" : "الطلب",
        priority: "primary",
        dir: "ltr",
        cell: row => <LtrValue mono>{row.order_reference}</LtrValue>,
      },
      {
        key: "topic",
        header: en ? "Topic" : "الموضوع",
        priority: "secondary",
        cell: row => row.topic_label,
      },
      {
        key: "priority",
        header: en ? "Priority" : "الأولوية",
        priority: "secondary",
        cell: row => (
          <StatusBadge tone={priorityTone(row.priority)}>
            {priorityOptionLabel(row.priority, en)}
          </StatusBadge>
        ),
      },
      {
        key: "status",
        header: en ? "Status" : "الحالة",
        priority: "primary",
        cell: row => (
          <StatusBadge tone={statusTone(row.status)}>{row.status_label}</StatusBadge>
        ),
      },
      {
        key: "escalated",
        header: en ? "Escalated" : "التصعيد",
        priority: "secondary",
        cell: row =>
          row.escalated_label ? (
            <StatusBadge tone="error">{row.escalated_label}</StatusBadge>
          ) : (
            <span aria-hidden="true">—</span>
          ),
      },
      {
        key: "assignee",
        header: en ? "Assignee" : "المسؤول",
        priority: "secondary",
        cell: row =>
          row.assigned_to ? (
            <LtrValue>{row.assigned_to.label}</LtrValue>
          ) : (
            <span>{en ? "Unassigned" : "غير مسند"}</span>
          ),
      },
      {
        key: "updated",
        header: en ? "Updated" : "آخر تحديث",
        priority: "secondary",
        dir: "ltr",
        cell: row => (
          <time dateTime={row.updated_at}>
            <LtrValue mono>{formatUtcTimestamp(row.updated_at)}</LtrValue>
          </time>
        ),
      },
    ],
    [context, en],
  );

  if (!canSupport || activeError?.status === 403) {
    return (
      <AccessDeniedState
        title={en ? "Support permission required" : "مطلوب صلاحية الدعم"}
        description={
          en
            ? "Your platform role does not allow viewing support cases."
            : "صلاحية المنصة الخاصة بك لا تسمح بعرض طلبات الدعم."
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
          <h2 className={baseStyles.cardTitle}>{en ? "Support cases" : "طلبات الدعم"}</h2>
          <p className={baseStyles.cardDescription}>
            {en
              ? "Filter, sort, and inspect customer support cases while keeping your queue position."
              : "صفِّ ورتّب وافحص طلبات الدعم مع الحفاظ على موضعك في القائمة."}
          </p>
        </div>
        <div className={styles.compactActions}>
          <Link className={styles.utilityLink} href="/admin">
            {en ? "Back to admin overview" : "العودة إلى لوحة الإدارة"}
          </Link>
          {/* Full-page navigation required for Django-proxied HTML (never RSC-prefetch). */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a className={styles.utilityLink} href="/api/v1/staff/console/cases?legacy=1">
            {en ? "Legacy console" : "اللوحة الحالية"}
          </a>
        </div>
      </div>

      <FilterBar
        ariaLabel={en ? "Filter support cases" : "تصفية طلبات الدعم"}
        applyLabel={en ? "Apply" : "تطبيق"}
        clearLabel={en ? "Clear" : "مسح"}
        busy={isLoading}
        onSubmit={applyFilters}
        onReset={clearFilters}
        summary={
          queue && (
            <p className={styles.paginationInfo}>
              {en
                ? `${queue.total_count} matching case(s)`
                : `${queue.total_count} طلب مطابق`}
            </p>
          )
        }
      >
        <FilterField id={refInputId} label={en ? "Case reference" : "مرجع الطلب"}>
          <input
            id={refInputId}
            type="text"
            dir="ltr"
            maxLength={24}
            placeholder="SC-1A2B3C4D"
            value={activeDraft.q ?? ""}
            onChange={event => updateDraft({ q: event.target.value })}
          />
        </FilterField>

        <FilterField id={statusId} label={en ? "Status" : "الحالة"}>
          <select
            id={statusId}
            value={activeDraft.status ?? ""}
            onChange={event => updateDraft({ status: event.target.value as CaseStatus | "" })}
          >
            <option value="">{en ? "All statuses" : "جميع الحالات"}</option>
            {VALID_STATUSES.map(value => (
              <option key={value} value={value}>
                {statusOptionLabel(value, en)}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField id={assignmentId} label={en ? "Assignment" : "الإسناد"}>
          <select
            id={assignmentId}
            value={activeDraft.assignment || "all"}
            onChange={event => updateDraft({ assignment: event.target.value })}
          >
            <option value="all">{en ? "All cases" : "كل الطلبات"}</option>
            <option value="mine">{en ? "Assigned to me" : "المسندة إليّ"}</option>
            <option value="unassigned">{en ? "Unassigned" : "غير مسندة"}</option>
          </select>
        </FilterField>

        <FilterField id={topicId} label={en ? "Topic" : "الموضوع"}>
          <select
            id={topicId}
            value={activeDraft.topic ?? ""}
            onChange={event => updateDraft({ topic: event.target.value as CaseTopic | "" })}
          >
            <option value="">{en ? "All topics" : "جميع المواضيع"}</option>
            {VALID_TOPICS.map(value => (
              <option key={value} value={value}>
                {topicOptionLabel(value, en)}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField id={priorityId} label={en ? "Priority" : "الأولوية"}>
          <select
            id={priorityId}
            value={activeDraft.priority ?? ""}
            onChange={event => updateDraft({ priority: event.target.value as CasePriority | "" })}
          >
            <option value="">{en ? "All priorities" : "كل الأولويات"}</option>
            {VALID_PRIORITIES.map(value => (
              <option key={value} value={value}>
                {priorityOptionLabel(value, en)}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField id={escalatedId} label={en ? "Escalation" : "التصعيد"}>
          <select
            id={escalatedId}
            value={activeDraft.escalated ?? ""}
            onChange={event => updateDraft({ escalated: event.target.value })}
          >
            <option value="">{en ? "All" : "الكل"}</option>
            <option value="1">{en ? "Escalated only" : "المصعّدة فقط"}</option>
          </select>
        </FilterField>

        <FilterField id={sortId} label={en ? "Sort order" : "الترتيب"}>
          <select
            id={sortId}
            value={activeDraft.sort || "updated_desc"}
            onChange={event => updateDraft({ sort: event.target.value as CaseSort })}
          >
            {VALID_SORTS.map(value => (
              <option key={value} value={value}>
                {sortOptionLabel(value, en)}
              </option>
            ))}
          </select>
        </FilterField>

        <FilterField id={pageSizeId} label={en ? "Rows per page" : "عدد الصفوف"}>
          <select
            id={pageSizeId}
            value={activeDraft.page_size || DEFAULT_PAGE_SIZE}
            onChange={event => updateDraft({ page_size: event.target.value })}
          >
            {PAGE_SIZE_OPTIONS.map(value => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </FilterField>
      </FilterBar>

      {isLoading && (
        <LoadingState
          rows={4}
          label={en ? "Loading support cases…" : "جارٍ تحميل طلبات الدعم…"}
        />
      )}

      {!isLoading && activeError && (
        <ErrorRetryState
          title={en ? "Unable to load support cases" : "تعذّر تحميل طلبات الدعم"}
          description={queueErrorText(activeError.code, en)}
          errorCode={activeError.status ? String(activeError.status) : undefined}
          retryLabel={en ? "Retry" : "إعادة المحاولة"}
          onRetry={() => {
            reads.invalidate(scopeKey, `support-cases:${queryKey}`);
            setRefreshTick(tick => tick + 1);
          }}
        />
      )}

      {!isLoading && queue && (
        <>
          <DataTable
            caption={en ? "Support cases" : "طلبات الدعم"}
            hideCaptionVisually
            mobileStacked
            columns={columns}
            rows={queue.items}
            getRowKey={row => row.id}
            emptyState={
              <EmptyState
                title={en ? "No matching support cases" : "لا توجد طلبات دعم مطابقة"}
                description={
                  en
                    ? "Try adjusting or clearing your filters to view more cases."
                    : "جرّب تعديل الفلاتر أو مسحها لعرض المزيد من الطلبات."
                }
                action={
                  <Button variant="secondary" size="md" width="content" onClick={clearFilters}>
                    {en ? "Reset filters" : "إعادة تعيين التصفية"}
                  </Button>
                }
              />
            }
          />

          {queue.total_pages > 1 && (
            <nav
              className={styles.paginationBar}
              aria-label={en ? "Pagination" : "ترقيم الصفحات"}
            >
              <p className={styles.paginationInfo}>
                {en
                  ? `Page ${queue.page} of ${queue.total_pages}`
                  : `الصفحة ${queue.page} من ${queue.total_pages}`}
              </p>
              <div className={styles.compactActions}>
                <Button
                  variant="outline"
                  size="md"
                  width="content"
                  disabled={!queue.has_previous}
                  onClick={() => goToPage(queue.page - 1)}
                >
                  {en ? "Previous" : "السابق"}
                </Button>
                <Button
                  variant="outline"
                  size="md"
                  width="content"
                  disabled={!queue.has_next}
                  onClick={() => goToPage(queue.page + 1)}
                >
                  {en ? "Next" : "التالي"}
                </Button>
              </div>
            </nav>
          )}
        </>
      )}
    </div>
  );
}
