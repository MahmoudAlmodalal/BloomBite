import { expect, test, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";

const MAIL_KEY = process.env.BB02_MAIL_KEY!;
const PASSWORD = process.env.BB02_PASSWORD!;

/**
 * Required E2E fixture: POST http://127.0.0.1:3211/fixtures/seed-visibility
 * Seeds:
 * - visibility-reviewer@example.test (platform, can_manage=True, language="en", theme="light")
 * - visibility-denied@example.test (platform, support=True, can_manage=False, language="en", theme="light")
 * - An approved, pending_publication=True, published=False, suspended=False restaurant (with visible menu)
 */
async function triggerFixture(page: Page, action: string) {
  const response = await page.request.post(`http://127.0.0.1:3211/fixtures/${action}`, {
    headers: { Authorization: `Bearer ${MAIL_KEY}` },
  });
  expect(response.status()).toBe(204);
}

async function signInWithMfa(page: Page, email: string, returnTo: string) {
  await page.goto(`/en/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await button(page, "Sign in").click();
  await expect(page).toHaveURL(returnTo);
  await button(page, "Set up authenticator").click();
  const key = (await page.locator("code").innerText()).trim();
  await page.getByLabel("Authenticator code").fill(authenticator(key));
  await button(page, "Verify and enter").click();
}

test("reviewer publishes, suspends, restores, and unpublishes with confirmation, reload, customer policy, conflicts, and bounded fetches", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await triggerFixture(page, "seed-visibility");

  await signInWithMfa(page, "visibility-reviewer@example.test", "/admin/restaurants?state=approved");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  const detailGets: string[] = [];
  const csrfGets: string[] = [];
  page.on("request", req => {
    const url = req.url();
    if (req.method() === "GET" && /\/api\/v1\/staff\/restaurants\/[0-9a-f-]{36}$/i.test(url)) {
      detailGets.push(url);
    }
    if (detailGets.length > 0 && req.method() === "GET" && url.endsWith("/api/v1/auth/csrf")) {
      csrfGets.push(url);
    }
  });

  // Open the first approved restaurant detail page.
  await page.getByRole("link", { name: "Visibility Kitchen" }).click();
  await expect(page.getByRole("heading", { name: "Publication and suspension" })).toBeVisible();
  expect(detailGets).toHaveLength(1);
  expect(csrfGets).toHaveLength(0);

  const slug = "visibility-kitchen";
  await expect(page.getByText("/" + slug, { exact: true }).first()).toBeVisible();

  // Initially unpublished: direct customer endpoint returns 404.
  const beforePub = await page.request.get(`http://127.0.0.1:3211/api/v1/restaurants/${slug}`);
  expect(beforePub.status()).toBe(404);
  const beforeList = await page.request.get("http://127.0.0.1:3211/api/v1/restaurants");
  expect(beforeList.status()).toBe(200);
  expect((await beforeList.json()).items.some((item: { slug: string }) => item.slug === slug)).toBe(false);

  // Publish: Escape cancels confirmation dialog and returns focus; then confirm publishes.
  const publishBtn = button(page, "Publish");
  await publishBtn.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(publishBtn).toBeFocused();
  expect(csrfGets).toHaveLength(0);

  await publishBtn.click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm publish" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Restaurant published." })).toBeVisible();
  expect(csrfGets).toHaveLength(1);

  await page.reload();
  await expect(page.getByText("Published", { exact: true })).toBeVisible();
  const afterPub = await page.request.get(`http://127.0.0.1:3211/api/v1/restaurants/${slug}`);
  expect(afterPub.status()).toBe(200);
  const afterPubList = await page.request.get("http://127.0.0.1:3211/api/v1/restaurants");
  expect((await afterPubList.json()).items.some((item: { slug: string }) => item.slug === slug)).toBe(true);

  // Suspend: empty reason shows inline validation; valid reason opens alertdialog.
  await button(page, "Suspend").click();
  await expect(page.getByRole("alert").filter({ hasText: "Enter a reason." })).toBeVisible();
  await page.getByLabel("Suspension reason").fill("Temporary kitchen inspection");
  await button(page, "Suspend").click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirm suspend" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Restaurant suspended." })).toBeVisible();

  await page.reload();
  await expect(page.getByText("Suspended", { exact: true }).first()).toBeVisible();
  const afterSuspend = await page.request.get(`http://127.0.0.1:3211/api/v1/restaurants/${slug}`);
  expect(afterSuspend.status()).toBe(404);

  // Restore: prior publication becomes visible again.
  await page.getByLabel("Restoration reason").fill("Inspection passed");
  await button(page, "Restore").click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm restore" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Restaurant restored." })).toBeVisible();

  await page.reload();
  await expect(page.getByText("Suspended", { exact: true })).toHaveCount(0);
  const afterRestore = await page.request.get(`http://127.0.0.1:3211/api/v1/restaurants/${slug}`);
  expect(afterRestore.status()).toBe(200);

  // Unpublish: hides listing immediately while keeping approved state.
  await page.getByLabel("Unpublish reason").fill("Seasonal menu update");
  await button(page, "Unpublish").click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirm unpublish" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Restaurant unpublished." })).toBeVisible();

  await page.reload();
  await expect(page.getByText("Private", { exact: true }).first()).toBeVisible();
  const afterUnpub = await page.request.get(`http://127.0.0.1:3211/api/v1/restaurants/${slug}`);
  expect(afterUnpub.status()).toBe(404);

  // Simulated 409 stale_revision conflict displays ConflictBanner.
  await page.route("**/api/v1/staff/restaurants/visibility", route =>
    route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({ error: "stale_revision" }),
    }),
  );
  await button(page, "Publish").click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm publish" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Restaurant changed elsewhere" }),
  ).toBeVisible();
  await expect(button(page, "Refresh status")).toBeVisible();
  await page.unroute("**/api/v1/staff/restaurants/visibility");
  await button(page, "Refresh status").click();
  await expect(button(page, "Publish")).toBeEnabled();

  // Simulated 503 uncertain write never auto-retries.
  let postAttempts = 0;
  await page.route("**/api/v1/staff/restaurants/visibility", route => {
    postAttempts += 1;
    return route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "unavailable" }),
    });
  });
  await button(page, "Publish").click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm publish" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Outcome could not be confirmed" }),
  ).toBeVisible();
  await expect(button(page, "Recheck status")).toBeVisible();
  expect(postAttempts).toBe(1);
  await page.unroute("**/api/v1/staff/restaurants/visibility");

  // Responsive overflow + touch target checks (phone / tablet / desktop).
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const metrics = await page.evaluate(() => {
      const btn = Array.from(document.querySelectorAll("button")).find(
        el => el.textContent?.trim() === "Publish",
      );
      return {
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        btnHeight: btn ? btn.getBoundingClientRect().height : 0,
      };
    });
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(metrics.btnHeight).toBeGreaterThanOrEqual(44);
  }
});

test("support-only platform user is denied access to visibility actions", async ({ page }) => {
  await triggerFixture(page, "seed-visibility");
  await signInWithMfa(page, "visibility-denied@example.test", "/admin/restaurants");
  await expect(page.getByRole("heading", { name: "Operations permission required" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Publication and suspension" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Publish" })).toHaveCount(0);
});
