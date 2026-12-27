import { expect, test } from "@playwright/test";
import { button } from "./identity-helpers";

test("location is requested only on demand and denial leaves manual entry available", async ({ page }) => {
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (_, denied) => {
      document.body.dataset.requested = "yes";
      denied?.({ code: 1 } as GeolocationPositionError);
    };
  });
  await page.goto("/en/account/addresses");
  await page.getByLabel("Street address").fill("27 Garden Lane");
  await expect(page.locator("body")).not.toHaveAttribute("data-requested");
  const locate = button(page, "Use my location");
  await expect(locate).toHaveAccessibleDescription(/suggest a delivery pin.*manually/);
  await locate.click();
  await expect(page.locator("body")).toHaveAttribute("data-requested", "yes");
  await expect(page.getByText(/location access denied/i)).toBeVisible();
  await page.getByLabel("Latitude").fill("31.53");
  await page.getByLabel("Longitude").fill("35.21");
  await button(page, "Review destination").click();
  await expect(page.getByText("27 Garden Lane")).toBeVisible();
});

test("retry a failed address search, choose a match and correct the pin before confirming", async ({ page }) => {
  await page.route("**/api/v1/delivery/search", route => route.fulfill({
    json: { results: [
      { label: "Market Square East", latitude: "31.500000", longitude: "35.210000" },
      { label: "Market Square West", latitude: "31.510000", longitude: "35.200000" },
    ] },
  }));
  await page.route("**/api/v1/delivery/search", route => route.abort(), { times: 1 });
  await page.goto("/en/account/addresses");
  const query = page.getByLabel("Find a place");
  await query.fill("Market Square");
  await button(page, "Search").click();
  await expect(page.getByRole("alert").filter({ hasText: "Search unavailable" })).toBeVisible();
  await expect(query).toHaveValue("Market Square");
  await button(page, "Retry search").click();
  await expect(button(page, "Market Square East")).toBeVisible();
  await expect(page.getByLabel("Latitude")).toHaveValue("");
  await button(page, "Market Square West").click();
  await expect(page.getByLabel("Street address")).toHaveValue("Market Square West");
  await expect(page.getByLabel("Longitude")).toHaveValue("35.200000");
  await button(page, "Move pin").press("ArrowRight");
  const corrected = await page.getByLabel("Longitude").inputValue();
  expect(Number(corrected)).toBeGreaterThan(35.2);
  await button(page, "Review destination").click();
  await expect(page.getByText(corrected, { exact: false })).toBeVisible();
  await button(page, "Confirm destination").click();
  await expect(page.getByText("Destination confirmed")).toBeVisible();
});
