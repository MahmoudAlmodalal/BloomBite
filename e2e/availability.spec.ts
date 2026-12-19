import { expect, menu, test } from "./catalog";

test("fresh menu reads keep dishes visible and distinguish stock, hours and a pause", async ({ page, catalog }) => {
  const restaurant = menu();
  const [dish] = restaurant.sections[0].items;
  const states = { open: false, paused: true, sold_out: [dish.id] };
  catalog.reply("/restaurants/samboro", restaurant);
  catalog.reply(`/restaurants/${restaurant.id}/availability`, states);
  catalog.reply(`/restaurants/${restaurant.id}/products/${dish.id}`, {
    ...dish, restaurant_id: restaurant.id, revision: "3", groups: [],
    availability: { open: false, paused: true, in_stock: false },
  });
  await page.goto("/en/restaurants/samboro");
  const paused = page.getByText("Ordering paused");
  const closed = page.getByText("Restaurant closed");
  const sold = page.getByText("Sold out");
  await expect(page.getByRole("article")).toContainText("Sold out");
  await expect(paused).toBeVisible();
  await expect(closed).toBeVisible();
  await page.getByRole("link", { name: "Chicken Ramen" }).click();
  await expect(page.getByRole("button", { name: "Add to cart" })).toBeDisabled();
  await expect(paused).toBeVisible();
  await expect(closed).toBeVisible();
  await expect(sold).toBeVisible();
  states.paused = false;
  await page.getByRole("link", { name: "Back to menu" }).click();
  await expect(page.getByRole("article")).toContainText("Sold out");
  await expect(paused).not.toBeVisible();
  await expect(closed).toBeVisible();
  states.sold_out = [];
  await page.reload();
  await expect(closed).toBeVisible();
  await expect(sold).not.toBeVisible();
  states.open = true;
  await page.reload();
  await expect(page.getByRole("article")).toContainText("Chicken Ramen");
  await expect(closed).not.toBeVisible();
});
