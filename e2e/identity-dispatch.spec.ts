import { expect, test, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";

const PASSWORD = process.env.BB02_PASSWORD!;

/**
 * Provisioned by coordinator against real Django:
 * - 'dispatch-agent@example.test' (platform grant, operations=True, can_manage=False, support=False, finance=False, password=BB02_PASSWORD)
 * - 'dispatch-restricted@example.test' (platform grant, support=True only, operations=False, can_manage=False, password=BB02_PASSWORD)
 * Runtime settings: PLATFORM_DRIVERS_ENABLED=True, MERCHANT_DRIVERS_ENABLED=True.
 */
const AGENT_EMAIL = "dispatch-agent@example.test";
const RESTRICTED_EMAIL = "dispatch-restricted@example.test";

async function signInAndVerifyMfa(
  page: Page,
  email: string,
  returnTo: string,
  lang: "en" | "ar" = "en",
  existingKey?: string,
) {
  const signInUrl = lang === "en" ? "/en/sign-in" : "/sign-in";
  await page.goto(`${signInUrl}?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByLabel(lang === "en" ? "Email" : "البريد الإلكتروني", { exact: true }).fill(email);
  await page.getByLabel(lang === "en" ? "Password" : "كلمة المرور", { exact: true }).fill(PASSWORD);
  await button(page, lang === "en" ? "Sign in" : "تسجيل الدخول").click();
  await expect(page).toHaveURL(returnTo);
  if (!existingKey) {
    await button(page, lang === "en" ? "Set up authenticator" : "إعداد تطبيق المصادقة").click();
  }
  const key = existingKey ?? (await page.locator("code").innerText()).trim();
  await page
    .getByLabel(lang === "en" ? "Authenticator code" : "رمز المصادقة")
    .fill(authenticator(key, Date.now() + (existingKey ? 30000 : 0)));
  await button(page, lang === "en" ? "Verify and enter" : "تحقق وادخل").click();
  return key;
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test("operations agent uses dispatch and delivery zones consoles with bounded fetches and reload persistence", async ({
  page,
}) => {
  test.setTimeout(120_000);

  const dispatchGets: string[] = [];
  const zonesGets: string[] = [];
  const csrfGets: string[] = [];
  page.on("request", req => {
    const url = req.url();
    if (req.method() === "GET" && /\/api\/v1\/staff\/dispatch(?:\?|$)/.test(url)) {
      dispatchGets.push(url);
    }
    if (req.method() === "GET" && /\/api\/v1\/staff\/delivery-zones(?:\?|$)/.test(url)) {
      zonesGets.push(url);
    }
    if (dispatchGets.length > 0 && req.method() === "GET" && url.endsWith("/api/v1/auth/csrf")) {
      csrfGets.push(url);
    }
  });

  // Unauthenticated deep link strips sensitive params while preserving safe GET filters.
  await page.goto("/admin/delivery?status=ready&q=BB-&token=secret&email=leak@example.test");
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
    "/admin/delivery?status=ready&q=BB-",
  );

  await signInAndVerifyMfa(page, AGENT_EMAIL, "/admin/delivery", "en");
  await expect(
    page.getByRole("heading", { level: 2, name: /Trips before pickup|الرحلات قبل الاستلام/ }),
  ).toBeVisible();

  // Bounded single GET on initial load, zero CSRF prefetch.
  expect(dispatchGets).toHaveLength(1);
  expect(zonesGets).toHaveLength(0);
  expect(csrfGets).toHaveLength(0);

  // Filter updates URL and survives reload.
  await page.getByLabel(/Queue status|حالة القائمة/).selectOption("ready");
  await expect(page).toHaveURL(/status=ready/);
  await page.reload();
  await expect(page.getByLabel(/Queue status|حالة القائمة/)).toHaveValue("ready");

  // Clear filter and verify live offer/withdraw when seeded data exists.
  await page.getByLabel(/Queue status|حالة القائمة/).selectOption("");
  await expect(page).not.toHaveURL(/status=/);
  const dispatchRes = await page.request.get("/api/v1/staff/dispatch");
  expect(dispatchRes.status()).toBe(200);
  const dispatchData = await dispatchRes.json();
  const unassigned = dispatchData.trips.find(
    (trip: { assignment: string | null; offers: unknown[] }) =>
      !trip.assignment && trip.offers.length === 0,
  );
  if (unassigned && dispatchData.drivers.length > 0) {
    const firstDriver = dispatchData.drivers[0];
    const card = page.locator("article", { hasText: unassigned.reference }).first();
    await card.getByLabel(/Driver|السائق/).selectOption(String(firstDriver.id));
    await card.getByRole("button", { name: /Offer trip|عرض الرحلة/ }).click();
    await expect(page.getByRole("status").first()).toBeVisible();

    await page.reload();
    const reloadedCard = page.locator("article", { hasText: unassigned.reference }).first();
    await expect(reloadedCard.getByRole("button", { name: /Withdraw|سحب العرض/ })).toBeVisible();

    await reloadedCard.getByRole("button", { name: /Withdraw|سحب العرض/ }).click();
    await expect(page.getByRole("status").first()).toBeVisible();
  }

  // Keyboard focus and touch target check on section tabs.
  const zonesTab = page.getByRole("link", { name: /Delivery zones & fees|مناطق التوصيل والرسوم/ });
  await zonesTab.focus();
  await expect(zonesTab).toBeFocused();
  const tabBox = await zonesTab.boundingBox();
  expect(tabBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await zonesTab.click();
  await expect(page).toHaveURL(/tab=zones/);
  await expect(page.getByLabel(/Restaurant|المطعم/)).toBeVisible();
  expect(zonesGets).toHaveLength(1);

  const restaurant = page.getByRole("combobox", { name: "Restaurant", exact: true });
  await restaurant.selectOption({ label: "Quote Cafe (quote-cafe)" });
  const zone = page.locator("form").filter({ has: page.getByRole("heading", { name: "Cafe", exact: true }) });
  const name = zone.getByLabel("Name", { exact: true });
  const latitude = zone.getByLabel("South latitude");
  const original = await latitude.inputValue();
  await name.fill("Cafe revised");
  await latitude.fill("33.00");
  const invalid = page.waitForResponse(response =>
    response.request().method() === "POST" && response.url().endsWith("/staff/delivery-zones"));
  await zone.getByRole("button", { name: "Save zone" }).click();
  expect((await invalid).status()).toBe(400);
  await expect(name).toHaveValue("Cafe revised");
  await expect(latitude).toHaveValue("33.00");
  await page.reload();
  await expect(name).toHaveValue("Cafe");
  await expect(latitude).toHaveValue(original);

  // Viewport sweep: phone, tablet, desktop.
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    await assertNoHorizontalOverflow(page);
  }
});

test("restricted support-only staff account is denied on dispatch and delivery zones", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signInAndVerifyMfa(page, RESTRICTED_EMAIL, "/admin/delivery", "en");
  await expect(page.getByRole("alert").first()).toBeVisible();
  expect((await page.request.get("/api/v1/staff/dispatch")).status()).toBe(403);
  expect((await page.request.get("/api/v1/staff/delivery-zones")).status()).toBe(403);
});
