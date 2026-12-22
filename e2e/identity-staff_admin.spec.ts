import { expect, test, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";

const MAIL_KEY = process.env.BB02_MAIL_KEY!;
const PASSWORD = process.env.BB02_PASSWORD!;

/**
 * Required E2E fixture: POST http://127.0.0.1:3211/fixtures/seed-staff-admin
 * Seeds:
 * - a-staff-admin-en@example.test (platform, can_manage=True, language="en", theme="light")
 * - staff-admin-ar@example.test (platform, can_manage=True, language="ar", theme="dark")
 * - staff-ops-only@example.test (platform, operations=True, can_manage=False, language="en", theme="light")
 * - a-staff-target-fin@example.test (platform, finance=True, active=True, language="en", theme="light")
 * - a-staff-target-ops@example.test (platform, operations=True, active=True, language="en", theme="light") + customer grant
 */
async function triggerFixture(page: Page, action: string) {
  const response = await page.request.post(`http://127.0.0.1:3211/fixtures/${action}`, {
    headers: { Authorization: `Bearer ${MAIL_KEY}` },
  });
  expect(response.status()).toBe(204);
}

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
  if (!existingKey) await button(page, lang === "en" ? "Set up authenticator" : "إعداد تطبيق المصادقة").click();
  const key = existingKey ?? (await page.locator("code").innerText()).trim();
  await page
    .getByLabel(lang === "en" ? "Authenticator code" : "رمز المصادقة")
    .fill(authenticator(key, Date.now() + (existingKey ? 30000 : 0)));
  await button(page, lang === "en" ? "Verify and enter" : "تحقق وادخل").click();
  return key;
}

test("admin updates permissions, suspends and restores staff with MFA, handles conflict/uncertain/empty/error states, and keeps bounded fetches", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await triggerFixture(page, "seed-staff-admin");

  const teamGets: string[] = [];
  const overviewGets: string[] = [];
  const csrfGets: string[] = [];
  page.on("request", req => {
    const url = req.url();
    if (req.method() === "GET" && /\/api\/v1\/staff\/team(?:\?|$)/.test(url)) {
      teamGets.push(url);
    }
    if (req.method() === "GET" && url.endsWith("/api/v1/staff/overview")) {
      overviewGets.push(url);
    }
    if (overviewGets.length > 0 && req.method() === "GET" && url.endsWith("/api/v1/auth/csrf")) {
      csrfGets.push(url);
    }
  });

  // Unauthenticated deep link strips sensitive params while preserving safe filters.
  await page.goto("/admin/staff?status=active&page_size=10&token=secret-drop&email=leak@x.test");
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
    "/admin/staff?status=active&page_size=10",
  );

  await signInAndVerifyMfa(page, "a-staff-admin-en@example.test", "/admin/staff", "en");
  await expect(page.getByRole("heading", { level: 1, name: "Platform staff" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "a-staff-target-fin@example.test" })).toBeVisible();
  await expect(page.getByText("You", { exact: true })).toBeVisible();

  // Bounded single GET on initial load, zero CSRF prefetch.
  expect(teamGets).toHaveLength(1);
  expect(overviewGets).toHaveLength(1);
  expect(csrfGets).toHaveLength(0);

  // Self card exposes no mutation controls.
  const selfCard = page.locator("section").filter({ hasText: "a-staff-admin-en@example.test" });
  await expect(selfCard.getByRole("button", { name: "Save permissions" })).toHaveCount(0);
  await expect(selfCard.getByRole("button", { name: "Suspend platform access" })).toHaveCount(0);

  // Update target permissions (finance -> support) with reason, reload to confirm persistence.
  const finCard = page.locator("section").filter({ hasText: "a-staff-target-fin@example.test" });
  await finCard.getByLabel("Finance").uncheck();
  await finCard.getByLabel("Support").check();
  await finCard.getByLabel("Reason for change").fill("Help desk rotation");
  await finCard.getByRole("button", { name: "Save permissions" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Staff access updated." })).toBeVisible();
  expect(csrfGets).toHaveLength(1);

  await page.reload();
  const finCardAfter = page.locator("section").filter({ hasText: "a-staff-target-fin@example.test" });
  await expect(finCardAfter.getByLabel("Support")).toBeChecked();
  await expect(finCardAfter.getByLabel("Finance")).not.toBeChecked();

  // Suspend dialog keyboard cancel (Escape) leaves member active, then confirm suspends.
  const opsCard = page.locator("section").filter({ hasText: "a-staff-target-ops@example.test" });
  await opsCard.getByLabel("Reason for change").fill("Temporary leave");
  await opsCard.getByRole("button", { name: "Suspend platform access" }).click();
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  await opsCard.getByRole("button", { name: "Suspend platform access" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirm suspension" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Staff access updated." })).toBeVisible();

  // Filter to suspended and verify persistence across reload.
  await page.getByLabel("Account status").selectOption("suspended");
  await button(page, "Apply filter").click();
  await expect(page).toHaveURL("/admin/staff?status=suspended");
  await expect(page.getByRole("heading", { name: "a-staff-target-ops@example.test" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "a-staff-target-ops@example.test" })).toBeVisible();

  // Restore staff access via dialog confirmation -> suspended filter becomes empty state.
  const suspendedCard = page.locator("section").filter({ hasText: "a-staff-target-ops@example.test" });
  await suspendedCard.getByLabel("Reason for change").fill("Returned from leave");
  await suspendedCard.getByRole("button", { name: "Restore platform access" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirm restoration" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Staff access updated." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No staff match this filter" })).toBeVisible();
  await expect(suspendedCard).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "No staff match this filter" })).toBeVisible();

  // Invalid filter banner with reset link.
  await page.goto("/admin/staff?status=bogus");
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
  await expect(page.getByRole("search").getByRole("link", { name: "Reset filters" })).toBeVisible();

  // Simulated 409 conflict banner.
  await page.goto("/admin/staff");
  const conflictTarget = page.locator("section").filter({ hasText: "a-staff-target-fin@example.test" });
  await page.route("**/api/v1/staff/team", route => {
    if (route.request().method() === "POST") {
      return route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ error: "conflict" }),
      });
    }
    return route.continue();
  });
  await conflictTarget.getByLabel("Operations").check();
  await conflictTarget.getByLabel("Reason for change").fill("Conflict check");
  await conflictTarget.getByRole("button", { name: "Save permissions" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Staff access changed elsewhere" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Refresh staff access" })).toBeVisible();
  await page.unroute("**/api/v1/staff/team");
  await page.getByRole("button", { name: "Refresh staff access" }).click();
  await conflictTarget.getByLabel("Operations").check();
  await conflictTarget.getByLabel("Reason for change").fill("Rechecked access");

  // Uncertain write (503) never auto-retries and instructs operator to recheck first.
  let postAttempts = 0;
  await page.route("**/api/v1/staff/team", route => {
    if (route.request().method() === "POST") {
      postAttempts += 1;
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "unavailable" }),
      });
    }
    return route.continue();
  });
  await conflictTarget.getByRole("button", { name: "Save permissions" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Outcome could not be confirmed" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Recheck current access" })).toBeVisible();
  expect(postAttempts).toBe(1);
  await page.unroute("**/api/v1/staff/team");

  // Responsive EN light checks across phone / tablet / desktop + touch targets + visual snapshot.
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const metrics = await page.evaluate(() => {
      const shell = document.querySelector("[data-theme]");
      const root = document.documentElement;
      const saveBtn = Array.from(document.querySelectorAll("button")).find(
        el => el.textContent?.trim() === "Save permissions",
      );
      return {
        dir: shell?.getAttribute("dir"),
        theme: shell?.getAttribute("data-theme"),
        overflow: root.scrollWidth - window.innerWidth,
        btnHeight: saveBtn ? saveBtn.getBoundingClientRect().height : 0,
      };
    });
    expect(metrics.dir).toBe("ltr");
    expect(metrics.theme).toBe("light");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(metrics.btnHeight).toBeGreaterThanOrEqual(48);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("Arabic dark admin staff page renders RTL cleanly across phone, tablet, and desktop", async ({
  page,
}) => {
  await triggerFixture(page, "seed-staff-admin");
  await signInAndVerifyMfa(page, "staff-admin-ar@example.test", "/admin/staff", "ar");
  await expect(page.getByRole("heading", { level: 1, name: "فريق المنصة" })).toBeVisible();

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const metrics = await page.evaluate(() => {
      const shell = document.querySelector("[data-theme]");
      const root = document.documentElement;
      return {
        lang: shell?.getAttribute("lang"),
        dir: shell?.getAttribute("dir"),
        theme: shell?.getAttribute("data-theme"),
        bg: shell ? getComputedStyle(shell).backgroundColor : "",
        overflow: root.scrollWidth - window.innerWidth,
      };
    });
    expect(metrics.lang).toBe("ar");
    expect(metrics.dir).toBe("rtl");
    expect(metrics.theme).toBe("dark");
    expect(metrics.bg).toBe("rgb(21, 24, 30)");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 390, height: 844 });
});

test("restricted non-admin staff member is denied /admin/staff and /api/v1/staff/team", async ({
  page,
}) => {
  await triggerFixture(page, "seed-staff-admin");
  await signInAndVerifyMfa(page, "staff-ops-only@example.test", "/admin/staff", "en");
  await expect(
    page.getByRole("heading", { name: "Platform administrator permission required" }),
  ).toBeVisible();
  expect((await page.request.get("/api/v1/staff/team")).status()).toBe(403);
  expect((await page.request.post("/api/v1/staff/team", { data: {} })).status()).toBe(403);
});

test("target session is revoked immediately after permission change and fresh MFA enforces new capabilities", async ({
  browser,
  page,
}) => {
  await triggerFixture(page, "seed-staff-admin");
  const targetContext = await browser.newContext();
  const targetPage = await targetContext.newPage();
  try {
    const key = await signInAndVerifyMfa(targetPage, "a-staff-target-fin@example.test", "/admin", "en");
    await expect(targetPage.getByRole("navigation", { name: "Platform navigation" }).getByRole("link", { name: "Ledger" })).toBeVisible();

    await signInAndVerifyMfa(page, "staff-revoke@example.test", "/admin/staff", "en");
    const finCard = page.locator("section").filter({ hasText: "a-staff-target-fin@example.test" });
    await finCard.getByLabel("Finance").uncheck();
    await finCard.getByLabel("Support").check();
    await finCard.getByLabel("Reason for change").fill("Live session revoke check");
    await finCard.getByRole("button", { name: "Save permissions" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Staff access updated." })).toBeVisible();

    // Existing target session is immediately unauthorized.
    expect((await targetPage.request.get("/api/v1/auth/session")).status()).toBe(401);

    // Re-login + fresh MFA exposes Support and removes Finance navigation and direct access.
    await signInAndVerifyMfa(targetPage, "a-staff-target-fin@example.test", "/admin", "en", key);
    await expect(targetPage.getByRole("navigation", { name: "Platform navigation" }).getByRole("link", { name: "Support cases" })).toBeVisible();
    await expect(targetPage.getByRole("navigation", { name: "Platform navigation" }).getByRole("link", { name: "Ledger" })).toHaveCount(0);
    expect((await targetPage.request.get("/api/v1/staff/console/ledger")).status()).toBe(403);
  } finally {
    await targetContext.close();
  }
});
