import { expect, test, type Page } from "@playwright/test";
import type { LiveOrder } from "../src/lib/live-orders";
import { button, signIn } from "./identity-helpers";
import { fixture, placeOrder, prepareOrder } from "./order-helpers";
import { acceptOrder, kitchenOrderCard, kitchenQueue, openKitchen } from "./order-kitchen";

type KitchenAlert = {
  id: string;
  kind: "new_order";
  order_id: string;
  reference: string;
  title: string;
  message: string;
  order_status: string;
  fulfillment_mode: string;
  total: string;
  currency: string;
  created_at: string;
  expires_at: string | null;
};

async function activeGrantId(page: Page): Promise<number> {
  const response = await page.request.get("/api/v1/auth/session");
  expect(response.ok()).toBe(true);
  const { grant_id: grantId } = (await response.json()) as { grant_id: number | null };
  if (typeof grantId !== "number") {
    throw new Error("Expected an active workspace grant on the session");
  }
  return grantId;
}

async function openRestaurantQueue(page: Page, email: string, workspaceLabel: string): Promise<void> {
  await signIn(page, email);
  const queue = kitchenQueue(page);
  const workspaceButton = button(page, workspaceLabel);
  await expect(queue.or(workspaceButton)).toBeVisible();
  if (!(await queue.isVisible())) {
    await workspaceButton.click();
    await expect(queue).toBeVisible();
  }
}

async function findOrderByReference(page: Page, grantId: number, reference: string): Promise<LiveOrder | undefined> {
  const response = await page.request.get(`/api/v1/workspace/orders?grant_id=${grantId}&scope=all`);
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { orders: LiveOrder[] };
  return body.orders.find(order => order.reference === reference);
}

test.describe("kitchen incoming order alerts", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("alerts separate authorized kitchen sessions while open, enforces cross-restaurant privacy, and rechecks state on open", async ({
    page,
    browser,
  }) => {
    const kitchenAContext = await browser.newContext();
    const kitchenBContext = await browser.newContext();
    const otherContext = await browser.newContext();
    const kitchenA = await kitchenAContext.newPage();
    const kitchenB = await kitchenBContext.newPage();
    const other = await otherContext.newPage();

    try {
      await openKitchen(kitchenA);
      await openRestaurantQueue(kitchenB, "quote-manager@example.test", "Restaurant · Quote Cafe");
      await openRestaurantQueue(other, "other-owner@example.test", "Restaurant · Other");

      const grantA = await activeGrantId(kitchenA);
      const otherGrant = await activeGrantId(other);

      // Customer places a committed order while both kitchen queues are already open.
      await prepareOrder(page);
      const reference = await placeOrder(page);
      const order = await findOrderByReference(kitchenA, grantA, reference);
      expect(order).toBeTruthy();

      const alertSelector = `[data-alert-id="new-order:${order!.id}"]`;
      const bannerA = kitchenA.getByRole("region", { name: "Incoming order alerts" });
      const bannerB = kitchenB.getByRole("region", { name: "Incoming order alerts" });

      await expect(bannerA.locator(alertSelector)).toHaveCount(1, { timeout: 15_000 });
      await expect(bannerB.locator(alertSelector)).toHaveCount(1, { timeout: 15_000 });
      await expect(bannerA.locator(alertSelector)).toContainText(`New order ${reference}`);

      // Cross-restaurant kitchen receives no alert and cannot open Quote Cafe's order alert.
      await other.getByRole("button", { name: "Refresh", exact: true }).click();
      await expect(other.locator(alertSelector)).toHaveCount(0);
      const crossOpen = await other.request.get(
        `/api/v1/workspace/alerts/open?grant_id=${otherGrant}&order_id=${order!.id}`,
      );
      expect(crossOpen.status()).toBe(404);
      const wrongGrant = await other.request.get(
        `/api/v1/workspace/alerts?grant_id=${grantA}`,
      );
      expect(wrongGrant.status()).toBe(403);

      // Localized Arabic alert response uses Arabic wording and excludes customer inbox entries.
      const arResp = await kitchenA.request.get(
        `/api/v1/workspace/alerts?grant_id=${grantA}&locale=ar`,
      );
      expect(arResp.status()).toBe(200);
      const arBody = (await arResp.json()) as { alerts: KitchenAlert[] };
      const arMatch = arBody.alerts.find(item => item.order_id === order!.id);
      expect(arMatch?.title).toContain(`طلب جديد ${reference}`);
      expect(arMatch?.message).toContain("بانتظار القبول");

      // Refreshing keeps the alert deduplicated to a single card.
      await kitchenQueue(kitchenA).getByRole("button", { name: "Refresh", exact: true }).click();
      await expect(bannerA.locator(alertSelector)).toHaveCount(1);

      // Freeze Kitchen B's background alert poll so its stale banner exercises server re-check on open.
      const grantB = await activeGrantId(kitchenB);
      const snapshot = await kitchenB.request.get(
        `/api/v1/workspace/alerts?grant_id=${grantB}&locale=en`,
      );
      expect(snapshot.ok()).toBe(true);
      const cachedAlertPayload = await snapshot.text();
      expect(cachedAlertPayload).toContain(order!.id);
      await kitchenB.route(/\/api\/v1\/workspace\/alerts(?:\?|$)/, async route => {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: cachedAlertPayload,
        });
      });

      // Kitchen A opens the alert, verifies highlight/focus, and accepts the order.
      await bannerA.locator(alertSelector).getByRole("button", { name: "Open order", exact: true }).click();
      const cardA = kitchenOrderCard(kitchenA, reference);
      await expect(cardA).toHaveAttribute("data-highlighted", "true");
      await acceptOrder(kitchenA, reference);
      await expect(bannerA.locator(alertSelector)).toHaveCount(0);

      // Kitchen B clicks the now-stale alert; backend re-checks status, clears alert, and refreshes queue.
      await bannerB.locator(alertSelector).getByRole("button", { name: "Open order", exact: true }).click();
      await expect(kitchenB.getByText("This order was already updated. Queue refreshed.")).toBeVisible();
      await expect(bannerB.locator(alertSelector)).toHaveCount(0);
      await expect(kitchenOrderCard(kitchenB, reference)).toContainText("Accepted");
    } finally {
      await kitchenAContext.close();
      await kitchenBContext.close();
      await otherContext.close();
    }
  });

  test("deduplicates repeated alert events and keeps manual queue refresh usable when alert delivery fails", async ({
    page,
    browser,
  }) => {
    const kitchenContext = await browser.newContext();
    const kitchen = await kitchenContext.newPage();

    try {
      await prepareOrder(page);
      const reference = await placeOrder(page);

      let mode: "duplicate" | "fail" | "live" = "duplicate";
      await kitchen.route(/\/api\/v1\/workspace\/alerts(?:\?|$)/, async route => {
        if (mode === "fail") {
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: "unavailable" }),
          });
          return;
        }
        const resp = await route.fetch();
        const json = (await resp.json()) as { alerts: KitchenAlert[]; server_time: string };
        const alerts = mode === "duplicate" ? [...json.alerts, ...json.alerts] : json.alerts;
        await route.fulfill({
          response: resp,
          body: JSON.stringify({ ...json, alerts }),
        });
      });

      await openKitchen(kitchen);
      const grantId = await activeGrantId(kitchen);
      const order = await findOrderByReference(kitchen, grantId, reference);
      expect(order).toBeTruthy();

      const alertSelector = `[data-alert-id="new-order:${order!.id}"]`;
      await expect(kitchen.locator(alertSelector)).toHaveCount(1);
      await expect(kitchenOrderCard(kitchen, reference)).toBeVisible();

      // Alert delivery fails with 503; queue stays visible and manual Refresh still loads orders.
      mode = "fail";
      await kitchenQueue(kitchen).getByRole("button", { name: "Refresh", exact: true }).click();
      await expect(kitchen.getByText("Live alerts delayed. Use Refresh to check orders.")).toBeVisible();
      await expect(kitchenOrderCard(kitchen, reference)).toBeVisible();

      // Restoring delivery clears the delayed notice on refresh.
      mode = "live";
      await kitchenQueue(kitchen).getByRole("button", { name: "Refresh", exact: true }).click();
      await expect(kitchen.getByText("Live alerts delayed. Use Refresh to check orders.")).toHaveCount(0);
      await expect(kitchen.locator(alertSelector)).toHaveCount(1);
    } finally {
      await kitchenContext.close();
    }
  });
});
