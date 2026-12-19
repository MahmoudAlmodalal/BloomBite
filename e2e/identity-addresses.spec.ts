import { expect, test, type Page } from "@playwright/test";
import { button, signIn } from "./identity-helpers";

async function save(page: Page, name: string, address: string) {
  await button(page, "Add address").click();
  await page.getByLabel("Street address").fill(address);
  await page.getByLabel("Entrance directions").fill("Blue door");
  await page.getByLabel("Latitude").fill("31.5");
  await page.getByLabel("Longitude").fill("35.2");
  await button(page, "Review destination").click();
  await button(page, "Confirm destination").click();
  await page.getByLabel("Address name").fill(name);
  await button(page, "Save address").click();
  await expect(page.getByRole("article", { name })).toContainText(address);
}

test("a customer can save, select, update and remove confirmed addresses", async ({ page, browser }) => {
  await signIn(page, process.env.BB02_EMAIL!);
  await page.getByRole("link", { name: "Delivery address" }).click();
  await save(page, "Home", "12 Market Road");
  await page.reload();
  const home = page.getByRole("article", { name: "Home" });
  await expect(home).toContainText("Blue door");
  await expect(home).toContainText("Default");
  await expect(home).toContainText("Selected");
  const other = await browser.newPage();
  try {
    await signIn(other, process.env.BB02_EMAIL2!);
    await other.getByRole("link", { name: "Delivery address" }).click();
    await expect(other.getByText("No saved addresses yet.")).toBeVisible();
    await expect(other.locator("main")).not.toContainText("12 Market Road");
    await expect(other.locator("main")).not.toContainText("Blue door");
  } finally {
    await other.close();
  }
  await save(page, "Work", "1 Palm Lane");
  const work = page.getByRole("article", { name: "Work" });
  await work.getByRole("button", { name: "Use address" }).click();
  await expect(work).toContainText("Selected");
  await expect(home).toContainText("Default");
  await work.getByRole("button", { name: "Make default" }).click();
  await expect(work).toContainText("Default");
  await expect(home).not.toContainText("Default");
  await page.reload();
  await expect(work).toContainText("Selected");
  await work.getByRole("button", { name: "Edit" }).click();
  await expect(page.getByLabel("Street address")).toHaveValue("1 Palm Lane");
  await page.getByLabel("Entrance directions").fill("Upper gate");
  await page.getByLabel("Latitude").fill("31.6");
  await expect(button(page, "Save address")).toHaveCount(0);
  await button(page, "Review destination").click();
  await button(page, "Confirm destination").click();
  await button(page, "Save address").click();
  await expect(work).toContainText("Upper gate");
  await work.getByRole("button", { name: "Remove" }).click();
  await button(page, "Confirm removal").click();
  await expect(home).toContainText("Selected");
  await expect(home).toContainText("Default");
  await expect(work).toHaveCount(0);
  await home.getByRole("button", { name: "Remove" }).click();
  await button(page, "Confirm removal").click();
  await expect(page.getByText("No saved addresses yet.")).toBeVisible();
});
