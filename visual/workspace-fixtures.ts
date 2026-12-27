import type { components } from "../src/lib/api.generated";
import {
  FIXED_NOW_ISO,
  RESTAURANT_IDS,
  type VisualApiResponse,
  type VisualLang,
  type VisualView,
} from "./fixtures";

export type WorkspaceVisualRole = "restaurant" | "driver";

export type WorkspaceVisualRouteOptions = VisualView & {
  role: WorkspaceVisualRole;
};

export const WORKSPACE_USER_ID = 77;
export const WORKSPACE_DRIVER_ID = 101;
export const WORKSPACE_RESTAURANT_GRANT_ID = 2;
export const WORKSPACE_DRIVER_GRANT_ID = 3;

export const WORKSPACE_ORDER_IDS = {
  awaiting: "22222222-2222-4222-8222-222222222201",
  preparing: "22222222-2222-4222-8222-222222222202",
  ready: "22222222-2222-4222-8222-222222222203",
} as const;

function emptyGrantFlags() {
  return {
    can_manage: false,
    operations: false,
    support: false,
    finance: false,
    cashier: false,
    provider_reconcile: false,
    settlement_prepare: false,
    settlement_review: false,
    payout_record: false,
    payout_reconcile: false,
  };
}

function createWorkspaceGrants(lang: VisualLang): components["schemas"]["Grant"][] {
  return [
    {
      id: WORKSPACE_RESTAURANT_GRANT_ID,
      role: "restaurant",
      restaurant_id: RESTAURANT_IDS.yasmin,
      restaurant_name:
        lang === "ar"
          ? "مطعم بيت الياسمين"
          : "Yasmin Heritage Kitchen",
      member_role: "owner",
      ...emptyGrantFlags(),
    },
    {
      id: WORKSPACE_DRIVER_GRANT_ID,
      role: "driver",
      restaurant_id: null,
      restaurant_name: null,
      member_role: "",
      ...emptyGrantFlags(),
    },
  ];
}

export function createWorkspaceSession({
  lang,
  theme,
  role,
}: WorkspaceVisualRouteOptions): components["schemas"]["Session"] {
  return {
    id: WORKSPACE_USER_ID,
    email: role === "driver" ? "driver.ops@bloombite.test" : "owner@yasmin-kitchen.test",
    name: lang === "ar" ? "سارة الحسن" : "Sara Al-Hasan",
    phone: "+970599200001",
    language: lang,
    theme,
    has_photo: false,
    grant_id: role === "driver" ? WORKSPACE_DRIVER_GRANT_ID : WORKSPACE_RESTAURANT_GRANT_ID,
    mfa_verified: false,
    grants: createWorkspaceGrants(lang),
  };
}

export function createWorkspaceScope({ lang, role }: Pick<WorkspaceVisualRouteOptions, "lang" | "role">) {
  const grants = createWorkspaceGrants(lang);
  const active = grants.find(grant => grant.role === role)!;
  return role === "restaurant" ? { ...active, member_count: 3 } : { ...active };
}

function createWorkspaceHours() {
  return {
    timezone: "Asia/Hebron",
    revision: 3,
    weekly: [
      { start: "09:00", end: "22:00" },
      { start: "09:00", end: "22:00" },
      { start: "09:00", end: "22:00" },
      { start: "09:00", end: "23:00" },
      { start: "12:00", end: "01:00" },
      { start: "00:00", end: "00:00" },
      null,
    ],
    exceptions: { "2026-12-25": null },
  };
}

function createWorkspaceStock() {
  return {
    items: [
      {
        id: "dish-wings",
        name: { en: "Crispy Chicken Wings", ar: "أجنحة دجاج مقرمشة" },
        in_stock: true,
      },
      {
        id: "dish-knafeh",
        name: { en: "Pistachio Knafeh", ar: "كنافة بالفستق" },
        in_stock: false,
      },
    ],
  };
}

function createWorkspaceOrders() {
  return [
    {
      id: WORKSPACE_ORDER_IDS.awaiting,
      reference: "BB-2026-1041",
      order_status: "awaiting_acceptance",
      delivery_status: "pending",
      payment_status: "cash_due",
      payment_method: "cod",
      fulfillment_mode: "platform",
      notes: "Extra garlic dip on the side.",
      lines: [
        {
          item_id: "dish-wings",
          quantity: 2,
          name: { en: "Crispy Chicken Wings", ar: "أجنحة دجاج مقرمشة" },
          choice_names: [{ en: "Spicy Sauce", ar: "صلصة حارة" }],
          amount: "46.00",
          currency: "ILS",
        },
        {
          item_id: "dish-fries",
          quantity: 1,
          name: { en: "Zaatar Fries", ar: "بطاطا بالزعتر" },
          amount: "8.50",
          currency: "ILS",
        },
      ],
      destination: {
        name: "Rami Khalil",
        address: "Al-Quds St 14, Apt 3",
        instructions: "Ring bell 3",
      },
      total: "54.50",
      currency: "ILS",
      prep_time_minutes: null,
      decline_reason: "",
      cancellation_requested_at: null,
      cancellation_request_reason: "",
      acceptance_deadline_at: "2026-12-20T12:10:00Z",
      created_at: "2026-12-20T11:58:00Z",
    },
    {
      id: WORKSPACE_ORDER_IDS.preparing,
      reference: "BB-2026-1040",
      order_status: "preparing",
      delivery_status: "assigned",
      payment_status: "paid",
      payment_method: "card",
      fulfillment_mode: "merchant",
      notes: "",
      lines: [
        {
          item_id: "dish-shawarma",
          quantity: 1,
          name: { en: "Family Shawarma Platter", ar: "طبق شاورما عائلي" },
          amount: "32.00",
          currency: "ILS",
        },
      ],
      destination: {
        name: "Lina Nasser",
        address: "Main Square 8",
      },
      total: "32.00",
      currency: "ILS",
      prep_time_minutes: 25,
      decline_reason: "",
      cancellation_requested_at: null,
      cancellation_request_reason: "",
      acceptance_deadline_at: null,
      created_at: "2026-12-20T11:40:00Z",
    },
    {
      id: WORKSPACE_ORDER_IDS.ready,
      reference: "BB-2026-1039",
      order_status: "ready",
      pickup_code: "4829",
      delivery_status: "assigned",
      payment_status: "paid",
      payment_method: "card",
      fulfillment_mode: "platform",
      notes: "",
      lines: [
        {
          item_id: "dish-mezze",
          quantity: 1,
          name: { en: "Levantine Mezze Box", ar: "صندوق مقبلات شامية" },
          amount: "28.75",
          currency: "ILS",
        },
      ],
      destination: {
        name: "Omar Darwish",
        address: "Cedar Ave 21",
      },
      total: "28.75",
      currency: "ILS",
      prep_time_minutes: 20,
      decline_reason: "",
      cancellation_requested_at: null,
      cancellation_request_reason: "",
      acceptance_deadline_at: null,
      created_at: "2026-12-20T11:25:00Z",
    },
  ];
}

function createWorkspaceAlerts(lang: VisualLang) {
  return [
    {
      id: `new-order:${WORKSPACE_ORDER_IDS.awaiting}`,
      kind: "new_order",
      order_id: WORKSPACE_ORDER_IDS.awaiting,
      reference: "BB-2026-1041",
      title: lang === "ar" ? "طلب جديد" : "New order",
      message:
        lang === "ar"
          ? "BB-2026-1041 · 54.50 ILS بانتظار القبول"
          : "BB-2026-1041 · 54.50 ILS awaiting acceptance",
      order_status: "awaiting_acceptance",
      fulfillment_mode: "platform",
      total: "54.50",
      currency: "ILS",
      created_at: "2026-12-20T11:58:00Z",
      expires_at: "2026-12-20T12:10:00Z",
    },
  ];
}

function createWorkspaceZones(lang: VisualLang) {
  return [
    {
      id: 1,
      name: lang === "ar" ? "البلدة القديمة" : "Old City",
      revision: 4,
      selected_mode: "merchant",
      options: [
        { mode: "platform", fee: "10.00", minimum_subtotal: "40.00", currency: "ILS" },
        { mode: "merchant", fee: "8.50", minimum_subtotal: "35.00", currency: "ILS" },
      ],
    },
    {
      id: 2,
      name: lang === "ar" ? "الحي الشرقي" : "East Quarter",
      revision: 1,
      selected_mode: "",
      options: [
        { mode: "platform", fee: "12.00", minimum_subtotal: "50.00", currency: "ILS" },
      ],
    },
  ];
}

function createWorkspaceBalance(searchParams: URLSearchParams) {
  const start = searchParams.get("start") ?? FIXED_NOW_ISO.slice(0, 10);
  const end = searchParams.get("end") ?? "";
  const currency = searchParams.get("currency");

  const allShifts = [
    {
      shift_date: "2026-12-20",
      currency: "ILS",
      trips_count: 2,
      delivery_earnings: "18.50",
      earnings_pending_count: 1,
      cash_collected: "145.00",
      cash_remitted: "100.00",
      cash_owed: "45.00",
      shortage: "12.00",
      disputed_amount: "0.00",
      trips: [
        {
          order_reference: "ORD-1001",
          delivery_earnings: "18.50",
          earnings_status: "posted",
          cash_owed: "20.00",
          disputed_amount: "0.00",
        },
        {
          order_reference: "ORD-1002",
          delivery_earnings: null,
          earnings_status: "pending_terms",
          cash_owed: "25.00",
          disputed_amount: "0.00",
        },
      ],
    },
    {
      shift_date: "2026-12-21",
      currency: "USD",
      trips_count: 1,
      delivery_earnings: "4.20",
      earnings_pending_count: 0,
      cash_collected: "34.30",
      cash_remitted: "0.00",
      cash_owed: "34.30",
      shortage: "0.00",
      disputed_amount: "5.00",
      trips: [
        {
          order_reference: "ORD-2001",
          delivery_earnings: "4.20",
          earnings_status: "posted",
          cash_owed: "34.30",
          disputed_amount: "5.00",
        },
      ],
    },
  ];

  const shifts = currency ? allShifts.filter(shift => shift.currency === currency) : allShifts;
  const totalsByCurrency: Record<string, Record<string, unknown>> = {};
  for (const shift of shifts) {
    totalsByCurrency[shift.currency] = {
      trips_count: shift.trips_count,
      delivery_earnings: shift.delivery_earnings,
      earnings_pending_count: shift.earnings_pending_count,
      cash_collected: shift.cash_collected,
      cash_remitted: shift.cash_remitted,
      cash_owed: shift.cash_owed,
      shortage: shift.shortage,
      disputed_amount: shift.disputed_amount,
    };
  }

  return {
    driver_id: WORKSPACE_DRIVER_ID,
    grant_id: WORKSPACE_DRIVER_GRANT_ID,
    timezone: "UTC",
    start,
    end,
    currency,
    shifts,
    totals_by_currency: totalsByCurrency,
  };
}

export function resolveWorkspaceVisualApiRoute(
  pathname: string,
  searchParams: URLSearchParams,
  options: WorkspaceVisualRouteOptions,
  method = "GET",
): VisualApiResponse | null {
  if (method !== "GET") return null;

  if (pathname === "/api/v1/auth/session") {
    return {
      status: 200,
      body: createWorkspaceSession(options) as unknown as Record<string, unknown>,
    };
  }

  if (pathname === "/api/v1/workspace") {
    return {
      status: 200,
      body: createWorkspaceScope(options) as unknown as Record<string, unknown>,
    };
  }

  if (pathname === "/api/v1/workspace/pause") {
    return { status: 200, body: { paused: false } };
  }

  if (pathname === "/api/v1/workspace/hours") {
    return { status: 200, body: createWorkspaceHours() };
  }

  if (pathname === "/api/v1/workspace/stock") {
    return { status: 200, body: createWorkspaceStock() };
  }

  if (pathname === "/api/v1/workspace/orders") {
    return { status: 200, body: { orders: createWorkspaceOrders() } };
  }

  if (pathname === "/api/v1/workspace/alerts") {
    return { status: 200, body: { alerts: createWorkspaceAlerts(options.lang) } };
  }

  if (pathname === "/api/v1/workspace/delivery") {
    return { status: 200, body: { zones: createWorkspaceZones(options.lang) } };
  }

  if (pathname === "/api/v1/delivery/balance") {
    return { status: 200, body: createWorkspaceBalance(searchParams) };
  }

  return null;
}
