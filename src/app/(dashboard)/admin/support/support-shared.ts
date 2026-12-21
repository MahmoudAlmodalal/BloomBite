import type { components } from "@/lib/api.generated";
import type { StatusTone } from "@/components/dashboard/detail";

export type CaseStatus = components["schemas"]["StaffSupportCaseStatus"];
export type CaseTopic = components["schemas"]["StaffSupportCaseTopic"];
export type CasePriority = components["schemas"]["StaffSupportCasePriority"];
export type CaseAssignment = components["schemas"]["StaffSupportCaseAssignmentFilter"];
export type CaseSort = components["schemas"]["StaffSupportCaseSort"];

export const DEFAULT_PAGE_SIZE = "25";
export const PAGE_SIZE_OPTIONS = ["10", "25", "50"] as const;

export const VALID_STATUSES: readonly CaseStatus[] = [
  "open",
  "investigating",
  "waiting_customer",
  "waiting_support",
  "escalated",
  "resolved",
  "closed",
];

export const VALID_TOPICS: readonly CaseTopic[] = [
  "missing_item",
  "wrong_order",
  "quality",
  "delivery_issue",
  "payment_refund",
  "other",
];

export const VALID_PRIORITIES: readonly CasePriority[] = ["normal", "high", "urgent"];
export const VALID_ASSIGNMENTS: readonly CaseAssignment[] = ["all", "mine", "unassigned"];
export const VALID_SORTS: readonly CaseSort[] = [
  "updated_desc",
  "updated_asc",
  "created_desc",
  "created_asc",
  "priority_desc",
];

export const CASE_REF_RE = /^SC-[A-F0-9]{8}$/;

export type QueueContext = {
  q?: string;
  status?: string;
  assignment?: string;
  topic?: string;
  escalated?: string;
  priority?: string;
  sort?: string;
  page?: string;
  page_size?: string;
};

export const SAFE_QUEUE_KEYS: readonly (keyof QueueContext)[] = [
  "q",
  "status",
  "assignment",
  "topic",
  "escalated",
  "priority",
  "sort",
  "page",
  "page_size",
];

export function extractQueueContext(params: URLSearchParams): QueueContext {
  const q = (params.get("q") ?? "").trim().slice(0, 24);
  const rawStatus = params.get("status") ?? "";
  const status = VALID_STATUSES.includes(rawStatus as CaseStatus) ? rawStatus : "";
  const rawAssignment = params.get("assignment") ?? "";
  const assignment = VALID_ASSIGNMENTS.includes(rawAssignment as CaseAssignment)
    ? rawAssignment
    : "";
  const rawTopic = params.get("topic") ?? "";
  const topic = VALID_TOPICS.includes(rawTopic as CaseTopic) ? rawTopic : "";
  const escalated = params.get("escalated") === "1" ? "1" : "";
  const rawPriority = params.get("priority") ?? "";
  const priority = VALID_PRIORITIES.includes(rawPriority as CasePriority) ? rawPriority : "";
  const rawSort = params.get("sort") ?? "";
  const sort = VALID_SORTS.includes(rawSort as CaseSort) ? rawSort : "";
  const rawPage = params.get("page") ?? "";
  const page = /^[1-9]\d{0,4}$/.test(rawPage) && Number(rawPage) <= 10_000 ? rawPage : "";
  const rawSize = params.get("page_size") ?? "";
  const page_size = (PAGE_SIZE_OPTIONS as readonly string[]).includes(rawSize) ? rawSize : "";
  return { q, status, assignment, topic, escalated, priority, sort, page, page_size };
}

function appendQueueParams(sp: URLSearchParams, ctx: QueueContext): void {
  if (ctx.q) sp.set("q", ctx.q);
  if (ctx.status) sp.set("status", ctx.status);
  if (ctx.assignment && ctx.assignment !== "all") sp.set("assignment", ctx.assignment);
  if (ctx.topic) sp.set("topic", ctx.topic);
  if (ctx.escalated === "1") sp.set("escalated", "1");
  if (ctx.priority) sp.set("priority", ctx.priority);
  if (ctx.sort && ctx.sort !== "updated_desc") sp.set("sort", ctx.sort);
  if (ctx.page && ctx.page !== "1") sp.set("page", ctx.page);
  if (ctx.page_size && ctx.page_size !== DEFAULT_PAGE_SIZE) sp.set("page_size", ctx.page_size);
}

export function buildQueueHref(ctx: QueueContext): string {
  const sp = new URLSearchParams();
  appendQueueParams(sp, ctx);
  const qs = sp.toString();
  return qs ? `/admin/support?${qs}` : "/admin/support";
}

export function buildDetailHref(reference: string, ctx: QueueContext): string {
  const sp = new URLSearchParams();
  sp.set("reference", reference);
  appendQueueParams(sp, ctx);
  return `/admin/support/detail?${sp.toString()}`;
}

export function statusTone(status: string): StatusTone {
  switch (status) {
    case "open":
      return "info";
    case "investigating":
      return "brand";
    case "waiting_customer":
    case "waiting_support":
      return "warning";
    case "escalated":
      return "error";
    case "resolved":
      return "success";
    case "closed":
    default:
      return "neutral";
  }
}

export function priorityTone(priority: string): StatusTone {
  if (priority === "urgent") return "error";
  if (priority === "high") return "warning";
  return "neutral";
}

export function statusOptionLabel(status: CaseStatus, en: boolean): string {
  const map: Record<CaseStatus, [string, string]> = {
    open: ["Open", "مفتوح"],
    investigating: ["Under investigation", "قيد التحقيق"],
    waiting_customer: ["Waiting for customer", "بانتظار رد العميل"],
    waiting_support: ["Waiting for support", "بانتظار فريق الدعم"],
    escalated: ["Escalated", "مصعّد"],
    resolved: ["Resolved", "تم الحل"],
    closed: ["Closed", "مغلق"],
  };
  return map[status][en ? 0 : 1];
}

export function topicOptionLabel(topic: CaseTopic, en: boolean): string {
  const map: Record<CaseTopic, [string, string]> = {
    missing_item: ["Missing item", "صنف مفقود"],
    wrong_order: ["Wrong order", "طلب غير مطابق"],
    quality: ["Food quality", "جودة الطعام"],
    delivery_issue: ["Delivery issue", "مشكلة في التوصيل"],
    payment_refund: ["Payment or refund", "الدفع أو الاسترداد"],
    other: ["Other", "أخرى"],
  };
  return map[topic][en ? 0 : 1];
}

export function priorityOptionLabel(priority: CasePriority, en: boolean): string {
  const map: Record<CasePriority, [string, string]> = {
    normal: ["Normal", "عادية"],
    high: ["High", "مرتفعة"],
    urgent: ["Urgent", "عاجلة"],
  };
  return map[priority][en ? 0 : 1];
}

export function sortOptionLabel(sort: CaseSort, en: boolean): string {
  const map: Record<CaseSort, [string, string]> = {
    updated_desc: ["Latest updated", "الأحدث تحديثًا"],
    updated_asc: ["Oldest updated", "الأقدم تحديثًا"],
    created_desc: ["Newest created", "الأحدث إنشاءً"],
    created_asc: ["Oldest created", "الأقدم إنشاءً"],
    priority_desc: ["Highest priority", "الأعلى أولوية"],
  };
  return map[sort][en ? 0 : 1];
}

export function eventTypeLabel(eventType: string, en: boolean): string {
  const map: Record<string, [string, string]> = {
    created: ["Case opened", "فتح الطلب"],
    assigned: ["Assigned", "إسناد الطلب"],
    reassigned: ["Reassigned", "إعادة إسناد"],
    investigating: ["Investigation started", "بدء التحقيق"],
    status_changed: ["Status changed", "تغيير الحالة"],
    escalated: ["Escalated", "تصعيد الطلب"],
    public_reply: ["Public reply", "رد عام للعميل"],
    customer_reply: ["Customer reply", "رد العميل"],
    internal_note: ["Internal note", "ملاحظة داخلية"],
    resolved: ["Resolved", "تم الحل"],
    reopened: ["Reopened", "إعادة فتح"],
    closed: ["Closed", "مغلق"],
  };
  return (map[eventType] ?? [eventType, eventType])[en ? 0 : 1];
}

export function localizedRestaurantName(
  names: Record<string, string> | undefined,
  slug: string,
  en: boolean,
): string {
  if (!names) return slug;
  const preferred = en ? names.en : names.ar;
  const fallback = en ? names.ar : names.en;
  return preferred || fallback || slug;
}

export function formatUtcTimestamp(iso: string): string {
  return iso.replace("T", " ").replace(/(?:\.\d+)?(?:\+00:00|Z)$/, "Z");
}

export function errorCodeFromBody(body: unknown): string {
  if (body && typeof body === "object" && "error" in body && typeof body.error === "string") {
    return body.error;
  }
  return "failed";
}

export function makeSubmissionKey(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}
