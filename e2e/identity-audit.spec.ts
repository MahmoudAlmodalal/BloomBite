import { expect, test, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";

const MAIL_KEY = process.env.BB02_MAIL_KEY!;
const PASSWORD = process.env.BB02_PASSWORD!;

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
) {
  const signInUrl = lang === "en" ? "/en/sign-in" : "/sign-in";
  await page.goto(`${signInUrl}?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByLabel(lang === "en" ? "Email" : "البريد الإلكتروني", { exact: true }).fill(email);
  await page.getByLabel(lang === "en" ? "Password" : "كلمة المرور", { exact: true }).fill(PASSWORD);
  await button(page, lang === "en" ? "Sign in" : "تسجيل الدخول").click();
  await expect(page).toHaveURL(returnTo);
  await button(page, lang === "en" ? "Set up authenticator" : "إعداد تطبيق المصادقة").click();
  const key = (await page.locator("code").innerText()).trim();
  await page
    .getByLabel(lang === "en" ? "Authenticator code" : "رمز المصادقة")
    .fill(authenticator(key));
  await button(page, lang === "en" ? "Verify and enter" : "تحقق وادخل").click();
}

test("platform admin filters audit history, paginates stably, reloads, handles empty/invalid/retry/stale states, and never leaks restricted fields", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await triggerFixture(page, "seed-audit-history");

  const auditReads: string[] = [];
  const overviewReads: string[] = [];
  page.on("request", req => {
    const url = req.url();
    if (req.method() === "GET" && /\/api\/v1\/staff\/audit(?:\?|$)/.test(url)) {
      auditReads.push(url);
    }
    if (req.method() === "GET" && url.endsWith("/api/v1/staff/overview")) {
      overviewReads.push(url);
    }
  });

  await signInAndVerifyMfa(page, "audit-admin@example.test", "/admin/audit", "en");
  await expect(page.getByRole("heading", { name: "Platform audit history" })).toBeVisible();
  await expect(page.getByText("HTTP 200").first()).toBeVisible();
  // Bounded single fetch per view (no duplicate fetches).
  expect(auditReads).toHaveLength(1);
  expect(overviewReads).toHaveLength(1);

  // Keyboard focus is visible on filter controls.
  const outcomeSelect = page.getByLabel("Outcome");
  await outcomeSelect.focus();
  await expect(outcomeSelect).toBeFocused();

  // Filter to failed actions only, verify URL and reload persistence.
  await outcomeSelect.selectOption("failed");
  await button(page, "Apply filter").click();
  await expect(page).toHaveURL("/admin/audit?outcome=failed");
  await expect(page.getByText("HTTP 404").first()).toBeVisible();
  await expect(page.getByText("HTTP 200")).toHaveCount(0);
  expect(auditReads).toHaveLength(2);
  expect(overviewReads).toHaveLength(1);

  await page.reload();
  await expect(page.getByText("HTTP 404").first()).toBeVisible();
  await expect(page.getByText("HTTP 200")).toHaveCount(0);

  // Clear filters and paginate stably across >30 seeded rows using page_size=10.
  await button(page, "Clear").click();
  await expect(page).toHaveURL("/admin/audit");
  await page.getByLabel("Per page").selectOption("10");
  await button(page, "Apply filter").click();
  await expect(page).toHaveURL("/admin/audit?page_size=10");
  await expect(page.locator("[data-audit-id]")).toHaveCount(10);
  const page1Ids = await page.locator("[data-audit-id]").evaluateAll(nodes =>
    nodes.map(node => node.getAttribute("data-audit-id")),
  );
  expect(page1Ids.length).toBe(10);

  await page.getByRole("link", { name: "Older events" }).click();
  await expect(page).toHaveURL("/admin/audit?page=2&page_size=10");
  await expect(page.locator("[data-audit-id]")).toHaveCount(10);
  const page2Ids = await page.locator("[data-audit-id]").evaluateAll(nodes =>
    nodes.map(node => node.getAttribute("data-audit-id")),
  );
  expect(page2Ids.length).toBe(10);
  expect(page1Ids.filter(id => page2Ids.includes(id))).toHaveLength(0);

  // Reload page 2 and verify same stable rows persist.
  await page.reload();
  await expect(page.locator("[data-audit-id]")).toHaveCount(10);
  const page2ReloadIds = await page.locator("[data-audit-id]").evaluateAll(nodes =>
    nodes.map(node => node.getAttribute("data-audit-id")),
  );
  expect(page2ReloadIds).toEqual(page2Ids);

  // Return navigation to page 1 preserves page_size.
  await page.getByRole("link", { name: "Newer events" }).click();
  await expect(page).toHaveURL("/admin/audit?page_size=10");

  // Privacy: restricted email/phone/token text seeded inside fixture events never appears.
  const bodyText = await page.locator("main").innerText();
  expect(bodyText).not.toContain("private@example.test");
  expect(bodyText).not.toContain("leak-before@example.test");
  expect(bodyText).not.toContain("+970599123456");
  expect(bodyText).not.toContain("TopSecretPassword!");

  // Direct link with private query parameter is rejected by Django with 400 alert.
  await page.goto("/admin/audit?email=private@example.test");
  await expect(page.locator("main").getByRole("alert").filter({ hasText: "Invalid filter" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Reset filters" })).toBeVisible();

  // Invalid outcome returns explicit 400 alert.
  await page.goto("/admin/audit?outcome=bogus");
  await expect(page.locator("main").getByRole("alert").filter({ hasText: "Invalid filter" })).toBeVisible();

  // Empty match state for valid unknown action identifier.
  await page.goto("/admin/audit?action=no_such_action");
  await expect(page.getByRole("heading", { name: "No matching audit events" })).toBeVisible();

  // 401 on audit read preserves sanitized safe filters in sign-in returnTo and strips sensitive params.
  const auditApiPattern = "**/api/v1/staff/audit*";
  await page.route(auditApiPattern, route =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: "unauthorized" }),
    }),
  );
  await page.goto("/admin/audit?outcome=failed&page=2&page_size=10&token=secret-drop");
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
    "/admin/audit?outcome=failed&page=2&page_size=10",
  );
  await page.unroute(auditApiPattern);

  // Retry state recovers after transient 503.
  let failOnce = true;
  await page.route(auditApiPattern, route => {
    if (failOnce) {
      failOnce = false;
      return route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({ error: "unavailable" }),
      });
    }
    return route.continue();
  });
  await page.goto("/admin/audit");
  await expect(page.getByRole("heading", { name: "Unable to load audit history" })).toBeVisible();
  await button(page, "Retry").click();
  await expect(page.getByText("HTTP 200").first()).toBeVisible();
  await page.unroute(auditApiPattern);

  // Stale-response cancellation: slow `success` response must not overwrite fast `failed` response.
  let markIntercepted!: () => void;
  const intercepted = new Promise<void>(resolve => {
    markIntercepted = resolve;
  });
  let releaseSlow!: () => void;
  const gate = new Promise<void>(resolve => {
    releaseSlow = resolve;
  });
  await page.route("**/api/v1/staff/audit?outcome=success*", async route => {
    markIntercepted();
    await gate;
    await route
      .fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            {
              id: 999999,
              action: "stale_event_marker",
              status: 200,
              outcome: "success",
              created_at: "2026-12-20T00:00:00Z",
              operator_id: 1,
              restaurant_id: null,
              target_user_id: null,
              target_session_id: null,
              before: [],
              after: [],
              reason: "STALE_AUDIT_ROW",
            },
          ],
          page: 1,
          page_size: 30,
          total_count: 1,
          total_pages: 1,
          has_next: false,
          has_previous: false,
          filters: {
            action: "",
            outcome: "success",
            status: null,
            operator_id: null,
            target_user_id: null,
            target_session_id: null,
            restaurant_id: null,
            date_from: null,
            date_to: null,
          },
          actions: ["stale_event_marker"],
        }),
      })
      .catch(() => {
        /* Aborted on filter switch — expected. */
      });
  });

  await page.goto("/admin/audit?outcome=success");
  await intercepted;
  await page.getByLabel("Outcome").selectOption("failed");
  await button(page, "Apply filter").click();
  await expect(page.getByText("HTTP 404").first()).toBeVisible();
  releaseSlow();
  await page.waitForTimeout(300);
  await expect(page.getByText("STALE_AUDIT_ROW")).toHaveCount(0);
  await page.unroute("**/api/v1/staff/audit?outcome=success*");

  // Responsive EN light checks across phone / tablet / desktop (zero horizontal page overflow).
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
        dir: shell?.getAttribute("dir"),
        theme: shell?.getAttribute("data-theme"),
        overflow: root.scrollWidth - window.innerWidth,
      };
    });
    expect(metrics.dir).toBe("ltr");
    expect(metrics.theme).toBe("light");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
  }
});

test("Arabic dark audit history renders RTL with zero horizontal page overflow and internal table scrolling on phone", async ({
  page,
}) => {
  await triggerFixture(page, "seed-audit-history");
  await signInAndVerifyMfa(page, "audit-ar@example.test", "/admin/audit", "ar");
  await expect(page.getByRole("heading", { name: "سجل تدقيق المنصة" })).toBeVisible();
  await expect(page.getByText("HTTP 200").first()).toBeVisible();

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const metrics = await page.evaluate(() => {
      const shell = document.querySelector("[data-theme]");
      const root = document.documentElement;
      const scroller = document.querySelector("[role='region']");
      return {
        lang: shell?.getAttribute("lang"),
        dir: shell?.getAttribute("dir"),
        theme: shell?.getAttribute("data-theme"),
        bg: shell ? getComputedStyle(shell).backgroundColor : "",
        overflow: root.scrollWidth - window.innerWidth,
        tableCanScroll: scroller ? scroller.scrollWidth > scroller.clientWidth : false,
      };
    });
    expect(metrics.lang).toBe("ar");
    expect(metrics.dir).toBe("rtl");
    expect(metrics.theme).toBe("dark");
    expect(metrics.bg).toBe("rgb(21, 24, 30)");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    if (viewport.width === 390) {
      expect(metrics.tableCanScroll).toBe(true);
    }
  }
});

test("restricted operations-only staff member is denied /admin/audit and /api/v1/staff/audit", async ({
  page,
}) => {
  await signInAndVerifyMfa(page, "audit-ops@example.test", "/admin/audit", "en");
  await expect(page.getByRole("heading", { name: "Admin permission required" })).toBeVisible();
  expect((await page.request.get("/api/v1/staff/audit")).status()).toBe(403);
  expect((await page.request.post("/api/v1/staff/audit")).status()).toBe(405);
});
