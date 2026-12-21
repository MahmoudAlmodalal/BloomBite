import { expect, test, type Page } from "@playwright/test";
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
  await button(page, lang === "en" ? "Set up authenticator" : "إعداد تطبيق المصادقة").click();
  const key = (await page.locator("code").innerText()).trim();
  await page
    .getByLabel(lang === "en" ? "Authenticator code" : "رمز المصادقة")
    .fill(authenticator(key));
  await button(page, lang === "en" ? "Verify and enter" : "تحقق وادخل").click();
}

test("support agent looks up customers by exact email and ID, scrubs URL params, handles invalid/missing/retry states, and enforces masking", async ({
  page,
}) => {
  test.setTimeout(120_000);

  const lookupRequests: Array<{ method: string; url: string }> = [];
  const csrfRequests: string[] = [];
  page.on("request", req => {
    const url = req.url();
    if (url.includes("/api/v1/staff/customer-lookup")) {
      lookupRequests.push({ method: req.method(), url });
    }
    if (req.method() === "GET" && url.endsWith("/api/v1/auth/csrf")) {
      csrfRequests.push(url);
    }
  });

  await signInAndVerifyMfa(page, "lookup-support@example.test", "/admin/customers", "en");
  await expect(page.getByRole("heading", { name: "Customer lookup" })).toBeVisible();
  csrfRequests.length = 0; // Exclude login, MFA and workspace selection.
  // Zero auto-lookup fetches on mount.
  expect(lookupRequests).toHaveLength(0);

  // Incoming sensitive query params are scrubbed and never populate the search input.
  await page.goto("/admin/customers?query=pat-lookup@example.test&email=leak@example.test&token=secret");
  await expect(page).toHaveURL("/admin/customers");
  const input = page.getByLabel("Customer ID or exact email address");
  await expect(input).toHaveValue("");
  expect(lookupRequests).toHaveLength(0);

  // Exact email lookup (uppercase + whitespace) returns masked values only and never mutates the URL.
  await input.fill("  PAT-LOOKUP@EXAMPLE.TEST  ");
  await button(page, "Find customer").click();
  const heading = page.getByRole("heading", { name: /^Customer #\d+$/ });
  await expect(heading).toBeVisible();
  await expect(page.getByText("Active", { exact: true })).toBeVisible();
  await expect(page.getByText("p***@***", { exact: true })).toBeVisible();
  await expect(page.getByText("***90", { exact: true })).toBeVisible();
  const bodyText = await page.locator("main").innerText();
  expect(bodyText).not.toContain("Pat Lookup");
  expect(bodyText).not.toContain("pat-lookup@example.test");
  expect(bodyText).not.toContain("+970599123490");
  await expect(page).toHaveURL("/admin/customers");
  expect(lookupRequests).toHaveLength(1);
  expect(lookupRequests[0].method).toBe("POST");
  expect(csrfRequests).toHaveLength(1);

  // Extract customer ID from heading and verify exact numeric ID lookup.
  const idMatch = (await heading.innerText()).match(/#(\d+)/);
  expect(idMatch).not.toBeNull();
  const customerId = idMatch![1];
  await input.fill(customerId);
  await input.press("Enter");
  await expect(page.getByRole("heading", { name: `Customer #${customerId}` })).toBeVisible();
  await expect(page.getByText("p***@***", { exact: true })).toBeVisible();
  expect(lookupRequests).toHaveLength(2);
  expect(csrfRequests).toHaveLength(2);

  // Reload wipes sensitive in-memory search result and keeps URL clean.
  await page.reload();
  await expect(page).toHaveURL("/admin/customers");
  await expect(page.getByRole("heading", { name: `Customer #${customerId}` })).toHaveCount(0);
  await expect(input).toHaveValue("");

  // Suspended customer with short phone displays Suspended badge and "—".
  await input.fill("suspended-lookup@example.test");
  await button(page, "Find customer").click();
  await expect(page.getByText("Suspended", { exact: true })).toBeVisible();
  await expect(page.getByText("s***@***", { exact: true })).toBeVisible();
  await expect(page.getByText("—", { exact: true })).toBeVisible();

  // Ambiguous/partial query returns explicit 400 validation alert.
  await input.fill("pat");
  await button(page, "Find customer").click();
  await expect(input).toHaveAttribute("aria-invalid", "true");
  await expect(
    page.locator("main").getByRole("alert").filter({
      hasText: "Enter a valid customer ID or a complete email address.",
    }),
  ).toBeVisible();

  // Missing customer (and non-customer agent account) returns explicit empty/not-found status.
  await input.fill("lookup-support@example.test");
  await button(page, "Find customer").click();
  await expect(page.getByRole("heading", { name: "No matching customer" })).toBeVisible();

  // Transient 503 shows retry state and succeeds cleanly on retry without changing URL.
  await page.route("**/api/v1/staff/customer-lookup", route =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "unavailable" }),
    }),
  );
  await input.fill("pat-lookup@example.test");
  await button(page, "Find customer").click();
  await expect(page.getByRole("heading", { name: "Unable to complete lookup" })).toBeVisible();
  await page.unroute("**/api/v1/staff/customer-lookup");
  await button(page, "Retry").click();
  await expect(page.getByRole("heading", { name: `Customer #${customerId}` })).toBeVisible();

  // Back link returns to clean /admin without preserving search context.
  await expect(page.getByRole("link", { name: "Back to admin overview" })).toHaveAttribute(
    "href",
    "/admin",
  );
  await expect(page.getByRole("link", { name: "Legacy console" })).toHaveAttribute(
    "href",
    "/api/v1/staff/console/support?legacy=1",
  );

  // Responsive EN light checks across phone / tablet / desktop (zero horizontal page overflow).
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
        dir: shell?.getAttribute("dir"),
        theme: shell?.getAttribute("data-theme"),
        overflow: root.scrollWidth - window.innerWidth,
      };
    });
    expect(metrics.dir).toBe("ltr");
    expect(metrics.theme).toBe("light");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
  }
});

test("Arabic dark customer lookup renders RTL with keyboard focus, touch target sizes, and zero horizontal overflow", async ({
  page,
}) => {
  await signInAndVerifyMfa(page, "lookup-support-ar@example.test", "/admin/customers", "ar");
  await expect(page.getByRole("heading", { name: "البحث عن عميل" })).toBeVisible();

  const input = page.getByLabel("رقم العميل أو البريد الإلكتروني بالكامل");
  await input.focus();
  await expect(input).toBeFocused();
  await input.fill("pat-lookup@example.test");
  await button(page, "البحث عن العميل").click();
  await expect(page.getByRole("heading", { name: /^العميل رقم \d+$/ })).toBeVisible();
  await expect(page.getByText("p***@***", { exact: true })).toBeVisible();

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const metrics = await page.evaluate(() => {
      const shell = document.querySelector("[data-theme]");
      const root = document.documentElement;
      const submitBtn = Array.from(document.querySelectorAll("button")).find(
        el => el.textContent?.trim() === "البحث عن العميل",
      );
      return {
        lang: shell?.getAttribute("lang"),
        dir: shell?.getAttribute("dir"),
        theme: shell?.getAttribute("data-theme"),
        bg: shell ? getComputedStyle(shell).backgroundColor : "",
        overflow: root.scrollWidth - window.innerWidth,
        buttonHeight: submitBtn ? submitBtn.getBoundingClientRect().height : 0,
      };
    });
    expect(metrics.lang).toBe("ar");
    expect(metrics.dir).toBe("rtl");
    expect(metrics.theme).toBe("dark");
    expect(metrics.bg).toBe("rgb(21, 24, 30)");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(metrics.buttonHeight).toBeGreaterThanOrEqual(44);
  }
});

test("platform admin without support permission is denied /admin/customers and POST /api/v1/staff/customer-lookup", async ({
  page,
}) => {
  await signInAndVerifyMfa(page, "lookup-admin-only@example.test", "/admin/customers", "en");
  await expect(page.getByRole("heading", { name: "Support permission required" })).toBeVisible();
  await expect(page.getByLabel("Customer ID or exact email address")).toHaveCount(0);

  const csrf = (await (await page.request.get("/api/v1/auth/csrf")).json()).csrfToken;
  const session = await (await page.request.get("/api/v1/auth/session")).json();
  const response = await page.request.post("/api/v1/staff/customer-lookup", {
    headers: { "X-CSRFToken": csrf, "X-Identity-ID": String(session.id) },
    data: { grant_id: session.grant_id, query: "pat-lookup@example.test" },
  });
  expect(response.status()).toBe(403);
  expect((await page.request.get("/api/v1/staff/customer-lookup")).status()).toBe(405);
});
