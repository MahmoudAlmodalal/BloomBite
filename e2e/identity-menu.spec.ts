import { expect, test, type Page } from "@playwright/test";
import { button, signIn } from "./identity-helpers";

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
    await page.getByText("Chicken Ramen", { exact: true }).click();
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
    const dish = guest.locator(`[data-dish-id="${original.id}"]`);
    await expect(dish).toContainText("49.00 ILS");
    await expect(dish).not.toContainText("New Chicken Ramen");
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
  } finally {
    await guest.close();
  }
});
