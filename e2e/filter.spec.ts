import { test, expect, menu, variants } from "./catalog";

for (const { root, lang, dark } of variants) {
  const en = lang === "en";
  const variant = root || "ar light";

  test(`${variant} filters in server order and translates the same dishes`, async ({ page, catalog }) => {
    const data = menu();
    const path = `/restaurants/${data.slug}`;
    const [first] = data.sections;
    const [dish] = first.items;
    dish.price = { amount: "51.25", currency: "ILS" };
    dish.image_url = "https://images.example.org/broken.jpg";
    data.cover_url = null;
    const second = {
      ...first,
      id: "46eb9a06-c0aa-4991-9d0c-f88a5a4dbe9f",
      items: [{
        ...dish,
        id: "b5233981-e387-4f48-a056-9770682f82a3",
        description: { en: "Served chilled", ar: "يقدم باردًا" },
        image_url: null,
      }],
    };
    const empty = { id: "bd54d525-4854-457a-b7b7-ff82dd75da49", name: { en: "Sides", ar: "مقبلات" }, items: [] };
    data.sections.push(second, empty);
    catalog.reply(path, data);
    await page.route(dish.image_url, route => route.abort());
    await page.setViewportSize({ width: 320, height: 740 });
    await page.goto(`${root}${path}`);
    const main = page.getByRole("main");
    const dishes = main.getByRole("article");
    const section = (id: string) => main.locator(`[data-section-id="${id}"]`);
    await expect(main).toHaveAttribute("dir", en ? "ltr" : "rtl");
    await expect(main).toHaveAttribute("data-theme", dark ? "dark" : "light");
    const filters = main.getByRole("group", { name: en ? "Menu sections" : "أقسام القائمة" });
    await expect(filters.getByRole("button")).toHaveText([en ? "All" : "الكل", first.name[lang], second.name[lang], empty.name[lang]]);
    await expect(dishes).toHaveCount(2);
    await expect(dishes.first()).toHaveAttribute("data-dish-id", dish.id);
    await expect(dishes.first()).toContainText("51.25 ILS");
    await expect(main.locator("[data-placeholder]")).toHaveCount(3);
    await section(empty.id).click();
    await expect(dishes).toHaveCount(0);
    await expect(main.getByText(en ? "No dishes in this section" : "لا توجد أطباق في هذا القسم")).toBeVisible();
    await main.getByRole("button", { name: en ? "All" : "الكل", exact: true }).click();
    await expect(dishes).toHaveCount(2);
    await section(second.id).click();
    await expect(dishes).toHaveCount(1);
    await expect(dishes).toContainText(second.items[0].description[lang]);
    expect(catalog.calls(path)).toBe(1);
    await main.getByRole("link", { name: en ? "العربية" : "English" }).click();
    await expect(main).toHaveAttribute("dir", en ? "rtl" : "ltr");
    await expect(section(second.id)).toHaveAttribute("aria-pressed", "true");
    await expect(dishes).toHaveAttribute("data-dish-id", second.items[0].id);
    await expect(dishes).toContainText(second.items[0].description[en ? "ar" : "en"]);
    await expect(dishes).toContainText("51.25 ILS");
  });

  test(`${variant} distinguishes an empty list from an empty menu`, async ({ page, catalog }) => {
    catalog.reply("/restaurants", { items: [] });
    await page.goto(root || "/");
    await expect(page.getByRole("status").filter({ hasText: en ? "No restaurants available" : "لا توجد مطاعم متاحة" })).toBeVisible();
    const data = menu();
    catalog.reply(`/restaurants/${data.slug}`, { ...data, sections: [] });
    await page.goto(`${root}/restaurants/${data.slug}`);
    await expect(page.getByRole("status").filter({ hasText: en ? "No menu sections yet" : "لا توجد أقسام في القائمة بعد" })).toBeVisible();
  });
}
