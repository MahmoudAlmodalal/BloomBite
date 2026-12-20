"use client";

import { api, serverCartResetEvent } from "@/components/identity/api";
import type { OrderStatus } from "./live-orders";

export type SupportLocale = "ar" | "en";

export type SupportTopic =
  | "missing_item"
  | "wrong_order"
  | "quality"
  | "delivery_issue"
  | "payment_refund"
  | "other";

export type SupportStatus =
  | "open"
  | "investigating"
  | "waiting_customer"
  | "waiting_support"
  | "escalated"
  | "resolved"
  | "closed";

export type SupportAuthorRole = "customer" | "support" | "system";

export type SupportResolutionOutcome =
  | ""
  | "resolved_with_info"
  | "customer_action_needed"
  | "order_issue_confirmed"
  | "no_fault_found"
  | "duplicate"
  | "referred_finance"
  | "other";

export type SupportCaseEvent = {
  id: string;
  event_type: string;
  actor_role: SupportAuthorRole;
  from_status: string;
  to_status: string;
  resolution_outcome: string;
  created_at: string;
};

export type SupportFaq = {
  id: string;
  topic: SupportTopic;
  relevant_statuses: OrderStatus[];
  question: string;
  answer: string;
};

export type SupportTopicOption = {
  value: SupportTopic;
  label: string;
};

export type SupportFaqsResponse = {
  locale: SupportLocale;
  faqs: SupportFaq[];
  topics: SupportTopicOption[];
};

export type SupportOrderSummary = {
  id: string;
  reference: string;
  restaurant_name: { en: string; ar: string };
  restaurant_slug: string;
  order_status: OrderStatus;
  total: string;
  currency: string;
  created_at: string;
};

export type SupportMessage = {
  id: string;
  author_role: SupportAuthorRole;
  body: string;
  created_at: string;
};

export type SupportCase = {
  id: string;
  reference: string;
  status: SupportStatus;
  topic: SupportTopic;
  subject: string;
  locale: SupportLocale;
  order: SupportOrderSummary;
  initial_message: SupportMessage | null;
  messages: SupportMessage[];
  events?: SupportCaseEvent[];
  resolution_outcome?: string;
  resolution_summary?: string;
  resolved_at: string | null;
  reopened_at?: string | null;
  reopen_count?: number;
  can_reply?: boolean;
  can_reopen?: boolean;
  created_at: string;
  updated_at: string;
  replayed?: boolean;
};

export type CaseMessageMutationPayload = {
  reference: string;
  body: string;
  submission_key: string;
};

export type CreateSupportCasePayload = {
  order_id: string;
  topic: SupportTopic;
  subject?: string;
  message: string;
  submission_key: string;
  locale: SupportLocale;
};

export const MAX_SUBJECT_LENGTH = 160;
export const MAX_MESSAGE_LENGTH = 2000;

const draftKeys = new Map<string, string>();

if (typeof window !== "undefined") {
  window.addEventListener(serverCartResetEvent, () => {
    draftKeys.clear();
  });
}

function randomKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `sup_${crypto.randomUUID()}`;
  }
  return `sup_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
}

export function submissionKeyForDraft(signature: string): string {
  const existing = draftKeys.get(signature);
  if (existing) return existing;
  const generated = randomKey();
  draftKeys.set(signature, generated);
  return generated;
}

export function clearSubmissionKeyForDraft(signature: string): void {
  draftKeys.delete(signature);
}

export function normalizeCaseReference(raw: string): string {
  return raw.trim().toUpperCase();
}

export async function fetchSupportFaqs(locale: SupportLocale): Promise<SupportFaqsResponse> {
  return api<SupportFaqsResponse>(`account/support/faqs?locale=${encodeURIComponent(locale)}`);
}

export async function fetchSupportCases(orderId?: string): Promise<SupportCase[]> {
  const query = orderId ? `?order=${encodeURIComponent(orderId)}` : "";
  const result = await api<{ cases: SupportCase[] }>(`account/support/cases${query}`);
  return result.cases;
}

export async function fetchSupportCase(reference: string): Promise<SupportCase> {
  const normalized = normalizeCaseReference(reference);
  return api<SupportCase>(`account/support/cases?reference=${encodeURIComponent(normalized)}`);
}

export async function createSupportCase(payload: CreateSupportCasePayload): Promise<SupportCase> {
  return api<SupportCase>("account/support/cases", payload);
}

export async function replySupportCase(payload: CaseMessageMutationPayload): Promise<SupportCase> {
  return api<SupportCase>("account/support/cases/reply", {
    ...payload,
    reference: normalizeCaseReference(payload.reference),
  });
}

export async function reopenSupportCase(payload: CaseMessageMutationPayload): Promise<SupportCase> {
  return api<SupportCase>("account/support/cases/reopen", {
    ...payload,
    reference: normalizeCaseReference(payload.reference),
  });
}

const statusLabels: Record<SupportStatus, { en: string; ar: string }> = {
  open: { en: "Open", ar: "مفتوح" },
  investigating: { en: "Under investigation", ar: "قيد التحقيق" },
  waiting_customer: { en: "Waiting for your reply", ar: "بانتظار ردك" },
  waiting_support: { en: "Waiting for support", ar: "بانتظار فريق الدعم" },
  escalated: { en: "Escalated for review", ar: "تم التصعيد للمراجعة" },
  resolved: { en: "Resolved", ar: "تم الحل" },
  closed: { en: "Closed", ar: "مغلق" },
};

const outcomeLabels: Record<string, { en: string; ar: string }> = {
  resolved_with_info: { en: "Resolved with explanation", ar: "تم الحل مع التوضيح" },
  customer_action_needed: { en: "Resolved with customer action", ar: "تم الحل بإجراء من العميل" },
  order_issue_confirmed: { en: "Order issue confirmed", ar: "تم تأكيد مشكلة الطلب" },
  no_fault_found: { en: "No fault found", ar: "لم يتم العثور على خطأ" },
  duplicate: { en: "Duplicate case", ar: "طلب مكرر" },
  referred_finance: { en: "Referred for refund/credit review", ar: "أُحيل لمراجعة الاسترداد أو الرصيد" },
  other: { en: "Resolved", ar: "تم الحل" },
};

const eventLabels: Record<string, { en: string; ar: string }> = {
  created: { en: "Case opened", ar: "تم فتح الطلب" },
  investigating: { en: "Investigation started", ar: "بدأ التحقيق" },
  status_changed: { en: "Status updated", ar: "تم تحديث الحالة" },
  escalated: { en: "Escalated for review", ar: "تم التصعيد للمراجعة" },
  public_reply: { en: "Support replied", ar: "ردّ فريق الدعم" },
  customer_reply: { en: "You replied", ar: "أرسلت ردًا" },
  resolved: { en: "Case resolved", ar: "تم حل الطلب" },
  reopened: { en: "Case reopened", ar: "تمت إعادة فتح الطلب" },
  closed: { en: "Case closed", ar: "تم إغلاق الطلب" },
};

const topicLabels: Record<SupportTopic, { en: string; ar: string }> = {
  missing_item: { en: "Missing item", ar: "صنف مفقود" },
  wrong_order: { en: "Wrong order", ar: "طلب غير مطابق" },
  quality: { en: "Food quality", ar: "جودة الطعام" },
  delivery_issue: { en: "Delivery issue", ar: "مشكلة في التوصيل" },
  payment_refund: { en: "Payment or refund", ar: "الدفع أو الاسترداد" },
  other: { en: "Other", ar: "أخرى" },
};

export function supportStatusLabel(status: SupportStatus | string, locale: SupportLocale): string {
  return statusLabels[status as SupportStatus]?.[locale] ?? status;
}

export function supportResolutionOutcomeLabel(outcome: string, locale: SupportLocale): string {
  return outcomeLabels[outcome]?.[locale] ?? outcome;
}

export function supportEventLabel(eventType: string, locale: SupportLocale): string {
  return eventLabels[eventType]?.[locale] ?? eventType;
}

export function supportTopicLabel(topic: SupportTopic, locale: SupportLocale): string {
  return topicLabels[topic]?.[locale] ?? topic;
}
