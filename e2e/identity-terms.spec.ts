import { expect, test, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";

const TERMS_API = "/api/v1/staff/terms";
const ORDERS_API = "/api/v1/staff/terms/orders";
const CHECK_API = "/api/v1/staff/terms/settlement-check";
const CREATE_API = "/api/v1/staff/terms/create";
const LEGACY_CONSOLE = "/api/v1/staff/console/terms";
const AGENT_EMAIL = "terms-agent@example.test";
const RESTRICTED_EMAIL = "terms-restricted@example.test";
const PASSWORD = process.env.BB02_PASSWORD!;

function isoDaysFromNow(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

async function signInAndVerifyMfa(page: Page, email: string, returnTo: string, lang: "en" | "ar" = "en") {
  const signInUrl = lang === "en" ? "/en/sign-in" : "/sign-in";
  await page.goto(`${signInUrl}?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByLabel(lang === "en" ? "Email" : "البريد الإلكتروني", { exact: true }).fill(email);
  await page.getByLabel(lang === "en" ? "Password" : "كلمة المرور", { exact: true }).fill(PASSWORD);
  await button(page, lang === "en" ? "Sign in" : "تسجيل الدخول").click();
  await expect(page).toHaveURL(returnTo);
  await button(page, lang === "en" ? "Set up authenticator" : "إعداد تطبيق المصادقة").click();
  const key = (await page.locator("code").innerText()).trim();
  await page.getByLabel(lang === "en" ? "Authenticator code" : "رمز المصادقة").fill(authenticator(key));
  await button(page, lang === "en" ? "Verify and enter" : "تحقق وادخل").click();
}

test.describe("finance commercial terms migration (#154)", () => {
  test("enforces access restrictions, prepares/signs/approves versions, compares dates, verifies reload, retry, uncertain write, and responsive AR/EN themes", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const restrictedCtx = await browser.newContext();
    const agentCtx = await browser.newContext();

    try {
      const restricted = await restrictedCtx.newPage();
      const agent = await agentCtx.newPage();

      // Anonymous denied on JSON reads.
      expect((await restricted.request.get(TERMS_API)).status()).toBe(401);
      expect((await restricted.request.get(ORDERS_API)).status()).toBe(401);
      expect((await restricted.request.get(CHECK_API)).status()).toBe(401);

      // Restricted platform staff (without finance capability) is denied.
      await signInAndVerifyMfa(restricted, RESTRICTED_EMAIL, "/admin/finance/terms", "en");
      await expect(restricted.getByRole("heading", { name: "Finance permission required" })).toBeVisible();
      expect((await restricted.request.get(TERMS_API)).status()).toBe(403);
      expect((await restricted.request.get(ORDERS_API)).status()).toBe(403);
      expect((await restricted.request.get(CHECK_API)).status()).toBe(403);
      expect((await restricted.request.post(CREATE_API, { data: {} })).status()).toBe(403);
      expect((await restricted.request.get(LEGACY_CONSOLE)).status()).toBe(403);
      await expect(restricted.getByRole("link", { name: /Terms JSON|Snapshots JSON/ })).toHaveCount(0);
      for (const resource of ["list", "orders"]) {
        expect((await restricted.request.get(`${LEGACY_CONSOLE}/${resource}`)).status()).toBe(403);
      }

      // Track initial reads on permitted agent mount to confirm bounded requests without duplicates.
      const termsReads: string[] = [];
      const orderReads: string[] = [];
      agent.on("request", req => {
        if (req.method() !== "GET") return;
        const url = new URL(req.url());
        if (url.pathname === TERMS_API) termsReads.push(url.pathname + url.search);
        if (url.pathname === ORDERS_API) orderReads.push(url.pathname + url.search);
      });

      await signInAndVerifyMfa(agent, AGENT_EMAIL, "/admin/finance/terms", "en");
      await expect(agent.getByRole("heading", { name: "Commercial terms" })).toBeVisible();
      expect(termsReads.length).toBeLessThanOrEqual(1);
      expect(orderReads.length).toBeLessThanOrEqual(1);

      // Confirm no horizontal page overflow across desktop, tablet, and phone.
      for (const vp of [
        { width: 1440, height: 900 },
        { width: 768, height: 1024 },
        { width: 390, height: 844 },
      ]) {
        await agent.setViewportSize(vp);
        const overflow = await agent.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
        expect(overflow, `Overflow at ${vp.width}x${vp.height}`).toBe(false);
      }
      await agent.setViewportSize({ width: 1440, height: 900 });

      // Create draft agreement.
      const startIso = isoDaysFromNow(40);
      const midIso = isoDaysFromNow(50);
      const endIso = isoDaysFromNow(70);

      await agent.getByLabel("Commission rate (%)").fill("12.5000");
      await agent.getByLabel("Effective from (UTC ISO)").fill(startIso);
      await agent.getByLabel("Effective to (UTC ISO, optional)").fill(endIso);
      await agent.getByRole("textbox", { name: "Reason", exact: true }).fill("E2E #154 draft terms");
      await button(agent, "Create draft").click();
      await expect(agent.getByText("Draft agreement created.")).toBeVisible();

      // Approval before sign-off fails with conflict banner.
      await agent.getByLabel("Approval reason").first().fill("Premature approval");
      await button(agent, "Approve terms").first().click();
      await expect(agent.getByRole("alertdialog")).toBeVisible();
      await agent.getByRole("alertdialog").getByRole("button", { name: "Approve terms" }).click();
      await expect(agent.getByText("Payout evidence sign-off is required before approval.")).toBeVisible();

      // Sign off payout evidence, then approve through confirmation dialog.
      await agent.getByLabel("Evidence reference").first().fill("EVD-E2E-154");
      await agent.getByLabel("Sign-off reason").first().fill("Mandate checked");
      await button(agent, "Sign off").first().click();
      await expect(agent.getByText("Payout evidence signed off.")).toBeVisible();

      await button(agent, "Approve terms").first().click();
      await expect(agent.getByRole("alertdialog")).toBeVisible();
      await agent.getByRole("alertdialog").getByRole("button", { name: "Approve terms" }).click();
      await expect(agent.getByText("Agreement approved and locked as immutable.")).toBeVisible();

      // Reload verifies persisted approved immutable version.
      await agent.reload();
      await expect(agent.getByText("Approved · Immutable").first()).toBeVisible();
      await expect(agent.getByText("EVD-E2E-154").first()).toBeVisible();

      // Compare applicable version at UTC instant inside the approved window.
      const restaurantVal = await agent.locator("#f-rest option").nth(1).getAttribute("value");
      expect(restaurantVal).toBeTruthy();
      await agent.locator("#f-rest").selectOption(restaurantVal!);
      await agent.locator("#f-curr").selectOption("ILS");
      await agent.locator("#f-at").fill(midIso);
      await button(agent, "Apply").click();
      await expect(agent.getByText("Applicable approved version at")).toBeVisible();
      await expect(agent.getByText("Applicable", { exact: true }).first()).toBeVisible();
      const list = agent.getByRole("link", { name: "Terms JSON", exact: true });
      const snapshots = agent.getByRole("link", { name: "Snapshots JSON", exact: true });
      const query = new URLSearchParams({ restaurant_id: restaurantVal!, currency: "ILS", at: midIso });
      await expect(list).toHaveAttribute("href", `${LEGACY_CONSOLE}/list?${query}`);
      await expect(snapshots).toHaveAttribute("href", `${LEGACY_CONSOLE}/orders?restaurant_id=${restaurantVal}`);
      const termsExport = await agent.request.get((await list.getAttribute("href"))!);
      expect(termsExport.status()).toBe(200);
      expect((await termsExport.json()).applicable).toMatchObject({ currency: "ILS", status: "approved" });
      const ordersExport = await agent.request.get((await snapshots.getAttribute("href"))!);
      expect(ordersExport.status()).toBe(200);
      expect((await ordersExport.json()).orders).toBeInstanceOf(Array);

      // Verify uncertain write shows warning and does NOT auto-retry.
      let createCalls = 0;
      await agent.route(`**${CREATE_API}`, async route => {
        createCalls += 1;
        await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
      });
      await agent.getByLabel("Effective from (UTC ISO)").fill(isoDaysFromNow(90));
      await agent.getByRole("textbox", { name: "Reason", exact: true }).fill("Uncertain write test");
      await button(agent, "Create draft").click();
      await expect(agent.getByText("Write status uncertain")).toBeVisible();
      expect(createCalls).toBe(1);
      await agent.unroute(`**${CREATE_API}`);

      // Verify retry state on transient 503 GET failure.
      let failOnce = true;
      await agent.route(`**${TERMS_API}*`, async route => {
        if (failOnce) {
          failOnce = false;
          await route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
          return;
        }
        await route.continue();
      });
      await button(agent, "Refresh").click();
      await expect(agent.getByRole("heading", { name: "Unable to load terms" })).toBeVisible();
      await button(agent, "Retry").click();
      await expect(agent.getByRole("heading", { name: "Commercial terms" })).toBeVisible();
      await agent.unroute(`**${TERMS_API}*`);

      // Verify Arabic RTL + dark theme across phone, tablet, and desktop.
      await agent.route("**/api/v1/auth/session", async route => {
        const res = await route.fetch();
        const json = (await res.json()) as Record<string, unknown>;
        await route.fulfill({ response: res, json: { ...json, language: "ar", theme: "dark" } });
      });
      await agent.goto("/admin/finance/terms");
      await expect(agent.getByRole("heading", { name: "الشروط التجارية" })).toBeVisible();
      for (const vp of [
        { width: 390, height: 844 },
        { width: 768, height: 1024 },
        { width: 1440, height: 900 },
      ]) {
        await agent.setViewportSize(vp);
        const metrics = await agent.evaluate(() => {
          const shell = document.querySelector("[data-theme]");
          return {
            lang: shell?.getAttribute("lang"),
            dir: shell?.getAttribute("dir"),
            theme: shell?.getAttribute("data-theme"),
            overflow: document.documentElement.scrollWidth > window.innerWidth,
          };
        });
        expect(metrics.lang).toBe("ar");
        expect(metrics.dir).toBe("rtl");
        expect(metrics.theme).toBe("dark");
        expect(metrics.overflow, `AR dark overflow at ${vp.width}x${vp.height}`).toBe(false);
      }
      await agent.unroute("**/api/v1/auth/session");
    } finally {
      await restrictedCtx.close();
      await agentCtx.close();
    }
  });
});
