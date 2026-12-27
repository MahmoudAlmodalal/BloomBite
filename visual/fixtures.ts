import type { components } from "../src/lib/api.generated";

export type VisualLang = "ar" | "en";
export type VisualTheme = "light" | "dark";
export type VisualViewMode = "ready" | "empty" | "error";

export type VisualView = {
  lang: VisualLang;
  theme: VisualTheme;
};

export type VisualApiRouteOptions = VisualView & {
  overviewMode?: VisualViewMode;
  queueMode?: VisualViewMode;
  detailMode?: VisualViewMode;
  staffDenied?: boolean;
  resources?: Readonly<Record<string, Record<string, unknown>>>;
};

export type VisualApiResponse = {
  status: number;
  body: Record<string, unknown>;
};

export const FIXED_NOW_ISO = "2026-12-20T12:00:00Z";

export const VIEW_MATRIX: readonly VisualView[] = [
  { lang: "ar", theme: "light" },
  { lang: "ar", theme: "dark" },
  { lang: "en", theme: "light" },
  { lang: "en", theme: "dark" },
];

export const RESTAURANT_IDS = {
  yasmin: "11111111-1111-4111-8111-111111111101",
  oliveStone: "11111111-1111-4111-8111-111111111102",
  falafelHouse: "11111111-1111-4111-8111-111111111103",
  qudsShawarma: "11111111-1111-4111-8111-111111111104",
} as const;

/**
 * Opt-in visual mutation CSS injected only when VISUAL_REGRESSION_MUTATION=1.
 * Produces an obvious, localized layout and color shift so CI diff artifacts
 * are immediately readable during regression verification drills.
 */
export const MUTATION_CSS = `
main h1 {
  margin-inline-start: 28px !important;
  padding-block: 6px !important;
  padding-inline: 12px !important;
  border-inline-start: 6px solid #d946ef !important;
  background: rgba(217, 70, 239, 0.14) !important;
}
`;

export function isVisualMutationEnabled(env: Record<string, string | undefined>): boolean {
  return env.VISUAL_REGRESSION_MUTATION === "1";
}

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

export function createPlatformSession({ lang, theme }: VisualView): components["schemas"]["Session"] {
  const longRestaurantName =
    lang === "ar"
      ? "مطعم بيت الياسمين للمأكولات الشامية والمشويات الطازجة / Yasmin Heritage Grill"
      : "Yasmin Heritage Levantine Kitchen & Charcoal Grill / بيت الياسمين";

  return {
    id: 42,
    email: "ops.reviewer@bloombite.test",
    name: lang === "ar" ? "أحمد منصور" : "Ahmad Mansour",
    phone: "+970599100000",
    language: lang,
    theme,
    has_photo: false,
    grant_id: 1,
    mfa_verified: true,
    grants: [
      {
        id: 1,
        role: "platform",
        restaurant_id: null,
        restaurant_name: null,
        member_role: "",
        ...emptyGrantFlags(),
        can_manage: true,
        operations: true,
        support: true,
        finance: true,
        settlement_prepare: true,
        settlement_review: true,
      },
      {
        id: 2,
        role: "restaurant",
        restaurant_id: RESTAURANT_IDS.yasmin,
        restaurant_name: longRestaurantName,
        member_role: "owner",
        ...emptyGrantFlags(),
      },
      {
        id: 3,
        role: "driver",
        restaurant_id: null,
        restaurant_name: null,
        member_role: "",
        ...emptyGrantFlags(),
      },
      {
        id: 4,
        role: "customer",
        restaurant_id: null,
        restaurant_name: null,
        member_role: "",
        ...emptyGrantFlags(),
      },
    ],
  };
}

export function createAdminOverview(
  options: { empty?: boolean } = {},
): components["schemas"]["AdminOverview"] {
  if (options.empty) {
    return {
      rollout_groups: ["overview", "onboarding"],
      platform_dispatch_enabled: false,
      capabilities: {
        can_manage: false,
        operations: false,
        support: false,
        finance: false,
        platform_dispatch: false,
      },
      sections: [],
    };
  }

  return {
    rollout_groups: ["overview", "onboarding"],
    platform_dispatch_enabled: true,
    capabilities: {
      can_manage: true,
      operations: true,
      support: true,
      finance: true,
      platform_dispatch: true,
    },
    sections: [
      {
        key: "restaurants",
        group: "onboarding",
        href: "/admin/restaurants",
        legacy_href: "/api/v1/staff/console",
      },
      {
        key: "orders",
        group: "orders",
        href: "/admin/orders",
        legacy_href: "/api/v1/staff/console#orders",
      },
      {
        key: "cases",
        group: "support",
        href: "/admin/cases",
        legacy_href: "/api/v1/staff/console#cases",
      },
      {
        key: "batches",
        group: "finance_settlement",
        href: "/admin/settlements",
        legacy_href: "/api/v1/staff/console#batches",
      },
      {
        key: "ledger",
        group: "finance_core",
        href: "/admin/ledger",
        legacy_href: "/api/v1/staff/console#ledger",
      },
      {
        key: "audit",
        group: "platform_admin",
        href: "/admin/audit",
        legacy_href: "/api/v1/staff/console#audit",
      },
    ],
  };
}

function stateLabel(state: components["schemas"]["StaffRestaurantState"], lang: VisualLang): string {
  const labels: Record<components["schemas"]["StaffRestaurantState"], [string, string]> = {
    draft: ["Draft", "مسودة"],
    submitted: ["Submitted", "قيد المراجعة"],
    returned: ["Returned", "معادة للتعديل"],
    approved: ["Approved", "معتمدة"],
  };
  return labels[state][lang === "en" ? 0 : 1];
}

export function createRestaurantQueue(options: {
  lang: VisualLang;
  empty?: boolean;
}): components["schemas"]["StaffRestaurantQueue"] {
  const { lang, empty = false } = options;
  const states: components["schemas"]["StaffRestaurantStateOption"][] = (
    ["draft", "submitted", "returned", "approved"] as const
  ).map(value => ({ value, label: stateLabel(value, lang) }));

  if (empty) {
    return {
      items: [],
      page: 1,
      page_size: 30,
      total_count: 0,
      total_pages: 1,
      has_next: false,
      has_previous: false,
      state: "",
      states,
    };
  }

  const items: components["schemas"]["StaffRestaurantQueueItem"][] = [
    {
      id: RESTAURANT_IDS.yasmin,
      slug: "yasmin-heritage-levantine-kitchen-family-grill",
      name_en: "Yasmin Heritage Levantine Kitchen & Traditional Family Grill House",
      name_ar: "مطبخ بيت الياسمين للمأكولات الشامية التقليدية والوجبات العائلية",
      title:
        lang === "ar"
          ? "مطبخ بيت الياسمين للمأكولات الشامية التقليدية والوجبات العائلية"
          : "Yasmin Heritage Levantine Kitchen & Traditional Family Grill House",
      state: "submitted",
      state_label: stateLabel("submitted", lang),
      published: false,
      suspended: false,
      updated_at: "2026-12-20T09:15:00Z",
    },
    {
      id: RESTAURANT_IDS.oliveStone,
      slug: "olive-stone-artisan-bakery",
      name_en: "Olive Stone Artisan Bakery",
      name_ar: "مخبز الزيتون الحجري",
      title: lang === "ar" ? "مخبز الزيتون الحجري" : "Olive Stone Artisan Bakery",
      state: "approved",
      state_label: stateLabel("approved", lang),
      published: true,
      suspended: false,
      updated_at: "2026-12-19T16:40:00Z",
    },
    {
      id: RESTAURANT_IDS.falafelHouse,
      slug: "golden-falafel-house",
      name_en: "Golden Falafel House",
      name_ar: "بيت الفلافل الذهبي",
      title: lang === "ar" ? "بيت الفلافل الذهبي" : "Golden Falafel House",
      state: "returned",
      state_label: stateLabel("returned", lang),
      published: false,
      suspended: false,
      updated_at: "2026-12-18T11:05:00Z",
    },
    {
      id: RESTAURANT_IDS.qudsShawarma,
      slug: "modern-quds-shawarma",
      name_en: "Modern Quds Shawarma",
      name_ar: "شاورما القدس الحديثة",
      title: lang === "ar" ? "شاورما القدس الحديثة" : "Modern Quds Shawarma",
      state: "draft",
      state_label: stateLabel("draft", lang),
      published: false,
      suspended: true,
      updated_at: "2026-12-17T08:25:00Z",
    },
  ];

  return {
    items,
    page: 1,
    page_size: 4,
    total_count: 12,
    total_pages: 3,
    has_next: true,
    has_previous: false,
    state: "",
    states,
  };
}

export function createRestaurantDetail(options: {
  lang: VisualLang;
}): components["schemas"]["StaffRestaurantDetail"] {
  const { lang } = options;
  const id = RESTAURANT_IDS.yasmin;

  return {
    id,
    slug: "yasmin-heritage-levantine-kitchen-family-grill",
    title:
      lang === "ar"
        ? "مطبخ بيت الياسمين للمأكولات الشامية التقليدية والوجبات العائلية"
        : "Yasmin Heritage Levantine Kitchen & Traditional Family Grill House",
    state: "returned",
    state_label: stateLabel("returned", lang),
    revision: 7,
    published: false,
    suspended: false,
    pending_publication: true,
    reason:
      lang === "ar"
        ? "يرجى تحديث ساعات العمل وإضافة رسوم التوصيل للمنطقة الشرقية قبل إعادة الإرسال للمراجعة."
        : "Please update operating hours and configure delivery fees for the East zone before resubmitting for review.",
    warnings: [
      {
        code: "MISSING_DELIVERY_ZONE",
        label:
          lang === "ar"
            ? "لم يتم إعداد أي منطقة توصيل نشطة بعد."
            : "No active delivery zone has been configured yet.",
      },
      {
        code: "MISSING_COVER_PHOTO",
        label:
          lang === "ar"
            ? "صورة الغلاف مطلوبة قبل النشر للعملاء."
            : "A storefront cover photo is required before publication.",
      },
    ],
    name_en: "Yasmin Heritage Levantine Kitchen & Traditional Family Grill House",
    name_ar: "مطبخ بيت الياسمين للمأكولات الشامية التقليدية والوجبات العائلية",
    description_en:
      "Family-run charcoal grill and traditional Levantine kitchen offering mezze platters, stuffed flatbreads, slow-cooked stews, and baked desserts prepared fresh daily with fixed pricing in ILS.",
    description_ar:
      "مطعم عائلي للمشويات على الفحم والمأكولات الشامية التقليدية يقدم أطباق المقبلات والمعجنات واليخنات المطهوة ببطء والحلويات الطازجة يوميًا بأسعار ثابتة بالشيكل.",
    email: "owner@yasmin-kitchen.test",
    phone: "+970599100001",
    updated_at: "2026-12-20T09:15:00Z",
    owners: [
      { id: 101, revision: 3, email: "owner@yasmin-kitchen.test" },
      { id: 102, revision: 1, email: "manager@yasmin-kitchen.test" },
    ],
    service_links: {
      delivery_href: `/api/v1/staff/console/restaurants/${id}/delivery`,
      drivers_href: `/api/v1/staff/console/restaurants/${id}/drivers`,
      legacy_detail_href: `/api/v1/staff/console/restaurants/${id}`,
    },
  };
}

const queuePage = {
  page: 1, page_size: 25, total_count: 1, total_pages: 1, has_next: false, has_previous: false,
};
const orderId = "22222222-2222-4222-8222-222222222201";
const orderReference = "BB-2026-1041";
const restaurantName = {
  ar: "مطبخ الياسمين للمأكولات الفلسطينية التقليدية",
  en: "Yasmin Kitchen for Traditional Palestinian Cuisine",
};

// Each queue shows one point in the order's lifecycle, including the separate
// electronic attempt under review. Keep unknown URLs out of these fixtures.
function staffQueue(pathname: string, lang: VisualLang): Record<string, unknown> | undefined {
  const en = lang === "en";
  switch (pathname) {
    case "/api/v1/staff/orders":
      return {
        ...queuePage,
        filters: { q: "", status: "", payment_status: "", queue: "", has_case: "" },
        summary: { open_cases: 0, overdue_orders: 0, cancellation_requests: 0, cash_orders: 1 },
        statuses: [{ value: "accepted", label: en ? "Accepted" : "مقبول" }],
        payment_statuses: [{ value: "pending", label: en ? "Pending" : "معلّق" }],
        items: [{
          id: orderId, reference: orderReference, restaurant_title: restaurantName[lang],
          restaurant_slug: "yasmin-kitchen", customer_email: "customer@bloombite.test",
          order_status: "accepted", delivery_status: "pending", payment_status: "pending",
          payment_method: "cash", total: "142.50", currency: "ILS",
          created_at: FIXED_NOW_ISO, updated_at: FIXED_NOW_ISO,
          acceptance_deadline_at: null, cancellation_requested_at: null,
          cancellation_request_reason: "", is_overdue: false, latest_event: null,
          case_count: 0, open_case_count: 0, cases: [],
          links: {
            timeline: `/admin/orders?order_id=${orderId}`,
            legacy_timeline: `/api/v1/staff/console/orders/${orderId}/timeline`,
          },
        }],
      } satisfies components["schemas"]["StaffOrderList"];
    case "/api/v1/staff/dispatch":
      return {
        current_grant_id: 1, platform_enabled: true, status: "", q: "",
        trips: [{
          id: "33333333-3333-4333-8333-333333333301", order_id: orderId,
          reference: orderReference, order_status: "preparing", delivery_status: "pending",
          trip_status: "unassigned", prep_time_minutes: 15, restaurant_name: restaurantName,
          restaurant_slug: "yasmin-kitchen", created_at: FIXED_NOW_ISO, offers: [], assignment: null,
        }],
        in_progress: [], drivers: [{ id: 101, label: "Driver 101" }],
        links: {
          legacy_dispatch_href: "/api/v1/staff/console/dispatch",
          drivers_href: "/admin/drivers", orders_href: "/admin/orders",
        },
      } satisfies components["schemas"]["StaffDispatchQueue"];
    case "/api/v1/staff/support-cases":
      return {
        ...queuePage,
        filters: {
          q: "", status: "", assignment: "all", topic: "", escalated: "", priority: "", sort: "updated_desc",
        },
        items: [{
          id: "44444444-4444-4444-8444-444444444401", reference: "CASE-2026-781",
          status: "open", status_label: en ? "Open" : "مفتوح", topic: "missing_item",
          topic_label: en ? "Missing item" : "صنف ناقص", priority: "urgent",
          subject: en ? "Missing side dish" : "الطبق الجانبي ناقص",
          order_reference: orderReference, order_status: "delivered",
          escalated_to: "", escalated_label: "", assigned_to: null,
          reopen_count: 0, revision: 1, created_at: FIXED_NOW_ISO, updated_at: FIXED_NOW_ISO,
        }],
      } satisfies components["schemas"]["StaffSupportCaseQueuePage"];
    case "/api/v1/staff/payments":
      return {
        ...queuePage, can_check: true, reference: "", legacy_url: "/api/v1/staff/console/payments",
        items: [{
          id: orderId, reference: orderReference, order_status: "pending_payment",
          payment_status: "pending", payment_method: "electronic", currency: "ILS",
          total: "142.50", unresolved: true, created_at: FIXED_NOW_ISO,
          attempts: [{
            attempt_suffix: "7AB1", method: "electronic", masked_reference: "••••1041",
            amount: "142.50", currency: "ILS", status: "pending",
            provider_status: "delayed", created_at: FIXED_NOW_ISO,
          }],
          timeline: [], checks: [],
        }],
      } satisfies components["schemas"]["StaffPaymentReviewList"];
    case "/api/v1/staff/ledger": {
      const amounts = {
        cash: "142.50", processor: "0.00", restaurant: "120.00",
        platform: "12.50", driver_amount: "10.00", commission: "12.50",
      };
      return {
        ...queuePage, filters: { reference: "", order_id: "", restaurant_id: "", currency: "", kind: "" },
        totals_by_currency: { ILS: amounts },
        entries: [{
          ...amounts, id: "55555555-5555-4555-8555-555555555501", order_id: orderId,
          order_reference: orderReference, restaurant_id: RESTAURANT_IDS.yasmin, driver_id: 101,
          currency: "ILS", kind: "sale", reference: "SALE-2026-1041", original_id: null,
          posted_at: FIXED_NOW_ISO, actor_id: null, reason: "", evidence: "",
          clearance: { cash_verified: true, provider_verified: false, disputed: false },
          payout_eligible: true, hold_reason: "",
          links: {
            order_timeline: `/admin/orders?order_id=${orderId}`,
            payment_timeline: `/admin/payments?reference=${orderReference}`,
            ledger_order: `/admin/finance/ledger?order_id=${orderId}`,
          },
        }],
        held_orders: [], held_orders_truncated: false,
        legacy_console_url: "/api/v1/staff/console/ledger",
        legacy_json_url: "/api/v1/staff/console/ledger?format=json",
        export_url: "/api/v1/staff/ledger/export",
      } satisfies components["schemas"]["StaffLedgerResponse"];
    }
  }
}

export function resolveVisualApiRoute(
  pathname: string,
  options: VisualApiRouteOptions,
  method = "GET",
): VisualApiResponse {
  const key = pathname.slice("/api/v1".length);
  if (options.resources && pathname.startsWith("/api/v1/") && Object.hasOwn(options.resources, key)) {
    return method === "GET"
      ? { status: 200, body: options.resources[key] }
      : { status: 500, body: { error: "unmocked_visual_api", pathname } };
  }
  const {
    lang,
    theme,
    overviewMode = "ready",
    queueMode = "ready",
    detailMode = "ready",
  } = options;

  if (pathname === "/api/v1/auth/session") {
    return {
      status: 200,
      body: createPlatformSession({ lang, theme }) as unknown as Record<string, unknown>,
    };
  }

  if (pathname === "/api/v1/staff/overview") {
    if (overviewMode === "error") {
      return { status: 503, body: { error: "service_unavailable" } };
    }
    return {
      status: 200,
      body: createAdminOverview({ empty: overviewMode === "empty" }) as unknown as Record<
        string,
        unknown
      >,
    };
  }

  const queue = staffQueue(pathname, lang);
  if (queue) {
    return options.staffDenied
      ? { status: 403, body: { error: "forbidden" } }
      : { status: 200, body: queue };
  }

  if (pathname === "/api/v1/staff/team") {
    return { status: 200, body: {
      current_grant_id: 1, page: 1, page_size: 30, total_count: 1, total_pages: 1,
      has_next: false, has_previous: false, status: "",
      items: [{ id: 2, email: "support.agent@bloombite.test", active: true,
        revision: 2, is_self: false, permissions: { ...emptyGrantFlags(), support: true } }],
    } };
  }
  if (pathname === "/api/v1/staff/audit") {
    return { status: 200, body: {
      page: 1, page_size: 30, total_count: 1, total_pages: 1, has_next: false,
      has_previous: false, actions: ["customer_lookup"],
      filters: { action: "", outcome: "", status: null, operator_id: null,
        target_user_id: null, target_session_id: null, restaurant_id: null,
        date_from: null, date_to: null },
      items: [{ id: 24, action: "customer_lookup", status: 404, outcome: "failed",
        created_at: FIXED_NOW_ISO, operator_id: 42, restaurant_id: null,
        target_session_id: null, target_user_id: null, before: [], after: [], reason: "" }],
    } };
  }
  if (pathname === "/api/v1/staff/restaurants") {
    if (queueMode === "error") {
      return { status: 503, body: { error: "service_unavailable" } };
    }
    return {
      status: 200,
      body: createRestaurantQueue({ lang, empty: queueMode === "empty" }) as unknown as Record<
        string,
        unknown
      >,
    };
  }

  const detailMatch = /^\/api\/v1\/staff\/restaurants\/([0-9a-f-]+)$/i.exec(pathname);
  if (detailMatch) {
    if (detailMode === "error") {
      return { status: 503, body: { error: "service_unavailable" } };
    }
    return {
      status: 200,
      body: createRestaurantDetail({ lang }) as unknown as Record<string, unknown>,
    };
  }

  return {
    status: 500,
    body: { error: "unmocked_visual_api", pathname },
  };
}
