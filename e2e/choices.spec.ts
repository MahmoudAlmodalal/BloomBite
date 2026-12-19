import { expect, menu, test } from "./catalog";

test("required choices, optional extras and quantity give exact totals within the limits", async ({ page, catalog }) => {
  const restaurant = menu();
  const [dish] = restaurant.sections[0].items;
  const groups = [
    {
      id: "13852670-b512-4954-a33e-901d628fdc71",
      name: { en: "Size", ar: "الحجم" },
      min: 1, max: 1,
      choices: [
        { id: "74d8c420-ea7c-46ac-8927-d360343fa2e8", name: { en: "Regular", ar: "عادي" }, delta: "0.00", available: true },
        { id: "aac3c0d4-5a41-4a36-851b-78cff131ca8c", name: { en: "Large", ar: "كبير" }, delta: "5.00", available: true },
      ],
    },
    {
      id: "36d0adbb-d975-47e4-afa9-a329d178c59f",
      name: { en: "Extras", ar: "الإضافات" },
      min: 0, max: 1,
      choices: [
        { id: "b57b383f-68ab-4a89-87f2-0507ad10160c", name: { en: "Egg", ar: "بيض" }, delta: "2.25", available: true },
        { id: "a2779508-6329-4388-8740-c8438708a36b", name: { en: "Corn", ar: "ذرة" }, delta: "0.75", available: true },
        { id: "3692d250-72d0-488b-9325-919a366be39f", name: { en: "Onion", ar: "بصل" }, delta: "1.00", available: false },
      ],
    },
  ];
  catalog.reply("/restaurants/samboro", restaurant);
  catalog.reply(`/restaurants/${restaurant.id}/products/${dish.id}`, {
    ...dish, restaurant_id: restaurant.id, revision: "7", groups,
    availability: { open: true, paused: false, in_stock: true },
  });
  await page.goto("/en/restaurants/samboro");
  await page.getByRole("link", { name: "Chicken Ramen" }).click();
  const total = page.getByRole("status", { name: "Total" });
  const egg = page.getByRole("checkbox", { name: /Egg/ });
  const corn = page.getByRole("checkbox", { name: /Corn/ });
  await expect(page.getByText("Choose 1 more")).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Onion/ })).toBeDisabled();
  await page.getByRole("radio", { name: /Large/ }).check();
  await expect(page.getByText("Choose 1 more")).toHaveCount(0);
  await expect(total).toHaveText("54.00 ILS");
  await page.getByRole("radio", { name: /Regular/ }).check();
  await expect(total).toHaveText("49.00 ILS");
  await egg.check();
  await expect(total).toHaveText("51.25 ILS");
  await expect(corn).toBeDisabled();
  await expect(page.getByText("Selection limit reached")).toBeVisible();
  await page.getByRole("button", { name: "Increase quantity" }).click();
  await expect(total).toHaveText("102.50 ILS");
  await egg.uncheck();
  await expect(total).toHaveText("98.00 ILS");
  await expect(corn).toBeEnabled();
  await expect(page.getByRole("button", { name: "Add to cart" })).toBeDisabled();
});
