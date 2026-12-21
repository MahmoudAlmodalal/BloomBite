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

export function resolveVisualApiRoute(
  pathname: string,
  options: VisualApiRouteOptions,
): VisualApiResponse {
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
