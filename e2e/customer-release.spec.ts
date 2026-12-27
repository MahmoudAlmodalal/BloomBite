import { expect, test, variants } from "./catalog";

test.describe("Customer release", { tag: "@release" }, () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/api/v1/auth/session", route => route.fulfill({ status: 401, json: { error: "unauthorized" } }));
    await page.route("**/api/v1/account/orders**", route => route.fulfill({ status: 401, json: { error: "unauthorized" } }));
  });

  for (const { root, lang } of variants) {
    test(`home, inbox and orders follow the active language and theme at ${root || "/"}`, async ({ page, catalog }) => {
      catalog.reply("/restaurants", { restaurants: [] });
      catalog.reply("/discovery/categories", { categories: [] });
      catalog.reply("/discovery/featured", { items: [] });
      await page.goto(`${root || "/"}?preview=1`);
      const en = lang === "en";
      const bell = page.getByRole("link", { name: en ? "Notifications" : "الإشعارات", exact: true });
      await expect(bell).toHaveAttribute("href", root + "/inbox");
      await expect(page.getByRole("navigation").getByRole("link", { name: en ? "Orders" : "الطلبات" })).toHaveAttribute("href", root + "/orders");
      await expect(page.getByRole("heading", { name: /Demo preview|معاينة تجريبية/ })).toHaveCount(0);
      await bell.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("heading", { name: en ? "Inbox" : "صندوق الوارد", exact: true })).toBeVisible();
      await page.goto(root + "/orders/258741/tracking?demo=1");
      await expect(page).toHaveURL(root + "/orders");
      await expect(page.getByRole("heading", { name: en ? "Sign in required" : "يلزم تسجيل الدخول" })).toBeVisible();
    });
  }

  test("preview parameters cannot populate a guest cart, create a receipt or bypass sign-in", async ({ page }) => {
    await page.goto("/en/cart?demo=1");
    await expect(page.getByRole("heading", { name: "Your cart is empty" })).toBeVisible();
    await page.goto("/en/checkout?demo=1");
    await expect(page).toHaveURL("/en/sign-in?returnTo=%2Fcheckout");
    await page.goto("/en/order-confirmed?demo=sample");
    await expect(page).toHaveURL("/en/orders");
    await expect(page.getByRole("heading", { name: "Sign in required" })).toBeVisible();
    await page.goto("/en/orders?demo=1");
    await expect(page.getByRole("heading", { name: "Sign in required" })).toBeVisible();
  });
});
