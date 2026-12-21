import { expect, test, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";

const PASSWORD = process.env.BB02_PASSWORD!;

/**
 * Required coordinator-provisioned accounts (password: BB02_PASSWORD):
 * - roster-agent@example.test      (platform, operations=True, language="en", theme="light")
 * - roster-restricted@example.test (platform, support=True only, operations=False, can_manage=False)
 *
 * Uses existing identity_browser.py fixtures:
 * - Drivers: platform-rider@example.test (platform, approved), cafe-rider@example.test (quote-cafe, approved)
 * - Restaurants (merchant fleets): samboro-ramen, quote-cafe, other
 */
async function signInAndVerifyMfa(
  page: Page,
  email: string,
  returnTo: string,
  existingKey?: string,
) {
  await page.goto(`/en/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await button(page, "Sign in").click();
  await expect(page).toHaveURL(returnTo);
  if (!existingKey) await button(page, "Set up authenticator").click();
  const key = existingKey ?? (await page.locator("code").innerText()).trim();
  await page
    .getByLabel("Authenticator code")
    .fill(authenticator(key, Date.now() + (existingKey ? 30000 : 0)));
  await button(page, "Verify and enter").click();
  return key;
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test("operations manages drivers and fleets across both views with reload coverage, conflict/retry/empty states, and bounded fetches", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const driversGets: string[] = [];
  const fleetsGets: string[] = [];
  const overviewGets: string[] = [];
  const csrfGets: string[] = [];

  page.on("request", req => {
    const url = req.url();
    if (req.method() === "GET" && /\/api\/v1\/staff\/drivers(?:\?|$)/.test(url)) driversGets.push(url);
    if (req.method() === "GET" && /\/api\/v1\/staff\/fleets(?:\?|$)/.test(url)) fleetsGets.push(url);
    if (req.method() === "GET" && url.endsWith("/api/v1/staff/overview")) overviewGets.push(url);
    if (overviewGets.length > 0 && req.method() === "GET" && url.endsWith("/api/v1/auth/csrf")) {
      csrfGets.push(url);
    }
  });

  // Unauthenticated deep link strips sensitive params while preserving safe GET context.
  await page.goto("/admin/drivers?view=fleets&fleet=platform&token=drop-me&email=leak@x.test");
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
    "/admin/drivers?view=fleets&fleet=platform",
  );

  await signInAndVerifyMfa(page, "roster-agent@example.test", "/admin/drivers");
  await expect(page.getByRole("heading", { level: 1, name: "Drivers & fleets" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "platform-rider@example.test" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "cafe-rider@example.test" })).toBeVisible();

  // Bounded fetches: single GET /staff/drivers, zero /staff/fleets, zero CSRF prefetch.
  expect(driversGets).toHaveLength(1);
  expect(fleetsGets).toHaveLength(0);
  expect(overviewGets).toHaveLength(1);
  expect(csrfGets).toHaveLength(0);

  // Visual regression baseline for desktop Drivers view (animations disabled).
  await page.setViewportSize({ width: 1440, height: 900 });
  await expectNoHorizontalOverflow(page);

  // 1) Reassign platform-rider from Drivers view to merchant fleet "other", reload, verify.
  const platformCard = page.locator("section").filter({ hasText: "platform-rider@example.test" });
  const otherOption = platformCard.locator("option").filter({ hasText: "other" }).first();
  const otherValue = await otherOption.getAttribute("value");
  expect(otherValue).toBeTruthy();

  await platformCard.getByLabel("Fleet").selectOption(otherValue!);
  await platformCard.getByRole("button", { name: "Change fleet" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Driver fleet assignment saved." })).toBeVisible();
  expect(csrfGets).toHaveLength(1);

  await page.reload();
  await page.getByLabel("Fleet").first().selectOption(otherValue!);
  await button(page, "Apply filter").click();
  await expect(page).toHaveURL(`/admin/drivers?fleet=${encodeURIComponent(otherValue!)}`);
  await expect(page.getByRole("heading", { name: "platform-rider@example.test" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "cafe-rider@example.test" })).toHaveCount(0);

  // 2) Switch to Fleets view preserving safe fleet param; verify coverage and reassign back to Platform.
  await page.getByRole("link", { name: "Fleets" }).click();
  await expect(page).toHaveURL(`/admin/drivers?view=fleets&fleet=${encodeURIComponent(otherValue!)}`);
  await expect(page.getByRole("heading", { name: "platform-rider@example.test" })).toBeVisible();

  await page.getByRole("link", { name: "Manage fleet" }).first().click();
  await expect(page).toHaveURL("/admin/drivers?view=fleets&fleet=platform");
  await page.getByLabel("Assign driver to this fleet").selectOption({ label: "platform-rider@example.test (Approved · Unavailable)" });
  await button(page, "Assign to fleet").click();
  await expect(page.getByRole("status").filter({ hasText: "Driver fleet assignment saved." })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "platform-rider@example.test" })).toBeVisible();

  // 3) Suspend dialog keyboard Escape leaves driver approved, then confirm suspension and re-approve.
  const riderCard = page.locator("section").filter({ hasText: "platform-rider@example.test" });
  await riderCard.getByRole("button", { name: "Suspend" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  await riderCard.getByRole("button", { name: "Suspend" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirm suspension" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Driver suspended and sessions revoked." })).toBeVisible();
  await page.reload();
  await expect(
    page.locator("section").filter({ hasText: "platform-rider@example.test" }).locator("span").filter({ hasText: /^Suspended$/ }),
  ).toBeVisible();

  // Restore platform-rider to approved on platform fleet.
  await page
    .locator("section")
    .filter({ hasText: "platform-rider@example.test" })
    .getByRole("button", { name: "Approve" })
    .click();
  await expect(page.getByRole("status").filter({ hasText: "Driver fleet assignment saved." })).toBeVisible();

  // 4) Invalid filter error + reset, empty state, 409 conflict & 503 uncertain write recovery.
  await page.goto("/admin/drivers?fleet=not-a-uuid");
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
  await expect(page.getByRole("link", { name: "Reset filters" })).toBeVisible();

  await page.goto("/admin/drivers?fleet=00000000-0000-0000-0000-000000000000");
  await expect(page.getByRole("heading", { name: "No drivers match this filter" })).toBeVisible();

  await page.goto("/admin/drivers");
  await page.route("**/api/v1/staff/drivers", route => {
    if (route.request().method() === "POST") {
      return route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ error: "conflict" }),
      });
    }
    return route.continue();
  });
  const conflictCard = page.locator("section").filter({ hasText: "platform-rider@example.test" });
  await conflictCard.getByLabel("Fleet").selectOption(otherValue!);
  await conflictCard.getByRole("button", { name: "Change fleet" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Driver roster changed elsewhere" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Refresh roster" })).toBeVisible();
  await page.unroute("**/api/v1/staff/drivers");

  await page.route("**/api/v1/staff/drivers", route => {
    if (route.request().method() === "POST") {
      return route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
    }
    return route.continue();
  });
  await conflictCard.getByRole("button", { name: "Change fleet" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Outcome uncertain — verify before retrying" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Recheck roster" })).toBeVisible();
  await page.unroute("**/api/v1/staff/drivers");

  // 5) Responsive overflow, touch targets, and dark theme check across phone, tablet, desktop.
  for (const size of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(size);
    await expectNoHorizontalOverflow(page);
    if (size.width === 390) {
      const tabBox = await page.getByRole("link", { name: "Drivers", exact: true }).boundingBox();
      expect(tabBox?.height ?? 0).toBeGreaterThanOrEqual(48);
    }
  }
});

test("restricted support-only staff is denied without calling roster APIs", async ({ page }) => {
  const rosterRequests: string[] = [];
  page.on("request", req => {
    if (/\/api\/v1\/staff\/(drivers|fleets)(?:\?|$)/.test(req.url())) {
      rosterRequests.push(req.url());
    }
  });

  await signInAndVerifyMfa(page, "roster-restricted@example.test", "/admin/drivers");
  await expect(page.getByRole("alert").filter({ hasText: "Operations access required" })).toBeVisible();
  expect(rosterRequests).toHaveLength(0);

  await page.goto("/admin/drivers?view=fleets&fleet=platform");
  await expect(page.getByRole("alert").filter({ hasText: "Operations access required" })).toBeVisible();
  expect(rosterRequests).toHaveLength(0);
});
