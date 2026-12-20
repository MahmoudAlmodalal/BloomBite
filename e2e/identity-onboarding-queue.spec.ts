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

test("operations reviewer filters, paginates, opens detail, returns preserving state & page, and handles empty/invalid/stale states", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await triggerFixture(page, "seed-onboarding-queue");

  const queueReads: string[] = [];
  const overviewReads: string[] = [];
  page.on("request", req => {
    const url = req.url();
    if (req.method() === "GET" && /\/api\/v1\/staff\/restaurants(?:\?|$)/.test(url)) {
      queueReads.push(url);
    }
    if (req.method() === "GET" && url.endsWith("/api/v1/staff/overview")) {
      overviewReads.push(url);
    }
  });

  await signInAndVerifyMfa(page, "queue-reviewer@example.test", "/admin/restaurants", "en");
  await expect(page.getByRole("heading", { name: "Restaurant onboarding queue" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Queue Submitted 00" })).toBeVisible();
  // Bounded single fetch on initial view (no duplicate requests).
  expect(queueReads).toHaveLength(1);
  expect(overviewReads).toHaveLength(1);

  // Filter to draft, verify URL + server-side pagination (30 seeded + existing Other draft = 31 drafts -> 4 pages).
  await page.getByLabel("Per page").selectOption("10");
  await page.getByLabel("Review status").selectOption("draft");
  await button(page, "Apply filter").click();
  await expect(page).toHaveURL("/admin/restaurants?state=draft&page_size=10");
  await expect(page.getByText("1 / 4")).toBeVisible();
  await expect(page.getByRole("link", { name: "Queue Draft 00" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Queue Submitted 00" })).toHaveCount(0);
  expect(queueReads).toHaveLength(2);
  expect(overviewReads).toHaveLength(1);

  // Page forward to page 2, reload, and verify URL/filter/page persist.
  await page.getByRole("link", { name: "Next" }).click();
  await expect(page).toHaveURL("/admin/restaurants?state=draft&page=2&page_size=10");
  await expect(page.getByText("2 / 4")).toBeVisible();
  await expect(page.getByRole("link", { name: "Queue Draft 10" })).toBeVisible();
  expect(queueReads).toHaveLength(3);
  expect(overviewReads).toHaveLength(1);

  await page.reload();
  await expect(page.getByText("2 / 4")).toBeVisible();
  await expect(page.getByRole("link", { name: "Queue Draft 10" })).toBeVisible();

  // Open detail and verify authorized profile, contact info, warnings, and legacy fallback links.
  await page.getByRole("link", { name: "Queue Draft 10" }).click();
  await expect(page).toHaveURL(/\/admin\/restaurants\/[0-9a-f-]+\?state=draft&page=2&page_size=10$/);
  const detailPath = new URL(page.url()).pathname;
  await expect(page.getByRole("heading", { name: "Queue Draft 10" })).toBeVisible();
  await expect(page.getByText("draft-10@example.test")).toBeVisible();
  await expect(page.getByText("+970599100001")).toBeVisible();
  await expect(page.getByRole("link", { name: "Delivery zones and fees" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Open in legacy console (actions)" })).toBeVisible();

  // Return to queue preserving state, page, and page_size.
  await page.getByRole("link", { name: "Back to queue" }).click();
  await expect(page).toHaveURL("/admin/restaurants?state=draft&page=2&page_size=10");
  await expect(page.getByText("2 / 4")).toBeVisible();
  await expect(page.getByRole("link", { name: "Queue Draft 10" })).toBeVisible();

  // Regression: 401 on detail fetch preserves sanitized state, page, and page_size in sign-in returnTo.
  const detailApiPath = `**/api/v1/staff/restaurants/${detailPath.split("/").at(-1)}`;
  await page.route(detailApiPath, route =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: "unauthorized" }),
    }),
  );
  await page.goto(`${detailPath}?state=draft&page=2&page_size=10&token=secret-drop`);
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
    `${detailPath}?state=draft&page=2&page_size=10`,
  );
  await page.unroute(detailApiPath);

  // Empty match state for `returned` (zero seeded returned rows).
  await page.goto("/admin/restaurants?state=returned");
  await expect(page.getByRole("heading", { name: "No restaurants match this filter" })).toBeVisible();

  // Invalid filter returns explicit 400 error banner with reset link.
  await page.goto("/admin/restaurants?state=bogus");
  await expect(page.locator("main").getByRole("alert").filter({ hasText: "Invalid filter" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Reset filters" })).toBeVisible();

  // Stale-response cancellation: hold a slow `draft` response while switching rapidly to `submitted`.
  let markDraftIntercepted!: () => void;
  const draftIntercepted = new Promise<void>(resolve => {
    markDraftIntercepted = resolve;
  });
  let releaseDraft!: () => void;
  const draftGate = new Promise<void>(resolve => {
    releaseDraft = resolve;
  });
  await page.route("**/api/v1/staff/restaurants?state=draft*", async route => {
    markDraftIntercepted();
    await draftGate;
    await route
      .fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          items: [
            {
              id: "11111111-1111-1111-1111-111111111111",
              slug: "stale-draft",
              name_en: "STALE DRAFT ROW",
              name_ar: "مسودة قديمة",
              title: "STALE DRAFT ROW",
              state: "draft",
              state_label: "Draft",
              published: false,
              suspended: false,
              updated_at: "2026-12-20T00:00:00Z",
            },
          ],
          page: 1,
          page_size: 30,
          total_count: 1,
          total_pages: 1,
          has_next: false,
          has_previous: false,
          state: "draft",
          states: [],
        }),
      })
      .catch(() => {
        /* Aborted on filter switch — expected. */
      });
  });

  await page.goto("/admin/restaurants?state=draft");
  await draftIntercepted;
  await page.getByLabel("Review status").selectOption("submitted");
  await button(page, "Apply filter").click();
  await expect(page.getByRole("link", { name: "Queue Submitted 00" })).toBeVisible();
  releaseDraft();
  await page.waitForTimeout(300);
  await expect(page.getByRole("link", { name: "Queue Submitted 00" })).toBeVisible();
  await expect(page.getByText("STALE DRAFT ROW")).toHaveCount(0);
  await page.unroute("**/api/v1/staff/restaurants?state=draft*");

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

test("Arabic dark queue renders RTL with zero horizontal page overflow and internal table scrolling on phone", async ({
  page,
}) => {
  await triggerFixture(page, "seed-onboarding-queue");
  await signInAndVerifyMfa(page, "queue-ar@example.test", "/admin/restaurants", "ar");
  await expect(page.getByRole("heading", { name: "قائمة مراجعة تسجيل المطاعم" })).toBeVisible();
  await expect(page.getByRole("link", { name: "طلب مرسل 00" })).toBeVisible();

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

test("restricted support-only reviewer is denied /admin/restaurants and /api/v1/staff/restaurants", async ({
  page,
}) => {
  await signInAndVerifyMfa(page, "queue-support@example.test", "/admin/restaurants", "en");
  await expect(page.getByRole("heading", { name: "Operations permission required" })).toBeVisible();
  expect((await page.request.get("/api/v1/staff/restaurants")).status()).toBe(403);
  expect((await page.request.post("/api/v1/staff/restaurants")).status()).toBe(405);
});
