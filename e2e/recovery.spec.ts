import { test, expect, menu, variants } from "./catalog";

function secondMenu() {
  const data = menu();
  data.id = "dab1b332-5dfa-4c95-9459-959de9be3a55";
  data.slug = "olive";
  data.name = { en: "Olive Kitchen", ar: "مطبخ الزيتون" };
  data.sections = [];
  return data;
}

function list(...menus: ReturnType<typeof menu>[]) {
  return { items: menus.map(({ id, slug, name, description, cover_url }) =>
    ({ id, slug, name, description, cover_url })) };
}

for (const { root, lang } of variants) {
  test(`retry list and current restaurant without changing variant: ${root || "/"}`, async ({ page, catalog }) => {
    const data = menu();
    const path = `/restaurants/${data.slug}`;
    const retry = page.getByRole("button", { name: lang === "ar" ? "إعادة المحاولة" : "Retry" });
    catalog.reply("/restaurants", { items: null });
    await page.goto(root || "/");
    await expect(retry).toBeVisible();
    catalog.reply("/restaurants", list(data));
    await retry.click();
    const link = page.locator(`a[href="${root}${path}"]`);
    await expect(link).toContainText(data.name[lang]);
    catalog.reply(path, "<html>Not Found</html>", 404);
    await link.click();
    await expect(retry).toBeVisible();
    catalog.reply(path, data);
    await retry.click();
    await expect(page).toHaveURL(root + path);
    await expect(page.getByRole("heading", { level: 1, name: data.name[lang] })).toBeVisible();
    expect(catalog.calls(path)).toBeGreaterThanOrEqual(2);
  });

  test(`hidden and invalid links return to localized list: ${root || "/"}`, async ({ page, catalog }) => {
    const data = menu();
    catalog.reply("/restaurants", list(data));
    for (const [status, code, slug] of [
      [404, "restaurant_not_found", "olive"],
      [400, "invalid_slug", "invalid_slug"],
    ] as const) {
      const path = `/restaurants/${slug}`;
      catalog.reply(path, { error: { code, request_id: "a46f9a2a-2668-49a9-b529-9959a4911bab" } }, status);
      await page.goto(root + path);
      await expect(page.getByText(lang === "en" ? "This restaurant is unavailable." : "هذا المطعم غير متاح.")).toBeVisible();
      await page.getByRole("link", { name: lang === "en" ? "Back to restaurants" : "العودة إلى المطاعم" }).click();
      await expect(page).toHaveURL(root || "/");
      await expect(page.locator(`a[href="${root}/restaurants/${data.slug}"]`)).toContainText(data.name[lang]);
      await expect(page.locator(`a[href="${root}/restaurants/olive"]`)).toHaveCount(0);
    }
  });
}

test("a timeout and a service outage both allow another read", async ({ page, catalog }) => {
  const path = "/restaurants/samboro";
  const retry = page.getByRole("button", { name: "Retry" });
  catalog.reply(path, new Promise(() => {}));
  await page.goto("/en" + path, { waitUntil: "commit" });
  await expect(page.getByText("Loading menu…")).toBeVisible();
  await expect(retry).toBeVisible({ timeout: 10_000 });
  catalog.reply(path, { error: { code: "catalog_unavailable", request_id: menu().id } }, 503);
  await retry.click();
  await expect.poll(() => catalog.calls(path)).toBeGreaterThanOrEqual(2);
  await expect(retry).toBeEnabled();
  catalog.reply(path, menu());
  await retry.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Samboro Ramen");
});

for (const status of [200, 503]) {
  test(`late ${status} cannot replace the menu opened after Back`, async ({ page, catalog }) => {
    const first = menu();
    const second = secondMenu();
    const firstPath = `/restaurants/${first.slug}`;
    const secondPath = `/restaurants/${second.slug}`;
    let release!: () => void;
    const pending = new Promise<void>(resolve => { release = resolve; });
    catalog.reply(firstPath, pending.then(() => first), status);
    catalog.reply(secondPath, second);
    catalog.reply("/restaurants", list(first, second));
    await page.goto("/en");
    const settled = new Promise<void>(resolve => {
      const onComplete = (request: { url(): string }) => {
        if (new URL(request.url()).pathname === "/en" + firstPath) resolve();
      };
      page.on("requestfinished", onComplete);
      page.on("requestfailed", onComplete);
    });
    await page.locator(`a[href="/en${firstPath}"]`).click();
    await expect(page.getByText("Loading menu…")).toBeVisible();
    await expect(page).toHaveURL("/en" + firstPath);
    await expect.poll(() => catalog.calls(firstPath)).toBeGreaterThan(0);
    await page.goBack();
    await page.locator(`a[href="/en${secondPath}"]`).click();
    const current = page.getByRole("heading", { level: 1 });
    await expect(current).toHaveText(second.name.en);
    release();
    await settled;
    await expect(page).toHaveURL("/en" + secondPath);
    await expect(current).toHaveText(second.name.en);
    await page.goBack();
    await expect(page).toHaveURL("/en");
    await expect(page.locator(`a[href="/en${secondPath}"]`)).toBeVisible();
  });
}

test("a published restaurant and dish edits appear on refresh", async ({ page, catalog }) => {
  const first = menu();
  const second = secondMenu();
  catalog.reply("/restaurants", list(first));
  catalog.reply("/restaurants/olive", second);
  catalog.reply("/restaurants/samboro", first);
  await page.goto("/en");
  const cards = page.locator("[data-restaurant-id]");
  await expect(cards).toHaveCount(1);
  catalog.reply("/restaurants", list(second, first));
  await page.reload();
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toHaveAttribute("data-restaurant-id", second.id);
  await cards.first().locator('a[href="/en/restaurants/olive"]').click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(second.name.en);
  await page.goto("/en/restaurants/samboro");
  const dish = first.sections[0].items[0];
  const item = page.getByRole("article").and(page.locator(`[data-dish-id="${dish.id}"]`));
  await expect(item).toContainText("49.00 ILS");
  dish.price.amount = "51.25";
  dish.name.ar = "رامن الدجاج الجديد";
  await page.reload();
  await expect(item).toContainText("51.25 ILS");
  await expect(item).toContainText("Chicken Ramen");
  await page.goto("/restaurants/samboro");
  await expect(item).toContainText("51.25 ILS");
  await expect(item).toContainText(dish.name.ar);
  first.sections[0].items = [];
  await page.reload();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(first.name.ar);
  await expect(item).toHaveCount(0);
});

test("live dishes do not change the preview cart", { tag: "@qa" }, async ({ page, catalog }) => {
  const data = menu();
  const [dish] = data.sections[0].items;
  catalog.reply("/restaurants/samboro", data);
  catalog.reply(`/restaurants/${data.id}/products/${dish.id}`, {
    ...dish, restaurant_id: data.id, revision: "1", groups: [],
    availability: { open: true, paused: false, in_stock: true },
  });
  await page.goto("/en/product");
  await page.getByRole("button", { name: /Add to cart/ }).click();
  await expect(page).toHaveURL("/en/cart?demo=1");
  const pizzas = page.getByRole("article").filter({ hasText: "Margherita Pizza" }).locator("output");
  await expect(pizzas).toHaveText("2");
  await page.goto("/en/restaurants/samboro");
  await page.getByRole("heading", { name: "Chicken Ramen" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chicken Ramen");
  await expect(page.getByRole("main")).not.toContainText(/Margherita|delivery|reviews|promotion/i);
  await expect(page.getByRole("button", { name: "Add to cart" })).toBeEnabled();
  await page.getByRole("button", { name: "Increase quantity" }).click();
  await expect(page.getByRole("main")).toContainText("98.00 ILS");
  await page.goto("/en/cart?demo=1");
  await expect(pizzas).toHaveText("2");
});
