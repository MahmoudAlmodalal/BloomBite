import { expect, test, type Page } from "@playwright/test";
import { button, signIn } from "./identity-helpers";
import { fixture, placeOrder, prepareOrder } from "./order-helpers";
import {
  acceptOrder,
  kitchenOrderCard,
  kitchenQueue,
  openKitchen,
} from "./order-kitchen";

type KitchenOrderPayload = {
  id: string;
  reference: string;
  order_status: string;
  delivery_status: string;
  payment_status: string;
};

async function postWorkspace(page: Page, path: string, data: object) {
  const csrf = await (await page.request.get("/api/v1/auth/csrf")).json();
  return page.request.post(`/api/v1/${path}`, {
    headers: { "X-CSRFToken": csrf.csrfToken },
    data,
  });
}

async function activeGrantId(page: Page): Promise<number> {
  const response = await page.request.get("/api/v1/auth/session");
  expect(response.ok()).toBe(true);
  const { grant_id: grantId } = (await response.json()) as { grant_id: number | null };
  if (typeof grantId !== "number") {
    throw new Error("Expected an active workspace grant on the session");
  }
  return grantId;
}

async function findOrderByReference(page: Page, grantId: number, reference: string): Promise<KitchenOrderPayload | undefined> {
  const response = await page.request.get(`/api/v1/workspace/orders?grant_id=${grantId}&scope=all`);
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { orders: KitchenOrderPayload[] };
  return body.orders.find(order => order.reference === reference);
}

async function openCustomerOrderByReference(page: Page, reference: string, scopeLabel?: "All" | "Current" | "Past") {
  await page.goto("/en/orders");
  if (scopeLabel) {
    await button(page, scopeLabel).click();
  }
  const cardLink = page.getByRole("link").filter({ has: page.getByText(reference, { exact: true }) });
  await expect(cardLink).toBeVisible();
  await cardLink.click();
  await expect(page.getByRole("main").getByText(reference, { exact: true })).toBeVisible();
}

test.describe("kitchen order queue and customer visibility", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("partner accepts with prep estimate, advances preparing to ready, customer sees updates, and invalid jumps are rejected", async ({ page, browser }) => {
    const note = `Extra hot ${Date.now()}`;
    await prepareOrder(page);
    await page.getByLabel("Order / kitchen notes (optional)").fill(note);
    const reference = await placeOrder(page);

    const kitchenContext = await browser.newContext();
    const kitchen = await kitchenContext.newPage();
    try {
      await openKitchen(kitchen);
      const card = kitchenOrderCard(kitchen, reference);
      await expect(card).toBeVisible();
      await expect(card).toContainText("Awaiting acceptance");
      await expect(card).toContainText("Delivery pending");
      await expect(card).toContainText("Cash due");
      await expect(card).toContainText("2× Lentil Soup");
      await expect(card).toContainText(note);
      await expect(card).toContainText("Platform delivery");
      await expect(card).toContainText("Home — 10 Olive Street");

      const prepInput = card.getByLabel("Prep time (minutes)");
      await prepInput.fill("0");
      await card.getByRole("button", { name: "Accept", exact: true }).click();
      await expect(card.getByRole("alert")).toContainText("Enter a preparation time between 1 and 240 minutes.");
      await expect(card).toContainText("Awaiting acceptance");

      await prepInput.fill("30");
      await card.getByRole("button", { name: "Accept", exact: true }).click();
      await expect(card).toContainText("Accepted");
      await expect(card).toContainText("Prep: 30 min");
      await expect(card).toContainText("Cash due");

      const grantId = await activeGrantId(kitchen);
      const order = await findOrderByReference(kitchen, grantId, reference);
      expect(order).toBeTruthy();

      const skipResp = await postWorkspace(kitchen, `workspace/orders/${order!.id}/stage`, {
        grant_id: grantId,
        status: "ready",
      });
      expect(skipResp.status()).toBe(409);
      expect((await skipResp.json()).error).toBe("invalid_transition");

      await card.getByRole("button", { name: "Start preparing", exact: true }).click();
      await expect(card).toContainText("Preparing");
      await expect(card).toContainText("Cash due");

      await card.getByRole("button", { name: "Mark ready for pickup", exact: true }).click();
      await expect(card).toContainText("Ready for pickup");
      await expect(card).toContainText("Ready for pickup. Waiting for courier dispatch.");
      await expect(card).toContainText("Cash due");

      for (const forbidden of ["out_for_delivery", "delivered"]) {
        const res = await postWorkspace(kitchen, `workspace/orders/${order!.id}/stage`, {
          grant_id: grantId,
          status: forbidden,
        });
        expect(res.status()).toBe(400);
        expect((await res.json()).error).toBe("invalid_stage");
      }

      const backResp = await postWorkspace(kitchen, `workspace/orders/${order!.id}/stage`, {
        grant_id: grantId,
        status: "preparing",
      });
      expect(backResp.status()).toBe(409);
      expect((await backResp.json()).error).toBe("invalid_transition");

      await openCustomerOrderByReference(page, reference, "Current");
      const main = page.getByRole("main");
      await expect(main).toContainText("Ready for pickup");
      await expect(main).toContainText("Estimated prep time: 30 min");
      await expect(main).toContainText("Cash due on delivery");
      await expect(main).toContainText("Accepted");
      await expect(main).toContainText("Preparing");
    } finally {
      await kitchenContext.close();
    }
  });

  test("partner must supply a decline reason, order moves to past, and customer sees decline details", async ({ page, browser }) => {
    await prepareOrder(page);
    const reference = await placeOrder(page);
    const reason = `Kitchen closing early ${Date.now()}`;

    const kitchenContext = await browser.newContext();
    const kitchen = await kitchenContext.newPage();
    try {
      await openKitchen(kitchen);
      const card = kitchenOrderCard(kitchen, reference);
      await expect(card).toBeVisible();

      await card.getByRole("button", { name: "Decline", exact: true }).click();
      await expect(card.getByRole("alert")).toContainText("Enter a decline reason before declining this order.");
      await expect(card).toContainText("Awaiting acceptance");

      await card.getByLabel("Decline reason").fill(reason);
      await card.getByRole("button", { name: "Decline", exact: true }).click();
      await expect(card).toContainText("Declined");
      await expect(card).toContainText("Delivery cancelled");
      await expect(card).toContainText(`Decline reason: ${reason}`);

      const grantId = await activeGrantId(kitchen);
      const order = await findOrderByReference(kitchen, grantId, reference);
      expect(order?.order_status).toBe("rejected");
      expect(order?.payment_status).toBe("cash_due");

      const acceptTerminal = await postWorkspace(kitchen, `workspace/orders/${order!.id}/accept`, {
        grant_id: grantId,
        prep_time_minutes: 20,
      });
      expect(acceptTerminal.status()).toBe(409);
      expect((await acceptTerminal.json()).error).toBe("invalid_transition");

      const queue = kitchenQueue(kitchen);
      await queue.getByRole("button", { name: "Past", exact: true }).click();
      const pastCard = kitchenOrderCard(kitchen, reference);
      await expect(pastCard).toBeVisible();
      await expect(pastCard).toContainText("Declined");
      await expect(pastCard).toContainText(reason);

      await openCustomerOrderByReference(page, reference, "Past");
      const main = page.getByRole("main");
      await expect(main).toContainText("Declined by restaurant");
      await expect(main).toContainText("Cancelled");
      await expect(main).toContainText(reason);
    } finally {
      await kitchenContext.close();
    }
  });

  test("enforces strict restaurant privacy and refreshes cleanly on concurrent 409 conflict", async ({ page, browser }) => {
    await prepareOrder(page);
    const reference = await placeOrder(page);

    const kitchenAContext = await browser.newContext();
    const kitchenBContext = await browser.newContext();
    const otherContext = await browser.newContext();
    const kitchenA = await kitchenAContext.newPage();
    const kitchenB = await kitchenBContext.newPage();
    const other = await otherContext.newPage();
    try {
      await openKitchen(kitchenA);
      await openKitchen(kitchenB);

      const cardA = kitchenOrderCard(kitchenA, reference);
      const cardB = kitchenOrderCard(kitchenB, reference);
      await expect(cardA).toBeVisible();
      await expect(cardB).toBeVisible();

      const grantA = await activeGrantId(kitchenA);
      const order = await findOrderByReference(kitchenA, grantA, reference);
      expect(order).toBeTruthy();

      await signIn(other, "other-owner@example.test");
      await button(other, "Restaurant · Other").click();
      await expect(kitchenQueue(other)).toBeVisible();
      const otherGrantId = await activeGrantId(other);
      expect(await findOrderByReference(other, otherGrantId, reference)).toBeUndefined();

      for (const [path, body] of [
        [`workspace/orders/${order!.id}/accept`, { grant_id: otherGrantId, prep_time_minutes: 15 }],
        [`workspace/orders/${order!.id}/decline`, { grant_id: otherGrantId, reason: "Wrong store" }],
        [`workspace/orders/${order!.id}/stage`, { grant_id: otherGrantId, status: "preparing" }],
      ] as const) {
        const res = await postWorkspace(other, path, body);
        expect(res.status()).toBe(404);
      }

      await acceptOrder(kitchenA, reference);

      await cardB.getByRole("button", { name: "Accept", exact: true }).click();
      await expect(kitchenB.getByText("This order status has changed. Queue refreshed.")).toBeVisible();
      await expect(cardB).toContainText("Accepted");
      await expect(cardB.getByRole("button", { name: "Start preparing", exact: true })).toBeVisible();
    } finally {
      await kitchenAContext.close();
      await kitchenBContext.close();
      await otherContext.close();
    }
  });
});
