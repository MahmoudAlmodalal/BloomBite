import { expect, test, type Page } from "@playwright/test";
import { button, signIn } from "./identity-helpers";

const BACKEND = "http://127.0.0.1:3211";
const QUOTE_EMAIL = "quote@example.test";

async function fixture(page: Page, action: "quote-price" | "quote-sold-out" | "quote-coverage" | "quote-reset") {
  const response = await page.request.post(`${BACKEND}/fixtures/${action}`, {
    headers: { Authorization: "Bearer " + process.env.BB02_MAIL_KEY },
  });
  expect(response.status()).toBe(204);
}

async function post(page: Page, path: string, data: object) {
  const { csrfToken } = await (await page.request.get("/api/v1/auth/csrf")).json();
  const response = await page.request.post("/api/v1/" + path, {
    headers: { "X-CSRFToken": csrfToken },
    data,
  });
  expect(response.ok(), `${path} failed with ${response.status()}: ${await response.text()}`).toBe(true);
  return response.json();
}

async function getQuoteCafeIds(page: Page) {
  const response = await page.request.get(`${BACKEND}/api/v1/restaurants/quote-cafe`);
  expect(response.ok()).toBe(true);
  const data = await response.json();
  const restaurantId: string = data.id;
  const soup = data.sections
    .flatMap((section: { items: { id: string; name: { en: string } }[] }) => section.items)
    .find((item: { name: { en: string } }) => item.name.en === "Lentil Soup");
  expect(soup).toBeTruthy();
  return { restaurantId, itemId: soup.id as string };
}

async function setCart(page: Page, quantity: number) {
  const { restaurantId, itemId } = await getQuoteCafeIds(page);
  const current = await (await page.request.get("/api/v1/account/cart")).json();
  const lines =
    quantity === 0
      ? []
      : [{ restaurant_id: restaurantId, item_id: itemId, quantity, selections: [] }];
  return post(page, "account/cart", {
    revision: current.revision,
    mutation_id: `quote-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    lines,
  });
}

async function ensureAddresses(page: Page) {
  const { addresses } = await (await page.request.get("/api/v1/account/addresses")).json();
  const byName = new Map<string, { id: number; revision: number; is_default: boolean }>(
    addresses.map((row: { id: number; name: string; revision: number; is_default: boolean }) => [row.name, row]),
  );
  if (!byName.has("Home")) {
    const { destination } = await post(page, "delivery/confirm", {
      address: "10 Olive Street",
      instructions: "Ring bell",
      latitude: "31.5",
      longitude: "34.5",
    });
    await post(page, "account/addresses", { action: "create", name: "Home", destination });
  }
  if (!byName.has("Outside")) {
    const { destination } = await post(page, "delivery/confirm", {
      address: "99 Far Road",
      instructions: "Gate 2",
      latitude: "33.5",
      longitude: "34.5",
    });
    await post(page, "account/addresses", { action: "create", name: "Outside", destination });
  }
  const refreshed = await (await page.request.get("/api/v1/account/addresses")).json();
  const home = refreshed.addresses.find((row: { name: string }) => row.name === "Home");
  if (home && !home.is_default) {
    await post(page, "account/addresses", { action: "default", id: home.id, revision: home.revision });
  }
}

test.describe("live checkout quote and review", () => {
  test.beforeEach(async ({ page }) => {
    await fixture(page, "quote-reset");
    await signIn(page, QUOTE_EMAIL);
    await ensureAddresses(page);
  });

  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("shows server-calculated itemized quote with expiry and reviews it without placing an order", async ({ page }) => {
    await setCart(page, 2);
    await page.goto("/en/checkout");

    await expect(page.getByText("2 × Lentil Soup")).toBeVisible();
    await expect(page.getByText("Platform delivery")).toBeVisible();
    const summary = page.getByRole("region", { name: "Quote summary" });
    await expect(summary).toContainText("102.50 ILS");
    await expect(summary).toContainText("5.00 ILS");
    await expect(summary).toContainText("0.00 ILS");
    await expect(summary).toContainText("107.50 ILS");
    await expect(summary).toContainText(/Expires /);

    const reviewBtn = button(page, "Review quote");
    await expect(reviewBtn).toBeEnabled();
    const placements: string[] = [];
    page.on("request", request => {
      if (request.method() === "POST" && new URL(request.url()).pathname === "/api/v1/account/orders") {
        placements.push(request.url());
      }
    });
    await reviewBtn.click();

    await expect(summary).toContainText("Quote reviewed");
    await expect(summary.getByRole("radio", { name: /Cash on delivery/ })).toBeChecked();
    await expect(button(page, "Place order")).toBeEnabled();
    expect(placements).toEqual([]);
  });

  test("shows minimum-order shortfall and disables review when below minimum", async ({ page }) => {
    await setCart(page, 1);
    await page.goto("/en/checkout");

    const summary = page.getByRole("region", { name: "Quote summary" });
    await expect(summary).toContainText("51.25 ILS");
    await expect(summary).toContainText("Minimum order not met");
    await expect(summary).toContainText("60.00 ILS");
    await expect(summary).toContainText("8.75 ILS");
    await expect(button(page, "Review quote")).toBeDisabled();
  });

  test("rejects stale quote after price change, displays replacement, and requires explicit re-review", async ({ page }) => {
    await setCart(page, 2);
    await page.goto("/en/checkout");

    const summary = page.getByRole("region", { name: "Quote summary" });
    await expect(summary).toContainText("107.50 ILS");

    await fixture(page, "quote-price");
    await button(page, "Review quote").click();

    await expect(page.locator("main").getByRole("alert")).toContainText("Prices have changed");
    await expect(summary).toContainText("110.00 ILS");
    await expect(summary).toContainText("115.00 ILS");
    await expect(summary).not.toContainText("Quote reviewed");

    const reviewAgain = button(page, "Review quote");
    await expect(reviewAgain).toBeEnabled();
    await reviewAgain.click();

    await expect(summary).toContainText("Quote reviewed");
    await expect(summary).toContainText("115.00 ILS");
  });

  test("rejects review when dish sells out and keeps checkout disabled", async ({ page }) => {
    await setCart(page, 2);
    await page.goto("/en/checkout");

    const summary = page.getByRole("region", { name: "Quote summary" });
    await expect(summary).toContainText("107.50 ILS");

    await fixture(page, "quote-sold-out");
    await button(page, "Review quote").click();

    await expect(page.locator("main").getByRole("alert")).toContainText(/sold out|unavailable/i);
    await expect(button(page, "Review quote")).toHaveCount(0);
    await expect(summary).toContainText("Quote unavailable");
    await expect(button(page, "Refresh quote")).toBeVisible();
  });

  test("rejects review when delivery coverage is lost and keeps checkout disabled", async ({ page }) => {
    await setCart(page, 2);
    await page.goto("/en/checkout");

    const summary = page.getByRole("region", { name: "Quote summary" });
    await expect(summary).toContainText("107.50 ILS");

    await fixture(page, "quote-coverage");
    await button(page, "Review quote").click();

    await expect(page.locator("main").getByRole("alert")).toContainText(/coverage|outside the delivery area/i);
    await expect(button(page, "Review quote")).toHaveCount(0);
    await expect(summary).toContainText("Quote unavailable");
    await expect(button(page, "Refresh quote")).toBeVisible();
  });

  test("switches destination to request a fresh quote without losing the cart", async ({ page }) => {
    await setCart(page, 2);
    await page.goto("/en/checkout");

    const summary = page.getByRole("region", { name: "Quote summary" });
    await expect(summary).toContainText("107.50 ILS");

    const quoteRequests: { previous_quote_id?: string; address_id: number }[] = [];
    page.on("request", request => {
      if (request.url().endsWith("/api/v1/account/quote") && request.method() === "POST") {
        quoteRequests.push(request.postDataJSON());
      }
    });

    const addressSelect = page.getByLabel("Deliver to");
    await addressSelect.selectOption({ label: "Outside" });
    await expect(page.locator("main").getByRole("alert")).toContainText("Outside delivery area");
    await expect(button(page, "Review quote")).toHaveCount(0);

    await addressSelect.selectOption({ label: "Home" });
    await expect(summary).toContainText("107.50 ILS");
    await expect(page.getByText("2 × Lentil Soup")).toBeVisible();

    expect(quoteRequests.length).toBeGreaterThanOrEqual(2);
    expect(typeof quoteRequests[0].previous_quote_id).toBe("string");

    const cartAfter = await (await page.request.get("/api/v1/account/cart")).json();
    expect(cartAfter.lines).toHaveLength(1);
    expect(cartAfter.lines[0].quantity).toBe(2);
  });

  test("cross-device cart edit invalidates quote and requires re-review", async ({ page }) => {
    await setCart(page, 2);
    await page.goto("/en/checkout");

    const summary = page.getByRole("region", { name: "Quote summary" });
    await expect(summary).toContainText("107.50 ILS");

    await setCart(page, 3);
    await button(page, "Review quote").click();

    await expect(page.locator("main").getByRole("alert")).toContainText(/another tab or device|cart was updated/i);
    await expect(summary).toContainText("153.75 ILS");
    await expect(summary).toContainText("158.75 ILS");
    await expect(summary).not.toContainText("Quote reviewed");

    const reviewAgain = button(page, "Review quote");
    await expect(reviewAgain).toBeEnabled();
    await reviewAgain.click();
    await expect(summary).toContainText("Quote reviewed");
    await expect(summary).toContainText("158.75 ILS");
  });

  test("rejects expired quote on review and allows refreshing a fresh quote", async ({ page }) => {
    await setCart(page, 2);
    await page.goto("/en/checkout");

    const summary = page.getByRole("region", { name: "Quote summary" });
    await expect(summary).toContainText("107.50 ILS");

    await page.route("**/api/v1/account/quote/review", async route => {
      await route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ error: "quote_expired", reasons: ["expired"] }),
      });
    });

    await button(page, "Review quote").click();
    await expect(page.locator("main").getByRole("alert")).toContainText("Quote expired");
    await expect(button(page, "Review quote")).toHaveCount(0);
    await expect(summary).toContainText("Quote unavailable");

    await page.unroute("**/api/v1/account/quote/review");
    await button(page, "Refresh quote").click();
    await expect(summary).toContainText("107.50 ILS");
    await expect(button(page, "Review quote")).toBeEnabled();
  });

  test("network failure during review preserves selection and allows safe retry", async ({ page }) => {
    await setCart(page, 2);
    await page.goto("/en/checkout");

    const summary = page.getByRole("region", { name: "Quote summary" });
    await expect(summary).toContainText("107.50 ILS");

    let failOnce = true;
    await page.route("**/api/v1/account/quote/review", async route => {
      if (failOnce) {
        failOnce = false;
        await route.abort("failed");
        return;
      }
      await route.continue();
    });

    await button(page, "Review quote").click();
    await expect(page.locator("main").getByRole("alert")).toContainText("Unable to review quote. Please try again.");
    await expect(page.getByLabel("Deliver to")).toHaveValue(/.+/);
    await expect(summary).toContainText("107.50 ILS");
    await expect(button(page, "Review quote")).toBeEnabled();

    await page.unroute("**/api/v1/account/quote/review");
    await button(page, "Review quote").click();
    await expect(summary).toContainText("Quote reviewed");
    await expect(summary).toContainText("107.50 ILS");
  });
});
