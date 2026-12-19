import { expect, test } from "@playwright/test";
import { button, signIn } from "./identity-helpers";

test("a kitchen worker can mark a dish sold out and restore it", async ({ page }) => {
  await signIn(page, "menu-kitchen@example.test");
  await button(page, "Restaurant · Samboro Ramen").click();
  const row = page.getByRole("listitem").filter({ hasText: "Spicy Miso Ramen" });
  await row.getByRole("button", { name: "Mark sold out" }).click({ timeout: 10000 });
  await expect(row.getByText("Sold out", { exact: true })).toBeVisible();
  await page.reload();
  await row.getByRole("button", { name: "Restore stock" }).click();
  await expect(row.getByText("In stock", { exact: true })).toBeVisible();
});
