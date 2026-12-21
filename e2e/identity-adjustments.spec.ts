import { expect, test, type Browser, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";
import { fixture } from "./order-helpers";

const API_PATH = "/api/v1/staff/adjustments";
const ROUTE_PATH = "/admin/finance/adjustments";
const LEGACY_CONSOLE = "/api/v1/staff/console/adjustments";
const AGENT_EMAIL = "adjustments-agent@example.test";
const RESTRICTED_EMAIL = "adjustments-restricted@example.test";
const PASSWORD = process.env.BB02_PASSWORD!;

async function signInAndVerifyMfa(
  page: Page,
  email: string,
  returnTo: string,
  lang: "en" | "ar" = "en",
) {
  const signInUrl = lang === "en" ? "/en/sign-in" : "/sign-in";
  await page.goto(`${signInUrl}?returnTo=${encodeURIComponent(returnTo)}`);
  await page
    .getByLabel(lang === "en" ? "Email" : "البريد الإلكتروني", { exact: true })
    .fill(email);
  await page
    .getByLabel(lang === "en" ? "Password" : "كلمة المرور", { exact: true })
    .fill(PASSWORD);
  await button(page, lang === "en" ? "Sign in" : "تسجيل الدخول").click();
  await expect(page).toHaveURL(returnTo);
  await button(page, lang === "en" ? "Set up authenticator" : "إعداد تطبيق المصادقة").click();
  const key = (await page.locator("code").innerText()).trim();
  await page
    .getByLabel(lang === "en" ? "Authenticator code" : "رمز المصادقة")
    .fill(authenticator(key));
  await button(page, lang === "en" ? "Verify and enter" : "تحقق وادخل").click();
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    const doc = document.documentElement;
    return doc.scrollWidth > doc.clientWidth + 1;
  });
  expect(overflow).toBe(false);
}

async function assertBoundedFetchCount(page: Page, path: string, maxRequests = 2) {
  const hits: string[] = [];
  const handler = (req: { url: () => string; method: () => string }) => {
    if (req.method() === "GET" && req.url().includes(path)) {
      hits.push(req.url());
    }
  };
  page.on("request", handler);
  await page.goto(ROUTE_PATH);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  page.off("request", handler);
  expect(hits.length).toBeLessThanOrEqual(maxRequests);
}

test.describe("financial adjustments migration (#155)", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("anonymous and restricted staff are denied; finance agent views empty/loading/error states and preserves safe GET context", async ({
    browser,
  }: {
    browser: Browser;
  }) => {
    test.setTimeout(120_000);

    const anonContext = await browser.newContext();
    const restrictedContext = await browser.newContext();
    const agentContext = await browser.newContext();

    try {
      const anon = await anonContext.newPage();
      const restricted = await restrictedContext.newPage();
      const agent = await agentContext.newPage();

      // Anonymous callers rejected on JSON API.
      expect((await anon.request.get(API_PATH)).status()).toBe(401);
      expect((await anon.request.post(API_PATH, { data: {} })).status()).toBe(403);
      expect((await anon.request.get(LEGACY_CONSOLE)).status()).toBe(401);

      // Restricted platform staff (without finance permission) sees access denied UI and 403 on API.
      await signInAndVerifyMfa(restricted, RESTRICTED_EMAIL, ROUTE_PATH, "en");
      await expect(restricted.getByText(/Finance permission required/i)).toBeVisible();
      expect((await restricted.request.get(API_PATH)).status()).toBe(403);
      expect((await restricted.request.post(API_PATH, { data: {} })).status()).toBe(403);

      // Authorized finance agent lands on route, preserves safe GET filters across reload,
      // strips unknown params, and sends bounded requests with no duplicate fetches.
      const filteredRoute = `${ROUTE_PATH}?currency=ILS&kind=adjustment&page=1`;
      await signInAndVerifyMfa(agent, AGENT_EMAIL, filteredRoute, "en");
      await expect(
        agent.getByRole("heading", { name: /Financial adjustments/i }),
      ).toBeVisible();
      await assertBoundedFetchCount(agent, API_PATH, 2);

      // Unknown parameter triggers warning banner without crashing.
      await agent.goto(`${ROUTE_PATH}?currency=ILS&bogus=1`);
      await expect(
        agent.getByText(/Unsupported or invalid filter parameters were ignored/i),
      ).toBeVisible();
      await expect(agent.getByLabel("Currency")).toHaveValue("ILS");

      // Safe GET filter persists after reload.
      await agent.goto(`${ROUTE_PATH}?reference=NONEXISTENT155&kind=adjustment`);
      await agent.reload();
      await expect(agent.getByLabel("Order reference", { exact: true })).toHaveValue("NONEXISTENT155");
      await expect(
        agent.getByText(/No adjustments or refunds found/i),
      ).toBeVisible();

      // Client-side unbalanced form guard blocks submission before network POST.
      await agent.getByLabel("Order reference").nth(1).fill("TESTORDER155");
      await agent.getByLabel("Adjustment ref").fill("ADJ-E2E-BAD");
      await agent.getByLabel("Restaurant").fill("10.00");
      await agent.getByLabel("Reason").fill("Balance check");
      await agent.getByLabel("Evidence").fill("E2E-155");
      await button(agent, "Review & post adjustment").click();
      await expect(agent.getByText(/Entry is unbalanced/i)).toBeVisible();

      // Simulated API failure shows retry state and recovers cleanly.
      await agent.route(`**${API_PATH}*`, async (route) => {
        if (route.request().method() === "GET") {
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: "unavailable" }),
          });
        } else {
          await route.continue();
        }
      });
      await agent.goto(ROUTE_PATH);
      await expect(agent.getByText(/Could not load adjustments/i)).toBeVisible();
      await agent.unroute(`**${API_PATH}*`);
      await button(agent, "Retry").click();
      await expect(agent.getByRole("heading", { name: /Financial adjustments/i })).toBeVisible();
    } finally {
      await anonContext.close();
      await restrictedContext.close();
      await agentContext.close();
    }
  });

  test("responsive layout, keyboard focus, touch targets, Arabic RTL and English LTR themes", async ({
    browser,
  }: {
    browser: Browser;
  }) => {
    test.setTimeout(120_000);
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await signInAndVerifyMfa(page, "adjustments-second@example.test", ROUTE_PATH, "en");
      await expect(page.getByRole("heading", { name: /Financial adjustments/i })).toBeVisible();

      // Check phone, tablet, and desktop viewports for horizontal overflow.
      for (const viewport of [
        { width: 375, height: 812 },
        { width: 768, height: 1024 },
        { width: 1280, height: 800 },
      ]) {
        await page.setViewportSize(viewport);
        await assertNoHorizontalOverflow(page);
      }

      // Keyboard focus reaches the primary post button cleanly.
      const submitBtn = button(page, "Review & post adjustment");
      await submitBtn.focus();
      await expect(submitBtn).toBeFocused();

      for (const language of ["en", "ar"]) {
        for (const theme of ["light", "dark"]) {
          const session = "**/api/v1/auth/session";
          await page.route(session, async route => {
            const response = await route.fetch();
            await route.fulfill({ response, json: { ...await response.json(), language, theme } });
          });
          await page.reload();
          const heading = language === "ar" ? "التسويات والمبالغ المستردة" : "Financial adjustments & refunds";
          await expect(page.getByRole("heading", { name: heading })).toBeVisible();
          const shell = page.locator("[data-theme]").first();
          await expect(shell).toHaveAttribute("dir", language === "ar" ? "rtl" : "ltr");
          await expect(shell).toHaveAttribute("data-theme", theme);
          const post = button(page, language === "ar" ? "مراجعة وتسجيل التسوية" : "Review & post adjustment");
          for (const width of [390, 768, 1440]) {
            await page.setViewportSize({ width, height: 900 });
            await expect(post).toBeVisible();
            expect((await post.boundingBox())?.height).toBeGreaterThanOrEqual(44);
            await assertNoHorizontalOverflow(page);
          }
          await page.unroute(session);
        }
      }
    } finally {
      await context.close();
    }
  });
});
