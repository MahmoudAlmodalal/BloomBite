export type InboxLocale = "ar" | "en";
export type InboxFilter = "all" | "unread";

export type InboxEntry = {
  id: string;
  kind: string;
  message: string;
  order_id: string | null;
  case_reference: string | null;
  read: boolean;
  created_at: string;
};

const ORDER_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const KIND_LABELS: Record<string, { en: string; ar: string }> = {
  accepted: { en: "Order accepted", ar: "تم قبول الطلب" },
  order_accepted: { en: "Order accepted", ar: "تم قبول الطلب" },
  rejected: { en: "Order rejected", ar: "تم رفض الطلب" },
  declined: { en: "Order rejected", ar: "تم رفض الطلب" },
  order_rejected: { en: "Order rejected", ar: "تم رفض الطلب" },
  order_declined: { en: "Order rejected", ar: "تم رفض الطلب" },
  picked_up: { en: "Picked up", ar: "تم الاستلام" },
  order_picked_up: { en: "Picked up", ar: "تم الاستلام" },
  delivered: { en: "Delivered", ar: "تم التوصيل" },
  order_delivered: { en: "Delivered", ar: "تم التوصيل" },
  cancelled: { en: "Order cancelled", ar: "تم إلغاء الطلب" },
  order_cancelled: { en: "Order cancelled", ar: "تم إلغاء الطلب" },
  cancellation_requested: { en: "Cancellation requested", ar: "طُلب الإلغاء" },
  refund_pending: { en: "Refund pending", ar: "طلب استرداد قيد الانتظار" },
  refund_requested: { en: "Refund requested", ar: "طُلب الاسترداد" },
  refund_failed: { en: "Refund failed", ar: "تعذّر الاسترداد" },
  refund_confirmed: { en: "Refund confirmed", ar: "تم تأكيد الاسترداد" },
  refund_completed: { en: "Refund confirmed", ar: "تم تأكيد الاسترداد" },
  refunded: { en: "Refund confirmed", ar: "تم تأكيد الاسترداد" },
  refund_partial: { en: "Partially refunded", ar: "مسترد جزئيًا" },
  partially_refunded: { en: "Partially refunded", ar: "مسترد جزئيًا" },
  cash_reimbursement_pending: { en: "Cash reimbursement pending", ar: "تعويض نقدي قيد الانتظار" },
  cash_reimbursement_confirmed: { en: "Cash reimbursement confirmed", ar: "تم تأكيد التعويض النقدي" },
  cash_reimbursement_failed: { en: "Cash reimbursement failed", ar: "تعذّر التعويض النقدي" },
};

export function resolveInboxFilter(value: string | null | undefined): InboxFilter {
  return value === "unread" ? "unread" : "all";
}

export function inboxApiPath(locale: InboxLocale, filter: InboxFilter): string {
  return `account/inbox?locale=${encodeURIComponent(locale)}&filter=${encodeURIComponent(filter)}`;
}

export function isCanonicalOrderId(value: string | null | undefined): value is string {
  return typeof value === "string" && ORDER_UUID.test(value);
}

export function orderAlertHref(root: string, orderId: string | null): string | null {
  if (!isCanonicalOrderId(orderId)) return null;
  return `${root}/orders/${encodeURIComponent(orderId)}`;
}

export function decodeInboxEntries(payload: unknown): InboxEntry[] {
  if (!payload || typeof payload !== "object") return [];
  const rawEntries = (payload as { entries?: unknown }).entries;
  if (!Array.isArray(rawEntries)) return [];

  const byId = new Map<string, InboxEntry>();
  for (const row of rawEntries) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    if (
      typeof item.id !== "string" || !item.id ||
      typeof item.kind !== "string" ||
      typeof item.message !== "string" ||
      typeof item.read !== "boolean" ||
      typeof item.created_at !== "string"
    ) {
      continue;
    }
    const orderId = isCanonicalOrderId(item.order_id as string | null) ? (item.order_id as string) : null;
    const caseReference = typeof item.case_reference === "string" && item.case_reference.length > 0
      ? item.case_reference
      : null;

    const existing = byId.get(item.id);
    if (existing) {
      if (item.read && !existing.read) {
        byId.set(item.id, { ...existing, read: true });
      }
      continue;
    }
    byId.set(item.id, {
      id: item.id,
      kind: item.kind,
      message: item.message,
      order_id: orderId,
      case_reference: caseReference,
      read: item.read,
      created_at: item.created_at,
    });
  }
  return Array.from(byId.values());
}

export function inboxKindLabel(kind: string, locale: InboxLocale): string {
  const normalized = kind.trim().toLowerCase().replaceAll("-", "_");
  const mapped = KIND_LABELS[normalized];
  if (mapped) return mapped[locale];
  return locale === "en" ? "Update" : "تحديث";
}
