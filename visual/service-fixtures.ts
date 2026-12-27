import type { components } from "../src/lib/api.generated";
import { FIXED_NOW_ISO, RESTAURANT_IDS, type VisualLang } from "./fixtures";

type Schema = components["schemas"];
const page = {
  page: 1, page_size: 25, total_pages: 1, total_count: 1, has_previous: false, has_next: false,
};
const order = {
  id: "22222222-2222-4222-8222-222222222201", reference: "BB-2026-1041",
  currency: "ILS", total: "142.50", order_status: "delivered", created_at: FIXED_NOW_ISO,
  restaurant_slug: "yasmin-kitchen",
  restaurant_name: { ar: "مطبخ الياسمين للمأكولات الفلسطينية", en: "Yasmin Kitchen" },
};
const agent = { id: 42, email: "ops.reviewer@bloombite.test" };
const ticket = {
  id: "44444444-4444-4444-8444-444444444401", reference: "SC-91ABA340",
};
const payment = {
  order_id: order.id, order_reference: order.reference, amount: "18.50", currency: order.currency,
  created_at: FIXED_NOW_ISO, updated_at: FIXED_NOW_ISO,
};

export function serviceResponses(lang: VisualLang) {
  const en = lang === "en";
  const missing = en ? "Missing side dish" : "طبق جانبي ناقص";
  const pending = en ? "Pending" : "قيد الانتظار";
  const message = {
    id: "44444444-4444-4444-8444-444444444411", author_role: "customer",
    author_label: en ? "Customer" : "العميل", visibility: "public", created_at: FIXED_NOW_ISO,
    body: en ? "The salad was missing from my order." : "وصل طلبي بدون السلطة.",
  } satisfies Schema["StaffSupportCaseMessage"];

  return {
    drivers: {
      ...page, current_user_id: agent.id, current_grant_id: 1,
      platform_enabled: true, merchant_enabled: true, status: "", fleet: "",
      items: [{
        id: 75, email: "rider@bloombite.test", revision: 3, state: "approved", approved: true,
        available: true, eligible: true, mode: "merchant", fleet_key: RESTAURANT_IDS.yasmin,
        fleet_slug: order.restaurant_slug, fleet_name_ar: order.restaurant_name.ar,
        fleet_name_en: order.restaurant_name.en, is_self: false,
      }],
      fleets: [{
        key: RESTAURANT_IDS.yasmin, mode: "merchant", slug: order.restaurant_slug,
        name_ar: order.restaurant_name.ar, name_en: order.restaurant_name.en,
        is_visible: true, enabled: true,
      }],
      links: {
        legacy_roster: "/api/v1/staff/console/drivers",
        dispatch_console: "/admin/delivery",
      },
    } satisfies Schema["StaffRosterDriverList"],

    refunds: {
      ...page, currencies: ["ILS"], summary: { total: 1, completed: 1, pending: 0, failed: 0 },
      filters: { q: "", reference: "", status: "", currency: "", sort: "updated_desc", page: 1, page_size: 25 },
      links: {
        legacy_console: "/api/v1/staff/console/refunds", ledger: "/admin/finance/ledger",
        finance_refunds: "/admin/support/finance-refunds", cash_reimbursements: "/admin/cash-reimbursements",
      },
      items: [{
        ...payment, id: "33333333-3333-4333-8333-333333333301", restaurant_id: RESTAURANT_IDS.yasmin,
        attempt_id: "33333333-3333-4333-8333-333333333311", masked_reference: "•••• 1452",
        claim: "RF-2026-1041", status: "completed", provider_status: "completed",
        order_payment_status: "partially_refunded", order_status: "delivered", reason: missing,
        evidence: "SC-91ABA340", actor_email: agent.email, is_system: false, line_allocations: [],
      }],
    } satisfies Schema["StaffRefundListResponse"],

    "cash-reimbursements": {
      ...page, filters: { q: "", status: "", reference: "", claim: "" },
      summary: { total: 1, completed: 0, pending: 1, failed: 0 },
      items: [{
        id: 71, claim: "CR-2026-1041", amount: payment.amount, currency: order.currency,
        reason: missing, status: "pending", status_label: pending, revision: 1, created_at: FIXED_NOW_ISO,
        order: {
          id: order.id, reference: order.reference, total: order.total, currency: order.currency,
          order_status: "delivered", payment_method: "cash_on_delivery", payment_status: "paid",
          reserved_amount: payment.amount, cash_collected: order.total, available_amount: "124.00",
          has_promotion: false, promotion_code: null, line_count: 3,
        },
        events: [{
          id: 72, created_at: FIXED_NOW_ISO, actor_id: agent.id, actor_email: agent.email,
          status: "pending", status_label: pending, evidence: ticket.reference,
        }],
        allowed_actions: ["complete", "fail"], line_allocations: [], ledger_entry_reference: null,
        no_transfer_notice: true,
      }],
    } satisfies Schema["StaffCashReimbursementList"],

    "support-cases/detail": {
      ...ticket, status: "investigating", status_label: en ? "Investigating" : "قيد التحقيق",
      topic: "missing_item", topic_label: missing, subject: missing, locale: lang, order,
      initial_message: message, messages: [message], events: [],
      resolution_outcome: "", outcome_label: "", resolution_summary: "", resolved_at: null,
      reopened_at: null, reopen_count: 0, can_reply: true, can_reopen: false, created_at: FIXED_NOW_ISO,
      updated_at: FIXED_NOW_ISO, customer_id: 107, priority: "high", revision: 3,
      assigned_to: { id: agent.id, label: agent.email }, assigned_at: FIXED_NOW_ISO,
      escalated_to: "", escalated_label: "", escalated_at: null, escalation_reason: "",
      resolved_by: null, last_customer_reply_at: FIXED_NOW_ISO, last_support_reply_at: null,
      order_link_locked: false, can_link_order: true, permitted_orders: [{ ...order, is_linked: true }],
    } satisfies Schema["StaffSupportCaseDetail"],

    "support/refunds": {
      page: 1, has_next: false, requests: [{
        ...payment, id: "55555555-5555-4555-8555-555555555501", case_id: ticket.id,
        case_reference: ticket.reference, order_payment_method: "electronic", order_payment_status: "paid",
        order_total: order.total, remaining_refundable: order.total, eligible: true, claim: "RF-2026-1041",
        rationale: missing, status: "requested", revision: 1, escalation_key: "case-1041",
        requested_by: { id: 84, email: "support@bloombite.test" }, decided_by: null,
        decided_at: null, decision_evidence: "", confirmed_at: null, linked_record_id: null,
        linked_record_kind: null, events: [],
      }],
    } satisfies Schema["SupportRefundPage"],

    "support/refund-options": {
      cases: [{
        reference: ticket.reference, order_reference: order.reference, status: "investigating",
        currency: order.currency, remaining: order.total, order_total: order.total,
        eligible: true, payment_status: "paid", payment_method: "electronic",
      }],
    } satisfies Schema["SupportRefundOptions"],

    "review-reports": {
      ...page, status: "open", decisions: [],
      items: [{
        id: "66666666-6666-4666-8666-666666666601", review_id: "66666666-6666-4666-8666-666666666611",
        restaurant_slug: order.restaurant_slug, restaurant_name_en: order.restaurant_name.en,
        restaurant_name_ar: order.restaurant_name.ar, review_rating: 3,
        review_text: "Yasmin Kitchen · مطبخ الياسمين", review_status: "published", reason: "off_topic",
        details: en ? "The review repeats the restaurant name." : "يكرر التقييم اسم المطعم فقط.",
        reporter_type: "registered", status: "open", resolution: null, resolved_by_id: null,
        resolved_at: null, rationale: "", created_at: FIXED_NOW_ISO,
      }],
    } satisfies Schema["ReviewReportQueueResponse"],
  };
}
