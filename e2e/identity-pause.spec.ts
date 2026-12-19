import { expect, test } from "@playwright/test";
import { button, signIn } from "./identity-helpers";

test("an owner can pause ordering and resume after reopening", async ({ page }) => {
  await signIn(page, "menu-owner@example.test");
  await button(page, "Restaurant · Samboro Ramen").click();
  await button(page, "Pause ordering").click({ timeout: 15000 });
  await expect(page.getByText("Ordering paused.", { exact: true })).toBeVisible();
  await page.reload();
  await button(page, "Resume ordering").click();
  await expect(button(page, "Pause ordering")).toBeVisible();
});
