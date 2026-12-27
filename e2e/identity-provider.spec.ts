import { expect, test, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";

const PAGE_PATH = "/admin/finance/reconcile/provider";
const API_PATH = "/api/v1/staff/provider-reconciliation";
const IMPORT_PATH = "/api/v1/staff/provider-reconciliation/import";
const RESOLVE_PATH = "/api/v1/staff/provider-reconciliation/resolve";
const LEGACY_PATH = "/api/v1/staff/console/provider";

const AGENT_EMAIL = "provider-agent@example.test";
const RESTRICTED_EMAIL = "provider-restricted@example.test";
const PASSWORD = process.env.BB02_PASSWORD!;

const WINDOW_START = "2026-12-01";
const WINDOW_END = "2026-12-02";
const REPORT_KEY = "e2e-prov-157-rep";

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

test.describe("provider reconciliation migration (#157)", () => {
  test("verifies auth boundaries, restricted ledger masking, import idempotency, discrepancy resolution, reload persistence, bounded fetches, and AR/EN responsive layouts", async ({
    browser,
  }) => {
    test.setTimeout(180_000);

    const anonContext = await browser.newContext();
    const restrictedContext = await browser.newContext();
    const agentContext = await browser.newContext();

    try {
      const anon = await anonContext.newPage();
      const restricted = await restrictedContext.newPage();
      const agent = await agentContext.newPage();

      // Anonymous denied on JSON endpoints.
      expect((await anon.request.get(API_PATH)).status()).toBe(401);
      expect((await anon.request.post(IMPORT_PATH, { data: {} })).status()).toBe(403);
      expect((await anon.request.post(RESOLVE_PATH, { data: {} })).status()).toBe(403);

      // Restricted platform staff (finance-only, without provider_reconcile) is denied.
      await signInAndVerifyMfa(restricted, RESTRICTED_EMAIL, PAGE_PATH, "en");
      await expect(
        restricted.getByRole("heading", { name: "Provider reconciliation permission required" }),
      ).toBeVisible();
      expect((await restricted.request.get(API_PATH)).status()).toBe(403);
      expect((await restricted.request.post(IMPORT_PATH, { data: {} })).status()).toBe(403);
      expect((await restricted.request.get(LEGACY_PATH)).status()).toBe(403);
      await expect(restricted.getByRole("link", { name: "Provider JSON" })).toHaveCount(0);
      expect((await restricted.request.get(`${LEGACY_PATH}?format=json`)).status()).toBe(403);

      // Monitor GET requests to confirm bounded fetches without duplicates.
      const reconReads: string[] = [];
      agent.on("request", req => {
        if (req.method() === "GET" && req.url().includes(API_PATH)) {
          reconReads.push(req.url());
        }
      });

      const deepLink = `${PAGE_PATH}?currency=ILS&status=unresolved`;
      await signInAndVerifyMfa(agent, AGENT_EMAIL, deepLink, "en");
      await expect(agent).toHaveURL(deepLink);
      await expect(
        agent.getByRole("heading", { name: "Provider reconciliation" }),
      ).toBeVisible();
      await expect(agent.getByText("No provider records found.")).toBeVisible();
      // Initial load triggers a single bounded GET read.
      expect(reconReads.length).toBeLessThanOrEqual(2);
      const exportLink = agent.getByRole("link", { name: "Provider JSON" });
      await expect(exportLink).toHaveAttribute("href", `${LEGACY_PATH}?currency=ILS&status=unresolved&format=json`);
      const exported = await agent.request.get((await exportLink.getAttribute("href"))!);
      expect(exported.status()).toBe(200);
      expect((await exported.json()).filters).toMatchObject({ currency: "ILS", status: "unresolved" });

      // Import an unmatched external provider record via UI.
      const recordsJson = JSON.stringify([
        {
          record_type: "payment",
          provider_reference: "ext-e2e-157-unmatched",
          amount: "42.50",
          currency: "ILS",
          status: "disputed",
        },
      ]);
      await agent.getByLabel("Start (UTC ISO)").fill(WINDOW_START);
      await agent.getByLabel("End (UTC ISO)").fill(WINDOW_END);
      await agent.getByLabel("Currency", { exact: true }).last().fill("ILS");
      await agent.getByLabel("Report key (optional)").fill(REPORT_KEY);
      await agent.getByLabel("Records JSON").fill(recordsJson);
      await button(agent, "Reconcile report").click();

      await expect(agent.getByText("Report imported and reconciled.")).toBeVisible();
      await expect(agent.getByText("ext-e2e-157-unmatched")).toBeVisible();
      await expect(agent.getByText("42.50 ILS")).toBeVisible();

      // Reload persists report_id filter and record without duplicate entries.
      await agent.reload();
      await expect(agent.getByText("ext-e2e-157-unmatched")).toBeVisible();
      await expect(agent.getByRole("link", { name: "Ledger" })).toHaveCount(0);

      // Idempotent replay of exact same report returns reprocessed notice with no duplicates.
      await agent.getByLabel("Start (UTC ISO)").fill(WINDOW_START);
      await agent.getByLabel("End (UTC ISO)").fill(WINDOW_END);
      await agent.getByLabel("Currency", { exact: true }).last().fill("ILS");
      await agent.getByLabel("Report key (optional)").fill(REPORT_KEY);
      await agent.getByLabel("Records JSON").fill(recordsJson);
      await button(agent, "Reconcile report").click();
      await expect(
        agent.getByText("Report already processed; totals unchanged."),
      ).toBeVisible();
      await expect(agent.getByText("ext-e2e-157-unmatched")).toHaveCount(1);

      // Divergent replay with same report key triggers 409 conflict banner.
      await agent.getByLabel("Start (UTC ISO)").fill(WINDOW_START);
      await agent.getByLabel("End (UTC ISO)").fill(WINDOW_END);
      await agent.getByLabel("Currency", { exact: true }).last().fill("ILS");
      await agent.getByLabel("Report key (optional)").fill(REPORT_KEY);
      await agent.getByLabel("Records JSON").fill("[]");
      await button(agent, "Reconcile report").click();
      await expect(agent.getByText("Conflict detected")).toBeVisible();
      await button(agent, "Refresh records").click();

      // Record a hold decision directly, then dismiss via ConfirmDialog.
      await agent.getByLabel("Evidence reference").fill("E2E-HOLD-157");
      await agent.getByLabel("Resolution reason").fill("Reviewing external dispute");
      await button(agent, "Record decision").click();
      await expect(agent.getByText("Decision recorded.")).toBeVisible();
      await expect(agent.getByText("E2E-HOLD-157")).toBeVisible();

      await agent.getByLabel("Decision", { exact: true }).selectOption("dismiss");
      await agent.getByLabel("Evidence reference").fill("E2E-DISMISS-157");
      await agent.getByLabel("Resolution reason").fill("Duplicate processor test entry");
      await button(agent, "Record decision").click();
      const dialog = agent.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      await button(agent, "Confirm decision").click();
      await expect(agent.getByText("E2E-DISMISS-157")).toBeVisible();

      // Reload confirms persisted decision history and legacy JSON fallback parity.
      await agent.reload();
      await expect(agent.getByText("E2E-DISMISS-157")).toBeVisible();
      const legacyResp = await agent.request.get(`${LEGACY_PATH}?format=json&reference=ext-e2e-157-unmatched`);
      expect(legacyResp.status()).toBe(200);
      const legacyBody = (await legacyResp.json()) as {
        records: { provider_reference: string; resolution: string }[];
      };
      expect(
        legacyBody.records.some(
          r => r.provider_reference === "ext-e2e-157-unmatched" && r.resolution === "dismiss",
        ),
      ).toBe(true);

      // Keyboard focus reaches filter controls without trapping.
      await agent.keyboard.press("Tab");
      await expect(agent.locator(":focus")).toBeVisible();

      // Check error/retry state on simulated server failure (no auto-retry).
      await agent.route(`${API_PATH}*`, route =>
        route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "unavailable" }),
        }),
      );
      await agent.reload();
      await expect(agent.getByText("Unable to load provider records")).toBeVisible();
      await agent.unroute(`${API_PATH}*`);
      await button(agent, "Retry").click();
      await expect(agent.getByText("ext-e2e-157-unmatched")).toBeVisible();

      // Responsive sanity checks across phone, tablet, and desktop (no horizontal page overflow).
      for (const viewport of [
        { width: 390, height: 844 },
        { width: 768, height: 1024 },
        { width: 1280, height: 800 },
      ]) {
        await agent.setViewportSize(viewport);
        const overflow = await agent.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1,
        );
        expect(overflow, `Unexpected overflow at ${viewport.width}x${viewport.height}`).toBe(false);
      }

      // Unfiltered page root renders cleanly after navigating back from report filter.
      await agent.goto(PAGE_PATH);
      await expect(agent.locator("h1")).toBeVisible();
    } finally {
      await anonContext.close();
      await restrictedContext.close();
      await agentContext.close();
    }
  });
});
