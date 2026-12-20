import { expect, test, type Page } from "@playwright/test";

const FUTURE_EXPIRY = "2099-12-31T23:59:59Z";

const SAMPLE_LINES = [
  {
    restaurant_id: "rest-1",
    item_id: "item-1",
    quantity: 2,
    name: { en: "Lentil Soup", ar: "شوربة عدس" },
    selections: [],
    choice_names: [],
    amount: "100.00",
    unit_price: "50.00",
    currency: "ILS",
  },
];

const SAMPLE_ADDRESSES = [
  {
    id: 1,
    name: "Home",
    is_default: true,
    revision: 1,
    address: "10 Main St",
    instructions: "Leave at door",
    latitude: "31.5017",
    longitude: "34.4668",
  },
  {
    id: 2,
    name: "Office",
    is_default: false,
    revision: 1,
    address: "20 Work Ave",
    instructions: "",
    latitude: "31.5100",
    longitude: "34.4700",
  },
];

function makeQuote(overrides: Record<string, unknown> = {}) {
  return {
    quote_id: "q-1",
    expires_at: FUTURE_EXPIRY,
    revision: 1,
    address_id: 1,
    address_revision: 1,
    restaurant_id: "rest-1",
    lines: SAMPLE_LINES,
    changed: false,
    reasons: [],
    mode: "platform",
    subtotal: "100.00",
    fee: "10.00",
    discount: "0.00",
    total: "110.00",
    minimum_subtotal: "50.00",
    shortfall: "0.00",
    currency: "ILS",
    reviewed: false,
    payment_methods: [],
    ...overrides,
  };
}

function makeOrder(overrides: Record<string, unknown> = {}) {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    reference: "BB-PROMO-1001",
    customer_id: 1,
    restaurant_id: "rest-1",
    restaurant_name: { en: "Cedar Kitchen", ar: "مطبخ الأرز" },
    restaurant_slug: "cedar-kitchen",
    payment_method: "cash_on_delivery",
    order_status: "awaiting_acceptance",
    delivery_status: "pending",
    payment_status: "cash_due",
    notes: "",
    lines: SAMPLE_LINES,
    destination: {
      address_id: 1,
      name: "Home",
      address: "10 Main St",
      instructions: "Leave at door",
      latitude: "31.5017",
      longitude: "34.4668",
    },
    fulfillment_mode: "platform",
    subtotal: "100.00",
    fee: "10.00",
    discount: "15.00",
    promotion_code: "SAVE15",
    total: "95.00",
    minimum_subtotal: "50.00",
    currency: "ILS",
    prep_time_minutes: 25,
    decline_reason: "",
    cancellation_reason: "",
    cancellation_requested_at: null,
    cancellation_request_reason: "",
    acceptance_deadline_at: null,
    created_at: "2026-12-20T12:00:00Z",
    updated_at: "2026-12-20T12:00:00Z",
    timeline: [],
    ...overrides,
  };
}

async function setupBaseMocks(page: Page) {
  await page.route("**/api/v1/auth/session", route =>
    route.fulfill({ json: {
      id: 1, grant_id: 1, grants: [{ id: 1, role: "customer" }],
      theme: "light", language: new URL(page.url()).pathname.startsWith("/en/") ? "en" : "ar",
    } }),
  );
  await page.route("**/api/v1/auth/csrf", route =>
    route.fulfill({ json: { csrfToken: "test-csrf" } }),
  );
  await page.route("**/api/v1/account/cart", route =>
    route.fulfill({ json: { revision: 1, lines: SAMPLE_LINES } }),
  );
  await page.route("**/api/v1/account/addresses", route =>
    route.fulfill({ json: { addresses: SAMPLE_ADDRESSES } }),
  );
}

test.describe("checkout promotions and receipt", () => {
  test("applies, requotes on address change, removes, handles stale review/placement, and displays receipt promotion_code", async ({ page }) => {
    await setupBaseMocks(page);

    const quoteBodies: Record<string, unknown>[] = [];
    let quoteSeq = 0;

    await page.route("**/api/v1/account/quote", async route => {
      if (route.request().method() !== "POST") return route.continue();
      const body = route.request().postDataJSON() as Record<string, unknown>;
      quoteBodies.push(body);
      quoteSeq += 1;
      const code = typeof body.coupon_code === "string" ? body.coupon_code : undefined;

      if (code === "MINERR") {
        await route.fulfill({
          json: makeQuote({
            quote_id: `q-${quoteSeq}`,
            address_id: body.address_id,
            coupon_code: "MINERR",
            coupon_error: "minimum",
            discount: "0.00",
            total: "110.00",
          }),
        });
        return;
      }

      if (code === "SAVE15") {
        await route.fulfill({
          json: makeQuote({
            quote_id: `q-${quoteSeq}`,
            address_id: body.address_id,
            coupon_code: "SAVE15",
            discount: "15.00",
            total: "95.00",
          }),
        });
        return;
      }

      await route.fulfill({
        json: makeQuote({
          quote_id: `q-${quoteSeq}`,
          address_id: body.address_id,
          discount: "0.00",
          total: "110.00",
        }),
      });
    });

    let reviewCount = 0;
    await page.route("**/api/v1/account/quote/review", async route => {
      reviewCount += 1;
      const body = route.request().postDataJSON() as { quote_id: string };
      if (reviewCount === 1) {
        await route.fulfill({
          status: 409,
          json: {
            error: "quote_stale",
            reasons: ["promotion_changed"],
            replacement: makeQuote({
              quote_id: "q-replaced-review",
              coupon_code: "SAVE15",
              discount: "10.00",
              total: "100.00",
              reviewed: false,
            }),
          },
        });
        return;
      }
      if (body.quote_id === "q-replaced-review") {
        await route.fulfill({
          json: makeQuote({
            quote_id: "q-replaced-review",
            coupon_code: "SAVE15",
            discount: "10.00",
            total: "100.00",
            reviewed: true,
            payment_methods: ["cash_on_delivery"],
          }),
        });
        return;
      }
      await route.fulfill({
        json: makeQuote({
          quote_id: body.quote_id,
          coupon_code: "SAVE15",
          discount: "15.00",
          total: "95.00",
          reviewed: true,
          payment_methods: ["cash_on_delivery"],
        }),
      });
    });

    let placeCount = 0;
    const order = makeOrder({ discount: "15.00", promotion_code: "SAVE15", total: "95.00" });
    await page.route("**/api/v1/account/orders", async route => {
      if (route.request().method() !== "POST") return route.continue();
      placeCount += 1;
      if (placeCount === 1) {
        await route.fulfill({
          status: 409,
          json: {
            error: "quote_stale",
            reasons: ["promotion_changed"],
            replacement: makeQuote({
              quote_id: "q-replaced-place",
              discount: "0.00",
              total: "110.00",
              reviewed: false,
              coupon_error: "time",
            }),
          },
        });
        return;
      }
      await route.fulfill({ json: order });
    });

    await page.route("**/api/v1/account/orders/11111111-1111-4111-8111-111111111111", route =>
      route.fulfill({ json: order }),
    );

    await page.goto("/en/checkout");

    const summary = page.getByRole("region", { name: "Quote summary" });
    await expect(summary).toContainText("0.00 ILS");
    await expect(summary).toContainText("110.00 ILS");
    expect("coupon_code" in quoteBodies[0]).toBe(false);

    // Localized coupon error (minimum spend)
    await page.getByLabel("Coupon code").fill("MINERR");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(summary.getByRole("alert")).toContainText("minimum spend");
    await expect(summary).toContainText("110.00 ILS");

    // Valid coupon applies
    await page.getByLabel("Coupon code").fill("SAVE15");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(summary).toContainText("Coupon SAVE15 applied");
    await expect(summary).toContainText("15.00 ILS");
    await expect(summary).toContainText("95.00 ILS");

    // Address change requotes with active coupon_code
    await page.getByLabel("Deliver to").selectOption("2");
    await expect.poll(() => quoteBodies[quoteBodies.length - 1]?.address_id).toBe(2);
    expect(quoteBodies[quoteBodies.length - 1]?.coupon_code).toBe("SAVE15");

    // Remove omits coupon_code
    await page.getByRole("button", { name: "Remove" }).click();
    await expect(summary).toContainText("0.00 ILS");
    await expect(summary).toContainText("110.00 ILS");
    expect("coupon_code" in quoteBodies[quoteBodies.length - 1]).toBe(false);

    // Reapply and hit stale review
    await page.getByLabel("Coupon code").fill("SAVE15");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(summary).toContainText("95.00 ILS");

    await page.getByRole("button", { name: "Review quote" }).click();
    await expect(page.locator("main").getByRole("alert").first()).toContainText(
      "promotion terms or coupon eligibility changed",
    );
    await expect(summary).toContainText("10.00 ILS");
    await expect(summary).toContainText("100.00 ILS");
    await expect(summary).not.toContainText("Quote reviewed");

    // Explicit re-review succeeds
    await page.getByRole("button", { name: "Review quote" }).click();
    await expect(summary).toContainText("Quote reviewed");

    // Stale placement replaces with unreviewed quote and requires re-review
    await page.getByRole("button", { name: "Place order" }).click();
    await expect(page.locator("main").getByRole("alert").first()).toContainText(
      "promotion terms or coupon eligibility changed",
    );
    await expect(summary.getByRole("alert")).toContainText("expired or is not active");
    await expect(summary).toContainText("110.00 ILS");
    await expect(summary).not.toContainText("Quote reviewed");

    // A newly eligible offer must be applied and reviewed again.
    await page.getByLabel("Coupon code").fill("SAVE15");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(summary).toContainText("95.00 ILS");
    await page.getByRole("button", { name: "Review quote" }).click();
    await expect(summary).toContainText("Quote reviewed");
    await page.getByRole("button", { name: "Place order" }).click();

    await expect(page).toHaveURL(/\/en\/order-confirmed\?order=11111111-1111-4111-8111-111111111111/);
    await expect(page.getByRole("main").getByText("SAVE15", { exact: true })).toBeVisible();

    // Order detail also displays promotion_code
    await page.goto("/en/orders/11111111-1111-4111-8111-111111111111");
    await expect(page.getByText("Promotion")).toBeVisible();
    await expect(page.getByRole("main").getByText("SAVE15", { exact: true })).toBeVisible();
  });

  test("renders localized Arabic coupon error codes", async ({ page }) => {
    await setupBaseMocks(page);

    await page.route("**/api/v1/account/quote", async route => {
      const body = route.request().postDataJSON() as Record<string, unknown>;
      const code = typeof body.coupon_code === "string" ? body.coupon_code : undefined;
      const errorMap: Record<string, string> = {
        INV: "invalid",
        MIN: "minimum",
        CUR: "currency",
        TGT: "target",
        EXP: "time",
        USE: "usage",
        OFF: "disabled",
      };
      await route.fulfill({
        json: makeQuote({
          quote_id: `q-ar-${code ?? "none"}`,
          coupon_code: code,
          coupon_error: code ? errorMap[code] : undefined,
        }),
      });
    });

    await page.goto("/checkout");
    const summary = page.getByRole("region", { name: "ملخص عرض السعر" });
    const cases: [string, string][] = [
      ["INV", "رمز القسيمة غير صالح."],
      ["MIN", "لا يحقق طلبك الحد الأدنى للإنفاق لهذه القسيمة."],
      ["CUR", "هذه القسيمة غير صالحة لعملة طلبك."],
      ["TGT", "لا تنطبق هذه القسيمة على الأصناف أو المطعم في سلتك."],
      ["EXP", "انتهت صلاحية هذه القسيمة أو أنها غير فعالة حاليًا."],
      ["USE", "تم الوصول إلى حد استخدام هذه القسيمة."],
      ["OFF", "العروض الترويجية معطّلة حاليًا."],
    ];

    for (const [code, message] of cases) {
      await page.getByLabel("رمز القسيمة").fill(code);
      await page.getByRole("button", { name: "تطبيق" }).click();
      await expect(summary.getByRole("alert")).toContainText(message);
    }
  });
});
