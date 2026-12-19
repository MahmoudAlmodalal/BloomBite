import { expect, test, type Page } from "@playwright/test";
import { signIn } from "./identity-helpers";

async function post(page: Page, path: string, data: object) {
  const { csrfToken } = await (await page.request.get("/api/v1/auth/csrf")).json();
  const response = await page.request.post("/api/v1/" + path, {
    headers: { "X-CSRFToken": csrfToken }, data,
  });
  expect(response.ok()).toBe(true);
  return response.json();
}

test("a checkout can switch coverage without changing the cart or saved default", async ({ page }) => {
  await signIn(page, "checkout@example.test");
  for (const [name, latitude] of [["Home", "31.5"], ["Work", "33.5"]]) {
    const { destination } = await post(page, "delivery/confirm", {
      address: name + " street", instructions: "Blue gate", latitude, longitude: "34.5",
    });
    await post(page, "account/addresses", { action: "create", name, destination });
  }
  await page.goto("/en/cart");
  await page.getByRole("button", { name: /Increase quantity/ }).first().click();
  const lines = page.getByRole("article");
  const before = await lines.allTextContents();
  expect(before.length).toBeGreaterThan(0);
  await page.goto("/en/checkout");
  const restaurant = page.getByLabel("Check delivery from");
  await expect(restaurant).toHaveValue("");
  await restaurant.selectOption({ label: "Samboro Ramen" });
  const coverage = page.getByRole("region", { name: "Delivery coverage" });
  await expect(coverage).toContainText("8.50 ILS");
  const select = coverage.getByLabel("Deliver to");
  let release!: () => void;
  const late = new Promise<void>(resolve => { release = resolve; });
  const path = "**/api/v1/account/coverage";
  const { addresses: saved } = await (await page.request.get("/api/v1/account/addresses")).json();
  await page.route(path, async route => {
    if (route.request().postDataJSON().address_id !== saved[1].id) return route.continue();
    await late;
    await route.fulfill({ json: { eligible: false } });
  });
  const started = page.waitForRequest(path);
  await select.selectOption({ label: "Work" });
  await started;
  await expect(coverage).toContainText("Checking delivery");
  await expect(coverage).not.toContainText("8.50");
  await select.selectOption({ label: "Home" });
  await expect(coverage).toContainText("8.50 ILS");
  const completed = page.waitForResponse(path);
  release();
  await completed;
  await page.unroute(path);
  await expect(coverage).toContainText("Platform delivery");
  await select.selectOption({ label: "Work" });
  await expect(coverage).toContainText("Outside delivery area");
  await expect(coverage).not.toContainText("8.50");
  await select.selectOption({ label: "Home" });
  await expect(coverage).toContainText("35.00 ILS");
  await page.route(path, route => route.abort());
  await coverage.getByRole("button", { name: "Refresh coverage" }).click();
  await expect(coverage).not.toContainText("8.50");
  await expect(coverage).toContainText("Delivery check unavailable");
  await page.unroute(path);
  await page.route(path, route => route.fulfill({ json: {
    eligible: true, mode: "merchant", fee: "3.00", minimum_subtotal: "20.00", currency: "ILS",
  } }));
  await coverage.getByRole("button", { name: "Retry" }).click();
  await expect(coverage).toContainText("Merchant delivery");
  await expect(coverage).toContainText("3.00 ILS");
  const { addresses } = await (await page.request.get("/api/v1/account/addresses")).json();
  expect(addresses[0]).toMatchObject({ name: "Home", is_default: true });
  await page.goto("/en/cart");
  await expect(lines).toHaveCount(before.length);
  await expect.poll(() => lines.allTextContents()).toEqual(before);
});
