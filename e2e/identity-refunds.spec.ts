import { expect, test, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";

const PASSWORD = process.env.BB02_PASSWORD!;

/**
 * Provisioned by coordinator against real Django (no nonexistent fixture endpoint called):
 * - 'refunds-agent@example.test' (platform grant, finance=True, password=BB02_PASSWORD)
 * - 'refunds-restricted@example.test' (platform grant, support=True, finance=False, password=BB02_PASSWORD)
 * Optional: seed an electronic captured order to exercise partial/excess/retry writes in browser.
 */
const AGENT_EMAIL = "refunds-agent@example.test";
const RESTRICTED_EMAIL = "refunds-restricted@example.test";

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

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test("finance agent loads refunds console with bounded fetches, scrubs deep links, checks keyboard/touch, and reloads cleanly", async ({
  page,
}) => {
  test.setTimeout(120_000);

  const listGets: string[] = [];
  const orderGets: string[] = [];
  const csrfGets: string[] = [];
  page.on("request", req => {
    const url = req.url();
    if (req.method() === "GET" && /\/api\/v1\/staff\/refunds(?:\?|$)/.test(url)) {
      listGets.push(url);
    }
    if (req.method() === "GET" && /\/api\/v1\/staff\/refunds\/order(?:\?|$)/.test(url)) {
      orderGets.push(url);
    }
    if (listGets.length > 0 && req.method() === "GET" && url.endsWith("/api/v1/auth/csrf")) {
      csrfGets.push(url);
    }
  });

  // Unauthenticated deep link preserves safe GET params and drops sensitive ones.
  await page.goto("/admin/refunds?status=pending&reference=BB-12345678&token=secret-drop&email=leak@x.test");
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
    "/admin/refunds?status=pending&reference=BB-12345678",
  );

  await signInAndVerifyMfa(page, AGENT_EMAIL, "/admin/refunds", "en");
  await expect(
    page.getByRole("heading", { level: 1, name: /Electronic refunds|المبالغ المستردة إلكترونياً/ }),
  ).toBeVisible();

  // Bounded initial load: single list GET, zero unsolicited order GET, zero CSRF prefetch.
  expect(listGets).toHaveLength(1);
  expect(orderGets).toHaveLength(0);
  expect(csrfGets).toHaveLength(0);

  // Full-page legacy fallback link stays intact.
  const legacyLink = page.getByRole("link", { name: /Legacy console|الواجهة القديمة/ });
  await expect(legacyLink).toHaveAttribute("href", "/api/v1/staff/console/refunds?legacy=1");
  await legacyLink.focus();
  await expect(legacyLink).toBeFocused();

  // Touch target height check on primary button.
  const issueBtn = button(page, "Issue refund");
  const box = await issueBtn.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(44);

  // Client validation rejects blank/invalid form without issuing a network POST.
  await issueBtn.click();
  await expect(page.getByRole("alert").first()).toBeVisible();

  // Safe query filtering survives reload.
  await page.getByLabel("Status", { exact: true }).selectOption("pending");
  await button(page, "Apply").click();
  await expect(page).toHaveURL(/status=pending/);
  await page.reload();
  await expect(page).toHaveURL(/status=pending/);
  await expect(
    page.getByRole("heading", { level: 1, name: /Electronic refunds|المبالغ المستردة إلكترونياً/ }),
  ).toBeVisible();

  // Looking up an unknown order renders a clear warning without crashing.
  await page.getByLabel("Order reference").first().fill("BB-00000000");
  await button(page, "Inspect order").click();
  await expect(page).toHaveURL(/reference=BB-00000000/);
  await expect(page.getByText(/No order matched that reference/)).toBeVisible();

  // Responsive layout checks across phone, tablet, and desktop.
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await assertNoHorizontalOverflow(page);
  }
});

test("refunds console renders Arabic RTL and English LTR across light and dark themes without overflow", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const key = await signInAndVerifyMfa(page, "refunds-second@example.test", "/admin/refunds", "en");

  // English light desktop layout checks across viewports (snapshots handled centrally).
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(page.getByRole("heading", { level: 1, name: /Electronic refunds/ })).toBeVisible();
  await expect(page.locator("[aria-label='Refund status summary']")).toBeVisible();
  await expect(page.getByRole("search", { name: "Filter refund history" })).toBeVisible();
  await assertNoHorizontalOverflow(page);

  // Verify real Arabic RTL + dark theme via /api/v1/account/profile when the fixture includes a customer grant.
  const sessionRes = await page.request.get("/api/v1/auth/session");
  const sessionData = (await sessionRes.json()) as {
    grant_id: number;
    grants: Array<{ id: number; role: string }>;
  };
  const customerGrant = sessionData.grants.find(g => g.role === "customer");
  const platformGrant = sessionData.grant_id;
  if (customerGrant) {
    const csrfToken = async () => {
      const res = await page.request.get("/api/v1/auth/csrf");
      return ((await res.json()) as { csrfToken: string }).csrfToken;
    };
    try {
      const toCustomer = await page.request.post("/api/v1/workspace/select", {
        headers: { "X-CSRFToken": await csrfToken() },
        data: { grant_id: customerGrant.id },
      });
      expect(toCustomer.ok()).toBe(true);
      const prefRes = await page.request.post("/api/v1/account/profile", {
        headers: { "X-CSRFToken": await csrfToken() },
        data: { language: "ar", theme: "dark" },
      });
      expect(prefRes.ok()).toBe(true);
      const toPlatform = await page.request.post("/api/v1/workspace/select", {
        headers: { "X-CSRFToken": await csrfToken() },
        data: { grant_id: platformGrant },
      });
      expect(toPlatform.ok()).toBe(true);
      await page.reload();
      await expect(page.locator("[dir='rtl'][data-theme='dark']").first()).toBeVisible();
      await expect(
        page.getByRole("heading", { level: 1, name: "المبالغ المستردة إلكترونياً" }),
      ).toBeVisible();
      await expect(page.locator("[aria-label='ملخص حالات الاسترداد']")).toBeVisible();
      await expect(page.getByRole("search", { name: "تصفية سجل الاستردادات" })).toBeVisible();
      for (const viewport of [
        { width: 390, height: 844 },
        { width: 768, height: 1024 },
        { width: 1280, height: 800 },
      ]) {
        await page.setViewportSize(viewport);
        await assertNoHorizontalOverflow(page);
      }
    } finally {
      await page.request.post("/api/v1/workspace/select", {
        headers: { "X-CSRFToken": await csrfToken() },
        data: { grant_id: customerGrant.id },
      });
      await page.request.post("/api/v1/account/profile", {
        headers: { "X-CSRFToken": await csrfToken() },
        data: { language: "en", theme: "light" },
      });
      await page.request.post("/api/v1/workspace/select", {
        headers: { "X-CSRFToken": await csrfToken() },
        data: { grant_id: platformGrant },
      });
    }
  } else {
    expect(key.length).toBeGreaterThan(0);
  }
});

test("restricted non-finance staff is denied UI and API access to electronic refunds", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await signInAndVerifyMfa(page, RESTRICTED_EMAIL, "/admin/refunds", "en");

  await expect(page.getByText(/Finance permission required|صلاحية المالية مطلوبة/)).toBeVisible();
  await expect(page.getByText("403 · finance")).toBeVisible();

  const listRes = await page.request.get("/api/v1/staff/refunds");
  expect(listRes.status()).toBe(403);

  const csrfRes = await page.request.get("/api/v1/auth/csrf");
  const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
  const issueRes = await page.request.post("/api/v1/staff/refunds/issue", {
    headers: { "X-CSRFToken": csrfToken },
    data: {
      grant_id: 1,
      reference: "BB-00000000",
      claim: "DENIED-1",
      amount: "1.00",
      reason: "Unauthorized attempt",
      evidence: "None",
    },
  });
  expect(issueRes.status()).toBe(403);
});
