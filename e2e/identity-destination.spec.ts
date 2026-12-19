import { expect, test } from "@playwright/test";
import { button } from "./identity-helpers";

test("an inaccessible point can be corrected without losing directions", async ({ page }) => {
  await page.goto("/en/account/addresses");
  await page.getByLabel("Street address").fill("North gate");
  await page.getByLabel("Entrance directions").fill("Ring twice");
  await page.getByLabel("Latitude").fill("31.5");
  await page.getByLabel("Longitude").fill("34.7");
  await button(page, "Review destination").click();
  await button(page, "Confirm destination").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("accessible road");
  await expect(page.getByLabel("Entrance directions")).toHaveValue("Ring twice");
  await page.getByLabel("Longitude").fill("34.5");
  await button(page, "Review destination").click();
  await button(page, "Confirm destination").click();
  await expect(page.getByText("Destination confirmed")).toBeVisible();
});

test("a guest can review and confirm a temporary pin with location denied", async ({ page }) => {
  await page.context().clearPermissions();
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = () => { document.body.dataset.locationRequested = "yes"; };
  });
  await page.goto("/en");
  const link = page.getByRole("link", { name: /Delivery address/ });
  await expect(link).toBeVisible();
  await link.click();
  await page.getByLabel("Street address").fill("10 Market Road");
  await page.getByLabel("Entrance directions").fill("Blue door");
  await page.getByLabel("Latitude").fill("31.5");
  await page.getByLabel("Longitude").fill("35.2");
  await button(page, "Review destination").click();
  await expect(page.getByText("Blue door")).toBeVisible();
  await button(page, "Confirm destination").click();
  await expect(page.getByText("Destination confirmed")).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute("data-location-requested");
  await page.reload();
  await expect(page.getByText("Destination confirmed")).toHaveCount(0);
  await expect(page.getByLabel("Street address")).toHaveValue("");
});

test("correction invalidates the old pin, rejects invalid points and preserves the review on retry", async ({ page }) => {
  await page.goto("/en/account/addresses");
  await page.getByLabel("Street address").fill("12 Pine Close");
  await page.getByLabel("Latitude").fill("31.5");
  await page.getByLabel("Longitude").fill("35.2");
  await button(page, "Review destination").click();
  await button(page, "Confirm destination").click();
  await expect(page.getByText("Destination confirmed")).toBeVisible();
  await expect(button(page, "Edit destination")).toBeVisible();
  await button(page, "Edit destination").click();
  await expect(page.getByText("Destination confirmed")).toHaveCount(0);
  await page.getByLabel("Latitude").fill("91");
  await button(page, "Review destination").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("latitude");
  await page.getByLabel("Latitude").fill("31.500000");
  await button(page, "Move pin").click({ position: { x: 45, y: 90 } });
  const corrected = await page.getByLabel("Longitude").inputValue();
  expect(Number(corrected)).toBeLessThan(35.2);
  await button(page, "Review destination").click();
  await expect(page.getByText(corrected, { exact: false })).toBeVisible();
  await page.route("**/api/v1/delivery/confirm", route => route.abort(), { times: 1 });
  await button(page, "Confirm destination").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("unavailable");
  await expect(page.getByText("12 Pine Close")).toBeVisible();
  await button(page, "Retry").click();
  await expect(page.getByText("Destination confirmed")).toBeVisible();
  await expect(page.getByText(corrected, { exact: false })).toBeVisible();
  await page.getByRole("link", { name: "Browse restaurants" }).click();
  await expect(page.getByText("Confirmed pin")).toBeVisible();
  await expect(page.getByText("12 Pine Close")).toBeHidden();
  await expect(page.getByRole("main")).not.toContainText("12 Pine Close");
});
