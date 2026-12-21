import { expect, test, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";
import { csrfPost, fixture } from "./order-helpers";
import { deliverMerchantOrder, placeMerchantOrder } from "./review-helpers";

const ROUTE = "/admin/finance/reconcile/handovers";
const API_LIST = "/api/v1/staff/handovers";
const API_RECORDS = "/api/v1/staff/handovers/records";
const AGENT_EMAIL = "handovers-agent@example.test";
const RESTRICTED_EMAIL = "handovers-restricted@example.test";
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

  const enrollBtn = button(
    page,
    lang === "en" ? "Set up authenticator" : "إعداد تطبيق المصادقة",
  );
   {
    await enrollBtn.click();
    const key = (await page.locator("code").innerText()).trim();
    await page
      .getByLabel(lang === "en" ? "Authenticator code" : "رمز المصادقة")
      .fill(authenticator(key));
    await button(page, lang === "en" ? "Verify and enter" : "تحقق وادخل").click();
  }
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => {
    return document.documentElement.scrollWidth - window.innerWidth;
  });
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe("cash handovers reconciliation migration (#156)", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("enforces access control, reconciles matching and disputed handovers, persists across reload, prevents duplicates, and stays responsive across locales/themes/viewports", async ({
    browser,
  }) => {
    test.setTimeout(180_000);

    const anonCtx = await browser.newContext();
    const restrictedCtx = await browser.newContext();
    const agentCtx = await browser.newContext();
    const customerCtx = await browser.newContext();

    try {
      const anon = await anonCtx.newPage();
      const restricted = await restrictedCtx.newPage();
      const agent = await agentCtx.newPage();
      const customer = await customerCtx.newPage();

      // Anonymous denied.
      expect((await anon.request.get(API_LIST)).status()).toBe(401);
      expect((await anon.request.post(API_RECORDS, { data: {} })).status()).toBe(403);

      // Restricted platform user (finance=True, cashier=False) denied without fetching list API.
      let restrictedListCalls = 0;
      restricted.on("request", req => {
        if (req.url().includes(API_LIST)) restrictedListCalls += 1;
      });
      await signInAndVerifyMfa(restricted, RESTRICTED_EMAIL, ROUTE, "en");
      await expect(restricted.getByText("Cashier permission required")).toBeVisible();
      expect((await restricted.request.get(API_LIST)).status()).toBe(403);
      expect(restrictedListCalls).toBe(0);

      // Seed two real delivered COD orders via HTTP/UI helpers.
      const orderFull = await placeMerchantOrder(customer, "quote@example.test");
      await deliverMerchantOrder(customer, browser, orderFull.reference, orderFull.id);
      const orderShort = await placeMerchantOrder(customer, "quote@example.test");
      await deliverMerchantOrder(customer, browser, orderShort.reference, orderShort.id);

      // Track bounded fetches for cashier initial load.
      let agentListCalls = 0;
      agent.on("request", req => {
        if (req.method() === "GET" && req.url().includes(API_LIST)) {
          agentListCalls += 1;
        }
      });

      const deepLink = `${ROUTE}?reference=${orderFull.reference}`;
      await signInAndVerifyMfa(agent, AGENT_EMAIL, deepLink, "en");
      await expect(agent.getByRole("heading", { name: "Cash handovers" })).toBeVisible();
      const fullCard = agent.getByRole("article", { name: orderFull.reference });
      await expect(fullCard).toBeVisible();
      expect(agentListCalls).toBe(1);

      // Read server exact cash collected value for full order.
      const listResp = await agent.request.get(`${API_LIST}?reference=${orderFull.reference}`);
      expect(listResp.status()).toBe(200);
      const listJson = (await listResp.json()) as {
        orders: { cash_collected: string; currency: string; order_reference: string }[];
      };
      const expectedFull = listJson.orders[0].cash_collected;
      const currency = listJson.orders[0].currency;
      const nowLocal = new Date().toISOString().slice(0, 16);
      const nowUtc = `${nowLocal}:00Z`;
      const hovFullRef = `E2E-HOV-FULL-${orderFull.reference}`;

      // Record matching handover through UI + ConfirmDialog (verify keyboard Escape & confirm).
      const fullForm = fullCard.locator("form").filter({ has: agent.getByRole("button", { name: "Record handover" }) });
      await fullForm.getByLabel("Reference").fill(hovFullRef);
      await fullForm.getByLabel("Amount").fill(expectedFull);
      await fullForm.getByLabel("Time (UTC)").fill(nowLocal);
      await fullForm.getByLabel("Evidence").fill("env:e2e-full");
      await fullForm.getByRole("button", { name: "Record handover" }).click();

      const confirmDialog = agent.getByRole("alertdialog");
      await expect(confirmDialog).toBeVisible();
      await agent.keyboard.press("Escape");
      await expect(confirmDialog).toBeHidden();

      await fullCard.getByRole("button", { name: "Record handover" }).click();
      await expect(confirmDialog).toBeVisible();
      await confirmDialog.getByRole("button", { name: "Confirm" }).click();

      await expect(agent.getByText("Cash handover recorded.")).toBeVisible();
      await expect(fullCard).toContainText("Verified");
      // Without approved commercial terms, cash verification must not release the payout.
      await expect(fullCard).toContainText("Pending terms");
      await expect(fullCard.getByText("Hold", { exact: true })).toBeVisible();
      await expect(fullCard.getByText("Payout eligible", { exact: true })).toHaveCount(0);

      // Reload verifies persistence and exact server balances.
      await agent.reload();
      const reloadedFull = agent.getByRole("article", { name: orderFull.reference });
      await expect(reloadedFull).toContainText(hovFullRef);
      await expect(reloadedFull).toContainText("Verified");

      // Duplicate posting returns idempotent 200 without duplicating history.
      const sessionJson = (await (await agent.request.get("/api/v1/auth/session")).json()) as {
        grants: { id: number; cashier: boolean; role: string }[];
      };
      const cashierGrant = sessionJson.grants.find(g => g.role === "platform" && g.cashier)!;
      const replay = await csrfPost(agent, "staff/handovers/records", {
        grant_id: cashierGrant.id,
        order_reference: orderFull.reference,
        handover_reference: hovFullRef,
        amount: expectedFull,
        received_at: nowUtc,
        evidence: "env:e2e-full",
        currency,
      });
      expect(replay.status()).toBe(200);
      expect(((await replay.json()) as { replayed: boolean }).replayed).toBe(true);

      // Navigate to short order: partial remittance -> open dispute -> blocked clear -> top-up -> clear.
      await agent.goto(`${ROUTE}?reference=${orderShort.reference}`);
      const shortCard = agent.getByRole("article", { name: orderShort.reference });
      await expect(shortCard).toBeVisible();

      const shortListResp = await agent.request.get(`${API_LIST}?reference=${orderShort.reference}`);
      const shortJson = (await shortListResp.json()) as {
        orders: { cash_collected: string; currency: string }[];
      };
      const totalCents = Math.round(Number(shortJson.orders[0].cash_collected) * 100);
      const partialAmount = ((totalCents - 1000) / 100).toFixed(2);
      const remainderAmount = "10.00";

      const recordForm = shortCard
        .locator("form")
        .filter({ has: agent.getByRole("button", { name: "Record handover" }) });
      const openDisputeForm = shortCard
        .locator("form")
        .filter({ has: agent.getByRole("button", { name: "Open dispute" }) });
      const resolveDisputeForm = shortCard
        .locator("form")
        .filter({ has: agent.getByRole("button", { name: "Resolve dispute" }) });

      await recordForm.getByLabel("Reference").fill(`E2E-HOV-SHORT-${orderShort.reference}`);
      await recordForm.getByLabel("Amount").fill(partialAmount);
      await recordForm.getByLabel("Time (UTC)").fill(nowLocal);
      await recordForm.getByLabel("Evidence").fill("env:e2e-short");
      await recordForm.getByRole("button", { name: "Record handover" }).click();
      await agent.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
      await expect(shortCard).toContainText("Short handover");

      // Open dispute requires reason + evidence.
      await openDisputeForm.getByRole("button", { name: "Open dispute" }).click();
      await expect(
        openDisputeForm.getByText("Enter dispute ref, positive amount, reason, and evidence."),
      ).toBeVisible();

      const dspRef = `E2E-DSP-${orderShort.reference}`;
      await openDisputeForm.getByLabel("Dispute ref").fill(dspRef);
      await openDisputeForm.getByLabel("Amount").fill(remainderAmount);
      await openDisputeForm.getByLabel("Reason").fill("Missing ten note during count");
      await openDisputeForm.getByLabel("Evidence").fill("cctv:cam-1");
      await openDisputeForm.getByRole("button", { name: "Open dispute" }).click();
      await agent.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
      await expect(shortCard).toContainText("Disputed");
      await expect(shortCard).toContainText(dspRef);

      // Clearing dispute while shortage remains fails with 409 ConflictBanner.
      await resolveDisputeForm.getByLabel("Resolution").selectOption("cleared");
      await resolveDisputeForm.getByLabel("Reason").fill("Premature clear attempt");
      await resolveDisputeForm.getByLabel("Evidence").fill("memo:bad");
      await resolveDisputeForm.getByRole("button", { name: "Resolve dispute" }).click();
      await agent.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
      await expect(agent.getByText("Cannot clear dispute while a cash shortage remains.")).toBeVisible();

      // Remit remaining cash, then clear dispute and reload to verify.
      await recordForm.getByLabel("Reference").fill(`E2E-HOV-TOPUP-${orderShort.reference}`);
      await recordForm.getByLabel("Amount").fill(remainderAmount);
      await recordForm.getByLabel("Time (UTC)").fill(nowLocal);
      await recordForm.getByLabel("Evidence").fill("env:e2e-topup");
      await recordForm.getByRole("button", { name: "Record handover" }).click();
      await agent.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
      await expect(shortCard).toContainText("Disputed");

      await resolveDisputeForm.getByLabel("Resolution").selectOption("cleared");
      await resolveDisputeForm.getByLabel("Reason").fill("Recount verified");
      await resolveDisputeForm.getByLabel("Evidence").fill("audit:e2e-ok");
      await resolveDisputeForm.getByRole("button", { name: "Resolve dispute" }).click();
      await agent.getByRole("alertdialog").getByRole("button", { name: "Confirm" }).click();
      await expect(shortCard).toContainText("Verified");

      await agent.reload();
      await expect(agent.getByRole("article", { name: orderShort.reference })).toContainText(
        "Verified",
      );

      // Empty state with non-matching filter.
      await agent.goto(`${ROUTE}?reference=BB-00000000`);
      await expect(agent.getByText("No COD deliveries found")).toBeVisible();

      // Error/retry state recovery.
      await agent.route(`**${API_LIST}*`, async route => {
        await route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"unavailable"}' });
      });
      await agent.goto(ROUTE);
      await expect(agent.getByText("Unable to load handovers")).toBeVisible();
      await agent.unroute(`**${API_LIST}*`);
      await agent.getByRole("button", { name: "Retry" }).click();
      await expect(agent.getByRole("heading", { name: "Cash handovers" })).toBeVisible();

      // Responsive layout checks across phone, tablet, and desktop (EN light).
      for (const viewport of [
        { width: 390, height: 844 },
        { width: 768, height: 1024 },
        { width: 1440, height: 900 },
      ]) {
        await agent.setViewportSize(viewport);
        await agent.goto(`${ROUTE}?reference=${orderFull.reference}`);
        await expect(agent.getByRole("article", { name: orderFull.reference })).toBeVisible();
        await assertNoHorizontalOverflow(agent);
      }

      // Legacy console fallback link preserves safe context.
      const legacyLink = agent.getByRole("link", { name: "Legacy console" });
      await expect(legacyLink).toHaveAttribute(
        "href",
        `/api/v1/staff/console/handovers?legacy=1&reference=${orderFull.reference}&page=1`,
      );

      // Verify Arabic RTL + dark theme across phone, tablet, and desktop.
      await agent.route("**/api/v1/auth/session", async route => {
        const res = await route.fetch();
        const json = (await res.json()) as Record<string, unknown>;
        await route.fulfill({
          response: res,
          json: { ...json, language: "ar", theme: "dark" },
        });
      });
      await agent.goto(`${ROUTE}?reference=${orderFull.reference}`);
      await expect(agent.getByRole("heading", { name: "تسليمات النقد" })).toBeVisible();
      for (const viewport of [
        { width: 390, height: 844 },
        { width: 768, height: 1024 },
        { width: 1440, height: 900 },
      ]) {
        await agent.setViewportSize(viewport);
        const metrics = await agent.evaluate(() => {
          const shell = document.querySelector("[data-theme]");
          return {
            lang: shell?.getAttribute("lang"),
            dir: shell?.getAttribute("dir"),
            theme: shell?.getAttribute("data-theme"),
            overflow: document.documentElement.scrollWidth - window.innerWidth,
          };
        });
        expect(metrics.lang).toBe("ar");
        expect(metrics.dir).toBe("rtl");
        expect(metrics.theme).toBe("dark");
        expect(metrics.overflow).toBeLessThanOrEqual(1);
      }
    } finally {
      await Promise.all([anonCtx.close(), restrictedCtx.close(), agentCtx.close(), customerCtx.close()]);
    }
  });
});
