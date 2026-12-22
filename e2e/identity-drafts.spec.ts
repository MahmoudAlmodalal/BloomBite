import { expect, test, type Page } from "@playwright/test";
import { authenticator, button } from "./identity-helpers";

const MAIL_KEY = process.env.BB02_MAIL_KEY!;
const PASSWORD = process.env.BB02_PASSWORD!;
const API_ORIGIN = "http://127.0.0.1:3211";

async function triggerFixture(page: Page, action: string) {
  const response = await page.request.post(`${API_ORIGIN}/fixtures/${action}`, {
    headers: { Authorization: `Bearer ${MAIL_KEY}` },
  });
  expect(response.status()).toBe(204);
}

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

async function assertPrivateFromCustomers(page: Page, slug: string) {
  const listResp = await page.request.get(`${API_ORIGIN}/api/v1/restaurants`);
  expect(listResp.status()).toBe(200);
  const listData = await listResp.json();
  expect(listData.items.filter((item: { slug: string }) => item.slug === slug)).toEqual([]);

  const searchResp = await page.request.get(`${API_ORIGIN}/api/v1/discovery/search`, {
    params: { q: slug },
  });
  expect(searchResp.status()).toBe(200);
  const searchData = await searchResp.json();
  expect((searchData.items ?? []).filter((item: { slug: string }) => item.slug === slug)).toEqual([]);

  const detailResp = await page.request.get(`${API_ORIGIN}/api/v1/restaurants/${slug}`);
  expect(detailResp.status()).toBe(404);
}

test("operations staff creates a private draft, validates without clearing valid entries, handles duplicate/stale/uncertain states, and verifies bounded requests", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await triggerFixture(page, "seed-onboarding-queue");

  const overviewReads: string[] = [];
  const detailReads: string[] = [];
  const createWrites: string[] = [];
  const saveWrites: string[] = [];
  page.on("request", req => {
    const url = req.url();
    if (req.method() === "GET" && url.endsWith("/api/v1/staff/overview")) {
      overviewReads.push(url);
    }
    if (req.method() === "GET" && /\/api\/v1\/staff\/restaurants\/[0-9a-f-]+(?:\?|$)/.test(url)) {
      detailReads.push(url);
    }
    if (req.method() === "POST" && url.endsWith("/api/v1/staff/restaurants/drafts")) {
      createWrites.push(url);
    }
    if (req.method() === "POST" && url.endsWith("/api/v1/staff/restaurants/drafts/save")) {
      saveWrites.push(url);
    }
  });

  await signInAndVerifyMfa(page, "drafts-reviewer@example.test", "/admin/restaurants/drafts", "en");
  await expect(page.getByRole("heading", { name: "New private restaurant" })).toBeVisible();
  expect(overviewReads).toHaveLength(1);
  expect(detailReads).toHaveLength(0);

  // Keyboard focus lands cleanly on slug input.
  const slugInput = page.getByLabel("Restaurant slug");
  await slugInput.focus();
  await expect(slugInput).toBeFocused();

  // Uncertain create (503) preserves slug and prompts recheck instead of auto-retrying.
  const slug = "fig-oven-draft";
  await page.route("**/api/v1/staff/restaurants/drafts", route =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ error: "unavailable" }),
    }),
  );
  await slugInput.fill(slug);
  await button(page, "Create private draft").click();
  await expect(page.getByRole("alert").filter({ hasText: "Create outcome is uncertain" })).toBeVisible();
  await expect(slugInput).toHaveValue(slug);
  expect(createWrites).toHaveLength(1);
  await expect(button(page, "Create private draft")).toBeDisabled();
  await button(page, "Check draft status").click();
  await expect(page.getByRole("status").filter({ hasText: "No listing found for this slug" })).toBeVisible();
  await page.unroute("**/api/v1/staff/restaurants/drafts");

  // Invalid slug shows field error without clearing input.
  await slugInput.fill("Bad Slug!");
  await button(page, "Create private draft").click();
  await expect(slugInput).toHaveAttribute("aria-invalid", "true");
  await expect(slugInput).toHaveValue("Bad Slug!");

  // Valid create transitions to edit view with restaurant_id query and stays private.
  await slugInput.fill(slug);
  await button(page, "Create private draft").click();
  await expect(page).toHaveURL(/\/admin\/restaurants\/drafts\?restaurant_id=[0-9a-f-]+$/);
  const restaurantId = new URL(page.url()).searchParams.get("restaurant_id")!;
  await expect(page.getByRole("heading", { name: slug })).toBeVisible();
  await expect(page.getByText("Private", { exact: true })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: slug })).toBeVisible();
  await expect(page.getByText(`/${slug}`, { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Delivery zones and fees" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Restaurant drivers" })).toBeVisible();

  // Duplicate slug create returns 409 inline error without clearing input.
  await page.goto("/admin/restaurants/drafts");
  await page.getByLabel("Restaurant slug").fill(slug);
  await button(page, "Create private draft").click();
  await expect(page.getByLabel("Restaurant slug")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Restaurant slug")).toHaveValue(slug);

  // Resume editing with bounded single detail fetch.
  detailReads.length = 0;
  await page.goto(`/admin/restaurants/drafts?restaurant_id=${restaurantId}`);
  await expect(page.getByLabel("English name")).toBeVisible();
  expect(detailReads).toHaveLength(1);

  // Invalid phone shows field error WITHOUT clearing valid entries.
  await page.getByLabel("English name").fill("Fig Oven");
  await page.getByLabel("Arabic name").fill("فرن التين");
  await page.getByLabel("English description").fill("Wood-fired flatbreads");
  await page.getByLabel("Arabic description").fill("مخبوزات طازجة");
  await page.getByLabel("Contact email").fill("fig-oven@example.test");
  await page.getByLabel("Contact phone").fill("abc");
  await button(page, "Save draft").click();
  await expect(page.getByLabel("Contact phone")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("English name")).toHaveValue("Fig Oven");
  await expect(page.getByLabel("Arabic name")).toHaveValue("فرن التين");
  await expect(page.getByLabel("English description")).toHaveValue("Wood-fired flatbreads");
  await expect(page.getByLabel("Arabic description")).toHaveValue("مخبوزات طازجة");
  await expect(page.getByLabel("Contact email")).toHaveValue("fig-oven@example.test");
  await expect(page.getByLabel("Contact phone")).toHaveValue("abc");

  // Rapid double submit fires only ONE save request while busy.
  saveWrites.length = 0;
  let releaseSave!: () => void;
  const saveGate = new Promise<void>(resolve => {
    releaseSave = resolve;
  });
  let intercepted = false;
  await page.route("**/api/v1/staff/restaurants/drafts/save", async route => {
    if (!intercepted) {
      intercepted = true;
      await saveGate;
    }
    await route.continue();
  });
  await page.getByLabel("Contact phone").fill("+970599444555");
  const saveBtn = button(page, "Save draft");
  await saveBtn.dblclick();
  releaseSave();
  await expect(page.getByRole("status").filter({ hasText: "Draft saved." })).toBeVisible();
  expect(saveWrites).toHaveLength(1);
  await page.unroute("**/api/v1/staff/restaurants/drafts/save");

  // Reload confirms saved draft persists and remains hidden from customer discovery + direct links.
  await page.reload();
  await expect(page.getByLabel("English name")).toHaveValue("Fig Oven");
  await expect(page.getByLabel("Arabic name")).toHaveValue("فرن التين");
  await expect(page.getByLabel("Contact email")).toHaveValue("fig-oven@example.test");
  await expect(page.getByLabel("Contact phone")).toHaveValue("+970599444555");

  await assertPrivateFromCustomers(page, slug);
  const guest = await browser.newPage();
  try {
    await guest.goto(`/en/restaurants/${slug}`);
    await expect(
      guest.getByRole("alert").filter({ hasText: "This restaurant is unavailable." }),
    ).toBeVisible();
  } finally {
    await guest.close();
  }

  // Uncertain save (network failure) does not auto-retry, preserves entries, and offers recheck.
  saveWrites.length = 0;
  await page.route("**/api/v1/staff/restaurants/drafts/save", route => route.abort("failed"));
  await page.getByLabel("English description").fill("Updated wood-fired flatbreads");
  await button(page, "Save draft").click();
  await expect(page.getByRole("alert").filter({ hasText: "Save outcome is uncertain" })).toBeVisible();
  await expect(page.getByLabel("English description")).toHaveValue("Updated wood-fired flatbreads");
  expect(saveWrites).toHaveLength(1);
  await button(page, "Check latest saved version").click();
  await expect(page.getByRole("status").filter({ hasText: "Latest revision loaded" })).toBeVisible();
  await page.unroute("**/api/v1/staff/restaurants/drafts/save");

  // Stale revision (409) shows conflict banner without clearing edits; reload updates revision and allows retry.
  await page.route("**/api/v1/staff/restaurants/drafts/save", route =>
    route.fulfill({
      status: 409,
      contentType: "application/json",
      body: JSON.stringify({
        error: "stale_revision",
        message: "Review the latest changes before retrying.",
      }),
    }),
  );
  await button(page, "Save draft").click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Review the latest changes before retrying." }),
  ).toBeVisible();
  await expect(page.getByLabel("English description")).toHaveValue("Updated wood-fired flatbreads");
  await page.unroute("**/api/v1/staff/restaurants/drafts/save");
  await button(page, "Reload latest draft").click();
  await expect(page.getByRole("status").filter({ hasText: "Latest revision loaded" })).toBeVisible();
  await button(page, "Save draft").click();
  await expect(page.getByRole("status").filter({ hasText: "Draft saved." })).toBeVisible();

  // Regression: 401 preserves sanitized returnTo (drops sensitive token).
  await page.route(`**/api/v1/staff/restaurants/${restaurantId}`, route =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: "unauthorized" }),
    }),
  );
  await page.goto(
    `/admin/restaurants/drafts?restaurant_id=${restaurantId}&state=draft&token=secret-drop`,
  );
  await expect(page).toHaveURL(/\/sign-in\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(
    `/admin/restaurants/drafts?restaurant_id=${restaurantId}&state=draft`,
  );
  await page.unroute(`**/api/v1/staff/restaurants/${restaurantId}`);

  // Responsive EN light checks across phone / tablet / desktop (zero horizontal page overflow, touch target >= 44px).
  await page.goto(`/admin/restaurants/drafts?restaurant_id=${restaurantId}`);
  await expect(page.getByLabel("English name")).toBeVisible();
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const metrics = await page.evaluate(() => {
      const shell = document.querySelector("[data-theme]");
      const root = document.documentElement;
      const saveButton = Array.from(document.querySelectorAll("button")).find(btn =>
        btn.textContent?.includes("Save draft"),
      );
      return {
        dir: shell?.getAttribute("dir"),
        theme: shell?.getAttribute("data-theme"),
        overflow: root.scrollWidth - window.innerWidth,
        saveHeight: saveButton ? saveButton.getBoundingClientRect().height : 0,
      };
    });
    expect(metrics.dir).toBe("ltr");
    expect(metrics.theme).toBe("light");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(metrics.saveHeight).toBeGreaterThanOrEqual(44);
  }
});

test("Arabic dark draft editor renders RTL with zero horizontal overflow across viewports", async ({
  page,
}) => {
  await triggerFixture(page, "seed-onboarding-queue");
  await signInAndVerifyMfa(page, "drafts-ar@example.test", "/admin/restaurants/drafts", "ar");
  await expect(page.getByRole("heading", { name: "مطعم خاص جديد" })).toBeVisible();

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
        bg: shell ? getComputedStyle(shell).backgroundColor : "",
        overflow: root.scrollWidth - window.innerWidth,
      };
    });
    expect(metrics.lang).toBe("ar");
    expect(metrics.dir).toBe("rtl");
    expect(metrics.theme).toBe("dark");
    expect(metrics.bg).toBe("rgb(21, 24, 30)");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
  }
});

test("locked submitted draft is read-only and restricted support reviewer is denied", async ({
  page,
  browser,
}) => {
  await triggerFixture(page, "seed-onboarding-queue");
  await signInAndVerifyMfa(page, "drafts-locked@example.test", "/admin/restaurants?state=submitted", "en");
  await page.getByRole("link", { name: "Queue Submitted 00" }).click();
  await expect(page).toHaveURL(/\/admin\/restaurants\/[0-9a-f-]+/);
  const submittedId = new URL(page.url()).pathname.split("/").at(-1)!;
  await page.goto(`/admin/restaurants/drafts?restaurant_id=${submittedId}`);
  await expect(page.getByText("Submitted drafts are locked pending review")).toBeVisible();
  await expect(page.getByLabel("English name")).toHaveAttribute("readonly", "");
  await expect(button(page, "Save draft")).toHaveCount(0);

  const supportPage = await browser.newPage();
  try {
    await signInAndVerifyMfa(
      supportPage,
      "drafts-support@example.test",
      "/admin/restaurants/drafts",
      "en",
    );
    await expect(
      supportPage.getByRole("heading", { name: "Operations permission required" }),
    ).toBeVisible();
    expect((await supportPage.request.get("/api/v1/staff/restaurants/drafts")).status()).toBe(405);
  } finally {
    await supportPage.close();
  }
});
