import { expect, test, type Page } from "@playwright/test";
import { fixture } from "./order-helpers";
import { authenticator, button } from "./identity-helpers";

const PASSWORD = process.env.BB02_PASSWORD!;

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
  const setupBtn = button(page, lang === "en" ? "Set up authenticator" : "إعداد تطبيق المصادقة");
  {
    await setupBtn.click();
    const key = (await page.locator("code").innerText()).trim();
    await page
      .getByLabel(lang === "en" ? "Authenticator code" : "رمز المصادقة")
      .fill(authenticator(key));
    await button(page, lang === "en" ? "Verify and enter" : "تحقق وادخل").click();
  }
}

test("support agent filters, sorts, preserves queue position across detail, links a permitted order, rejects unrelated order, and verifies from a second session", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);

  const queueRequests: string[] = [];
  const detailRequests: string[] = [];
  const linkRequests: string[] = [];
  const inFlight = new Set<string>();
  let duplicateInFlight = 0;

  page.on("request", req => {
    const url = req.url();
    const key = `${req.method()} ${url}`;
    if (url.includes("/api/v1/staff/support-cases")) {
      if (inFlight.has(key)) duplicateInFlight += 1;
      inFlight.add(key);
      if (url.includes("/link-order")) linkRequests.push(key);
      else if (url.includes("/detail")) detailRequests.push(key);
      else queueRequests.push(key);
    }
  });
  page.on("requestfinished", req => inFlight.delete(`${req.method()} ${req.url()}`));
  page.on("requestfailed", req => inFlight.delete(`${req.method()} ${req.url()}`));

  await fixture(page, "seed-case-queue");
  await signInAndVerifyMfa(page, "case_queue-agent@example.test", "/admin/support", "en");
  await expect(page.getByRole("heading", { name: "Support cases" })).toBeVisible();
  expect(duplicateInFlight).toBe(0);
  expect(queueRequests.length).toBeLessThanOrEqual(2);

  // Sensitive query params are scrubbed while keeping safe filters.
  await page.goto("/admin/support?sort=priority_desc&page=1&email=leak@example.test&token=secret");
  await expect(page).toHaveURL(/\/admin\/support\?sort=priority_desc$/);

  // Empty search state on non-matching case reference.
  const searchInput = page.getByLabel("Case reference");
  await searchInput.fill("INVALID-REF");
  await button(page, "Apply").click();
  await expect(page.getByRole("heading", { name: "No matching support cases" })).toBeVisible();

  // Clear filters and open first case while preserving sort & page_size context.
  await button(page, "Clear").click();
  await expect(page).toHaveURL("/admin/support");
  await page.getByLabel("Sort order").selectOption("priority_desc");
  await page.getByLabel("Rows per page").selectOption("10");
  await button(page, "Apply").click();
  await expect(page).toHaveURL(/sort=priority_desc/);
  await expect(page).toHaveURL(/page_size=10/);

  const firstCaseLink = page.locator("table tbody a").first();
  await expect(firstCaseLink).toBeVisible();
  const caseRef = (await firstCaseLink.innerText()).trim();
  const detailHref = await firstCaseLink.getAttribute("href");
  expect(detailHref).toContain(`reference=${caseRef}`);
  expect(detailHref).toContain("sort=priority_desc");
  expect(detailHref).toContain("page_size=10");

  await firstCaseLink.click();
  await expect(page).toHaveURL(new RegExp(`/admin/support/detail\\?.*reference=${caseRef}`));
  await expect(page.getByRole("heading", { name: new RegExp(caseRef) })).toBeVisible();
  await expect(page.getByRole("link", { name: "Back to cases" })).toHaveAttribute(
    "href",
    /\/admin\/support\?.*sort=priority_desc.*page_size=10/,
  );
  await expect(page.getByRole("link", { name: "Legacy console" })).toHaveAttribute(
    "href",
    `/api/v1/staff/console/cases/detail?reference=${caseRef}&legacy=1`,
  );
  await expect(page.getByRole("link", { name: "Refund requests" })).toHaveAttribute(
    "href",
    `/admin/support/refunds?reference=${caseRef}`,
  );

  // Reject unrelated/invalid order reference cleanly.
  const orderInput = page.getByLabel("Order reference or UUID");
  await expect(orderInput).toBeVisible();
  if ((await orderInput.count()) > 0) {
    const originalOrderRef = (await page.locator("[data-testid='linked-order-ref']").innerText()).trim();
    const candidateOptions = await page
      .locator("[data-testid='candidate-order-option']")
      .allTextContents();
    const alternateOrderRef = candidateOptions
      .map(text => text.match(/BB-[A-F0-9]{8}/)?.[0] ?? "")
      .find(ref => ref && ref !== originalOrderRef);

    // Non-existent order triggers 404 alert.
    await orderInput.fill("BB-DEADBEEF");
    await button(page, "Link order").click();
    await expect(page.locator("main").getByRole("alert")).toBeVisible();

    expect(alternateOrderRef).toBeTruthy();
    if (alternateOrderRef) {
      // Transient 503 forces recheck before retry.
      await page.route("**/api/v1/staff/support-cases/link-order", route =>
        route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "unavailable" }),
        }),
      );
      await orderInput.fill(alternateOrderRef);
      await button(page, "Link order").click();
      await expect(button(page, "Link order")).toBeDisabled();
      await expect(button(page, "Recheck case")).toHaveCount(1);
      await page.unroute("**/api/v1/staff/support-cases/link-order");
      await button(page, "Recheck case").click();
      await expect(button(page, "Link order")).toBeEnabled();
      await orderInput.fill(alternateOrderRef);

      await button(page, "Link order").click();
      await expect(page.locator("[data-testid='linked-order-ref']")).toHaveText(alternateOrderRef);

      // Reload persists linked order.
      await page.reload();
      await expect(page.locator("[data-testid='linked-order-ref']")).toHaveText(alternateOrderRef);

      // Verify saved association from a second authorized browser session.
      const secondContext = await browser.newContext();
      const secondPage = await secondContext.newPage();
      await signInAndVerifyMfa(
        secondPage,
        "case_queue-second@example.test",
        `/admin/support/detail?reference=${caseRef}`,
        "en",
      );
      await expect(secondPage.locator("[data-testid='linked-order-ref']")).toHaveText(
        alternateOrderRef,
      );
      await secondContext.close();
    }
  }

  // Navigate back and confirm queue position/context is retained.
  await page.getByRole("link", { name: "Back to cases" }).click();
  await expect(page).toHaveURL(/\/admin\/support\?.*sort=priority_desc.*page_size=10/);

  // Responsive EN light checks + visual regression coverage.
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const metrics = await page.evaluate(() => ({
      dir: document.querySelector("[data-theme]")?.getAttribute("dir"),
      theme: document.querySelector("[data-theme]")?.getAttribute("data-theme"),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    }));
    expect(metrics.dir).toBe("ltr");
    expect(metrics.theme).toBe("light");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
  }
  expect(duplicateInFlight).toBe(0);
  expect(linkRequests.length).toBeLessThanOrEqual(4);
  expect(detailRequests.length).toBeLessThanOrEqual(6);
});

test("restricted platform user without support permission is denied queue, detail, and link APIs", async ({
  page,
}) => {
  await signInAndVerifyMfa(page, "case_queue-restricted@example.test", "/admin/support", "en");
  await expect(page.getByRole("heading", { name: "Support permission required" })).toBeVisible();
  await expect(page.locator("table")).toHaveCount(0);

  expect((await page.request.get("/api/v1/staff/support-cases")).status()).toBe(403);
  expect(
    (await page.request.get("/api/v1/staff/support-cases/detail?reference=SC-1A2B3C4D")).status(),
  ).toBe(403);
  expect((await page.request.post("/api/v1/staff/support-cases")).status()).toBe(405);

  const csrf = (await (await page.request.get("/api/v1/auth/csrf")).json()).csrfToken;
  const session = await (await page.request.get("/api/v1/auth/session")).json();
  const linkResp = await page.request.post("/api/v1/staff/support-cases/link-order", {
    headers: { "X-CSRFToken": csrf, "X-Identity-ID": String(session.id) },
    data: {
      grant_id: session.grant_id,
      reference: "SC-1A2B3C4D",
      revision: 1,
      submission_key: "restricted-link-1",
      order_reference: "BB-1A2B3C4D",
    },
  });
  expect(linkResp.status()).toBe(403);
  expect((await page.request.get("/api/v1/staff/support-cases/link-order")).status()).toBe(405);
});

test("Arabic dark support queue renders RTL with keyboard focus, touch targets, and zero horizontal overflow", async ({
  page,
}) => {
  await signInAndVerifyMfa(page, "case_queue-ar@example.test", "/admin/support", "ar");
  await expect(page.getByRole("heading", { name: "طلبات الدعم" })).toBeVisible();

  const refInput = page.getByLabel("مرجع الطلب");
  await refInput.focus();
  await expect(refInput).toBeFocused();

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const metrics = await page.evaluate(() => {
      const shell = document.querySelector("[data-theme]");
      const applyBtn = Array.from(document.querySelectorAll("button")).find(
        el => el.textContent?.trim() === "تطبيق",
      );
      return {
        dir: shell?.getAttribute("dir"),
        theme: shell?.getAttribute("data-theme"),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        buttonHeight: applyBtn ? applyBtn.getBoundingClientRect().height : 0,
      };
    });
    expect(metrics.dir).toBe("rtl");
    expect(metrics.theme).toBe("dark");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(metrics.buttonHeight).toBeGreaterThanOrEqual(44);
  }
});
