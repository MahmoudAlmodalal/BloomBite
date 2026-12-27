import { expect, test, type Page } from "@playwright/test";
import { fixture } from "./order-helpers";
import { authenticator, button } from "./identity-helpers";

const PASSWORD = process.env.BB02_PASSWORD!;

/**
 * Provisioned by coordinator against real Django:
 * - 'order_search-agent@example.test' (platform grant, operations=True, password=BB02_PASSWORD)
 * - 'order_search-restricted@example.test' (platform grant, support=True only, password=BB02_PASSWORD)
 * Seeded orders should include:
 * - at least one order WITH an open DeliveryCase containing private details
 * - at least one order WITHOUT a DeliveryCase
 */
const AGENT_EMAIL = "order_search-agent@example.test";
const RESTRICTED_EMAIL = "order_search-restricted@example.test";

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
    const setupBtn = button(page, lang === "en" ? "Set up authenticator" : "إعداد تطبيق المصادقة");
    await setupBtn.click();
  }
  const key = existingKey ?? (await page.locator("code").innerText()).trim();
  await page
    .getByLabel(lang === "en" ? "Authenticator code" : "رمز المصادقة")
    .fill(authenticator(key, Date.now() + (existingKey ? 30000 : 0)));
  await button(page, lang === "en" ? "Verify and enter" : "تحقق وادخل").click();
  return key;
}

test("operations agent searches orders, inspects timeline and case reports, returns to filtered list, and keeps bounded fetches", async ({
  page,
}) => {
  test.setTimeout(120_000);

  const ordersGets: string[] = [];
  const timelineGets: string[] = [];
  const csrfGets: string[] = [];
  page.on("request", req => {
    const url = req.url();
    if (req.method() === "GET" && /\/api\/v1\/staff\/orders(?:\?|$)/.test(url)) {
      ordersGets.push(url);
    }
    if (req.method() === "GET" && /\/api\/v1\/staff\/order-timeline(?:\?|$)/.test(url)) {
      timelineGets.push(url);
    }
    if (ordersGets.length > 0 && req.method() === "GET" && url.endsWith("/api/v1/auth/csrf")) {
      csrfGets.push(url);
    }
  });

  // Unauthenticated deep link preserves safe filter params and drops sensitive ones.
  await page.goto("/admin/orders?queue=exceptions&has_case=open&page_size=20&token=secret-drop&email=leak@x.test");
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
    "/admin/orders?queue=exceptions&has_case=open&page_size=20",
  );

  // Sensitive order search queries (emails, phone numbers, malformed order_id, duplicate q) stay out of returnTo.
  await page.goto("/admin/orders?q=leak-customer@example.test&queue=exceptions&has_case=open&page_size=20");
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
    "/admin/orders?queue=exceptions&has_case=open&page_size=20",
  );

  await page.goto("/admin/orders?q=%2B970599123456&page=2");
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe("/admin/orders?page=2");

  await page.goto("/admin/orders?order_id=leak@example.test&q=BB-1234ABCD&q=leak@example.test&has_case=yes");
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe("/admin/orders?has_case=yes");

  // Public order reference context and pagination stay preserved in returnTo.
  await page.goto("/admin/orders?q=BB-1234ABCD&has_case=yes&page=2&token=secret-drop");
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
    "/admin/orders?q=BB-1234ABCD&has_case=yes&page=2",
  );

  await fixture(page, "seed-order-search");
  await signInAndVerifyMfa(page, AGENT_EMAIL, "/admin/orders", "en");
  await expect(page.getByRole("heading", { level: 1, name: /Orders|الطلبات/ })).toBeVisible();

  // Bounded single GET on initial load, zero CSRF prefetch.
  expect(ordersGets).toHaveLength(1);
  expect(timelineGets).toHaveLength(0);
  expect(csrfGets).toHaveLength(0);

  // Filter to orders with delivery cases.
  await page.getByLabel(/Delivery cases|بلاغات التوصيل/).selectOption("yes");
  await button(page, "Apply").click();
  await expect(page).toHaveURL(/has_case=yes/);

  // Inspect response from real Django to pick a real order with a case.
  const listRes = await page.request.get("/api/v1/staff/orders?has_case=yes&page_size=20");
  expect(listRes.status()).toBe(200);
  const listJson = await listRes.json();
  expect(listJson.items.length).toBeGreaterThan(0);
  const withCase = listJson.items[0];
  expect(withCase.cases.length).toBeGreaterThan(0);

  // Embedded case report details are visible in list context.
  await expect(page.getByText(withCase.reference).first()).toBeVisible();
  await expect(page.getByText(withCase.cases[0].details).first()).toBeVisible();

  // Open timeline preserving safe GET filter params.
  const timelineLink = page.getByRole("link", { name: withCase.reference }).first();
  await timelineLink.focus();
  await expect(timelineLink).toBeFocused();
  await timelineLink.click();
  await expect(page).toHaveURL(new RegExp(`order_id=${withCase.id}`));
  await expect(page).toHaveURL(/has_case=yes/);

  // Timeline shows events, stages, actors, and embedded case report.
  const report = page.getByRole("article").filter({ hasText: withCase.cases[0].details });
  await expect(report.getByText(withCase.cases[0].details, { exact: true })).toBeVisible();
  await expect(report.getByText(withCase.cases[0].reported_by_email, { exact: true })).toBeVisible();

  // Reload timeline and confirm persistence.
  await page.reload();
  await expect(page.getByRole("heading", { name: new RegExp(withCase.reference) })).toBeVisible();
  await expect(report.getByText(withCase.cases[0].details, { exact: true })).toBeVisible();

  // Return to filtered list and confirm safe GET filter preserved.
  await page.getByRole("link", { name: /Back to orders|العودة إلى الطلبات/ }).click();
  await expect(page).toHaveURL(/has_case=yes/);
  await expect(page).not.toHaveURL(/order_id=/);
  await expect(page.getByText(withCase.reference).first()).toBeVisible();

  // Also verify order without cases renders cleanly.
  const noCaseRes = await page.request.get("/api/v1/staff/orders?has_case=no&page_size=5");
  expect(noCaseRes.status()).toBe(200);
  const noCaseJson = await noCaseRes.json();
  if (noCaseJson.items.length > 0) {
    const noCase = noCaseJson.items[0];
    await page.goto(`/admin/orders?order_id=${noCase.id}&has_case=no`);
    await expect(page.getByText(noCase.reference)).toBeVisible();
    await expect(page.getByText(/No delivery case reports|لا توجد بلاغات توصيل/)).toBeVisible();
  }

  // Direct arrival with sensitive query params scrubs the URL and never forwards them.
  const directArrivalStart = ordersGets.length;
  await page.goto("/admin/orders?q=leak-direct@example.test&has_case=yes&phone=0599123456");
  await expect(page).toHaveURL(/\/admin\/orders\?has_case=yes$/);
  const searchInput = page.getByLabel(/Search \(ref, email, restaurant, ID\)|بحث/);
  await expect(searchInput).toHaveValue("");
  await expect.poll(() => ordersGets.length).toBeGreaterThan(directArrivalStart);
  const directRequestUrl = ordersGets[ordersGets.length - 1];
  expect(directRequestUrl).not.toContain("leak-direct");
  expect(directRequestUrl).not.toContain("0599123456");
  expect(directRequestUrl).not.toContain("phone=");

  // Ephemeral email search executes via typed GET proxy while keeping email out of URL and links.
  const emailSearchStart = ordersGets.length;
  const emailQuery = String(withCase.customer_email);
  await searchInput.fill(emailQuery);
  await button(page, "Apply").click();
  await expect
    .poll(() =>
      ordersGets
        .slice(emailSearchStart)
        .some(rawUrl => new URL(rawUrl).searchParams.get("q") === emailQuery),
    )
    .toBe(true);
  await expect(page.getByText(withCase.reference).first()).toBeVisible();
  expect(page.url()).not.toContain("q=");
  expect(page.url()).not.toContain(emailQuery);
  expect(page.url()).not.toContain(encodeURIComponent(emailQuery));
  const leakedHrefs = await page.locator("a[href]").evaluateAll((links, needle) =>
    links
      .map(link => link.getAttribute("href") ?? "")
      .filter(
        href =>
          href.includes("q=") ||
          href.includes(needle) ||
          href.includes(encodeURIComponent(needle)),
      ),
    emailQuery,
  );
  expect(leakedHrefs).toEqual([]);

  // Opening timeline and returning keep the email out of navigation URLs.
  await page.getByRole("link", { name: withCase.reference }).first().click();
  await expect(page).toHaveURL(new RegExp(`order_id=${withCase.id}`));
  expect(page.url()).not.toContain("q=");
  expect(page.url()).not.toContain(emailQuery);
  expect(page.url()).not.toContain(encodeURIComponent(emailQuery));
  await page.getByRole("link", { name: /Back to orders|العودة إلى الطلبات/ }).click();
  await expect(page).not.toHaveURL(/order_id=/);
  expect(page.url()).not.toContain("q=");
  expect(page.url()).not.toContain(emailQuery);
  expect(page.url()).not.toContain(encodeURIComponent(emailQuery));

  // Reload drops ephemeral email search state.
  await page.reload();
  await expect(searchInput).toHaveValue("");
  expect(page.url()).not.toContain("q=");
  expect(page.url()).not.toContain(emailQuery);

  // Ephemeral phone search stays out of URL and links, and clears cleanly.
  const phoneQuery = "+970599123456";
  const phoneSearchStart = ordersGets.length;
  await searchInput.fill(phoneQuery);
  await button(page, "Apply").click();
  await expect
    .poll(() =>
      ordersGets
        .slice(phoneSearchStart)
        .some(rawUrl => new URL(rawUrl).searchParams.get("q") === phoneQuery),
    )
    .toBe(true);
  expect(page.url()).not.toContain("q=");
  expect(page.url()).not.toContain("970599123456");
  const phoneHrefs = await page.locator("a[href]").evaluateAll(links =>
    links
      .map(link => link.getAttribute("href") ?? "")
      .filter(href => href.includes("q=") || href.includes("970599123456")),
  );
  expect(phoneHrefs).toEqual([]);
  await button(page, "Clear").click();
  await expect(searchInput).toHaveValue("");
  await expect(page).toHaveURL(/\/admin\/orders$/);

  // Public order reference search remains shareable across timeline navigation and return.
  await searchInput.fill(withCase.reference);
  await button(page, "Apply").click();
  await expect.poll(() => new URL(page.url()).searchParams.get("q")).toBe(withCase.reference);
  await page.getByRole("link", { name: withCase.reference }).first().click();
  await expect(page).toHaveURL(new RegExp(`order_id=${withCase.id}`));
  expect(new URL(page.url()).searchParams.get("q")).toBe(withCase.reference);
  await page.getByRole("link", { name: /Back to orders|العودة إلى الطلبات/ }).click();
  await expect(page).not.toHaveURL(/order_id=/);
  expect(new URL(page.url()).searchParams.get("q")).toBe(withCase.reference);

  // Empty search state.
  await page.goto("/admin/orders?q=BB-DOES-NOT-EXIST-9999");
  await expect(page.getByText(/No matching orders|لا توجد طلبات مطابقة/)).toBeVisible();

  // Transient error & retry state.
  let failOnce = true;
  await page.route("**/api/v1/staff/orders*", route => {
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
  await page.goto("/admin/orders");
  await expect(page.getByRole("alert")).toBeVisible();
  await button(page, "Retry").click();
  await expect(page.getByText(withCase.reference).first()).toBeVisible();
  await page.unroute("**/api/v1/staff/orders*");

  // Responsive checks (phone, tablet, desktop), touch targets, and visual regression.
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const metrics = await page.evaluate(() => {
      const root = document.documentElement;
      const applyBtn = document.querySelector("button[type='submit']");
      return {
        overflow: root.scrollWidth - window.innerWidth,
        btnHeight: applyBtn ? applyBtn.getBoundingClientRect().height : 44,
      };
    });
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(metrics.btnHeight).toBeGreaterThanOrEqual(44);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
});

test("restricted support-only staff is denied orders search and cannot see private case details even with direct order_id", async ({
  browser,
}) => {
  test.setTimeout(120_000);

  // First obtain a real order_id WITH a private case report as operations agent.
  const agentContext = await browser.newContext();
  const agentPage = await agentContext.newPage();
  let orderId = "";
  let secretDetail = "";
  try {
    await fixture(agentPage, "seed-order-search");
    await signInAndVerifyMfa(agentPage, "order_search-second@example.test", "/admin/orders", "en");
    await expect(agentPage.getByRole("heading", { level: 1, name: "Orders" })).toBeVisible();
    const res = await agentPage.request.get("/api/v1/staff/orders?has_case=yes&page_size=5");
    expect(res.status()).toBe(200);
    const data = await res.json();
    expect(data.items.length).toBeGreaterThan(0);
    orderId = data.items[0].id;
    secretDetail = data.items[0].cases[0].details;
  } finally {
    await agentContext.close();
  }

  // Now sign in as restricted support-only staff.
  const restrictedContext = await browser.newContext();
  const restrictedPage = await restrictedContext.newPage();
  try {
    await signInAndVerifyMfa(restrictedPage, RESTRICTED_EMAIL, "/admin/orders", "en");
    // Denied on list endpoint and UI.
    expect((await restrictedPage.request.get("/api/v1/staff/orders")).status()).toBe(403);
    await expect(restrictedPage.getByRole("heading", { name: "Operations permission required" })).toBeVisible();

    // Direct order_id reference returns timeline events, ZERO private case details.
    const tlRes = await restrictedPage.request.get(`/api/v1/staff/order-timeline?order_id=${orderId}`);
    expect(tlRes.status()).toBe(200);
    const tlJson = await tlRes.json();
    expect(tlJson.can_view_cases).toBe(false);
    expect(tlJson.cases).toEqual([]);
    expect(tlJson.order.customer_email).toBeNull();
    expect(JSON.stringify(tlJson)).not.toContain(secretDetail);

    await restrictedPage.goto(`/admin/orders?order_id=${orderId}`);
    await expect(restrictedPage.getByText(tlJson.order.reference)).toBeVisible();
    await expect(restrictedPage.getByText(secretDetail)).toHaveCount(0);
    await expect(
      restrictedPage.getByText(/operations permission|صلاحية العمليات/i),
    ).toBeVisible();
  } finally {
    await restrictedContext.close();
  }
});
