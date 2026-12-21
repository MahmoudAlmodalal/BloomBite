import { expect, test, type Page } from "@playwright/test";
import { authenticator, button, delivered } from "./identity-helpers";

const PASSWORD = process.env.BB02_PASSWORD!;
const REVIEWER_EMAIL = "owners-reviewer@example.test";
const DENIED_EMAIL = "owners-denied@example.test";
const INVITEE_EMAIL = "new-owner-132@example.test";
const OWNERS_API = "/api/v1/staff/restaurants/owners";

async function apiPost(page: Page, path: string, data: object) {
  const { csrfToken } = await (await page.request.get("/api/v1/auth/csrf")).json();
  return page.request.post(`/api/v1/${path}`, {
    data,
    headers: { "X-CSRFToken": csrfToken },
  });
}

async function signInAndVerifyMfa(page: Page, email: string, returnTo: string) {
  await page.goto(`/en/sign-in?returnTo=${encodeURIComponent(returnTo)}`);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await button(page, "Sign in").click();
  await expect(page).toHaveURL(returnTo);
  await button(page, "Set up authenticator").click();
  const key = (await page.locator("code").innerText()).trim();
  await page.getByLabel("Authenticator code").fill(authenticator(key));
  await button(page, "Verify and enter").click();
}

test("permitted reviewer invites, accepts, blocks duplicate, confirms removal, revokes access, and verifies bounded requests", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);

  const overviewReads: string[] = [];
  const detailReads: string[] = [];
  const ownerWrites: string[] = [];
  page.on("request", req => {
    const url = req.url();
    if (req.method() === "GET" && url.endsWith("/api/v1/staff/overview")) {
      overviewReads.push(url);
    }
    if (req.method() === "GET" && /\/api\/v1\/staff\/restaurants\/[0-9a-f-]+(?:\?|$)/.test(url)) {
      detailReads.push(url);
    }
    if (req.method() === "POST" && url.endsWith(OWNERS_API)) {
      ownerWrites.push(url);
    }
  });

  await signInAndVerifyMfa(page, REVIEWER_EMAIL, "/admin/restaurants?state=draft&page_size=50");
  await expect(page.getByRole("heading", { name: "Restaurant onboarding queue" })).toBeVisible();
  const firstRestaurantLink = page.getByRole("link", { name: "Other", exact: true });
  await expect(firstRestaurantLink).toBeVisible();
  await firstRestaurantLink.click();
  await expect(page).toHaveURL(/\/admin\/restaurants\/[0-9a-f-]+/);
  const detailUrl = new URL(page.url());
  const restaurantId = detailUrl.pathname.split("/").at(-1)!;

  await expect(page.getByRole("heading", { name: "Active owners" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Invite owner" })).toBeVisible();
  // Bounded single fetch on initial view (OwnerActions does not refetch on mount).
  expect(overviewReads).toHaveLength(1);
  expect(detailReads).toHaveLength(1);

  const emailInput = page.getByLabel("Owner email");
  await emailInput.focus();
  await expect(emailInput).toBeFocused();

  // Invalid email shows inline error without clearing input.
  await emailInput.fill("not-an-email");
  await button(page, "Invite owner").click();
  await expect(emailInput).toHaveAttribute("aria-invalid", "true");
  await expect(emailInput).toHaveValue("not-an-email");

  // Uncertain write (502) does not auto-retry and prompts recheck.
  await page.route(`**${OWNERS_API}`, route =>
    route.fulfill({
      status: 502,
      contentType: "application/json",
      body: JSON.stringify({ error: "bad_gateway" }),
    }),
  );
  const writesBeforeUncertain = ownerWrites.length;
  await emailInput.fill(INVITEE_EMAIL);
  await button(page, "Invite owner").click();
  await expect(page.getByRole("alert").filter({ hasText: "Invitation outcome is uncertain" })).toBeVisible();
  await expect(emailInput).toHaveValue(INVITEE_EMAIL);
  expect(ownerWrites).toHaveLength(writesBeforeUncertain + 1);
  await page.unroute(`**${OWNERS_API}`);
  await button(page, "Check latest owners").click();

  // Valid invite sends one POST even on rapid double-click.
  const writesBeforeInvite = ownerWrites.length;
  await emailInput.fill(INVITEE_EMAIL);
  await button(page, "Invite owner").dblclick();
  await expect(page.getByRole("status").filter({ hasText: "Invitation sent." })).toBeVisible();
  await expect(emailInput).toHaveValue("");
  expect(ownerWrites).toHaveLength(writesBeforeInvite + 1);

  // Accept invitation through existing auth/invite/register flow and verify workspace access.
  const message = await delivered(page, INVITEE_EMAIL);
  const token = message.trim().split(/\r?\n/).at(-1)!;
  const ownerContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  try {
    const reg = await apiPost(ownerPage, "auth/invite/register", {
      email: INVITEE_EMAIL,
      password: PASSWORD,
      token,
    });
    expect(reg.status()).toBe(200);
    const login = await apiPost(ownerPage, "auth/login", {
      email: INVITEE_EMAIL,
      password: PASSWORD,
    });
    expect(login.status()).toBe(200);
    const loginData = await login.json();
    const restaurantGrant = loginData.grants.find(
      (g: { role: string; restaurant_id: string | null }) =>
        g.role === "restaurant" && g.restaurant_id === restaurantId,
    );
    expect(restaurantGrant).toBeTruthy();
    expect(restaurantGrant.member_role).toBe("owner");
    const select = await apiPost(ownerPage, "workspace/select", { grant_id: restaurantGrant.id });
    expect(select.status()).toBe(200);
    const workspaceBefore = await ownerPage.request.get(`/api/v1/workspace?grant_id=${restaurantGrant.id}`);
    expect(workspaceBefore.status()).toBe(200);
    expect((await workspaceBefore.json()).member_role).toBe("owner");

    // Reload operator detail page and confirm new owner persists.
    await page.reload();
    await expect(page.getByText(INVITEE_EMAIL, { exact: true })).toBeVisible();

    // Duplicate invite fails with 409 conflict banner and preserves email.
    await emailInput.fill(INVITEE_EMAIL);
    await button(page, "Invite owner").click();
    await expect(page.getByRole("alert").filter({ hasText: "Already an owner" })).toBeVisible();
    await expect(emailInput).toHaveValue(INVITEE_EMAIL);
    await button(page, "Reload owners").click();

    // Keyboard focus: open destructive confirm dialog, Escape closes and restores focus.
    const ownerRow = page.locator("li").filter({ hasText: INVITEE_EMAIL });
    const removeTrigger = ownerRow.getByRole("button", { name: "Remove owner", exact: true });
    await removeTrigger.click();
    const dialog = page.getByRole("alertdialog", { name: "Remove owner?" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(removeTrigger).toBeFocused();

    // Stale revision conflict shows ConflictBanner with reload action.
    await page.route(`**${OWNERS_API}`, route =>
      route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({
          error: "stale_revision",
          message: "Review the latest changes before retrying.",
        }),
      }),
    );
    await removeTrigger.click();
    await dialog.getByRole("button", { name: "Remove owner", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "Owners list changed" })).toBeVisible();
    await page.unroute(`**${OWNERS_API}`);
    await button(page, "Reload owners").click();

    // Confirm real removal, reload detail, and verify direct workspace request is revoked (401).
    await removeTrigger.click();
    await dialog.getByRole("button", { name: "Remove owner", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "Owner access revoked." })).toBeVisible();
    await expect(page.getByText(INVITEE_EMAIL, { exact: true })).toHaveCount(0);
    await page.reload();
    await expect(button(page, "Invite owner")).toBeVisible();
    await expect(page.getByText(INVITEE_EMAIL, { exact: true })).toHaveCount(0);
    expect((await ownerPage.request.get(`/api/v1/workspace?grant_id=${restaurantGrant.id}`)).status()).toBe(401);
  } finally {
    await ownerContext.close();
  }

  // Responsive EN light checks across phone / tablet / desktop (zero overflow, touch >= 44px).
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const metrics = await page.evaluate(() => {
      const shell = document.querySelector("[data-theme]");
      const inviteButton = Array.from(document.querySelectorAll("button")).find(btn =>
        btn.textContent?.includes("Invite owner"),
      );
      return {
        dir: shell?.getAttribute("dir"),
        theme: shell?.getAttribute("data-theme"),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        inviteHeight: inviteButton ? inviteButton.getBoundingClientRect().height : 0,
      };
    });
    expect(metrics.dir).toBe("ltr");
    expect(metrics.theme).toBe("light");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    expect(metrics.inviteHeight).toBeGreaterThanOrEqual(44);
  }

  // Restricted support-only reviewer is denied in UI and on direct API requests.
  const deniedContext = await browser.newContext();
  const deniedPage = await deniedContext.newPage();
  try {
    await signInAndVerifyMfa(deniedPage, DENIED_EMAIL, `/admin/restaurants/${restaurantId}`);
    await expect(
      deniedPage.getByRole("heading", { name: "Operations permission required" }),
    ).toBeVisible();
    const deniedSession = await (await deniedPage.request.get("/api/v1/auth/session")).json();
    expect(
      (
        await apiPost(deniedPage, "staff/restaurants/owners", {
          grant_id: deniedSession.grant_id,
          restaurant_id: restaurantId,
          action: "invite_owner",
          email: "blocked@example.test",
        })
      ).status(),
    ).toBe(403);
    expect((await deniedPage.request.get(OWNERS_API)).status()).toBe(405);
  } finally {
    await deniedContext.close();
  }
});

test("Arabic dark owner controls render RTL with zero horizontal overflow across viewports", async ({
  page,
}) => {
  await signInAndVerifyMfa(page, "owners-second@example.test", "/admin/restaurants");
  const firstHref = await page.locator("table tbody a").first().getAttribute("href");
  expect(firstHref).toBeTruthy();

  await page.route("**/api/v1/auth/session", async route => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({
      response,
      json: { ...body, language: "ar", theme: "dark" },
    });
  });

  await page.goto(firstHref!);
  await expect(page.getByRole("heading", { name: "دعوة مالك" })).toBeVisible();
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1440, height: 900 },
  ]) {
    await page.setViewportSize(viewport);
    const metrics = await page.evaluate(() => {
      const shell = document.querySelector("[data-theme]");
      return {
        lang: shell?.getAttribute("lang"),
        dir: shell?.getAttribute("dir"),
        theme: shell?.getAttribute("data-theme"),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    expect(metrics.lang).toBe("ar");
    expect(metrics.dir).toBe("rtl");
    expect(metrics.theme).toBe("dark");
    expect(metrics.overflow).toBeLessThanOrEqual(1);
  }
});
