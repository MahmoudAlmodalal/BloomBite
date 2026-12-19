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

test("different restaurant shows replacement warning dialog, cancel preserves original, confirm replaces", async ({ page, catalog }) => {
  const samboro = menu();
  const [ramen] = samboro.sections[0].items;
  const ramenPath = `/restaurants/${samboro.id}/products/${ramen.id}`;
  const cafeId = "22222222-3333-4444-8555-666666666666";
  const soupId = "77777777-8888-4999-8aaa-bbbbbbbbbbbb";
  const soup = {
    id: soupId,
    name: { ar: "شوربة عدس", en: "Lentil Soup" },
    description: { ar: "عدس طازج", en: "Fresh lentils" },
    price: { amount: "51.25", currency: "ILS" },
    image_url: null as string | null,
  };
  const cafe = {
    id: cafeId,
    slug: "quote-cafe",
    name: { ar: "مقهى كوت", en: "Quote Cafe" },
    description: { ar: "مقهى", en: "Cafe" },
    cover_url: null as string | null,
    sections: [{
      id: "cccccccc-dddd-4eee-8fff-000000000001",
      name: { ar: "الشوربة", en: "Soups" },
      items: [soup],
    }],
  };
  const soupPath = `/restaurants/${cafeId}/products/${soupId}`;

  catalog.reply("/restaurants/samboro", samboro);
  catalog.reply(ramenPath, {
    ...ramen, restaurant_id: samboro.id, revision: "1", groups: [],
    availability: { open: true, paused: false, in_stock: true },
  });
  catalog.reply(ramenPath + "/calculate", { amount: "49.00", currency: "ILS" });

  catalog.reply("/restaurants/quote-cafe", cafe);
  catalog.reply(soupPath, {
    ...soup, restaurant_id: cafeId, revision: "1", groups: [],
    availability: { open: true, paused: false, in_stock: true },
  });
  catalog.reply(soupPath + "/calculate", { amount: "51.25", currency: "ILS" });

  await page.goto("/en/restaurants/samboro?dish=" + ramen.id);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page).toHaveURL("/en/cart");
  await expect(page.getByRole("article")).toContainText("1 × Chicken Ramen");

  await page.goto("/en/restaurants/quote-cafe?dish=" + soupId);
  await page.getByRole("button", { name: "Add to cart" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Replace your cart?");

  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await page.goto("/en/cart");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("1 × Chicken Ramen");
  await expect(page.getByRole("article")).toContainText("49.00 ILS");

  await page.goto("/en/restaurants/quote-cafe?dish=" + soupId);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Replace cart" }).click();
  await expect(page).toHaveURL("/en/cart");
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("1 × Lentil Soup");
  await expect(page.getByRole("article")).toContainText("51.25 ILS");
});

test("guest cart adjusts line quantities and removes down to empty state", async ({ page, catalog }) => {
  const restaurant = menu();
  const [dish] = restaurant.sections[0].items;
  const path = `/restaurants/${restaurant.id}/products/${dish.id}`;
  catalog.reply("/restaurants/samboro", restaurant);
  catalog.reply(path, {
    ...dish, restaurant_id: restaurant.id, revision: "1", groups: [],
    availability: { open: true, paused: false, in_stock: true },
  });
  catalog.reply(path + "/calculate", { amount: "49.00", currency: "ILS" });

  await page.goto("/en/restaurants/samboro?dish=" + dish.id);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page).toHaveURL("/en/cart");
  await expect(page.getByRole("article")).toContainText("1 × Chicken Ramen");
  await expect(page.getByRole("button", { name: "Decrease quantity" })).toBeDisabled();

  catalog.reply(path + "/calculate", { amount: "98.00", currency: "ILS" });
  await page.getByRole("button", { name: "Increase quantity" }).click();
  await expect(page.getByRole("article")).toContainText("2 × Chicken Ramen");
  await expect(page.getByRole("article")).toContainText("98.00 ILS");

  catalog.reply(path + "/calculate", { amount: "49.00", currency: "ILS" });
  await page.getByRole("button", { name: "Decrease quantity" }).click();
  await expect(page.getByRole("article")).toContainText("1 × Chicken Ramen");
  await expect(page.getByRole("article")).toContainText("49.00 ILS");
  await expect(page.getByRole("button", { name: "Decrease quantity" })).toBeDisabled();

  await page.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("Your cart is empty")).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Browse restaurants" })).toBeVisible();
  await expect(page.getByRole("link", { name: /checkout/i })).toHaveCount(0);
});
