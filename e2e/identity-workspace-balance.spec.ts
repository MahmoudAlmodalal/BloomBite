import { expect, test, type Page } from "@playwright/test";

const DRIVER_A_GRANT = { id: 11, role: "driver" as const };
const DRIVER_B_GRANT = { id: 22, role: "driver" as const };
const RESTAURANT_GRANT = {
  id: 33,
  role: "restaurant" as const,
  restaurant_id: "00000000-0000-4000-8000-000000000099",
  restaurant_name: "Cedar Kitchen",
  member_role: "owner" as const,
};

function makeSession(options: {
  id?: number;
  email?: string;
  language?: "ar" | "en";
  theme?: "light" | "dark";
  grant_id?: number;
  grants?: readonly Record<string, unknown>[];
}) {
  return {
    id: options.id ?? 7,
    email: options.email ?? "driver@example.test",
    language: options.language ?? "en",
    theme: options.theme ?? "light",
    mfa_verified: false,
    grant_id: options.grant_id ?? DRIVER_A_GRANT.id,
    grants: options.grants ?? [DRIVER_A_GRANT],
  };
}

function multiCurrencyResponse(grantId: number, start: string, end: string, currency: string | null) {
  const ilsShift = {
    shift_date: "2026-12-20",
    currency: "ILS",
    trips_count: 2,
    delivery_earnings: "18.50",
    earnings_pending_count: 1,
    cash_collected: "145.00",
    cash_remitted: "100.00",
    cash_owed: "45.00",
    shortage: "45.00",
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
  };
  const usdShift = {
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
  };
  const allShifts = [ilsShift, usdShift];
  const shifts = currency ? allShifts.filter(s => s.currency === currency) : allShifts;
  const totals: Record<string, Record<string, unknown>> = {};
  for (const shift of shifts) {
    totals[shift.currency] = {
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
    driver_id: 101,
    grant_id: grantId,
    timezone: "UTC",
    start,
    end,
    currency,
    shifts,
    totals_by_currency: totals,
  };
}

async function setupWorkspaceRoutes(
  page: Page,
  session: ReturnType<typeof makeSession>,
  activeScope: Record<string, unknown>,
) {
  await page.route("**/api/v1/auth/session", route => route.fulfill({ json: session }));
  await page.route("**/api/v1/workspace?*", route => route.fulfill({ json: activeScope }));
}

test("driver views multi-currency shifts, filters by date/currency, reloads, and avoids duplicate fetches", async ({
  page,
}) => {
  const requests: string[] = [];
  await setupWorkspaceRoutes(page, makeSession({}), DRIVER_A_GRANT);
  await page.route("**/api/v1/delivery/balance*", async route => {
    const url = new URL(route.request().url());
    requests.push(url.search);
    expect(url.searchParams.get("grant_id")).toBe(String(DRIVER_A_GRANT.id));
    expect(url.searchParams.has("driver_id")).toBe(false);
    expect(url.searchParams.has("email")).toBe(false);
    expect(url.searchParams.has("token")).toBe(false);

    const start = url.searchParams.get("start") ?? "2026-12-20";
    const end = url.searchParams.get("end") ?? "2026-12-22";
    const currency = url.searchParams.get("currency");

    if (start === "2026-12-25") {
      return route.fulfill({
        json: {
          driver_id: 101,
          grant_id: DRIVER_A_GRANT.id,
          timezone: "UTC",
          start,
          end,
          currency,
          shifts: [],
          totals_by_currency: {},
        },
      });
    }
    return route.fulfill({ json: multiCurrencyResponse(DRIVER_A_GRANT.id, start, end, currency) });
  });

  // Start from /workspace to verify real workspace session handoff.
  await page.goto("/workspace");
  await expect(page.getByText("driver@example.test")).toBeVisible();

  // Deep link carrying sensitive/unknown params strips them from API calls and keeps safe GET params.
  await page.goto(
    "/workspace/balance?start=2026-12-20&end=2026-12-22&grant_id=999&driver_id=888&email=leak@test&token=secret",
  );
  await expect(page.locator("caption").filter({ hasText: "ILS" })).toContainText("2026-12-20");
  await expect(page.locator("caption").filter({ hasText: "USD" })).toContainText("2026-12-21");
  await expect(page.getByText("ORD-1001")).toBeVisible();
  await expect(page.getByText("ORD-2001")).toBeVisible();
  await expect(page.getByText("18.50").first()).toBeVisible();
  await expect(page.getByText("34.30").first()).toBeVisible();
  await expect(page.getByText("Pending", { exact: true })).toBeVisible();
  await expect(page.getByText("Trips awaiting earnings · 1")).toBeVisible();
  expect(requests).toHaveLength(1);
  expect(new URL(page.url()).searchParams.has("grant_id")).toBe(false);
  expect(new URL(page.url()).searchParams.has("driver_id")).toBe(false);
  expect(new URL(page.url()).searchParams.has("email")).toBe(false);
  expect(new URL(page.url()).searchParams.has("token")).toBe(false);

  // Filter by currency and verify single bounded request + URL preservation on reload.
  await page.getByLabel("Currency").fill("USD");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page).toHaveURL(/currency=USD/);
  await expect(page.locator("caption").filter({ hasText: "USD" })).toBeVisible();
  await expect(page.locator("caption").filter({ hasText: "ILS" })).toHaveCount(0);
  expect(requests).toHaveLength(2);

  await page.reload();
  await expect(page.locator("caption").filter({ hasText: "USD" })).toBeVisible();
  expect(requests).toHaveLength(3);

  // Empty shift range renders EmptyState.
  await page.getByLabel("Start date (UTC)").fill("2026-12-25");
  await page.getByLabel("End date (UTC, exclusive)").fill("2026-12-26");
  await page.getByLabel("Currency").fill("");
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(page.getByText("No deliveries on this date")).toBeVisible();
  expect(requests).toHaveLength(4);
});

test("invalid filter range, loading, and 503 retry states work cleanly", async ({ page }) => {
  let calls = 0;
  await setupWorkspaceRoutes(page, makeSession({}), DRIVER_A_GRANT);
  await page.route("**/api/v1/delivery/balance*", async route => {
    calls += 1;
    if (calls === 1) {
      await new Promise(resolve => setTimeout(resolve, 150));
      return route.fulfill({ status: 503, json: { error: "unavailable" } });
    }
    return route.fulfill({
      json: multiCurrencyResponse(DRIVER_A_GRANT.id, "2026-12-20", "2026-12-21", "ILS"),
    });
  });

  // Invalid date range shows inline alert without calling backend.
  await page.goto("/workspace/balance?start=2026-12-22&end=2026-12-20");
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
  expect(calls).toBe(0);

  // Valid range shows loading -> 503 alert -> Retry recovers.
  await page.goto("/workspace/balance?start=2026-12-20&end=2026-12-21&currency=ILS");
  await expect(page.locator("main").getByRole("status")).toContainText("Loading…");
  await expect(page.locator("main").getByRole("alert")).toContainText("Balance unavailable");
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("ORD-1001")).toBeVisible();
  expect(calls).toBe(2);
});

test("restricted restaurant grant is denied with zero balance fetches", async ({ page }) => {
  let balanceCalls = 0;
  await setupWorkspaceRoutes(
    page,
    makeSession({ grant_id: RESTAURANT_GRANT.id, grants: [RESTAURANT_GRANT] }),
    { ...RESTAURANT_GRANT, member_count: 3 },
  );
  await page.route("**/api/v1/delivery/balance*", route => {
    balanceCalls += 1;
    return route.fulfill({ json: { shifts: [] } });
  });

  await page.goto("/workspace/balance");
  await expect(page.locator("main").getByRole("alert")).toContainText("Driver access required");
  expect(balanceCalls).toBe(0);
});

test("switching driver grant clears previous balance values immediately and ignores stale reads", async ({
  page,
}) => {
  let activeGrantId = DRIVER_A_GRANT.id;
  await page.route("**/api/v1/auth/session", route =>
    route.fulfill({
      json: makeSession({
        grant_id: activeGrantId,
        grants: [DRIVER_A_GRANT, DRIVER_B_GRANT],
      }),
    }),
  );
  await page.route("**/api/v1/workspace?*", route =>
    route.fulfill({ json: activeGrantId === DRIVER_A_GRANT.id ? DRIVER_A_GRANT : DRIVER_B_GRANT }),
  );
  await page.route("**/api/v1/auth/csrf", route =>
    route.fulfill({ json: { csrfToken: "test-csrf-token" } }),
  );
  await page.route("**/api/v1/workspace/select", async route => {
    const body = route.request().postDataJSON() as { grant_id: number };
    activeGrantId = body.grant_id;
    return route.fulfill({
      json: makeSession({
        grant_id: activeGrantId,
        grants: [DRIVER_A_GRANT, DRIVER_B_GRANT],
      }),
    });
  });
  await page.route("**/api/v1/delivery/balance*", async route => {
    const url = new URL(route.request().url());
    const grantId = Number(url.searchParams.get("grant_id"));
    if (grantId === DRIVER_A_GRANT.id) {
      return route.fulfill({
        json: multiCurrencyResponse(DRIVER_A_GRANT.id, "2026-12-20", "2026-12-21", "ILS"),
      });
    }
    return route.fulfill({
      json: {
        driver_id: 202,
        grant_id: DRIVER_B_GRANT.id,
        timezone: "UTC",
        start: "2026-12-20",
        end: "2026-12-21",
        currency: "ILS",
        shifts: [
          {
            shift_date: "2026-12-20",
            currency: "ILS",
            trips_count: 1,
            delivery_earnings: "7.00",
            earnings_pending_count: 0,
            cash_collected: "50.00",
            cash_remitted: "0.00",
            cash_owed: "50.00",
            shortage: "0.00",
            disputed_amount: "0.00",
            trips: [
              {
                order_reference: "ORD-B-999",
                delivery_earnings: "7.00",
                earnings_status: "posted",
                cash_owed: "50.00",
                disputed_amount: "0.00",
              },
            ],
          },
        ],
        totals_by_currency: {
          ILS: {
            trips_count: 1,
            delivery_earnings: "7.00",
            earnings_pending_count: 0,
            cash_collected: "50.00",
            cash_remitted: "0.00",
            cash_owed: "50.00",
            shortage: "0.00",
            disputed_amount: "0.00",
          },
        },
      },
    });
  });

  await page.goto("/workspace/balance?start=2026-12-20&end=2026-12-21&currency=ILS");
  await expect(page.getByText("ORD-1001")).toBeVisible();

  await page.getByLabel("Active workspace").selectOption(String(DRIVER_B_GRANT.id));
  await page.getByRole("button", { name: "Switch workspace" }).click();
  await expect(page.getByText("ORD-B-999")).toBeVisible();
  await expect(page.getByText("ORD-1001")).toHaveCount(0);
});

test("supports Arabic and English, light and dark themes across phone, tablet, and desktop viewports", async ({
  page,
}) => {
  const combos: Array<{
    language: "ar" | "en";
    theme: "light" | "dark";
    width: number;
    height: number;
  }> = [
    { language: "ar", theme: "light", width: 390, height: 844 },
    { language: "ar", theme: "dark", width: 768, height: 1024 },
    { language: "en", theme: "light", width: 390, height: 844 },
    { language: "en", theme: "dark", width: 1440, height: 900 },
  ];

  for (const combo of combos) {
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await setupWorkspaceRoutes(
      page,
      makeSession({ language: combo.language, theme: combo.theme }),
      DRIVER_A_GRANT,
    );
    await page.route("**/api/v1/delivery/balance*", route =>
      route.fulfill({
        json: multiCurrencyResponse(DRIVER_A_GRANT.id, "2026-12-20", "2026-12-22", null),
      }),
    );
    await page.setViewportSize({ width: combo.width, height: combo.height });
    await page.goto("/workspace/balance?start=2026-12-20&end=2026-12-22");
    await expect(page.getByText("ORD-1001")).toBeVisible();

    const layout = await page.evaluate(() => {
      const shell = document.querySelector("[dir]") as HTMLElement | null;
      const applyBtn = Array.from(document.querySelectorAll("button")).find(
        b => b.textContent?.trim() === "Apply" || b.textContent?.trim() === "تطبيق",
      );
      return {
        dir: shell?.getAttribute("dir"),
        theme: document.querySelector("[data-theme]")?.getAttribute("data-theme"),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        touchHeight: applyBtn?.getBoundingClientRect().height ?? 0,
      };
    });
    expect(layout.dir).toBe(combo.language === "en" ? "ltr" : "rtl");
    expect(layout.theme).toBe(combo.theme);
    expect(layout.overflow).toBeLessThanOrEqual(1);
    expect(layout.touchHeight).toBeGreaterThanOrEqual(44);
  }
});

test("existing /en/account driver balance journey remains usable", async ({ page }) => {
  await page.route("**/api/v1/auth/session", route =>
    route.fulfill({ json: makeSession({}) }),
  );
  await page.route("**/api/v1/delivery/balance*", route =>
    route.fulfill({
      json: multiCurrencyResponse(DRIVER_A_GRANT.id, "2026-12-20", "2026-12-21", null),
    }),
  );

  await page.goto("/en/account");
  await expect(page.getByText("Shift balance")).toBeVisible();
  await expect(page.getByText("ORD-1001")).toBeVisible();
});
