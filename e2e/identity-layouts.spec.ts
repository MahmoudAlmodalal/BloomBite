import { expect, test } from "@playwright/test";
import { button, signIn } from "./identity-helpers";

test("workspace history keeps restaurant tools off customer pages and preserves the customer cart", async ({ page }) => {
  await signIn(page, "menu-manager@example.test");
  await button(page, "Customer").click();
  const favorites = page.getByRole("link", { name: "Favorites", exact: true });
  await expect(favorites).toHaveAttribute("href", "/en/account/favorites");

  await page.goto("/en/restaurants/samboro-ramen");
  await page.getByRole("link", { name: "Chicken Ramen" }).click();
  await button(page, "Add to cart").click();
  await expect(page).toHaveURL("/en/cart");
  const line = page.getByRole("article").filter({ hasText: "Chicken Ramen" });
  await expect(line).toContainText("1 × Chicken Ramen");

  await page.goto("/en/account");
  await button(page, "Restaurant · Samboro Ramen").click();
  const editMenu = button(page, "Edit menu");
  await expect(editMenu).toBeVisible();
  await page.reload();
  await expect(editMenu).toBeVisible();
  await expect(favorites).toHaveCount(0);

  await page.goto("/en/restaurants/samboro-ramen");
  await expect(page.getByRole("link", { name: "Chicken Ramen" })).toBeVisible();
  await expect(editMenu).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL("/en/account");
  await expect(editMenu).toBeVisible();
  await button(page, "Customer").click();
  await expect(favorites).toBeVisible();
  await expect(editMenu).toHaveCount(0);

  await page.goto("/en/cart");
  await page.reload();
  await expect(line).toContainText("1 × Chicken Ramen");
  await expect(page.getByRole("link", { name: "Proceed to checkout" })).toHaveAttribute("href", "/en/checkout");
});
