import { expect, test, type Page } from "@playwright/test";
import { authenticator, button, delivered, signIn } from "./identity-helpers";

const MAIL_KEY = process.env.BB02_MAIL_KEY!;
const PASSWORD = process.env.BB02_PASSWORD!;

async function triggerFixture(page: Page, action: string) {
  const response = await page.request.post(`http://127.0.0.1:3211/fixtures/${action}`, {
    headers: { Authorization: `Bearer ${MAIL_KEY}` },
  });
  expect(response.status()).toBe(204);
}

async function enrollAndVerifyMfa(page: Page, lang: "en" | "ar" = "en") {
  await button(page, lang === "en" ? "Set up authenticator" : "إعداد تطبيق المصادقة").click();
  const key = (await page.locator("code").innerText()).trim();
  await page
    .getByLabel(lang === "en" ? "Authenticator code" : "رمز المصادقة")
    .fill(authenticator(key));
  await button(page, lang === "en" ? "Verify and enter" : "تحقق وادخل").click();
}

async function apiPost(page: Page, path: string, body: Record<string, unknown>, userId?: number) {
  const csrfResp = await page.request.get("/api/v1/auth/csrf");
  expect(csrfResp.status()).toBe(200);
  const { csrfToken } = (await csrfResp.json()) as { csrfToken: string };
  const headers: Record<string, string> = { "X-CSRFToken": csrfToken };
  if (userId !== undefined) headers["X-Identity-ID"] = String(userId);
  return page.request.post(`/api/v1/${path}`, { data: body, headers });
}

test("direct /admin link preserves deep link through sign-in and MFA, hides unauthorized tasks, and fits responsive AR/EN themes", async ({
  page,
}) => {
  test.setTimeout(120_000);

  // Unauthenticated access to /admin with safe & sensitive query params redirects to /sign-in with sanitized returnTo.
  await page.goto("/admin?tab=overview&token=secret-leak&email=private@example.test");
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  const signInUrl = new URL(page.url());
  expect(signInUrl.searchParams.get("returnTo")).toBe("/admin?tab=overview");

  // Sign in using English sign-in page preserving the same sanitized deep link.
  await page.goto("/en/sign-in?returnTo=%2Fadmin%3Ftab%3Doverview%26token%3Dleak");
  await page.getByLabel("Email", { exact: true }).fill("admin-overview@example.test");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await button(page, "Sign in").click();

  // Redirects straight back to /admin?tab=overview (no /en prefix) and gates behind MFA.
  await expect(page).toHaveURL("/admin?tab=overview");
  await expect(page.getByRole("heading", { name: "Verify platform access" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Restaurants" })).toHaveCount(0);

  const overviewPromise = page.waitForResponse(
    res => res.url().endsWith("/api/v1/staff/overview") && res.status() === 200,
  );
  await enrollAndVerifyMfa(page, "en");
  const overviewResp = await overviewPromise;
  expect(overviewResp.headers()["cache-control"]).toContain("private");
  expect(overviewResp.headers()["cache-control"]).toContain("no-store");

  await expect(page).toHaveURL("/admin?tab=overview");
  await expect(page.getByRole("heading", { level: 1, name: "Admin overview" })).toBeVisible();

  // can_manage grant sees Restaurants, Staff, Audit history, Dispatch, and does NOT see Support cases or Ledger.
  await expect(page.getByRole("navigation", { name: "Platform navigation" }).getByRole("link", { name: "Restaurants" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Platform navigation" }).getByRole("link", { name: "Staff" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Platform navigation" }).getByRole("link", { name: "Audit history" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Support cases" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ledger" })).toHaveCount(0);

  // Also verify /en/account shows the new Admin overview link while keeping legacy Staff console link intact.
  await page.goto("/en/account");
  await expect(page.getByRole("link", { name: "Admin overview" })).toHaveAttribute("href", "/admin");
  await expect(page.getByRole("link", { name: "Staff console" })).toHaveAttribute("href", "/api/v1/staff/console");

  // Responsive EN light checks across phone / tablet / desktop.
  await page.goto("/admin");
  await expect(page.getByRole("heading", { level: 1, name: "Admin overview" })).toBeVisible();
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const metrics = await page.evaluate(() => {
      const shell = document.querySelector("[data-theme]");
      const root = document.documentElement;
      const signOutBtn = Array.from(document.querySelectorAll("button")).find(
        el => el.textContent?.trim() === "Sign out",
      );
      return {
        dir: shell?.getAttribute("dir"),
        theme: shell?.getAttribute("data-theme"),
        bg: shell ? getComputedStyle(shell).backgroundColor : "",
        overflow: root.scrollWidth - window.innerWidth,
        btnHeight: signOutBtn ? signOutBtn.getBoundingClientRect().height : 0,
      };
    });
    expect(metrics.dir).toBe("ltr");
    expect(metrics.theme).toBe("light");
    expect(metrics.bg).toBe("rgb(249, 250, 251)");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(metrics.btnHeight).toBeGreaterThanOrEqual(48);
  }
});

test("Arabic dark support-only admin sees only support tasks with RTL parity and zero overflow", async ({
  page,
}) => {
  await page.goto("/sign-in?returnTo=%2Fadmin");
  await page.getByLabel("البريد الإلكتروني", { exact: true }).fill("admin-support@example.test");
  await page.getByLabel("كلمة المرور", { exact: true }).fill(PASSWORD);
  await button(page, "تسجيل الدخول").click();

  await expect(page).toHaveURL("/admin");
  await expect(page.getByRole("heading", { name: "التحقق بخطوتين للمنصة" })).toBeVisible();
  await enrollAndVerifyMfa(page, "ar");

  await expect(page.getByRole("heading", { level: 1, name: "لوحة الإدارة" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "التنقل في المنصة" }).getByRole("link", { name: "طلبات الدعم" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "التنقل في المنصة" }).getByRole("link", { name: "بلاغات التقييمات" })).toBeVisible();
  // Operations & admin tools must remain completely hidden for support-only staff.
  await expect(page.getByRole("link", { name: "المطاعم" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "الموظفون" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "دفتر الحسابات" })).toHaveCount(0);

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
});

test("customer and revoked platform grants are denied access to /admin", async ({ browser }) => {
  const customerCtx = await browser.newContext();
  const customer = await customerCtx.newPage();
  try {
    await signIn(customer, "first@example.test");
    expect((await customer.request.get("/api/v1/staff/overview")).status()).toBe(403);
    await customer.goto("/admin");
    await expect(customer.getByRole("heading", { name: "Access denied" })).toBeVisible();
    await expect(customer.getByRole("link", { name: "Restaurants" })).toHaveCount(0);
    await expect(customer.getByRole("link", { name: "Staff" })).toHaveCount(0);
  } finally {
    await customerCtx.close();
  }

  const revokedCtx = await browser.newContext();
  const staff = await revokedCtx.newPage();
  try {
    await staff.goto("/en/sign-in?returnTo=%2Fadmin");
    await staff.getByLabel("Email", { exact: true }).fill("admin-revoked@example.test");
    await staff.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await button(staff, "Sign in").click();
    await expect(staff).toHaveURL("/admin");
    await enrollAndVerifyMfa(staff, "en");
    await expect(staff.getByRole("heading", { level: 1, name: "Admin overview" })).toBeVisible();

    // Revoke platform grant server-side and verify next load is rejected cleanly.
    await triggerFixture(staff, "revoke-admin");
    expect((await staff.request.get("/api/v1/staff/overview")).status()).toBe(401);
    await staff.reload();
    await expect(staff).toHaveURL(/\/sign-in\?returnTo=%2Fadmin/);
    await expect(staff.getByRole("link", { name: "Staff" })).toHaveCount(0);
  } finally {
    await revokedCtx.close();
  }
});

test("workspace switching clears previous restaurant data, ignores late responses, and synchronizes across tabs", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const email = "multi-rest@example.test";

  // Invite multi-rest@example.test to "Other" (via other-owner) and "Samboro Ramen" (via menu-owner).
  const ownerCtx1 = await browser.newContext();
  const owner1 = await ownerCtx1.newPage();
  let token1 = "";
  try {
    await signIn(owner1, "other-owner@example.test");
    await button(owner1, "Restaurant · Other").click();
    await owner1.getByLabel("Team email").fill(email);
    await owner1.getByLabel("Team role").selectOption("manager");
    await button(owner1, "Send invitation").click();
    await expect(owner1.getByText("Invitation sent.")).toBeVisible();
    token1 = (await delivered(owner1, email)).trim().split("\n").at(-1)!;
  } finally {
    await ownerCtx1.close();
  }

  // Register multi-rest user from first invitation.
  const userCtx = await browser.newContext();
  const page = await userCtx.newPage();
  try {
    await page.goto("/en/invite");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByLabel("Invitation code").fill(token1);
    await button(page, "Join with invitation").click();
    await expect(page.getByText("You can now sign in.")).toBeVisible();

    // Send second invitation to Samboro Ramen.
    const ownerCtx2 = await browser.newContext();
    const owner2 = await ownerCtx2.newPage();
    let token2 = "";
    try {
      await signIn(owner2, "menu-owner@example.test");
      await button(owner2, "Restaurant · Samboro Ramen").click();
      await owner2.getByLabel("Team email").fill(email);
      await owner2.getByLabel("Team role").selectOption("kitchen");
      await button(owner2, "Send invitation").click();
      await expect(owner2.getByText("Invitation sent.")).toBeVisible();
      token2 = (await delivered(owner2, email)).trim().split("\n").at(-1)!;
    } finally {
      await ownerCtx2.close();
    }

    // Sign in and accept second invitation so user holds two restaurant grants.
    await signIn(page, email);
    const sessionResp = await page.request.get("/api/v1/auth/session");
    const initialSession = (await sessionResp.json()) as { id: number };
    const acceptResp = await apiPost(page, "auth/invite/accept", { token: token2 }, initialSession.id);
    expect(acceptResp.status()).toBe(200);

    // Open /workspace; verify the user must choose a workspace first and platform navigation is absent.
    await page.goto("/workspace");
    await expect(page.getByRole("heading", { level: 1, name: "اختر مساحة العمل" })).toBeVisible();
    await expect(page.getByRole("link", { name: "الموظفون" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "لوحة الإدارة" })).toHaveCount(0);

    // Select "آخر" (Other) from the workspace selector card.
    await page.getByRole("button", { name: /مطعم · آخر/ }).click();
    await expect(page.getByRole("heading", { level: 1, name: "آخر" })).toBeVisible();
    await expect(page.getByRole("link", { name: "الموظفون" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "لوحة الإدارة" })).toHaveCount(0);

    const afterJoin = (await (await page.request.get("/api/v1/auth/session")).json()) as {
      grants: Array<{ id: number; role: string; restaurant_name: string | null }>;
    };
    const otherGrant = afterJoin.grants.find(g => g.restaurant_name === "آخر")!;
    const samboroGrant = afterJoin.grants.find(g => g.restaurant_name === "سامبورو رامن")!;
    expect(otherGrant).toBeTruthy();
    expect(samboroGrant).toBeTruthy();

    // Open a second tab on /workspace to verify cross-tab session channel clearing.
    const secondTab = await userCtx.newPage();
    await secondTab.goto("/workspace");
    await expect(secondTab.getByRole("heading", { level: 1, name: "آخر" })).toBeVisible();

    // Hold a real in-flight /api/v1/workspace?grant_id=<otherGrant> response on reload, switch away to Samboro Ramen,
    // release the stale payload afterwards, and verify it never overwrites Samboro Ramen.
    let markIntercepted!: () => void;
    const intercepted = new Promise<void>(resolve => {
      markIntercepted = resolve;
    });
    let releaseStale!: () => void;
    const staleGate = new Promise<void>(resolve => {
      releaseStale = resolve;
    });
    await page.route(`**/api/v1/workspace?grant_id=${otherGrant.id}`, async route => {
      markIntercepted();
      await staleGate;
      await route
        .fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ ...otherGrant, member_count: 99 }),
        })
        .catch(() => {
          /* Aborted by client on switch — expected. */
        });
    });

    await page.reload();
    await intercepted;
    await expect(page.getByRole("heading", { level: 1, name: "آخر" })).toHaveCount(0);

    // Hold a real in-flight POST /api/v1/workspace/select so we prove Tab 2 does NOT prematurely clear/re-read
    // before the server commits, AND updates to "سامبورو رامن" once the POST actually succeeds.
    let markSelectIntercepted!: () => void;
    const selectIntercepted = new Promise<void>(resolve => {
      markSelectIntercepted = resolve;
    });
    let releaseSelect!: () => void;
    const selectGate = new Promise<void>(resolve => {
      releaseSelect = resolve;
    });
    let selectHitCount = 0;
    await page.route("**/api/v1/workspace/select", async route => {
      selectHitCount += 1;
      if (selectHitCount === 1) {
        markSelectIntercepted();
        await selectGate;
        await route.continue();
        return;
      }
      if (selectHitCount === 2) {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ error: "internal_error" }),
        });
        return;
      }
      await route.continue();
    });

    // Switch active workspace from "آخر" to "سامبورو رامن" while the stale "آخر" read is still in flight.
    await page.getByLabel("مساحة العمل النشطة").selectOption(String(samboroGrant.id));
    await button(page, "تبديل مساحة العمل").click();

    await selectIntercepted;
    // Before POST commits, Tab 2 must still show "آخر" (no premature broadcast).
    await expect(secondTab.getByRole("heading", { level: 1, name: "آخر" })).toBeVisible();

    releaseSelect();
    await expect(page.getByRole("heading", { level: 1, name: "سامبورو رامن" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "آخر" })).toHaveCount(0);

    // Release delayed response for "آخر" and confirm Samboro Ramen remains rendered.
    releaseStale();
    await page.waitForTimeout(300);
    await expect(page.getByRole("heading", { level: 1, name: "سامبورو رامن" })).toBeVisible();
    await expect(page.getByText("99")).toHaveCount(0);

    // Verify second tab updated to "سامبورو رامن" after the post-commit bloombite-session broadcast.
    await expect(secondTab.getByRole("heading", { level: 1, name: "سامبورو رامن" })).toBeVisible();

    // Regression: failed POST /api/v1/workspace/select (500) must keep the switch-error banner visible
    // and leave the switcher usable for retry without prematurely changing Tab 2.
    await page.getByLabel("مساحة العمل النشطة").selectOption(String(otherGrant.id));
    await button(page, "تبديل مساحة العمل").click();
    await expect(
      page.locator("main").getByRole("alert").filter({ hasText: "تعذّر تبديل مساحة العمل" }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "سامبورو رامن" })).toBeVisible();
    await expect(secondTab.getByRole("heading", { level: 1, name: "سامبورو رامن" })).toBeVisible();
    // Switcher must not remain stuck busy/disabled; re-selecting the target workspace retries cleanly.
    await expect(page.getByLabel("مساحة العمل النشطة")).toBeEnabled();
    await expect(button(page, "تبديل مساحة العمل")).not.toHaveAttribute("aria-busy", "true");
    await page.unroute(`**/api/v1/workspace?grant_id=${otherGrant.id}`);
    await page.getByLabel("مساحة العمل النشطة").selectOption(String(otherGrant.id));
    await expect(button(page, "تبديل مساحة العمل")).toBeEnabled();
    await button(page, "تبديل مساحة العمل").click();
    await expect(page.getByRole("heading", { level: 1, name: "آخر" })).toBeVisible();
    await expect(secondTab.getByRole("heading", { level: 1, name: "آخر" })).toBeVisible();
    await secondTab.close();
  } finally {
    await userCtx.close();
  }
});
