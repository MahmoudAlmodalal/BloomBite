import { expect, test, type Page } from "@playwright/test";
import { button, delivered, signIn } from "./identity-helpers";

const slug = "samboro-ramen";
const PASSWORD = process.env.BB02_PASSWORD!;

async function apiPost(page: Page, path: string, data: Record<string, unknown>, userId: number) {
  const csrf = (await (await page.request.get("/api/v1/auth/csrf")).json()) as { csrfToken: string };
  return page.request.post(`/api/v1/${path}`, {
    headers: { "X-CSRFToken": csrf.csrfToken, "X-Identity-ID": String(userId) },
    data,
  });
}

async function openWorkspaceMenu(page: Page, email: string, grantLabel: string) {
  await signIn(page, email);
  await button(page, grantLabel).click();
  await page.getByRole("link", { name: /Workspace overview|مساحة العمل/ }).click();
  await expect(page).toHaveURL(/\/workspace$/);
  await page.locator('a[href="/workspace/menu"]').click();
  await expect(page).toHaveURL(/\/workspace\/menu$/);
}

test("owner edits price, adds option, pauses and resumes via /workspace/menu verified in customer menu and checkout", async ({
  page,
  browser,
}) => {
  const guestCtx = await browser.newContext();
  const guest = await guestCtx.newPage();
  let changed = false;
  let paused = false;

  try {
    await openWorkspaceMenu(page, "menu-owner@example.test", "Restaurant · Samboro Ramen");

    // Preserve owner/team navigation link back to Account with safe returnTo.
    const accountLink = page.locator('a[href*="account"][href*="returnTo=%2Fworkspace%2Fmenu"]').first();
    await expect(accountLink).toBeVisible();
    await expect(page.getByRole("link", { name: /Workspace overview|نظرة عامة على مساحة العمل/ }).first()).toBeVisible();

    // Edit price and add optional extra on Crispy Chicken Wings, save draft (still private), then publish.
    await button(page, "Edit menu").click();
    await page.getByRole("button", { name: /^Crispy Chicken Wings/ }).click();
    const priceInput = page.getByLabel("Base price");
    const originalPrice = await priceInput.inputValue();
    await priceInput.fill("49.00");
    await button(page, "Add choice group").click();
    await page.getByLabel("Group name in English").fill("Extras");
    await page.getByLabel("Group name in Arabic").fill("إضافات");
    await page.getByLabel("Choice name in English").fill("Sauce");
    await page.getByLabel("Choice name in Arabic").fill("صلصة");
    await page.getByLabel("Price adjustment").fill("2.25");
    await button(page, "Save menu draft").click();
    await expect(page.getByText("Menu draft saved.")).toBeVisible();
    await button(page, "Publish menu").click();
    await expect(page.getByText("Menu published.")).toBeVisible();
    changed = true;

    // Customer sees published price + option after reload and can calculate total.
    await guest.goto(`/en/restaurants/${slug}`);
    await guest.getByRole("link", { name: "Crispy Chicken Wings" }).click();
    await expect(guest.getByText("+2.25 ILS", { exact: true })).toBeVisible();
    await guest.getByRole("checkbox", { name: /Sauce/ }).check();
    await expect(guest.getByRole("status", { name: "Total" })).toHaveText("51.25 ILS");

    // Add to cart as signed-in customer and verify checkout reflects updated item before pause.
    await signIn(guest, "cart@example.test");
    await guest.goto(`/en/restaurants/${slug}`);
    await guest.getByRole("link", { name: "Crispy Chicken Wings" }).click();
    await guest.getByRole("checkbox", { name: /Sauce/ }).check();
    await expect(button(guest, "Add to cart")).toBeEnabled();
    const savedCart = guest.waitForResponse(res => res.url().endsWith("/api/v1/account/cart") && res.request().method() === "POST" && res.ok());
    await button(guest, "Add to cart").click();
    await savedCart;
    await guest.goto("/en/cart");
    await expect(guest.getByText("Crispy Chicken Wings")).toBeVisible();
    await expect(guest.locator("bdi").filter({ hasText: /51\.25/ })).toBeVisible();

    // Pause ordering from /workspace/menu and verify after reload on both workspace and customer menu/cart.
    await button(page, "Pause ordering").click();
    paused = true;
    await expect(page.getByText("Ordering paused.", { exact: true })).toBeVisible();
    await page.reload();
    await expect(page.getByText("Ordering paused.", { exact: true })).toBeVisible();
    await guest.goto(`/en/restaurants/${slug}`);
    const pauseNotice = guest.getByRole("main").getByText("Ordering paused", { exact: true });
    await expect(pauseNotice).toBeVisible();
    await guest.goto("/en/cart");
    await guest.reload();
    await guest.getByRole("link", { name: "Edit choices" }).click();
    await expect(guest.getByText("Ordering paused").first()).toBeVisible();

    // Resume ordering and verify after reload.
    await button(page, "Resume ordering").click();
    paused = false;
    await expect(button(page, "Pause ordering")).toBeVisible();
    await guest.goto(`/en/restaurants/${slug}`);
    await guest.reload();
    await expect(guest.getByRole("link", { name: "Crispy Chicken Wings" })).toBeVisible();
    await expect(pauseNotice).toHaveCount(0);

    // Restore original menu state cleanly.
    await button(page, "Edit menu").click();
    await page.getByRole("button", { name: /^Crispy Chicken Wings/ }).click();
    const removeButtons = page.getByRole("button", { name: "Remove group" });
    while ((await removeButtons.count()) > 0) {
      await removeButtons.first().click();
    }
    await page.getByLabel("Base price").fill(originalPrice);
    await button(page, "Save menu draft").click();
    await expect(page.getByText("Menu draft saved.")).toBeVisible();
    await button(page, "Publish menu").click();
    await expect(page.getByText("Menu published.")).toBeVisible();
    changed = false;
  } finally {
    if (paused) {
      const resume = button(page, "Resume ordering");
      if (await resume.isVisible().catch(() => false)) await resume.click();
    }
    if (changed) {
      const edit = button(page, "Edit menu");
      if (await edit.isVisible().catch(() => false)) await edit.click();
      const wings = page.getByRole("button", { name: /^Crispy Chicken Wings/ });
      if (await wings.isVisible().catch(() => false)) await wings.click();
      const removeButtons = page.getByRole("button", { name: "Remove group" });
      while ((await removeButtons.count()) > 0) {
        await removeButtons.first().click();
      }
      if (await button(page, "Save menu draft").isEnabled().catch(() => false)) {
        await button(page, "Save menu draft").click();
        await expect(page.getByText("Menu draft saved.")).toBeVisible();
        await button(page, "Publish menu").click();
        await expect(page.getByText("Menu published.")).toBeVisible();
      }
    }
    await guestCtx.close();
  }
});

test("kitchen sees stock only, manager omits owner controls, and stock updates reflect after reload", async ({
  page,
  browser,
}) => {
  const requests: string[] = [];
  page.on("request", req => {
    if (page.url().includes("/workspace/menu") && req.url().includes("/api/v1/workspace/")) requests.push(req.url());
  });

  await openWorkspaceMenu(page, "menu-kitchen@example.test", "Restaurant · Samboro Ramen");
  await expect(page.getByRole("heading", { name: "Kitchen stock" })).toBeVisible();
  await expect(button(page, "Edit menu")).toHaveCount(0);
  await expect(page.getByText("Opening hours", { exact: true })).toHaveCount(0);
  await expect(button(page, "Pause ordering")).toHaveCount(0);
  expect(requests.filter(url => /\/workspace\/(menu|hours|pause)(\?|$)/.test(url))).toHaveLength(0);
  expect(requests.filter(url => /\/workspace\/stock(\?|$)/.test(url))).toHaveLength(1);

  const row = page.getByRole("listitem").filter({ hasText: "Spicy Miso Ramen" });
  await row.getByRole("button", { name: "Mark sold out" }).click();
  await expect(row.getByText("Sold out", { exact: true })).toBeVisible();

  const guestCtx = await browser.newContext();
  const guest = await guestCtx.newPage();
  try {
    await guest.goto(`/en/restaurants/${slug}`);
    await guest.reload();
    await expect(guest.getByRole("article").filter({ hasText: "Spicy Miso Ramen" })).toContainText("Sold out");
    await guest.getByRole("link", { name: "Spicy Miso Ramen" }).click();
    await expect(button(guest, "Add to cart")).toBeDisabled();
  } finally {
    await guestCtx.close();
    await page.reload();
    const restoredRow = page.getByRole("listitem").filter({ hasText: "Spicy Miso Ramen" });
    if (await restoredRow.getByRole("button", { name: "Restore stock" }).isVisible().catch(() => false)) {
      await restoredRow.getByRole("button", { name: "Restore stock" }).click();
      await expect(restoredRow.getByText("In stock", { exact: true })).toBeVisible();
    }
  }

  // Manager sees menu + stock, never owner-only hours or pause.
  const managerCtx = await browser.newContext();
  const manager = await managerCtx.newPage();
  const managerRequests: string[] = [];
  manager.on("request", req => {
    if (req.url().includes("/api/v1/workspace/")) managerRequests.push(req.url());
  });
  try {
    await openWorkspaceMenu(manager, "menu-manager@example.test", "Restaurant · Samboro Ramen");
    await expect(button(manager, "Edit menu")).toBeVisible();
    await expect(manager.getByRole("heading", { name: "Kitchen stock" })).toBeVisible();
    await expect(manager.getByText("Opening hours", { exact: true })).toHaveCount(0);
    await expect(button(manager, "Pause ordering")).toHaveCount(0);
    expect(managerRequests.filter(url => /\/workspace\/(hours|pause)(\?|$)/.test(url))).toHaveLength(0);
  } finally {
    await managerCtx.close();
  }
});

test("driver is denied access to /workspace/menu with zero menu or operations fetches", async ({ page }) => {
  const deniedRequests: string[] = [];
  page.on("request", req => {
    if (/\/api\/v1\/workspace\/(menu|stock|hours|pause)/.test(req.url())) {
      deniedRequests.push(req.url());
    }
  });
  await signIn(page, "cafe-rider@example.test");
  await page.goto("/workspace/menu");
  await page.getByRole("button", { name: /سائق.*فتح|Driver.*Open/ }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("403");
  await expect(button(page, "Edit menu")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Kitchen stock" })).toHaveCount(0);
  expect(deniedRequests).toHaveLength(0);
});

test("switching restaurants mid-edit clears unsaved draft and losing grant before save redirects without replay", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const email = `menu-switch-${Date.now()}@example.test`;
  const ownerCtx1 = await browser.newContext();
  const owner1 = await ownerCtx1.newPage();
  let token1 = "";
  try {
    await signIn(owner1, "other-owner@example.test");
    await button(owner1, "Restaurant · Other").click();
    await owner1.getByLabel("Team email").fill(email);
    await owner1.getByLabel("Team role").selectOption("manager");
    await button(owner1, "Send invitation").click();
    await expect(owner1.getByText("Invitation sent.")).toBeVisible();
    token1 = (await delivered(owner1, email)).trim().split("\n").at(-1)!;
  } finally {
    await ownerCtx1.close();
  }

  const userCtx = await browser.newContext();
  const page = await userCtx.newPage();
  try {
    await page.goto("/en/invite");
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByLabel("Password").fill(PASSWORD);
    await page.getByLabel("Invitation code").fill(token1);
    await button(page, "Join with invitation").click();
    await expect(page.getByText("You can now sign in.")).toBeVisible();

    const ownerCtx2 = await browser.newContext();
    const owner2 = await ownerCtx2.newPage();
    let token2 = "";
    try {
      await signIn(owner2, "menu-owner@example.test");
      await button(owner2, "Restaurant · Samboro Ramen").click();
      await owner2.getByLabel("Team email").fill(email);
      await owner2.getByLabel("Team role").selectOption("kitchen");
      await button(owner2, "Send invitation").click();
      await expect(owner2.getByText("Invitation sent.")).toBeVisible();
      token2 = (await delivered(owner2, email)).trim().split("\n").at(-1)!;
    } finally {
      await ownerCtx2.close();
    }

    await signIn(page, email);
    const initial = (await (await page.request.get("/api/v1/auth/session")).json()) as { id: number };
    expect((await apiPost(page, "auth/invite/accept", { token: token2 }, initial.id)).status()).toBe(200);
    await page.route("**/api/v1/auth/session", async route => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), language: "en" } });
    });

    await page.goto("/workspace/menu");
    await page.getByRole("button", { name: /Restaurant · (Other|آخر) · Manager/ }).click();
    await expect(button(page, "Edit menu")).toBeVisible();
    await button(page, "Edit menu").click();
    await button(page, "Add section").click();
    await page.getByLabel("Section name in English").last().fill("Unsaved Other Section");
    await expect(page.getByText("Unsaved changes")).toBeVisible();

    // Switch mid-edit to Samboro Ramen (kitchen): draft disappears immediately and menu editor is hidden.
    await page.getByLabel("Active workspace").selectOption({ index: 1 });
    await button(page, "Switch workspace").click();
    await expect(page.getByText("Unsaved Other Section")).toHaveCount(0);
    await expect(button(page, "Edit menu")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Kitchen stock" })).toBeVisible();

    // Switch back to Other, start an edit, remove the grant as owner, then attempt save -> redirects without replay.
    await page.getByLabel("Active workspace").selectOption({ index: 0 });
    await button(page, "Switch workspace").click();
    await button(page, "Edit menu").click();
    await button(page, "Add section").click();
    await page.getByLabel("Section name in English").last().fill("Revoked Edit");

    let saveAttempts = 0;
    page.on("request", req => {
      if (req.method() === "POST" && req.url().endsWith("/api/v1/workspace/menu")) saveAttempts += 1;
    });

    const revokerCtx = await browser.newContext();
    const revoker = await revokerCtx.newPage();
    try {
      await signIn(revoker, "other-owner@example.test");
      await button(revoker, "Restaurant · Other").click();
      revoker.once("dialog", dialog => dialog.accept());
      const memberRow = revoker.getByRole("listitem").filter({ hasText: email });
      await memberRow.getByRole("button", { name: "Remove" }).click();
      await expect(revoker.getByText("Team member removed.")).toBeVisible();
    } finally {
      await revokerCtx.close();
    }

    await button(page, "Save menu draft").click();
    await expect(page).toHaveURL(/\/sign-in/);
    expect(saveAttempts).toBe(1);
  } finally {
    await userCtx.close();
  }
});

test("AR/EN themes, phone/tablet/desktop viewports have zero overflow and keyboard focus works", async ({ page }) => {
  await openWorkspaceMenu(page, "menu-owner@example.test", "Restaurant · Samboro Ramen");
  const session = (await (await page.request.get("/api/v1/auth/session")).json()) as {
    id: number;
    language: "ar" | "en";
    theme: "light" | "dark";
    grant_id: number;
    grants: Array<{ id: number; role: string }>;
  };
  const customerGrant = session.grants.find(g => g.role === "customer");
  expect(customerGrant).toBeTruthy();

  async function setPreferences(language: "ar" | "en", theme: "light" | "dark") {
    expect((await apiPost(page, "workspace/select", { grant_id: customerGrant!.id }, session.id)).status()).toBe(200);
    expect((await apiPost(page, "account/profile", { language, theme }, session.id)).status()).toBe(200);
    expect((await apiPost(page, "workspace/select", { grant_id: session.grant_id }, session.id)).status()).toBe(200);
  }

  try {
    for (const language of ["en", "ar"] as const) {
      for (const theme of ["light", "dark"] as const) {
        await setPreferences(language, theme);
        await page.reload();
        await expect(page.getByRole("heading", {
          name: language === "en" ? "Menu and service operations" : "إدارة القائمة والتشغيل",
        })).toBeVisible();
        for (const width of [390, 768, 1440]) {
          await page.setViewportSize({ width, height: 900 });
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
          expect(overflow, `${language}/${theme}/${width}`).toBe(false);
        }
        const skip = page.locator('a[href="#bb-dashboard-main"]');
        await skip.focus();
        await expect(skip).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(skip).not.toBeFocused();
        await expect(page.locator(":focus")).toBeVisible();
      }
    }
  } finally {
    await setPreferences(session.language, session.theme);
  }
});
