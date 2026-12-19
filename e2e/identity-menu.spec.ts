import { expect, test, type Page } from "@playwright/test";
import { button, signIn } from "./identity-helpers";
import { verifyFlutter } from "./menu-flutter";

const restaurants = "http://127.0.0.1:3211/api/v1/restaurants/";
const slug = "samboro-ramen";

async function editMenu(page: Page, role: "manager" | "owner") {
  await signIn(page, `menu-${role}@example.test`);
  await button(page, "Restaurant · Samboro Ramen").click();
  await button(page, "Edit menu").click();
}

async function publicMenu(guest: Page) {
  const result = await guest.request.get(restaurants + slug);
  expect(result.status()).toBe(200);
  return result.json();
}

async function save(page: Page) {
  await button(page, "Save menu draft").click();
  await expect(page.getByText("Menu draft saved.")).toBeVisible();
}

async function publish(page: Page) {
  await button(page, "Publish menu").click();
  await expect(page.getByText("Menu published.")).toBeVisible();
}

test("manager privately previews both languages and publishes one exact price change", async ({ page, browser }) => {
  const guest = await browser.newPage();
  try {
    const before = await publicMenu(guest);
    const original = before.sections[0].items[0];
    expect(original.price.amount).toBe("49.00");
    await editMenu(page, "manager");
    await page.getByRole("button", { name: /^Chicken Ramen 49\.00 ILS/ }).click();
    await page.getByLabel("Dish name in English").fill("New Chicken Ramen");
    await page.getByLabel("Base price").fill("51.25");
    await expect(button(page, "Publish menu")).toBeDisabled();
    await save(page);
    const preview = page.getByRole("region", { name: "Menu preview" });
    await button(page, "Preview English").click();
    await expect(preview).toContainText("New Chicken Ramen");
    await expect(preview).toContainText("51.25 ILS");
    await button(page, "Preview Arabic").click();
    await expect(preview).toContainText("رامن الدجاج");
    await expect(preview).toContainText("51.25 ILS");
    expect(await publicMenu(guest)).toEqual(before);
    await guest.goto("/en/restaurants/" + slug);
    const dish = guest.getByRole("main").locator(`[data-dish-id="${original.id}"]`);
    await expect(dish).toContainText("49.00 ILS");
    await expect(dish).not.toContainText("New Chicken Ramen");
    if (process.env.BB_LIVE_FLUTTER === "1") {
      const second = await browser.newPage();
      await second.goto("/en/restaurants/olive-cafe");
      await expect(second.getByRole("heading", { name: "Mint Tea" })).toBeVisible();
      const tea = second.getByRole("article").filter({ hasText: "Mint Tea" });
      await expect(tea.getByText("2.50 ILS", { exact: true })).toBeVisible();
      await second.close();
    }
    verifyFlutter("before");
    await publish(page);
    const next = (await publicMenu(guest)).sections[0].items[0];
    expect(next).toEqual({
      ...original, name: { en: "New Chicken Ramen", ar: "رامن الدجاج" },
      price: { amount: "51.25", currency: "ILS" },
    });
    await guest.reload();
    await expect(dish).toContainText("New Chicken Ramen");
    await expect(dish).toContainText("51.25 ILS");
    await guest.goto("/restaurants/" + slug);
    await expect(dish).toContainText("رامن الدجاج");
    verifyFlutter("updated");
  } finally {
    await guest.close();
  }
});

test("owner arranges two new sections and dishes before publishing in both languages", async ({ page, browser }) => {
  const guest = await browser.newPage();
  try {
    await editMenu(page, "owner");
    const before = await publicMenu(guest);
    async function section(en: string, ar: string) {
      await button(page, "Add section").click();
      await page.getByLabel("Section name in English").last().fill(en);
      await page.getByLabel("Section name in Arabic").last().fill(ar);
    }
    async function dish(en: string, ar: string, amount: string) {
      await button(page, "Add dish").last().click();
      await page.getByLabel("Dish name in English").fill(en);
      await page.getByLabel("Dish name in Arabic").fill(ar);
      await page.getByLabel("Dish description in English").fill("House special");
      await page.getByLabel("Dish description in Arabic").fill("طبق خاص");
      await page.getByLabel("Base price").fill(amount);
    }
    await section("Desserts", "حلويات");
    await dish("Pudding", "مهلبية", "7.25");
    await section("Drinks", "مشروبات");
    await dish("Lemonade", "ليمون", "9.10");
    await dish("Mint tea", "شاي", "4.00");
    await button(page, "Move Mint tea up").click();
    await button(page, "Move Drinks up").click();
    await save(page);
    await page.reload();
    await button(page, "Edit menu").click();
    await button(page, "Preview English").click();
    const preview = page.getByRole("region", { name: "Menu preview" });
    await expect(preview).toHaveText(/Drinks.*Mint tea.*Lemonade.*Desserts.*Pudding/);
    await button(page, "Preview Arabic").click();
    await expect(preview).toHaveText(/مشروبات.*شاي.*ليمون.*حلويات.*مهلبية/);
    expect(await publicMenu(guest)).toEqual(before);
    await publish(page);
    const { sections } = await publicMenu(guest);
    expect(sections.slice(0, 2)).toEqual(before.sections);
    expect(sections[2].items[0]).toMatchObject({ name: { en: "Mint tea", ar: "شاي" }, price: { amount: "4.00", currency: "ILS" } });
    verifyFlutter("arranged");
    for (const [prefix, names] of [["/en", ["Mint tea", "Lemonade", "Pudding"]], ["", ["شاي", "ليمون", "مهلبية"]]] as const) {
      await guest.goto(prefix + "/restaurants/" + slug);
      const titles = guest.getByRole("article").getByRole("heading", { level: 3 });
      await expect(titles.last()).toHaveText(names[2]);
      expect((await titles.allTextContents()).slice(-3)).toEqual(names);
    }
  } finally {
    await guest.close();
  }
});

test("archived sections preserve hidden dishes and deny saved links", async ({ page, browser }) => {
  const guest = await browser.newPage();
  try {
    await editMenu(page, "manager");
    const before = await publicMenu(guest);
    const ramen = before.sections[0];
    const [chicken, spicy] = ramen.items;
    const product = (id: string) => guest.request.get(`${restaurants}${before.id}/products/${id}`);
    await button(page, "Hide Spicy Miso Ramen").click();
    await button(page, "Archive Ramen").click();
    await save(page);
    expect(await publicMenu(guest)).toEqual(before);
    await publish(page);
    expect((await publicMenu(guest)).sections).toEqual(before.sections.slice(1));
    expect((await product(chicken.id)).status()).toBe(404);
    verifyFlutter("archived");
    await guest.goto(`/en/restaurants/${slug}?dish=${chicken.id}`);
    await expect(guest.locator(`[data-dish-id="${chicken.id}"]`)).toHaveCount(0);
    await button(page, "Restore Ramen").click();
    await save(page);
    await publish(page);
    expect((await publicMenu(guest)).sections[0]).toEqual({ ...ramen, items: [chicken] });
    expect((await product(spicy.id)).status()).toBe(404);
    expect((await product(chicken.id)).status()).toBe(200);
    verifyFlutter("restored");
    await button(page, "Show Spicy Miso Ramen").click();
    await save(page);
    await publish(page);
    expect(await publicMenu(guest)).toEqual(before);
  } finally {
    await guest.close();
  }
});

test("manager publishes an extra and a guest sees its exact cost", async ({ page, browser }) => {
  const guest = await browser.newPage();
  try {
    await editMenu(page, "manager");
    const before = await publicMenu(guest);
    const wings = before.sections[1].items[1];
    const endpoint = `${restaurants}${before.id}/products/${wings.id}`;
    await page.getByRole("button", { name: /^Crispy Chicken Wings/ }).click();
    await page.getByLabel("Base price").fill("49.00");
    await button(page, "Add choice group").click();
    await page.getByLabel("Group name in English").fill("Extras");
    await page.getByLabel("Group name in Arabic").fill("إضافات");
    await page.getByLabel("Choice name in English").fill("Sauce");
    await page.getByLabel("Choice name in Arabic").fill("صلصة");
    await page.getByLabel("Price adjustment").fill("2.25");
    await save(page);
    expect((await (await guest.request.get(endpoint)).json()).groups).toEqual([]);
    await button(page, "Preview Arabic").click();
    const preview = page.getByRole("region", { name: "Menu preview" });
    await expect(preview).toContainText("صلصة");
    await publish(page);
    await guest.goto(`/en/restaurants/${slug}`);
    await guest.getByRole("link", { name: "Crispy Chicken Wings" }).click();
    await expect(guest.getByText("+2.25 ILS", { exact: true })).toBeVisible();
    const total = guest.getByRole("status", { name: "Total" });
    await expect(total).toHaveText("49.00 ILS");
    await guest.getByRole("checkbox", { name: /Sauce/ }).check();
    await expect(total).toHaveText("51.25 ILS");
    await button(guest, "Increase quantity").click();
    await expect(total).toHaveText("102.50 ILS");
    verifyFlutter("choices");
  } finally {
    await guest.close();
  }
});
