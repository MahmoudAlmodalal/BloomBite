import { expect, test } from "@playwright/test";
import { button, signIn } from "./identity-helpers";
import { fixture, fetchOrdersList, placeOrder, prepareOrder, receiptId } from "./order-helpers";
import { openKitchen, acceptOrder } from "./order-kitchen";

test.describe("customer order history and detail", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("rejects unauthenticated reads without falling back to demo orders", async ({ page }) => {
    const apiRes = await page.request.get("/api/v1/account/orders");
    expect(apiRes.status()).toBe(401);

    await page.goto("/en/orders");
    await expect(page.getByRole("heading", { name: "Sign in required" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
  });

  test("filters current vs past orders and moves cancelled order to past via UI", async ({ page }) => {
    await prepareOrder(page);
    const ref = await placeOrder(page);

    await page.goto("/en/orders");
    const filters = page.getByRole("group", { name: "Order filters" });
    async function selectScope(name: "Current" | "Past" | "All") {
      const response = page.waitForResponse(`**/api/v1/account/orders?scope=${name.toLowerCase()}`);
      await filters.getByRole("button", { name, exact: true }).click();
      expect((await response).status()).toBe(200);
      await expect(button(page, "Refresh")).toBeEnabled();
    }
    await expect(page.getByRole("main").getByText(ref, { exact: true })).toBeVisible();

    await selectScope("Current");
    await expect(page.getByRole("main").getByText(ref, { exact: true })).toBeVisible();

    await selectScope("Past");
    await expect(page.getByRole("main").getByText(ref, { exact: true })).toHaveCount(0);

    await selectScope("All");
    await page.getByRole("link").filter({ hasText: ref }).click();
    await expect(page).toHaveURL(/\/en\/orders\/[0-9a-f-]+$/);
    await expect(page.getByRole("main").getByText(ref, { exact: true })).toBeVisible();

    await page.getByLabel("Reason (optional)").fill("Changed mind");
    await button(page, "Cancel order").click();
    await expect(page.getByRole("region", { name: "Timeline" })).toContainText("Changed mind");
    await expect(page.getByRole("region", { name: "Status" })).toContainText("Cancelled");

    await page.goto("/en/orders");
    await selectScope("Current");
    await expect(page.getByRole("main").getByText(ref, { exact: true })).toHaveCount(0);

    await selectScope("Past");
    await expect(page.getByRole("main").getByText(ref, { exact: true })).toBeVisible();
  });

  test("keeps bilingual snapshot stable after menu edits and refreshes live status", async ({
    page,
    browser,
  }) => {
    await prepareOrder(page);
    const ref = await placeOrder(page);
    const id = receiptId(page);

    await fixture(page, "quote-price");
    await fixture(page, "quote-sold-out");

    await page.goto(`/en/orders/${id}`);
    await expect(page.getByRole("main").getByText(ref, { exact: true })).toBeVisible();
    await expect(page.getByText("2 × Lentil Soup", { exact: true })).toBeVisible();
    await expect(page.getByText("Platform delivery", { exact: true })).toBeVisible();
    await expect(page.getByText("10 Olive Street", { exact: true })).toBeVisible();
    await expect(page.getByText("Ring bell", { exact: true })).toBeVisible();

    const receiptSection = page.getByRole("region", { name: "Receipt items" });
    await expect(receiptSection).toContainText("102.50 ILS");
    await expect(receiptSection).not.toContainText("110.00 ILS");
    await expect(receiptSection).toContainText("5.00 ILS");
    await expect(receiptSection).toContainText("107.50 ILS");

    const statusSection = page.getByRole("region", { name: "Status" });
    await expect(statusSection).toContainText("Awaiting restaurant acceptance");
    await expect(statusSection).toContainText("Delivery pending");
    await expect(statusSection).toContainText("Cash due on delivery");

    await page.goto(`/orders/${id}`);
    await expect(page.getByText("2 × شوربة عدس", { exact: true })).toBeVisible();
    await expect(page.getByText("مقهى", { exact: true })).toBeVisible();
    await expect(page.getByText("التوصيل عبر المنصة", { exact: true })).toBeVisible();
    await expect(page.getByText("102.50 ILS").first()).toBeVisible();
    await expect(page.getByText("107.50 ILS").first()).toBeVisible();

    await page.goto(`/en/orders/${id}`);
    const kitchenContext = await browser.newContext();
    try {
      const kitchenPage = await kitchenContext.newPage();
      await openKitchen(kitchenPage);
      await acceptOrder(kitchenPage, ref);
    } finally {
      await kitchenContext.close();
    }

    await button(page, "Refresh").click();
    await expect(statusSection).toContainText("Accepted");
    await expect(statusSection).toContainText("Delivery pending");
    await expect(statusSection).toContainText("Cash due on delivery");
    await expect(page.getByText("Estimated prep time: 25 min", { exact: true })).toBeVisible();
  });

  test("enforces strict customer ownership on order list and detail", async ({ page, browser }) => {
    await prepareOrder(page);
    const ref = await placeOrder(page);
    const id = receiptId(page);

    const otherContext = await browser.newContext();
    try {
      const otherPage = await otherContext.newPage();
      await signIn(otherPage, "second@example.test");

      const orders = await fetchOrdersList(otherPage);
      expect(orders.some(row => row.id === id || row.reference === ref)).toBe(false);

      const detailRes = await otherPage.request.get(`/api/v1/account/orders/${id}`);
      expect(detailRes.status()).toBe(404);

      await otherPage.goto(`/en/orders/${id}`);
      await expect(otherPage.getByRole("heading", { name: "Order not found" })).toBeVisible();
    } finally {
      await otherContext.close();
    }
  });
});
