import { expect, test, type Page } from "@playwright/test";
import { button } from "./identity-helpers";

async function openMenu(page: Page, latitude: string) {
  await page.goto("/en/account/addresses");
  await page.getByLabel("Street address").fill("19 Garden Row");
  await page.getByLabel("Entrance directions").fill("Private side door");
  await page.getByLabel("Latitude").fill(latitude);
  await page.getByLabel("Longitude").fill("34.50");
  await button(page, "Review destination").click();
  await button(page, "Confirm destination").click();
  await expect(page.getByText("Destination confirmed")).toBeVisible();
  await page.getByRole("link", { name: "Browse restaurants" }).click();
  await page.getByRole("link", { name: "Samboro Ramen" }).click();
  await expect(page.getByRole("heading", { name: "Samboro Ramen" })).toBeVisible();
  return page.getByRole("region", { name: "Delivery coverage" });
}

test("the menu shows live delivery terms at a zone boundary without disclosing the destination", async ({ page }) => {
  const panel = await openMenu(page, "31");
  await expect(panel).toContainText("Platform delivery");
  await expect(panel).toContainText("Delivery fee 8.50 ILS");
  await expect(panel).toContainText("Minimum order 35.00 ILS");
  await expect(page.getByRole("main")).not.toContainText(/19 Garden Row|Private side door|34\.500000/);
});

test("the menu retries a service outage before reporting an unsupported destination", async ({ page }) => {
  await page.route("**/api/v1/delivery/coverage", route => route.fulfill({ status: 503, json: { error: "unavailable" } }));
  const panel = await openMenu(page, "30.999999");
  await expect(panel).toContainText("Delivery check unavailable");
  await expect(panel).not.toContainText("Outside delivery area");
  await page.unroute("**/api/v1/delivery/coverage");
  await button(page, "Retry").click();
  await expect(panel).toContainText("Outside delivery area");
  await expect(panel).not.toContainText(/Delivery fee|Minimum order/);
  await expect(panel.getByRole("link", { name: "Choose another restaurant" })).toHaveAttribute("href", "/en");
  await panel.getByRole("link", { name: "Change address" }).click();
  await expect(button(page, "Edit destination")).toBeVisible();
});
