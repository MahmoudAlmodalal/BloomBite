import { expect, test } from "@playwright/test";
import { button, signIn } from "./identity-helpers";
import { ensureAddresses, fixture, QUOTE_EMAIL, setCart } from "./order-helpers";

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
    await expect(summary.getByRole("radio")).toHaveCount(1);
    await expect(summary.getByRole("radio", { name: /Cash on delivery/ })).toBeChecked();
    await expect(button(page, "Place order")).toBeEnabled();
    expect(placements).toEqual([]);
  });

  test("offers Apple Pay only with both browser support and a configured route", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "ApplePaySession", { value: { canMakePayments: () => true } });
    });
    await setCart(page, 2);
    await page.goto("/en/checkout");
    await button(page, "Review quote").click();
    await expect(page.getByRole("radio")).toHaveCount(1);
    await expect(page.getByRole("radio", { name: "Apple Pay" })).toHaveCount(0);

    await fixture(page, "payments-mixed");
    await button(page, "Refresh quote").click();
    await button(page, "Review quote").click();
    await expect(page.getByRole("radio")).toHaveCount(3);
    await page.getByRole("radio", { name: "Apple Pay" }).check();

    await fixture(page, "payments-off");
    await button(page, "Place order").click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Payment method unavailable");
    await button(page, "Review quote").click();
    await expect(page.getByText(/No payment methods available/)).toBeVisible();
    await expect(page.getByRole("radio")).toHaveCount(0);
    await expect(button(page, "Place order")).toBeDisabled();

    await fixture(page, "quote-reset");
    await button(page, "Refresh quote").click();
    await button(page, "Review quote").click();
    await expect(page.getByRole("radio", { name: /Cash on delivery/ })).toBeChecked();
    await expect(button(page, "Place order")).toBeEnabled();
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
