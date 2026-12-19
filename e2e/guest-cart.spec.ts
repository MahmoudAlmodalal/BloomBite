import { expect, menu, test } from "./catalog";

test("live carts start empty and offer a return to shopping", async ({ page }) => {
  await page.goto("/en/cart");
  await expect(page.getByText("Your cart is empty")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Browse restaurants" })).toHaveAttribute("href", "/en");
  await expect(page.getByRole("link", { name: /checkout/i })).toHaveCount(0);
});

test("adding variants revalidates combined quantities without losing the meal on failure", async ({ page, catalog }) => {
  const restaurant = menu();
  const [dish] = restaurant.sections[0].items;
  const path = `/restaurants/${restaurant.id}/products/${dish.id}`;
  const egg = { id: "b57b383f-68ab-4a89-87f2-0507ad10160c", name: { en: "Egg", ar: "بيض" }, delta: "2.25", available: true };
  const corn = { id: "a2779508-6329-4388-8740-c8438708a36b", name: { en: "Corn", ar: "ذرة" }, delta: "0.75", available: true };
  const extras = { id: "36d0adbb-d975-47e4-afa9-a329d178c59f", name: { en: "Extras", ar: "الإضافات" }, min: 0, max: 2, choices: [egg, corn] };
  catalog.reply("/restaurants/samboro", restaurant);
  catalog.reply(path, {
    ...dish, restaurant_id: restaurant.id, revision: "1", groups: [extras],
    availability: { open: true, paused: false, in_stock: true },
  });
  const url = "/en/restaurants/samboro?dish=" + dish.id;
  const add = page.getByRole("button", { name: "Add to cart" });
  await page.goto(url);
  await expect(add).toBeEnabled();
  for (const [index, amount] of ["52.00", "104.00", "49.00"].entries()) {
    if (index) await page.goto(url);
    for (const name of [["Egg", "Corn"], ["Corn", "Egg"], []][index]) {
      await page.getByRole("checkbox", { name: new RegExp(name) }).check();
    }
    if (index === 1) {
      catalog.reply(path + "/calculate", { error: "invalid_selection" }, 400);
      await add.click();
      await expect(page.locator("main").getByRole("alert")).toContainText("Try again");
    }
    catalog.reply(path + "/calculate", { amount, currency: "ILS" });
    await add.click();
    await expect(page).toHaveURL("/en/cart");
  }
  await page.reload();
  const lines = page.getByRole("article");
  await expect(lines).toHaveCount(2);
  await expect(lines.first()).toContainText("Egg");
  await expect(lines.first()).toContainText("Corn");
  await expect(lines.first()).toContainText("104.00 ILS");
  await expect(lines.last()).toContainText("49.00 ILS");
  await expect(page.getByText("153.00 ILS")).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign in to checkout" })).toHaveAttribute("href", "/en/sign-in?returnTo=%2Fcart");
  expect(catalog.calls(path + "/calculate")).toBe(4);
});
