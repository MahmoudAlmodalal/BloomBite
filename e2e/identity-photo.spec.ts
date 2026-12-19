import { expect, test } from "@playwright/test";
import { button, signIn } from "./identity-helpers";
import { verifyFlutter } from "./menu-flutter";

test("a private dish photo is visible to guests only after publication", async ({ page, browser }) => {
  await signIn(page, "menu-manager@example.test");
  await button(page, "Restaurant · Samboro Ramen").click();
  await button(page, "Edit menu").click();
  await page.getByRole("button", { name: /^Chicken Gyoza/ }).click();
  const picker = page.getByLabel("Dish photo", { exact: true });
  await picker.setInputFiles("public/bloombite/home/category-chicken.png", { timeout: 5000 });
  const preview = page.getByRole("img", { name: "Draft photo" });
  await expect.poll(() => preview.evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
  const guest = await browser.newPage();
  try {
    await guest.goto("/en/restaurants/samboro-ramen");
    const item = guest.locator("[data-dish-id]").filter({ hasText: "Chicken Gyoza" });
    await expect(item.locator("[data-placeholder]")).toBeVisible();
    await button(page, "Publish menu").click();
    await expect(page.getByText("Menu published.")).toBeVisible();
    await guest.reload();
    await expect.poll(() => item.locator("img").evaluate((node: HTMLImageElement) => node.naturalWidth)).toBeGreaterThan(0);
    verifyFlutter("photo");
  } finally {
    await guest.close();
  }
});
