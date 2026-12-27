import { test, expect } from "@playwright/test";

test("a localized payment failure can be revisited without fetching the address book", { tag: "@qa" }, async ({ page }) => {
  const privateReads: string[] = [];
  await page.route("**/api/v1/auth/session", route => route.fulfill({ json: {
    id: 1, language: "en", theme: "dark", grant_id: 2, grants: [{ id: 2, role: "customer" }],
  } }));
  await page.route("**/api/v1/account/addresses", route => {
    privateReads.push(route.request().url());
    return route.fulfill({ json: { addresses: [] } });
  });
  await page.goto("/en/dark/checkout/payment-failed");
  const retry = page.getByRole("link", { name: "Try again" });
  await expect(retry).toHaveAttribute("href", "/en/dark/checkout");
  await page.reload();
  await expect(retry).toBeVisible();
  expect(privateReads).toEqual([]);
});
