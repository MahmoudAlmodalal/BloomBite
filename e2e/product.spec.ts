import { expect, menu, test } from "./catalog";

function product() {
  const restaurant = menu();
  const [first] = restaurant.sections[0].items;
  const dish = {
    ...first,
    id: "ad7effec-d253-455b-acc5-a6f4841ddff3",
    name: { ar: "حساء الفطر", en: "Mushroom soup" },
    price: { amount: "51.25", currency: "ILS" },
  };
  restaurant.sections[0].items.push(dish);
  return {
    restaurant,
    path: `/restaurants/${restaurant.id}/products/${dish.id}`,
    details: {
      ...dish, restaurant_id: restaurant.id, revision: "2", groups: [],
      availability: { open: true, paused: false, in_stock: true },
    },
  };
}

test("a second dish opens in either language and sold out dishes remain readable", async ({ page, catalog }) => {
  const { restaurant, path, details } = product();
  catalog.reply("/restaurants/samboro", restaurant);
  details.availability.in_stock = false;
  catalog.reply(path, details);
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/en/dark/restaurants/samboro");
  await page.getByRole("link", { name: "Mushroom soup" }).click();
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("Mushroom soup");
  await expect(page.getByText("Sold out")).toBeVisible();
  await page.getByRole("button", { name: "Increase quantity" }).click();
  await expect(page.getByRole("status", { name: "Total" })).toHaveText("102.50 ILS");
  await page.getByRole("link", { name: "العربية" }).click();
  await expect(title).toHaveText("حساء الفطر");
  await expect(page.getByText("نفد المخزون")).toBeVisible();
  await page.getByRole("button", { name: "زيادة الكمية" }).click();
  await expect(page.getByRole("status", { name: "المجموع" })).toHaveText("102.50 ILS");
  await page.getByRole("button", { name: "تقليل الكمية" }).click();
  await expect(page.getByRole("status", { name: "المجموع" })).toHaveText("51.25 ILS");
  await expect(page.getByRole("button", { name: "أضف إلى السلة" })).toBeDisabled();
  restaurant.sections[0].items.pop();
  await page.reload();
  await expect(page.getByText("هذا الطبق غير متاح.")).toBeVisible();
  await page.getByRole("link", { name: "العودة إلى القائمة" }).click();
  await expect(page.getByRole("link", { name: "حساء الفطر" })).toHaveCount(0);
});
