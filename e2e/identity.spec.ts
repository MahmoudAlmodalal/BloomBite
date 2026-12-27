import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, email: string, password: string) {
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("guest can return to checkout, sign out and switch customers safely", { tag: "@qa" }, async ({ page }) => {
  const { BB02_EMAIL, BB02_EMAIL2, BB02_PASSWORD } = process.env;
  test.skip(!BB02_EMAIL, "Needs the isolated Django setup in playwright.identity.config.ts");
  await page.goto("/en/cart?demo=1");
  await page.getByRole("button", { name: /Increase quantity/ }).first().click();
  const summary = page.getByRole("region", { name: "Order summary" });
  const amounts = await summary.locator("bdi").allTextContents();
  expect(amounts.length).toBeGreaterThan(0);
  await page.goto("/en/checkout?demo=1");
  await expect(page).toHaveURL(/\/en\/sign-in\?returnTo=/);
  await signIn(page, BB02_EMAIL!, BB02_PASSWORD!);
  await expect(page).toHaveURL(/\/en\/checkout\?demo=1$/);
  await expect(summary.locator("bdi")).toHaveText(amounts);
  await page.goto("/en/account");
  await expect(page.getByText(BB02_EMAIL!, { exact: true })).toBeVisible();
  const sharedTab = await page.context().newPage();
  await sharedTab.goto("/en/account");
  await expect(sharedTab.getByText(BB02_EMAIL!, { exact: true })).toBeVisible();
  const cart = await page.context().newPage();
  await cart.goto("/en/cart?demo=1");
  await cart.getByRole("button", { name: /Increase quantity/ }).first().click();
  await expect(cart.getByRole("button", { name: /Decrease quantity/ })).toBeVisible();
  const confirmation = await page.context().newPage();
  await confirmation.goto("/en/checkout?demo=1");
  await confirmation.getByRole("button", { name: "Finish demo checkout" }).click();
  await expect(confirmation.getByText("Demo summary")).toBeVisible();
  await page.bringToFront();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(sharedTab).toHaveURL(/\/sign-in/);
  await expect(sharedTab.getByText(BB02_EMAIL!)).toHaveCount(0);
  await expect(confirmation.getByText("Demo checkout preview")).toBeVisible();
  await expect(confirmation.getByText("Demo summary")).toHaveCount(0);
  await expect(cart.getByRole("button", { name: /Decrease quantity/ })).toHaveCount(0);
  await expect(cart.getByRole("button", { name: /Remove .* from cart/ })).toHaveCount(2);
  await cart.close();
  await confirmation.close();
  await sharedTab.close();
  await page.goBack();
  await expect(page).toHaveURL(/\/sign-in/);
  await page.reload();
  await expect(page.getByText(BB02_EMAIL!)).toHaveCount(0);
  await page.goto("/en/sign-in?returnTo=https://example.com");
  await signIn(page, BB02_EMAIL2!, BB02_PASSWORD!);
  await expect(page).toHaveURL(/\/en\/account$/);
  await expect(page.getByText(BB02_EMAIL2!, { exact: true })).toBeVisible();
  await expect(page.getByText(BB02_EMAIL!, { exact: true })).toHaveCount(0);
});

test("profile, language, appearance, recovery from a failed save and closure across sessions", async ({ page, browser, baseURL }) => {
  const email = "closure@example.test";
  const password = process.env.BB02_PASSWORD!;
  await page.goto("/en/sign-in");
  await signIn(page, email, password);
  const name = page.getByLabel("Name", { exact: true });
  await name.fill("Test Customer");
  await page.getByLabel("Phone", { exact: true }).fill("+97055555555");
  const photo = page.getByLabel("Photo", { exact: true });
  await photo.setInputFiles({ name: "bad.png", mimeType: "image/png", buffer: Buffer.from("invalid") });
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("JPEG");
  const image = await page.getByRole("heading", { name: "Account", exact: true }).screenshot();
  await photo.setInputFiles({ name: "profile.png", mimeType: "image/png", buffer: image });
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByRole("status")).toContainText("Profile saved");
  await page.reload();
  await expect(name).toHaveValue("Test Customer");
  await expect(page.getByLabel("Phone", { exact: true })).toHaveValue("+97055555555");
  await expect(page.getByRole("img", { name: "Profile photo" })).toBeVisible();
  const { id } = await (await page.request.get("/api/v1/auth/session")).json();
  for (const status of [401, 403]) {
    await page.route("**/api/v1/account/photo", route => {
      expect(route.request().headers()["x-identity-id"]).toBe(String(id));
      return route.fulfill({ status, json: { error: "forbidden" } });
    });
    await page.reload();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByText(email, { exact: true })).toHaveCount(0);
    await page.unroute("**/api/v1/account/photo");
    await page.goto("/en/account");
    await expect(page.getByRole("img", { name: "Profile photo" })).toBeVisible();
  }

  for (const [language, theme] of [["en", "dark"], ["ar", "dark"], ["ar", "light"], ["en", "light"]]) {
    await page.getByText(/^(Language and theme|اللغة والمظهر)$/).click();
    await page.locator('select[name="language"]').selectOption(language);
    await page.locator('select[name="theme"]').selectOption(theme);
    const save = page.getByRole("button", { name: /Save preferences|حفظ التفضيلات/ });
    if (language === "en" && theme === "dark") {
      await page.route("**/api/v1/account/profile", route => route.fulfill({ status: 503, json: { error: "unavailable" } }), { times: 1 });
      await save.click();
      await expect(page.getByRole("main").getByRole("alert")).toContainText("not saved");
      await expect(page.getByRole("main")).toHaveAttribute("data-theme", "light");
    }
    await save.click();
    const main = page.getByRole("main");
    await expect(main).toHaveAttribute("dir", language === "en" ? "ltr" : "rtl");
    await expect(main).toHaveAttribute("data-theme", theme);
    await expect(page.getByText(email, { exact: true })).toBeVisible();
    if (language === "en" && theme === "dark") {
      await page.goto("/");
      await expect(page).toHaveURL(/\/en\/dark$/);
      await page.goto("/en/dark/account");
    }
  }

  const other = await browser.newPage({ baseURL });
  try {
    await other.goto("/en/sign-in");
    await signIn(other, email, password);
    await expect(other.getByLabel("Name", { exact: true })).toHaveValue("Test Customer");
    const close = page.getByRole("button", { name: "Request account closure" });
    await close.click();
    await expect(page.getByText(/outstanding orders/)).toBeVisible();
    await expect(page.getByLabel("Confirm password")).toHaveAccessibleDescription(/email stays reserved/);
    await page.getByRole("button", { name: "Cancel" }).click();
    await close.click();
    const confirm = page.getByLabel("Confirm password");
    await confirm.fill("wrong");
    await page.getByRole("button", { name: "Confirm closure" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("password");
    await confirm.fill(password);
    await page.getByRole("button", { name: "Confirm closure" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await expect(page.getByRole("status")).toContainText("Account closure confirmed");
    await other.reload();
    await expect(other).toHaveURL(/\/sign-in/);
    await expect(other.getByLabel("Name", { exact: true })).toHaveCount(0);
    await page.goto("/en/sign-in");
    await signIn(page, email, password);
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Check your email and password");
  } finally {
    await other.close();
  }
});

test("a pending email change leaves the original address active until verified", async ({ page }) => {
  const original = "email-change@example.test";
  const next = "updated@example.test";
  const password = process.env.BB02_PASSWORD!;
  await page.goto("/en/sign-in");
  await signIn(page, original, password);
  await page.getByText("Change email", { exact: true }).click();
  await page.getByLabel("New email").fill(next);
  await page.getByLabel("Current password").fill(password);
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByLabel("Email code")).toBeVisible();
  await expect(page.getByText(original, { exact: true })).toBeVisible();
  const message = await page.request.get("http://127.0.0.1:3211/mailbox", {
    params: { email: next },
    headers: { Authorization: "Bearer " + process.env.BB02_MAIL_KEY },
  });
  const code = (await message.text()).match(/\b\d{6}\b/)![0];
  await page.getByLabel("Email code").fill(code);
  await page.getByRole("button", { name: "Verify email" }).click();
  await expect(page.getByText(original, { exact: true })).toHaveCount(0);
  await expect(page.getByText(next, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/en/sign-in");
  await signIn(page, next, password);
  await expect(page.getByText(next, { exact: true })).toBeVisible();
});

for (const [scene, endpoint, resend] of [["otp", "verify", "resend"], ["new-password", "reset", "recover"]]) {
  test(scene + " explains expiry and throttling and keeps the challenge retryable", async ({ page }) => {
    await page.route("**/api/v1/auth/" + endpoint, route =>
      route.fulfill({ status: 400, json: { error: "expired" } }));
    await page.route("**/api/v1/auth/" + resend, route =>
      route.fulfill({ status: 429, json: { error: "throttled" } }), { times: 1 });
    await page.goto("/en/" + scene);
    await page.getByLabel("Email", { exact: true }).fill("retry-" + scene + "@example.test");
    await page.getByLabel(/password/i).fill(process.env.BB02_PASSWORD!);
    await page.getByLabel("Email code").fill("123456");
    await page.getByRole("button", { name: /Verify email|Set new password/ }).click();
    const alert = page.getByRole("main").getByRole("alert");
    await expect(alert).toContainText("expired");
    const retry = page.getByRole("button", { name: "Resend code" });
    await retry.click();
    await expect(alert).toContainText("Too many attempts");
    await retry.click();
    await expect(page.getByRole("status")).toContainText("If eligible");
  });
}
