import { expect, test } from "@playwright/test";
import type { LiveOrder } from "../src/lib/live-orders";
import { button } from "./identity-helpers";
import { csrfPost, fetchCart, fetchOrdersList, fixture, prepareOrder } from "./order-helpers";
import { openKitchen } from "./order-kitchen";

function uniqueTag(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

test.describe("order submission, idempotent recovery, and stale quote rejection", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("places a cash-on-delivery order with notes, renders bilingual receipt, records initial timeline, and clears cart", async ({ page }) => {
    await prepareOrder(page);

    const noteText = `Leave at door ${uniqueTag("cod")}`;
    const summary = page.getByRole("region", { name: "Quote summary" });
    await expect(summary.getByRole("radio", { name: /Cash on delivery/ })).toBeChecked();
    await page.getByLabel("Order / kitchen notes (optional)").fill(noteText);

    const orderResPromise = page.waitForResponse(
      res => res.request().method() === "POST" && new URL(res.url()).pathname === "/api/v1/account/orders",
    );
    await button(page, "Place order").click();

    const orderRes = await orderResPromise;
    expect(orderRes.status()).toBe(201);
    const created = (await orderRes.json()) as LiveOrder;
    expect(created.replayed).toBe(false);
    expect(created.order_status).toBe("awaiting_acceptance");
    expect(created.delivery_status).toBe("pending");
    expect(created.payment_status).toBe("cash_due");
    expect(created.notes).toBe(noteText);
    expect(created.timeline?.[0]).toMatchObject({
      event_type: "placed",
      to_status: "awaiting_acceptance",
    });

    await expect(page).toHaveURL(new RegExp(`/en/order-confirmed\\?order=${created.id}$`));
    await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible();
    await expect(page.getByRole("main").getByText(created.reference, { exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByText("Awaiting restaurant acceptance")).toBeVisible();
    await expect(page.getByRole("main").getByText("Delivery pending")).toBeVisible();
    await expect(page.locator("[data-payment-status='cash_due']")).toContainText("Cash due on delivery");
    await expect(page.getByRole("main").getByText("2 × Lentil Soup")).toBeVisible();
    await expect(page.getByRole("main").getByText(`${created.total} ${created.currency}`)).toBeVisible();
    await expect(page.getByRole("main").getByText(noteText, { exact: true })).toBeVisible();

    // Arabic receipt shows the same live reference, statuses, and notes.
    await page.goto(`/order-confirmed?order=${encodeURIComponent(created.id)}`);
    await expect(page.getByRole("heading", { name: "تم إرسال الطلب" })).toBeVisible();
    await expect(page.getByRole("main").getByText(created.reference, { exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByText("بانتظار قبول المطعم")).toBeVisible();
    await expect(page.locator("[data-payment-status='cash_due']")).toContainText("نقدًا عند الاستلام");
    await expect(page.getByRole("main").getByText(noteText, { exact: true })).toBeVisible();

    // Submitted lines are cleared from the customer cart.
    const cartAfter = await fetchCart(page);
    expect(cartAfter.lines).toEqual([]);
  });

  test("recovers the exact same order reference and receipt after a real dropped response", async ({ page }) => {
    await prepareOrder(page);

    const noteText = `Drop recovery ${uniqueTag("drop")}`;
    await page.getByLabel("Order / kitchen notes (optional)").fill(noteText);

    let committedOrder: LiveOrder | null = null;
    let firstSubmissionKey: string | null = null;
    let retrySubmissionKey: string | null = null;
    let retryResponseBody: LiveOrder | null = null;
    let droppedOnce = false;

    await page.route("**/api/v1/account/orders", async route => {
      const req = route.request();
      if (req.method() !== "POST") {
        await route.continue();
        return;
      }
      const payload = req.postDataJSON() as { submission_key: string };
      if (!droppedOnce) {
        droppedOnce = true;
        firstSubmissionKey = payload.submission_key;
        const realResponse = await route.fetch();
        expect(realResponse.status()).toBe(201);
        committedOrder = (await realResponse.json()) as LiveOrder;
        // Simulate a real network drop after the backend already committed the order.
        await route.abort("failed");
        return;
      }
      retrySubmissionKey = payload.submission_key;
      const replayResponse = await route.fetch();
      expect(replayResponse.ok()).toBe(true);
      retryResponseBody = (await replayResponse.json()) as LiveOrder;
      await route.fulfill({ response: replayResponse });
    });

    await button(page, "Place order").click();
    await expect(page.locator("main").getByRole("alert")).toContainText(/Connection issue.*retry safely/i);
    await expect(page).toHaveURL(/\/en\/checkout/);
    expect(committedOrder).not.toBeNull();
    expect(firstSubmissionKey).toBeTruthy();

    const placeAgain = button(page, "Place order");
    await expect(placeAgain).toBeEnabled();
    await placeAgain.click();

    await expect(page).toHaveURL(new RegExp(`/en/order-confirmed\\?order=${committedOrder!.id}$`));
    await expect(page.getByRole("main").getByText(committedOrder!.reference, { exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByText(noteText, { exact: true })).toBeVisible();

    expect(retrySubmissionKey).toBe(firstSubmissionKey);
    expect(retryResponseBody!.replayed).toBe(true);
    expect(retryResponseBody!.id).toBe(committedOrder!.id);
    expect(retryResponseBody!.reference).toBe(committedOrder!.reference);

    const allOrders = await fetchOrdersList(page);
    const matching = allOrders.filter(o => o.reference === committedOrder!.reference);
    expect(matching).toHaveLength(1);

    await page.unroute("**/api/v1/account/orders");
  });

  test("rapid double submit produces only one order and one receipt", async ({ page }) => {
    await prepareOrder(page);

    const noteText = `Double tap ${uniqueTag("dbl")}`;
    await page.getByLabel("Order / kitchen notes (optional)").fill(noteText);

    const seenKeys: string[] = [];
    const responses: Array<{ status: number; body: LiveOrder }> = [];

    await page.route("**/api/v1/account/orders", async route => {
      const req = route.request();
      if (req.method() !== "POST") {
        await route.continue();
        return;
      }
      const payload = req.postDataJSON() as { submission_key: string };
      seenKeys.push(payload.submission_key);
      // Slight delay gives a second rapid click time to race the first request.
      await new Promise(resolve => setTimeout(resolve, 150));
      const res = await route.fetch();
      responses.push({ status: res.status(), body: (await res.json()) as LiveOrder });
      await route.fulfill({ response: res });
    });

    const placeBtn = button(page, "Place order");
    await placeBtn.dblclick();

    await expect(page).toHaveURL(/\/en\/order-confirmed\?order=[0-9a-f-]+$/);
    expect(responses.length).toBeGreaterThanOrEqual(1);
    const primary = responses[0].body;
    expect(new Set(seenKeys).size).toBe(1);
    for (const entry of responses) {
      expect([200, 201]).toContain(entry.status);
      expect(entry.body.id).toBe(primary.id);
      expect(entry.body.reference).toBe(primary.reference);
    }

    await expect(page.getByRole("main").getByText(primary.reference, { exact: true })).toBeVisible();
    await expect(page.getByRole("main").getByText(noteText, { exact: true })).toBeVisible();

    const allOrders = await fetchOrdersList(page);
    const matching = allOrders.filter(o => o.notes === noteText);
    expect(matching).toHaveLength(1);

    await page.unroute("**/api/v1/account/orders");
  });

  for (const staleCase of [
    {
      name: "price change",
      action: "quote-price" as const,
      reason: "price_changed",
      alertText: "Prices have changed",
    },
    {
      name: "dish sells out",
      action: "quote-sold-out" as const,
      reason: "stock_changed",
      alertText: /sold out or unavailable/i,
    },
  ]) {
    test(`rejects stale placement when ${staleCase.name} and preserves the cart untouched`, async ({ page }) => {
      await prepareOrder(page);
      const beforeOrders = await fetchOrdersList(page);

      await fixture(page, staleCase.action);

      const orderResPromise = page.waitForResponse(
        res => res.request().method() === "POST" && new URL(res.url()).pathname === "/api/v1/account/orders",
      );
      await button(page, "Place order").click();

      const res = await orderResPromise;
      expect(res.status()).toBe(409);
      const body = (await res.json()) as { error: string; reasons?: string[] };
      expect(body.error).toBe("quote_stale");
      expect(body.reasons).toContain(staleCase.reason);

      await expect(page).toHaveURL(/\/en\/checkout/);
      await expect(page.locator("main").getByRole("alert")).toContainText("Order could not be placed");
      await expect(page.locator("main").getByRole("alert")).toContainText(staleCase.alertText);
      await expect(button(page, "Place order")).toHaveCount(0);
      await expect(button(page, "Review quote")).toBeVisible();

      const cartAfter = await fetchCart(page);
      expect(cartAfter.lines).toHaveLength(1);
      expect(cartAfter.lines[0].quantity).toBe(2);

      const afterOrders = await fetchOrdersList(page);
      expect(afterOrders).toHaveLength(beforeOrders.length);
    });
  }

  test("shows disabled cash error and keeps the cart intact when cash is unavailable", async ({ page }) => {
    await prepareOrder(page);
    const beforeOrders = await fetchOrdersList(page);

    await page.route("**/api/v1/account/orders", async route => {
      if (route.request().method() !== "POST") {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 409,
        contentType: "application/json",
        body: JSON.stringify({ error: "cash_unavailable" }),
      });
    });

    try {
      await button(page, "Place order").click();
      await expect(page).toHaveURL(/\/en\/checkout/);
      await expect(page.locator("main").getByRole("alert")).toContainText("Cash on delivery is unavailable");

      const cartAfter = await fetchCart(page);
      expect(cartAfter.lines).toHaveLength(1);
      expect(cartAfter.lines[0].quantity).toBe(2);

      const afterOrders = await fetchOrdersList(page);
      expect(afterOrders).toHaveLength(beforeOrders.length);
    } finally {
      await page.unroute("**/api/v1/account/orders");
    }
  });

  test("keeps electronic payment orders awaiting payment and out of the kitchen queue", async ({ page, browser }) => {
    await prepareOrder(page);
    await fixture(page, "payments-mixed");
    await button(page, "Refresh quote").click();
    await button(page, "Review quote").click();

    const summary = page.getByRole("region", { name: "Quote summary" });
    await expect(summary.getByRole("radio")).toHaveCount(2);
    await expect(summary.getByRole("radio", { name: "Apple Pay" })).toHaveCount(0);
    await summary.getByRole("radio", { name: /Electronic payment/ }).check();

    const orderResPromise = page.waitForResponse(
      res => res.request().method() === "POST" && new URL(res.url()).pathname === "/api/v1/account/orders",
    );
    await button(page, "Place order").click();

    const res = await orderResPromise;
    expect(res.status()).toBe(201);
    const created = (await res.json()) as LiveOrder;
    expect(created.order_status).toBe("awaiting_payment");
    expect(created.payment_status).toBe("pending_payment");

    await expect(page).toHaveURL(new RegExp(`/en/order-confirmed\\?order=${created.id}$`));
    await expect(page.getByRole("heading", { name: "Order saved — awaiting payment" })).toBeVisible();
    await expect(page.getByRole("main").getByText(created.reference, { exact: true })).toBeVisible();
    await expect(page.locator("[data-payment-status='pending_payment']")).toContainText("Payment pending");

    const kitchenContext = await browser.newContext();
    const kitchenPage = await kitchenContext.newPage();
    try {
      await openKitchen(kitchenPage);
      const { grant_id } = await (await kitchenPage.request.get("/api/v1/auth/session")).json();
      const kitchenRes = await kitchenPage.request.get(`/api/v1/workspace/orders?grant_id=${grant_id}&scope=all`);
      expect(kitchenRes.ok(), `Kitchen orders failed with ${kitchenRes.status()}`).toBe(true);
      const kitchenBody = (await kitchenRes.json()) as { orders: LiveOrder[] };
      expect(kitchenBody.orders.some(row => row.id === created.id || row.reference === created.reference)).toBe(false);
    } finally {
      await kitchenContext.close();
    }
  });

  test("replays identical submission key and rejects reusing it with changed inputs", async ({ page }) => {
    await prepareOrder(page);

    const quoteIdPromise = page.waitForResponse(
      res => res.request().method() === "POST" && new URL(res.url()).pathname === "/api/v1/account/quote/review",
    );
    await button(page, "Refresh quote").click();
    await expect(button(page, "Review quote")).toBeEnabled();
    await button(page, "Review quote").click();
    const reviewRes = await quoteIdPromise;
    expect(reviewRes.ok()).toBe(true);
    const reviewed = (await reviewRes.json()) as { quote_id: string };

    const submissionKey = uniqueTag("idem");
    const firstPayload = {
      quote_id: reviewed.quote_id,
      payment_method: "cash_on_delivery",
      submission_key: submissionKey,
      notes: `original-${submissionKey}`,
    };

    const firstRes = await csrfPost(page, "account/orders", firstPayload);
    expect(firstRes.status()).toBe(201);
    const firstOrder = (await firstRes.json()) as LiveOrder;
    expect(firstOrder.replayed).toBe(false);

    const replayRes = await csrfPost(page, "account/orders", firstPayload);
    expect(replayRes.status()).toBe(200);
    const replayedOrder = (await replayRes.json()) as LiveOrder;
    expect(replayedOrder.replayed).toBe(true);
    expect(replayedOrder.id).toBe(firstOrder.id);
    expect(replayedOrder.reference).toBe(firstOrder.reference);

    const conflictRes = await csrfPost(page, "account/orders", {
      ...firstPayload,
      notes: `changed-${submissionKey}`,
    });
    expect(conflictRes.status()).toBe(409);
    const conflictBody = (await conflictRes.json()) as { error: string };
    expect(conflictBody.error).toBe("idempotency_conflict");
  });
});
