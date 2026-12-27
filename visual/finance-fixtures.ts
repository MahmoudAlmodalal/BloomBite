import type { components } from "../src/lib/api.generated";
import { FIXED_NOW_ISO, RESTAURANT_IDS } from "./fixtures";

type Schema = components["schemas"];
export const restaurantName = { en: "Yasmin Grill", ar: "مشاوي الياسمين" };
const restaurant = {
  id: RESTAURANT_IDS.yasmin, slug: "yasmin", name_ar: restaurantName.ar, name_en: restaurantName.en,
};
const range = { start: "2026-12-01", end: "2026-12-21" };
const period = { ...range, timezone: "UTC" } as const;
const page = {
  page: 1, page_size: 25, total_count: 1, total_pages: 1, has_next: false, has_previous: false,
};
const order = {
  order_reference: "BB-2026-1041", order_id: "22222222-2222-4222-8222-222222222222",
  currency: "ILS",
};
const links = {
  order_timeline: "/admin/orders?order_id=" + order.order_id,
  payment_timeline: "/admin/payments?reference=" + order.order_reference,
  ledger_order: "/admin/finance/ledger?order_id=" + order.order_id,
};
const entryId = "33333333-3333-4333-8333-333333333333";
const batchId = "44444444-4444-4444-8444-444444444444";
const zero = "0.00";
const zeroMap = {
  cash: zero, processor: zero, restaurant: zero, platform: zero, driver_amount: zero, commission: zero,
};
const adjustment = { ...zeroMap, restaurant: "-12.75", platform: "12.75" };
const cash = {
  cash_collected: "54.25", cash_remitted: zero, cash_owed: "54.25",
  shortage: zero, disputed_amount: zero, driver_earnings: "3.00",
};
const beneficiary = "Yasmin · دفعة 1041";
const filters = { ...range, currency: "ILS", reference: "" };
const ledger = {
  gross_sales: "51.25", discount_restaurant: zero, discount_platform: zero,
  fee_restaurant: zero, fee_platform: zero, fee_driver: "3.00", cash: "54.25",
  processor: zero, platform: "5.12", driver_amount: "3.00", refunds: zero,
  adjustments: zero, held_amount: zero, net_payable: "46.13",
};
const performance: Schema["FinancePerfBucket"] = {
  delivered_order_count: 1, posted_sales_count: 1, unposted_delivered_count: 0,
  cancellation_count: 0, cancellation_amount: zero, failed_order_count: 0, failed_amount: zero,
  payment_review_count: 0, entry_count: 1, gross_sales: "54.25", merchandise_subtotal: "51.25",
  delivery_fees: "3.00", discounts: zero, refunds: zero, adjustments: zero,
  cash: "54.25", processor: zero, restaurant_payable: "46.13", platform_revenue: "5.12",
  driver_earnings: "3.00", commission: "5.12", paid_out: zero, outstanding_balance: "46.13",
  eligible_balance: "46.13", held_amount: zero, unposted_held_amount: zero,
  reconciliation: {
    posted_sales_order_total: "54.25", sale_entries_total: "54.25", sales_delta: zero,
    unposted_delivered_total: zero, refund_entries_total: zero, adjustment_entries_total: zero,
    ledger_net_total: "54.25", ledger_distribution_total: "54.25", balance_delta: zero,
    math_balanced: true, has_exceptions: false, exception_count: 0,
  },
};

export const financeResponses = {
  "/staff/finance-history": {
    order: {
      id: order.order_id, reference: order.order_reference, restaurant_id: restaurant.id,
      restaurant_slug: restaurant.slug, restaurant_name_en: restaurant.name_en,
      restaurant_name_ar: restaurant.name_ar, order_status: "delivered", delivery_status: "delivered",
      payment_method: "electronic", payment_status: "paid", currency: "ILS",
      subtotal: "51.25", fee: "3.00", discount: "0.00", total: "54.25", created_at: FIXED_NOW_ISO,
    },
    order_events: [{
      id: 1, event_type: "stage_preparing", actor_role: "restaurant_kitchen", from_status: "accepted",
      to_status: "preparing", reason: "", created_at: "2026-12-20T11:35:00Z",
    }, {
      id: 2, event_type: "delivered", actor_role: "driver", from_status: "out_for_delivery",
      to_status: "delivered", reason: "", created_at: FIXED_NOW_ISO,
    }],
    payment_events: [{
      id: 1, kind: "created", outcome: "pending", needs_review: false, amount: "54.25", currency: "ILS",
      masked_reference: "", attempt_suffix: "1041", refund_suffix: null, created_at: "2026-12-20T11:29:00Z",
    }, {
      id: 2, kind: "callback", outcome: "paid", needs_review: false, amount: "54.25", currency: "ILS",
      masked_reference: "PAY-1041", attempt_suffix: "1041", refund_suffix: null, created_at: FIXED_NOW_ISO,
    }],
    cash_reimbursements: [], payment_events_truncated: false, order_events_truncated: false,
    cash_reimbursements_truncated: false, can_view_ledger: true,
    links: {
      ledger_order: links.ledger_order,
      legacy_ledger_order: "/api/v1/staff/console/ledger?order_id=" + order.order_id,
      legacy_history: "/api/v1/staff/console/finance-history?order=" + order.order_id,
    },
  } satisfies Schema["StaffFinanceHistoryResponse"],
  "/staff/terms": {
    terms: [{
      id: "55555555-5555-4555-8555-555555555555", restaurant_id: restaurant.id,
      restaurant_slug: restaurant.slug, status: "approved", revision: 2, currency: "ILS",
      commission_basis: "merchandise_subtotal", commission_rate_percent: "10.0000",
      delivery_responsibility: "fulfillment_mode", fee_allocation: "driver",
      discount_funding: "restaurant", discount_platform_share_percent: "0.0000",
      rounding_policy: "HALF_EVEN", effective_immediately: false, effective_from: FIXED_NOW_ISO,
      effective_to: null, payout_evidence_ref: "SIGN-1041", payout_evidence_note: "",
      payout_evidence_signed_off_by_id: 35, payout_evidence_signed_off_at: FIXED_NOW_ISO,
      created_by_id: 34, created_at: FIXED_NOW_ISO, updated_at: FIXED_NOW_ISO,
      last_reason: "Annual review", approved_by_id: 36, approved_at: FIXED_NOW_ISO,
    }],
    total_count: 1, truncated: false,
    summary: { total: 1, draft: 0, approved: 1, pending_signoff: 0 }, applicable: null,
    restaurants: [restaurant], currencies: ["ILS"],
    filters: { restaurant_id: "", currency: "", status: "", at: "" },
  } satisfies Schema["FinanceTermsListResponse"],
  "/staff/terms/orders": { orders: [] } satisfies Schema["FinanceTermsOrdersResponse"],
  "/staff/adjustments": {
    ...page, filters: { ...filters, order_id: "", restaurant_id: "", kind: "" },
    entries: [{
      ...order, ...adjustment, id: entryId, restaurant_id: restaurant.id, driver_id: 74,
      kind: "adjustment", reference: "ADJ-1041", original_id: null, posted_at: FIXED_NOW_ISO,
      actor_id: 34, reason: "Fee correction", evidence: "OPS-1041",
      clearance: { cash_verified: true, provider_verified: false, disputed: false },
      payout_eligible: true, hold_reason: "", links, channel: "adjustment",
      actor_email: "reviewer@example.test", original_reference: null, original_posted_at: null,
      prior_period_correction: false, unresolved_refund: false, history: [],
    }],
    totals_by_currency: { ILS: adjustment },
    breakdown_by_currency: {
      ILS: { processor_refunds: zeroMap, cash_reimbursements: zeroMap, staff_adjustments: adjustment },
    },
    balances_by_order: [], exceptions: [], pre_delivery_reversals: [],
  } satisfies Schema["FinanceAdjustmentListResponse"],
  "/staff/handovers": {
    ...page, filters: { ...filters, driver_id: "" }, totals_by_currency: { ILS: cash },
    orders: [{
      ...order, ...cash, restaurant_id: restaurant.id, driver_id: 74, driver_name: "سليم · Salim",
      shift_date: "2026-12-20", delivered_at: FIXED_NOW_ISO, earnings_status: "posted",
      handover_status: "pending", handovers: [], disputes: [], links,
      clearance: { cash_verified: false, provider_verified: false, disputed: false },
      payout_eligible: false, hold_reason: "cash_unverified",
    }],
  } satisfies Schema["StaffHandoverListResponse"],
  "/staff/provider-reconciliation": {
    ...page, total_count: 0, filters: { ...filters, status: "", record_type: "", report_id: "" },
    reports: [], records: [], unreported_expected: [{
      ...order, record_type: "payment", provider_reference: "PAY-1041", expected_amount: "54.25",
      created_at: FIXED_NOW_ISO, payout_eligible: false, hold_reason: "provider_unverified", links,
    }],
    totals_by_currency: {
      ILS: {
        expected_payments: "54.25", reported_payments: zero, expected_refunds: zero,
        reported_refunds: zero, expected_net: "54.25", reported_net: zero, variance: "-54.25",
        unresolved_count: 1, cross_currency_count: 0,
        counts: { matched: 0, missing: 1, duplicated: 0, mismatched: 0, disputed: 0, resolved: 0 },
      },
    },
    can_view_ledger: true, legacy_url: "/api/v1/staff/console/provider",
  } satisfies Schema["ProviderReconResponse"],
  "/staff/batches": {
    page: 1, has_next: false, filters: range, selected_batch: null, batches: [],
    preview: [{
      beneficiary_id: restaurant.id, beneficiary_type: "restaurant", beneficiary_label: beneficiary,
      currency: "ILS", eligible_total: "46.13", carry_in_total: zero,
      already_included_total: "12.75",
      already_included: [{
        ledger_entry_id: "33333333-3333-4333-8333-333333333334", order_reference: "BB-2026-1042",
        amount: "12.75", batch_id: batchId,
      }],
      excluded: {
        held_total: zero, disputed_total: "7.50", unreconciled_total: zero,
        entries: [{
          ledger_entry_id: "33333333-3333-4333-8333-333333333335", order_reference: "BB-2026-1043",
          amount: "7.50", hold_reason: "disputed",
        }],
      },
      eligible_entries: [{ ledger_entry_id: entryId, order_reference: order.order_reference, amount: "46.13" }],
    }],
  } satisfies Schema["BatchesList"],
  "/staff/payouts": {
    page: 1, has_next: false,
    batches: [{
      batch_id: batchId, reference: "TRANSFER-1041", beneficiary, currency: "ILS",
      ...range, recorded_at: "2026-12-20T11:40:00Z",
      outstanding: zero, recorded: "46.13", reconciled: zero, checked: false,
      recorded_by: 34, discrepancy: true, evidence: "BANK-1041",
      checks: [{ amount: "42.00", actor: 35, evidence: "BANK-1042", created_at: FIXED_NOW_ISO }],
    }],
  } satisfies Schema["PayoutsList"],
  "/workspace/statements": {
    restaurant, period: { ...period, cutoff: "[start, end)" }, currency: "ILS",
    totals: {
      ...ledger, discounts_total: zero, fees_total: "3.00", commissions: "5.12",
      commission_adjustments: zero, net_commissions: "5.12", net_total: "46.13",
      unposted_held_total: zero, entry_count: 1, unposted_held_count: 0,
    },
    unposted_held_orders: [], available_currencies: ["ILS"],
    rows: [{
      ...order, ...ledger, id: entryId, entry_reference: "SALE-1041", original_id: null,
      kind: "sale", payment_method: "cash_on_delivery", posted_at: FIXED_NOW_ISO,
      commission: "5.12", commission_memo: zero, restaurant_net: "46.13",
      payout_eligible: true, hold_reason: "",
    }],
    page: 1, has_next: false, has_previous: false,
    links: {
      html: "/api/v1/workspace/statements", json: "/api/v1/workspace/statements?format=json",
      csv: "/api/v1/workspace/statements?format=csv",
    },
  } satisfies Schema["RestaurantStatementList"],
  "/staff/performance": {
    period, filters: { ...filters, restaurant_id: "", order_id: "" },
    rows: [{
      ...performance, restaurant_id: restaurant.id, restaurant_slug: restaurant.slug,
      restaurant_name: restaurantName, currency: "ILS",
      drilldown_url: "/admin/finance/reports?restaurant_id=" + restaurant.id,
    }],
    totals_by_currency: { ILS: performance }, exceptions: [],
    restaurants: [{ id: restaurant.id, slug: restaurant.slug, name: restaurantName }], currencies: ["ILS"],
    legacy_url: "/api/v1/staff/console/performance",
    legacy_json_url: "/api/v1/staff/console/performance?format=json",
    export_url: "/api/v1/staff/performance/export",
  } satisfies Schema["FinancePerfResponse"],
};
