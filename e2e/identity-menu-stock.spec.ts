import { expect, test } from "@playwright/test";
import { button, signIn } from "./identity-helpers";

test("publishing updates kitchen stock in place and keeps unsaved opening hours", async ({ page }) => {
  await signIn(page, "menu-owner@example.test");
  await button(page, "Restaurant · Samboro Ramen").click();
  const stock = page.locator("fieldset").filter({ has: page.getByRole("heading", { name: "Kitchen stock" }) });
  const original = "Crispy Chicken Wings";
  const renamed = "Sesame Chicken Wings";
  await expect(stock.getByText(original, { exact: true })).toBeVisible();
  await page.getByText("Opening hours", { exact: true }).click();
  await page.getByLabel("Monday service").selectOption("custom");
  const opens = page.getByLabel("Monday opens");
  await opens.fill("11:15");
  await button(page, "Edit menu").click();
  await page.getByRole("button", { name: /^Crispy Chicken Wings/ }).click();

  async function saveName(name: string) {
    await page.getByLabel("Dish name in English").fill(name);
    await button(page, "Save menu draft").click();
    await expect(page.getByText("Menu draft saved.")).toBeVisible();
  }

  async function publish() {
    await button(page, "Publish menu").click();
    await expect(page.getByText("Menu published.")).toBeVisible();
  }

  try {
    await saveName(renamed);
    await expect(stock.getByText(original, { exact: true })).toBeVisible();
    await publish();
    await expect(stock.getByText(renamed, { exact: true })).toBeVisible();
    await expect(stock.getByText(original, { exact: true })).toHaveCount(0);
    await expect(opens).toBeVisible();
    await expect(opens).toHaveValue("11:15");
  } finally {
    await saveName(original);
    await publish();
  }
  await expect(stock.getByText(original, { exact: true })).toBeVisible();
});
