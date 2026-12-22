import { expect, test, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";

const BACKEND = "http://127.0.0.1:3211";
const MAIL_KEY = process.env.BB02_MAIL_KEY!;
const PASSWORD = process.env.BB02_PASSWORD!;

/**
 * Required E2E fixture provisioned by coordinator:
 * POST http://127.0.0.1:3211/fixtures/seed-cash-reimbursements
 * Auth: Bearer BB02_MAIL_KEY
 * Seeds:
 * - 'cash_reimbursements-agent@example.test' (platform grant, finance=True, language="en", theme="light", password=BB02_PASSWORD)
 * - 'cash_reimbursements-restricted@example.test' (platform grant, operations=True, finance=False, language="en", theme="light", password=BB02_PASSWORD)
 * - 'cash_reimbursements-ar@example.test' (optional, platform grant, finance=True, language="ar", theme="dark", password=BB02_PASSWORD)
 * - Delivered COD order with DeliveryProof(cash_collected="35.00", currency="ILS") and sale LedgerEntry
 *   (reference returned as `eligible_reference` in JSON response, or set via BB_CASH_ELIGIBLE_REF)
 * - Ineligible electronic/unpaid order
 *   (reference returned as `ineligible_reference` in JSON response, or set via BB_CASH_INELIGIBLE_REF)
 */
const AGENT_EMAIL = "cash_reimbursements-agent@example.test";
const RESTRICTED_EMAIL = "cash_reimbursements-restricted@example.test";
const AR_AGENT_EMAIL = "cash_reimbursements-ar@example.test";

type SeededRefs = {
  eligibleReference: string;
  ineligibleReference: string;
};

async function seedFixture(page: Page): Promise<SeededRefs> {
  const response = await page.request.post(`${BACKEND}/fixtures/seed-cash-reimbursements`, {
    headers: { Authorization: `Bearer ${MAIL_KEY}` },
  });
  expect([200, 204]).toContain(response.status());
  const payload =
    response.status() === 200
      ? ((await response.json()) as {
          eligible_reference?: string;
          ineligible_reference?: string;
        })
      : {};
  const eligibleReference = payload.eligible_reference ?? process.env.BB_CASH_ELIGIBLE_REF ?? "";
  const ineligibleReference =
    payload.ineligible_reference ?? process.env.BB_CASH_INELIGIBLE_REF ?? "";
  expect(eligibleReference, "seed-cash-reimbursements must provide eligible_reference").toBeTruthy();
  return { eligibleReference, ineligibleReference };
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
  await page
    .getByLabel(lang === "en" ? "Email" : "البريد الإلكتروني", { exact: true })
    .fill(email);
  await page
    .getByLabel(lang === "en" ? "Password" : "كلمة المرور", { exact: true })
    .fill(PASSWORD);
  await button(page, lang === "en" ? "Sign in" : "تسجيل الدخول").click();
  await expect(page).toHaveURL(returnTo);
  if (!existingKey) {
    await button(page, lang === "en" ? "Set up authenticator" : "إعداد تطبيق المصادقة").click();
  }
  const key = existingKey ?? (await page.locator("code").innerText()).trim();
  await page
    .getByLabel(lang === "en" ? "Authenticator code" : "رمز المصادقة")
    .fill(authenticator(key, Date.now() + (existingKey ? 30000 : 0)));
  await button(page, lang === "en" ? "Verify and enter" : "تحقق وادخل").click();
  return key;
}

test("finance agent checks eligibility, approves, fails, retries, completes, reloads, verifies recovery and bounded fetches", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { eligibleReference, ineligibleReference } = await seedFixture(page);

  const listGets: string[] = [];
  const overviewGets: string[] = [];
  const csrfGets: string[] = [];
  page.on("request", req => {
    const url = req.url();
    if (req.method() === "GET" && /\/api\/v1\/staff\/cash-reimbursements(?:\?|$)/.test(url)) {
      listGets.push(url);
    }
    if (req.method() === "GET" && url.endsWith("/api/v1/staff/overview")) {
      overviewGets.push(url);
    }
    if (overviewGets.length > 0 && req.method() === "GET" && url.endsWith("/api/v1/auth/csrf")) {
      csrfGets.push(url);
    }
  });

  // Unauthenticated deep link strips sensitive params while preserving safe GET context.
  await page.goto(
    "/admin/cash-reimbursements?status=pending&page_size=10&token=drop-me&email=leak@x.test",
  );
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
    "/admin/cash-reimbursements?status=pending&page_size=10",
  );

  await signInAndVerifyMfa(page, AGENT_EMAIL, "/admin/cash-reimbursements", "en");
  await expect(
    page.getByRole("heading", { level: 1, name: "Cash reimbursements" }),
  ).toBeVisible();

  // Bounded single fetch on initial load and zero CSRF prefetch.
  expect(listGets).toHaveLength(1);
  expect(overviewGets).toHaveLength(1);
  expect(csrfGets).toHaveLength(0);

  // Eligibility check for ineligible order (if supplied) and eligible COD order.
  const eligSection = page.locator("section").filter({ hasText: "Check order eligibility" });
  if (ineligibleReference) {
    await eligSection.getByLabel("Order reference").fill(ineligibleReference);
    await eligSection.getByRole("button", { name: "Check eligibility" }).click();
    await expect(eligSection.getByText("Not eligible")).toBeVisible();
  }
  await eligSection.getByLabel("Order reference").fill(eligibleReference);
  await eligSection.getByRole("button", { name: "Check eligibility" }).click();
  await expect(eligSection.getByText("Eligible", { exact: true })).toBeVisible();
  await eligSection.getByRole("button", { name: "Use this order" }).click();

  // Approve reimbursement claim.
  const approveSection = page.locator("section").filter({ hasText: "Approve a claim" });
  await approveSection.getByLabel("Order reference").fill(eligibleReference);
  await approveSection.getByLabel("Unique claim reference").fill("E2E-CASH-147");
  await approveSection.getByLabel("Reason").fill("Missing side dish");
  await approveSection.getByLabel("Approval evidence").fill("Signed receipt 147");
  const amount = approveSection.getByLabel("Amount in order currency");
  for (const invalid of ["000.00", "0.001", "1e2"]) {
    await amount.fill(invalid);
    await approveSection.getByRole("button", { name: "Approve reimbursement" }).click();
    await expect(page.getByText("Enter a positive amount with up to two decimal places.")).toBeVisible();
    expect(csrfGets).toHaveLength(0);
  }
  await amount.fill("10.00");
  await approveSection.getByRole("button", { name: "Approve reimbursement" }).click();

  await expect(
    page.getByRole("status").filter({ hasText: "Recorded. No money was transferred by BloomBite." }),
  ).toBeVisible();
  expect(csrfGets).toHaveLength(1);

  // Reload confirms persistence of claim, exact amount, reason, and actor history.
  await page.reload();
  const claimCard = page.locator("article").filter({ hasText: "E2E-CASH-147" });
  await expect(claimCard).toBeVisible();
  await expect(claimCard).toContainText("10.00 ILS");
  await expect(claimCard).toContainText("Missing side dish");
  await expect(claimCard).toContainText("Signed receipt 147");
  await expect(claimCard).toContainText(AGENT_EMAIL);

  // Fail -> Retry -> Complete transitions verified after reload.
  await claimCard.getByLabel("Reconciliation evidence").fill("Recipient unreachable");
  await claimCard.getByRole("button", { name: "Record failed payout" }).click();
  await expect(claimCard).toContainText("Failed");

  await claimCard.getByLabel("Reconciliation evidence").fill("Recipient returned");
  await claimCard.getByRole("button", { name: "Reopen for another attempt" }).click();
  await expect(claimCard.getByRole("button", { name: "Confirm cash paid" })).toBeEnabled();

  await claimCard.getByLabel("Reconciliation evidence").fill("Payout slip 147");
  await claimCard.getByRole("button", { name: "Confirm cash paid" }).click();
  await expect(claimCard).toContainText("Completed");

  await page.reload();
  const completedCard = page.locator("article").filter({ hasText: "E2E-CASH-147" });
  await expect(completedCard).toContainText("Recipient unreachable");
  await expect(completedCard).toContainText("Recipient returned");
  await expect(completedCard).toContainText("Payout slip 147");
  await expect(completedCard).toContainText("cash_reimbursement:");
  await expect(completedCard.getByRole("button", { name: "Confirm cash paid" })).toHaveCount(0);

  // Duplicate claim is rejected with conflict banner.
  await approveSection.getByLabel("Order reference").fill(eligibleReference);
  await approveSection.getByLabel("Unique claim reference").fill("E2E-CASH-147");
  await approveSection.getByLabel("Amount in order currency").fill("5.00");
  await approveSection.getByLabel("Reason").fill("Duplicate attempt");
  await approveSection.getByLabel("Approval evidence").fill("Duplicate evidence");
  await approveSection.getByRole("button", { name: "Approve reimbursement" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Claim or balance changed" }),
  ).toBeVisible();

  // Uncertain write (503) never auto-retries and prompts operator to recheck claim history.
  let postAttempts = 0;
  await page.route("**/api/v1/staff/cash-reimbursements/actions", route => {
    postAttempts += 1;
    return route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "unavailable" }),
    });
  });
  await approveSection.getByLabel("Unique claim reference").fill("E2E-CASH-UNCERTAIN");
  await approveSection.getByLabel("Amount in order currency").fill("5.00");
  await approveSection.getByLabel("Reason").fill("Disconnect test");
  await approveSection.getByLabel("Approval evidence").fill("Disconnect evidence");
  await approveSection.getByRole("button", { name: "Approve reimbursement" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Outcome could not be confirmed" }),
  ).toBeVisible();
  expect(postAttempts).toBe(1);
  await page.unroute("**/api/v1/staff/cash-reimbursements/actions");
  await page.getByRole("button", { name: "Recheck claim history" }).click();
  await expect(page).toHaveURL(/claim=E2E-CASH-UNCERTAIN/);
  await expect(
    page.getByRole("heading", { name: "No cash reimbursements match this filter" }),
  ).toBeVisible();

  // Responsive EN light layout, keyboard focus, touch targets across phone / tablet / desktop.
  await page.goto("/admin/cash-reimbursements");
  await expect(button(page, "Approve reimbursement")).toBeVisible();
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const metrics = await page.evaluate(() => {
      const shell = document.querySelector("[data-theme]");
      const root = document.documentElement;
      const approveBtn = Array.from(document.querySelectorAll("button")).find(
        el => el.textContent?.trim() === "Approve reimbursement",
      );
      return {
        dir: shell?.getAttribute("dir"),
        theme: shell?.getAttribute("data-theme"),
        overflow: root.scrollWidth - window.innerWidth,
        btnHeight: approveBtn ? approveBtn.getBoundingClientRect().height : 0,
      };
    });
    expect(metrics.dir).toBe("ltr");
    expect(metrics.theme).toBe("light");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(metrics.btnHeight).toBeGreaterThanOrEqual(48);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.keyboard.press("Tab");
  await expect(page.locator(":focus")).toBeVisible();
});

test("Arabic dark cash reimbursements renders RTL cleanly across phone, tablet, and desktop", async ({
  page,
}) => {
  await seedFixture(page);
  await signInAndVerifyMfa(page, AR_AGENT_EMAIL, "/admin/cash-reimbursements", "ar");
  await expect(
    page.getByRole("heading", { level: 1, name: "التعويضات النقدية" }),
  ).toBeVisible();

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
        overflow: root.scrollWidth - window.innerWidth,
      };
    });
    expect(metrics.lang).toBe("ar");
    expect(metrics.dir).toBe("rtl");
    expect(metrics.theme).toBe("dark");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
  }
});

test("restricted operations-only staff member is denied /admin/cash-reimbursements and APIs", async ({
  page,
}) => {
  const { eligibleReference } = await seedFixture(page);
  await signInAndVerifyMfa(page, RESTRICTED_EMAIL, "/admin/cash-reimbursements", "en");
  await expect(
    page.getByRole("heading", { name: "Finance permission required" }),
  ).toBeVisible();
  expect((await page.request.get("/api/v1/staff/cash-reimbursements")).status()).toBe(403);
  expect(
    (
      await page.request.get(
        `/api/v1/staff/cash-reimbursements/eligibility?reference=${encodeURIComponent(eligibleReference)}`,
      )
    ).status(),
  ).toBe(403);
  expect((await page.request.post("/api/v1/staff/cash-reimbursements/actions", { data: {} })).status()).toBe(403);
});
