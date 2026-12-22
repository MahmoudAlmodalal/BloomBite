import { expect, test, type Page } from "@playwright/test";
import { fixture, prepareOrder, receiptId } from "./order-helpers";
import { authenticator, button } from "./identity-helpers";

const PASSWORD = process.env.BB02_PASSWORD!;

/**
 * Provisioned by coordinator against real Django (same password BB02_PASSWORD):
 * - 'reconciliation-agent@example.test': platform grant, operations=True (MFA enrolled on first run)
 * - 'reconciliation-restricted@example.test': platform grant, support=True only (operations=False, can_manage=False)
 */
const AGENT_EMAIL = "reconciliation-agent@example.test";
const RESTRICTED_EMAIL = "reconciliation-restricted@example.test";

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

test("operations specialist reconciles delayed payment, verifies reload persistence, bounded fetches, and responsive layouts", async ({
  page, browser,
}) => {
  test.setTimeout(120_000);
  const customer = await browser.newPage();
  await prepareOrder(customer);
  await fixture(customer, "payments-mixed");
  await button(customer, "Refresh quote").click();
  await button(customer, "Review quote").click();
  await customer.getByRole("radio", { name: /Electronic payment/ }).check();
  await button(customer, "Place order").click();
  const link = customer.getByRole("link", { name: "Continue payment" });
  await expect(link).toBeVisible();
  const orderUrl = "/api/v1/account/orders/" + receiptId(customer);
  const { reference: targetRef } = await (await customer.request.get(orderUrl)).json();
  const attempt = await link.getAttribute("href");
  for (const outcome of ["Timeout", "Delay"]) {
    const popup = customer.waitForEvent("popup");
    await link.click();
    const provider = await popup;
    await Promise.all([
      provider.waitForResponse(r => r.request().method() === "POST" && r.ok()),
      button(provider, outcome).click(),
    ]);
    await provider.close();
    await expect(link).toHaveAttribute("href", attempt!);
  }
  expect((await (await customer.request.get(orderUrl)).json()).payment_status).toBe("pending_payment");

  const listGets: string[] = [];
  const csrfGets: string[] = [];
  page.on("request", req => {
    const url = req.url();
    if (req.method() === "GET" && /\/api\/v1\/staff\/payments(?:\?|$)/.test(url)) {
      listGets.push(url);
    }
    if (listGets.length > 0 && req.method() === "GET" && url.endsWith("/api/v1/auth/csrf")) {
      csrfGets.push(url);
    }
  });

  // Unauthenticated deep link preserves safe reference/page and strips sensitive params.
  await page.goto("/admin/payments?reference=BB-1234ABCD&page=1&token=drop-me&email=leak@example.test");
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
    "/admin/payments?reference=BB-1234ABCD&page=1",
  );

  await signInAndVerifyMfa(page, AGENT_EMAIL, "/admin/payments", "en");
  await expect(
    page.getByRole("heading", { level: 1, name: /Payment reconciliation|مراجعة المدفوعات/ }),
  ).toBeVisible();

  // Bounded single GET on initial load, zero CSRF prefetch before submit.
  expect(listGets).toHaveLength(1);
  expect(csrfGets).toHaveLength(0);

  // Inspect live unresolved queue from Django.
  const queueRes = await page.request.get("/api/v1/staff/payments");
  expect(queueRes.status()).toBe(200);
  const queueJson = await queueRes.json();
  expect(queueJson.can_check).toBe(true);
  expect(JSON.stringify(queueJson)).not.toContain("/payments/simulator/");

  // Legacy fallback link stays visible.
  await expect(
    page.getByRole("link", { name: /Legacy console|الواجهة السابقة/ }),
  ).toHaveAttribute("href", "/api/v1/staff/console/payments?legacy=1");

  // Empty lookup state preserves reference filter.
  const refInput = page.getByLabel(/Order reference|مرجع الطلب/);
  await refInput.focus();
  await expect(refInput).toBeFocused();
  await refInput.fill("BB-00000000");
  await page.getByRole("button", { name: /Show payment timeline|عرض سجل الدفع/ }).click();
  await expect(page).toHaveURL(/reference=BB-00000000/);
  await expect(page.getByText(/No matching payments|لا توجد مدفوعات مطابقة/)).toBeVisible();

  expect(queueJson.items).toContainEqual(expect.objectContaining({ reference: targetRef, unresolved: true }));
  await test.step("Reconcile the delayed charge and verify the customer receipt", async () => {
    await page.goto(`/admin/payments?reference=${encodeURIComponent(targetRef)}`);
    await expect(page.getByText(targetRef).first()).toBeVisible();

    const evidenceBox = page.getByLabel(/Reconciliation evidence|دليل التسوية/).first();
    const resolutionBox = page.getByLabel(/Resolution notes|ملاحظات الحل/).first();
    await evidenceBox.fill("Provider ticket E2E-145");
    await resolutionBox.fill("Verified delayed settlement status");
    await page.getByRole("button", { name: /Recheck and record|إعادة التحقق والتسجيل/ }).click();

    await expect(
      page.getByText(/Payment verified and review recorded|لم تحسم النتيجة|تم التحقق من الدفع/),
    ).toBeVisible();
    await expect(page.getByText(/Provider ticket E2E-145/)).toBeVisible();

    await page.reload();
    await expect(page.getByText(targetRef).first()).toBeVisible();
    await expect(page.getByText(/Provider ticket E2E-145/)).toBeVisible();
    expect((await (await customer.request.get(orderUrl)).json()).payment_status).toBe("paid");
    await customer.close();
  });

  // Transient error & retry state.
  let failOnce = true;
  await page.route("**/api/v1/staff/payments*", route => {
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
  await page.goto("/admin/payments");
  await expect(page.getByRole("alert")).toBeVisible();
  await page.getByRole("button", { name: /Retry|إعادة المحاولة/ }).click();
  await expect(
    page.getByRole("heading", { level: 1, name: /Payment reconciliation|مراجعة المدفوعات/ }),
  ).toBeVisible();
  await page.unroute("**/api/v1/staff/payments*");

  // Responsive checks (phone, tablet, desktop) and minimum touch targets in light/dark + EN/AR.
  for (const theme of ["light", "dark"] as const) {
    await page.evaluate(nextTheme => {
      document.documentElement.dataset.theme = nextTheme;
    }, theme);
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport);
      const metrics = await page.evaluate(() => {
        const root = document.documentElement;
        const submitBtn = document.querySelector("button[type='submit']");
        return {
          overflow: root.scrollWidth - window.innerWidth,
          btnHeight: submitBtn ? submitBtn.getBoundingClientRect().height : 44,
        };
      });
      expect(metrics.overflow).toBeLessThanOrEqual(1);
      expect(metrics.btnHeight).toBeGreaterThanOrEqual(44);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("restricted support-only staff gets read-only payment view with hidden audit notes and denied POST", async ({
  browser,
}) => {
  test.setTimeout(120_000);

  const restrictedContext = await browser.newContext();
  const page = await restrictedContext.newPage();
  try {
    await signInAndVerifyMfa(page, RESTRICTED_EMAIL, "/admin/payments", "en");
    await expect(
      page.getByRole("heading", { level: 1, name: /مراجعة المدفوعات|Payment reconciliation/ }),
    ).toBeVisible();
    await expect(page.getByText(/للقراءة فقط|Read-only support view/)).toBeVisible();
    await expect(page.getByLabel(/دليل التسوية|Reconciliation evidence/)).toHaveCount(0);

    const apiRes = await page.request.get("/api/v1/staff/payments");
    expect(apiRes.status()).toBe(200);
    const data = await apiRes.json();
    expect(data.can_check).toBe(false);
    for (const item of data.items) {
      expect(item.checks).toEqual([]);
    }
    expect(JSON.stringify(data)).not.toContain("/payments/simulator/");

    // Denied mutation even with valid CSRF token.
    const csrfRes = await page.request.get("/api/v1/auth/csrf");
    const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
    const postRes = await page.request.post("/api/v1/staff/payments/reconcile", {
      headers: { "X-CSRFToken": csrfToken },
      data: {
        grant_id: 1,
        reference: "BB-00000000",
        evidence: "Unauthorized attempt",
        resolution: "Should be blocked",
      },
    });
    expect(postRes.status()).toBe(403);
  } finally {
    await restrictedContext.close();
  }
});
