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

test("an owner can save overnight service and a date closure", async ({ page }) => {
  await signIn(page, "menu-owner@example.test");
  await button(page, "Restaurant · Samboro Ramen").click();
  await page.getByText("Opening hours", { exact: true }).click({ timeout: 10000 });
  const timezone = page.getByLabel("Time zone", { exact: true });
  await timezone.fill("Asia/Tokyo");
  await page.getByLabel("Monday service").selectOption("custom");
  await page.getByLabel("Monday opens").fill("18:00");
  await page.getByLabel("Monday closes").fill("02:00");
  await button(page, "Add exception").click();
  await page.getByLabel("Exception date").fill("2027-01-01");
  await button(page, "Save hours").click();
  await expect(page.getByText("Hours saved.")).toBeVisible();
  await page.reload();
  await page.getByText("Opening hours", { exact: true }).click();
  await expect(timezone).toHaveValue("Asia/Tokyo");
  await expect(page.getByLabel("Monday closes")).toHaveValue("02:00");
  await expect(page.getByLabel("Exception date")).toHaveValue("2027-01-01");
  await expect(page.getByLabel("Exception service")).toHaveValue("closed");
});
