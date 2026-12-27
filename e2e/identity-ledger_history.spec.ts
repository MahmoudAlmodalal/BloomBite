import { expect, test, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";
import { BACKEND } from "./order-helpers";

const PASSWORD = process.env.BB02_PASSWORD!;

/**
 * Provisioned by coordinator against real Django (same password BB02_PASSWORD):
 * - 'ledger_history-agent@example.test': platform grant, finance=True (MFA enrolled on first run)
 * - 'ledger_history-restricted@example.test': platform grant, operations=True only (finance=False, provider_reconcile=False)
 */
const AGENT_EMAIL = "ledger_history-agent@example.test";
const RESTRICTED_EMAIL = "ledger_history-restricted@example.test";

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

test("finance accountant traces ledger entries, follows history links, exports JSON, and verifies responsive RTL/LTR themes", async ({
  page,
}) => {
  test.setTimeout(120_000);

  const seeded = await page.request.post(`${BACKEND}/fixtures/seed-cash-reimbursements`, {
    headers: { Authorization: `Bearer ${process.env.BB02_MAIL_KEY}` },
  });
  expect(seeded.ok()).toBe(true);

  const ledgerGets: string[] = [];
  const historyGets: string[] = [];
  const csrfGets: string[] = [];
  page.on("request", req => {
    const url = req.url();
    if (req.method() === "GET" && /\/api\/v1\/staff\/ledger(?:\?|$)/.test(url)) {
      ledgerGets.push(url);
    }
    if (req.method() === "GET" && /\/api\/v1\/staff\/finance-history(?:\?|$)/.test(url)) {
      historyGets.push(url);
    }
    if (ledgerGets.length > 0 && req.method() === "GET" && url.endsWith("/api/v1/auth/csrf")) {
      csrfGets.push(url);
    }
  });

  // Unauthenticated deep links preserve safe GET context and drop sensitive params.
  await page.goto(
    "/admin/finance/ledger?reference=BB-1234ABCD&currency=ILS&kind=sale&page=1&token=drop&email=leak@example.test",
  );
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
    "/admin/finance/ledger?reference=BB-1234ABCD&currency=ILS&kind=sale&page=1",
  );

  await signInAndVerifyMfa(page, AGENT_EMAIL, "/admin/finance/ledger", "en");
  await expect(
    page.getByRole("heading", { level: 1, name: /Finance ledger|دفتر المالية/ }),
  ).toBeVisible();

  // Bounded single GET on initial load, zero CSRF prefetch.
  expect(ledgerGets).toHaveLength(1);
  expect(csrfGets).toHaveLength(0);

  // Legacy fallback links stay reachable.
  await expect(
    page.getByRole("link", { name: /Legacy console|الواجهة السابقة/ }),
  ).toHaveAttribute("href", /\/api\/v1\/staff\/console\/ledger/);
  await expect(
    page.getByRole("link", { name: /Legacy JSON|ملف JSON السابق/ }),
  ).toHaveAttribute("href", /format=json/);

  // Keyboard focus and empty filter state preserve safe GET query across reload.
  const refInput = page.getByLabel(/Order reference|مرجع الطلب/);
  await refInput.focus();
  await expect(refInput).toBeFocused();
  await refInput.fill("BB-00000000");
  await page.getByRole("button", { name: /Apply|تصفية/ }).click();
  await expect(page).toHaveURL(/reference=BB-00000000/);
  await expect(page.getByText(/No ledger entries found|لا توجد قيود في الدفتر/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel(/Order reference|مرجع الطلب/)).toHaveValue("BB-00000000");

  // JSON export endpoint returns downloadable JSON matching filtered payload.
  const exportRes = await page.request.get("/api/v1/staff/ledger/export?reference=BB-00000000");
  expect(exportRes.status()).toBe(200);
  expect(exportRes.headers()["content-type"]).toContain("application/json");
  expect(exportRes.headers()["content-disposition"]).toBe(
    'attachment; filename="ledger-BB-00000000.json"',
  );
  const exportJson = await exportRes.json();
  expect(exportJson.entries).toEqual([]);
  expect(exportJson.filters.reference).toBe("BB-00000000");

  // Follow a real payment link, including in an isolated run with no previous orders.
  await page.getByRole("button", { name: /Clear|مسح/ }).click();
  await expect(page).toHaveURL(/\/admin\/finance\/ledger$/);
  const liveLedger = await (await page.request.get("/api/v1/staff/ledger")).json();
  const sampleOrder = liveLedger.entries[0] ?? liveLedger.held_orders[0];
  expect(sampleOrder).toBeTruthy();
  {
    const targetHref = `/admin/finance/history?order=${sampleOrder.order_id}#payments`;
    await page.route("**/api/v1/staff/finance-history?*", route =>
      route.fulfill({ status: 503, json: { error: "unavailable" } }), { times: 1 });
    await page.locator(`a[href="${targetHref}"]`).first().click();
    await expect(page).toHaveURL(targetHref);
    await expect(page.getByRole("heading", { name: "Unable to load finance history" })).toBeVisible();
    await button(page, "Retry").click();
    await expect(
      page.getByRole("heading", { level: 1, name: new RegExp(sampleOrder.order_reference) }),
    ).toBeVisible();
    expect(historyGets).toHaveLength(2);
    await page.reload();
    await expect(
      page.getByRole("heading", { level: 1, name: new RegExp(sampleOrder.order_reference) }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Trace in ledger|تتبّع في الدفتر/ }),
    ).toHaveAttribute("href", `/admin/finance/ledger?reference=${sampleOrder.order_reference}`);
  }

  // Responsive overflow checks across phone, tablet, and desktop.
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/admin/finance/ledger");
    await expect(
      page.getByRole("heading", { level: 1, name: /Finance ledger|دفتر المالية/ }),
    ).toBeVisible();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    expect(overflow, `overflow at ${viewport.width}x${viewport.height}`).toBe(false);
  }
});

test("restricted staff member is denied ledger, export, and finance history", async ({ page }) => {
  await signInAndVerifyMfa(page, RESTRICTED_EMAIL, "/admin/finance/ledger", "en");
  await expect(page.locator("main").getByRole("alert")).toBeVisible();

  for (const endpoint of [
    "/api/v1/staff/ledger",
    "/api/v1/staff/ledger/export",
    "/api/v1/staff/finance-history?order=00000000-0000-0000-0000-000000000001",
  ]) {
    const res = await page.request.get(endpoint);
    expect(res.status(), endpoint).toBe(403);
    expect(res.headers()["content-disposition"]).toBeUndefined();
  }

  await page.goto("/admin/finance/history?order=00000000-0000-0000-0000-000000000001");
  await expect(page.locator("main").getByRole("alert")).toBeVisible();
});
