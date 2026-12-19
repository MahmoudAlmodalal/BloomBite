import { expect, test, type Page } from "@playwright/test";
import { authenticator, button, signIn } from "./identity-helpers";
import { fixture, placeOrder, prepareOrder } from "./order-helpers";
import { acceptOrder, openKitchen } from "./order-kitchen";

type OrderRecord = {
  id: string;
  reference: string;
  order_status: string;
  delivery_status: string;
  payment_status: string;
  cancellation_reason: string;
  cancellation_requested_at: string | null;
  cancellation_request_reason: string;
  timeline?: Array<{
    event_type: string;
    from_status: string;
    to_status: string;
    actor_role: string;
    reason: string;
  }>;
};

async function csrfPost(page: Page, path: string, data: object) {
  const csrf = await (await page.request.get("/api/v1/auth/csrf")).json();
  return page.request.post(`/api/v1/${path}`, {
    headers: { "X-CSRFToken": csrf.csrfToken },
    data,
  });
}

async function fetchOrderByReference(page: Page, reference: string): Promise<OrderRecord> {
  const listRes = await page.request.get("/api/v1/account/orders?scope=all");
  expect(listRes.ok()).toBe(true);
  const { orders } = (await listRes.json()) as { orders: OrderRecord[] };
  const match = orders.find(order => order.reference === reference);
  expect(match, `Order ${reference} should exist`).toBeTruthy();

  const detailRes = await page.request.get(`/api/v1/account/orders/${encodeURIComponent(match!.id)}`);
  expect(detailRes.ok()).toBe(true);
  return (await detailRes.json()) as OrderRecord;
}

async function openCustomerOrderDetail(page: Page, reference: string): Promise<OrderRecord> {
  const order = await fetchOrderByReference(page, reference);
  await page.goto(`/en/orders/${encodeURIComponent(order.id)}`);
  await expect(page.getByText(reference, { exact: true })).toBeVisible();
  return order;
}

async function kitchenGrantId(page: Page): Promise<string> {
  const ordersResponse = await page.waitForResponse(res => {
    const url = new URL(res.url());
    return (
      res.request().method() === "GET" &&
      url.pathname === "/api/v1/workspace/orders" &&
      url.searchParams.has("grant_id")
    );
  });
  const grantId = new URL(ordersResponse.url()).searchParams.get("grant_id");
  expect(grantId).toBeTruthy();
  return grantId!;
}

test.describe("customer order cancellation and post-acceptance requests", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("cancels an awaiting_acceptance order directly and blocks kitchen acceptance", async ({
    page,
    browser,
  }) => {
    await prepareOrder(page);
    const reference = await placeOrder(page);
    const order = await openCustomerOrderDetail(page, reference);

    const reason = `Changed plans ${reference}`;
    await page.getByLabel("Reason (optional)", { exact: true }).fill(reason);
    const cancelResPromise = page.waitForResponse(
      res =>
        res.request().method() === "POST" &&
        new URL(res.url()).pathname === `/api/v1/account/orders/${order.id}/cancel`,
    );
    await button(page, "Cancel order").click();
    const cancelRes = await cancelResPromise;
    expect(cancelRes.status()).toBe(200);

    await expect(page.getByRole("region", { name: "Status" })).toContainText("Cancelled");
    await expect(page.getByRole("region", { name: "Status" })).toContainText(
      "Cash due on delivery",
    );
    await expect(page.getByRole("region", { name: "Timeline" }).getByText(reason, { exact: true })).toBeVisible();
    await expect(button(page, "Cancel order")).toHaveCount(0);

    const updated = await fetchOrderByReference(page, reference);
    expect(updated.order_status).toBe("cancelled");
    expect(updated.delivery_status).toBe("cancelled");
    expect(updated.payment_status).toBe("cash_due");
    expect(updated.cancellation_reason).toBe(reason);
    expect(
      updated.timeline?.some(
        event =>
          event.event_type === "cancelled" &&
          event.actor_role === "customer" &&
          event.to_status === "cancelled" &&
          event.reason === reason,
      ),
    ).toBe(true);

    const kitchenContext = await browser.newContext();
    try {
      const kitchenPage = await kitchenContext.newPage();
      const grantIdPromise = kitchenGrantId(kitchenPage);
      await openKitchen(kitchenPage);
      const grantId = await grantIdPromise;

      const blockedAccept = await csrfPost(kitchenPage, `workspace/orders/${order.id}/accept`, {
        grant_id: Number(grantId),
        prep_time_minutes: 20,
      });
      expect(blockedAccept.status()).toBe(409);
      const blockedBody = await blockedAccept.json();
      expect(blockedBody.error).toBe("invalid_transition");
      expect(blockedBody.order_status).toBe("cancelled");

      await button(kitchenPage, "Past").click();
      const card = kitchenPage.locator("li", { hasText: reference }).first();
      await expect(card).toBeVisible();
      await expect(card).toContainText("Cancelled");
      await expect(card.getByRole("button", { name: "Accept", exact: true })).toHaveCount(0);
    } finally {
      await kitchenContext.close();
    }
  });

  test("resolves cross-session customer cancel vs kitchen accept race with one winner", async ({
    page,
    browser,
  }) => {
    await prepareOrder(page);
    const reference = await placeOrder(page);
    const order = await openCustomerOrderDetail(page, reference);

    const cancelReason = `Race cancel ${reference}`;
    await page.getByLabel("Reason (optional)", { exact: true }).fill(cancelReason);
    await expect(button(page, "Cancel order")).toBeEnabled();

    const kitchenContext = await browser.newContext();
    try {
      const kitchenPage = await kitchenContext.newPage();
      await openKitchen(kitchenPage);
      const kitchenCard = kitchenPage.locator("li", { hasText: reference }).first();
      await expect(kitchenCard).toBeVisible();
      const kitchenAcceptButton = kitchenCard.getByRole("button", { name: "Accept", exact: true });
      await expect(kitchenAcceptButton).toBeEnabled();

      const cancelResponsePromise = page.waitForResponse(
        res =>
          res.request().method() === "POST" &&
          new URL(res.url()).pathname === `/api/v1/account/orders/${order.id}/cancel`,
      );
      const acceptResponsePromise = kitchenPage.waitForResponse(
        res =>
          res.request().method() === "POST" &&
          new URL(res.url()).pathname === `/api/v1/workspace/orders/${order.id}/accept`,
      );

      await Promise.all([button(page, "Cancel order").click(), kitchenAcceptButton.click()]);
      const [cancelResponse, acceptResponse] = await Promise.all([
        cancelResponsePromise,
        acceptResponsePromise,
      ]);

      const statuses = [cancelResponse.status(), acceptResponse.status()].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      const finalOrder = await fetchOrderByReference(page, reference);

      if (cancelResponse.status() === 200) {
        expect(finalOrder.order_status).toBe("cancelled");
        await expect(page.getByRole("region", { name: "Status" })).toContainText("Cancelled");
        await expect(kitchenCard).toHaveCount(0);
        await button(kitchenPage, "Past").click();
        const pastCard = kitchenPage.locator("li", { hasText: reference }).first();
        await expect(pastCard).toContainText("Cancelled");
        await expect(pastCard.getByRole("button", { name: "Accept", exact: true })).toHaveCount(0);
      } else {
        expect(finalOrder.order_status).toBe("accepted");
        await expect(page.getByRole("main").getByRole("alert")).toContainText(
          "This order was just updated. Please review its latest status.",
        );
        await expect(page.getByRole("region", { name: "Status" })).toContainText("Accepted");
        await expect(button(page, "Request cancellation")).toBeVisible();
      }
    } finally {
      await kitchenContext.close();
    }
  });

  test("routes reasoned post-acceptance cancellation request to operations without changing status", async ({
    page,
    browser,
  }) => {
    await prepareOrder(page);
    const reference = await placeOrder(page);
    const order = await openCustomerOrderDetail(page, reference);

    const kitchenContext = await browser.newContext();
    try {
      const kitchenPage = await kitchenContext.newPage();
      await openKitchen(kitchenPage);
      await acceptOrder(kitchenPage, reference);

      await button(page, "Refresh").click();
      await expect(page.getByRole("region", { name: "Status" })).toContainText("Accepted");
      await expect(button(page, "Cancel order")).toHaveCount(0);
      await expect(button(page, "Request cancellation")).toBeVisible();

      const blockedDirectCancel = await csrfPost(page, `account/orders/${order.id}/cancel`, {
        reason: "Trying direct cancel after accept",
      });
      expect(blockedDirectCancel.status()).toBe(409);
      const blockedBody = await blockedDirectCancel.json();
      expect(blockedBody.error).toBe("invalid_transition");
      expect(blockedBody.order_status).toBe("accepted");

      await page.getByLabel("Reason (required)", { exact: true }).fill("   ");
      await button(page, "Request cancellation").click();
      await expect(page.getByRole("main").getByRole("alert")).toContainText(
        "Please enter a reason for your cancellation request.",
      );

      const reason = `Delivery window no longer works ${reference}`;
      await page.getByLabel("Reason (required)", { exact: true }).fill(reason);
      const requestResPromise = page.waitForResponse(
        res =>
          res.request().method() === "POST" &&
          new URL(res.url()).pathname === `/api/v1/account/orders/${order.id}/cancel-request`,
      );
      await button(page, "Request cancellation").click();
      const requestRes = await requestResPromise;
      expect(requestRes.status()).toBe(200);

      await expect(
        page.getByRole("heading", { name: "Cancellation request submitted" }),
      ).toBeVisible();
      await expect(page.getByRole("region", { name: "Timeline" }).getByText(reason, { exact: true })).toBeVisible();
      await expect(page.getByRole("region", { name: "Status" })).toContainText("Accepted");
      await expect(page.getByRole("region", { name: "Status" })).toContainText(
        "Cash due on delivery",
      );

      const updated = await fetchOrderByReference(page, reference);
      expect(updated.order_status).toBe("accepted");
      expect(updated.payment_status).toBe("cash_due");
      expect(updated.cancellation_requested_at).toBeTruthy();
      expect(updated.cancellation_request_reason).toBe(reason);
      expect(
        updated.timeline?.some(
          event =>
            event.event_type === "cancellation_requested" &&
            event.actor_role === "customer" &&
            event.from_status === "accepted" &&
            event.to_status === "accepted" &&
            event.reason === reason,
        ),
      ).toBe(true);

      const duplicateReq = await csrfPost(page, `account/orders/${order.id}/cancel-request`, {
        reason: "Duplicate request",
      });
      expect(duplicateReq.status()).toBe(409);
      expect((await duplicateReq.json()).error).toBe("cancellation_already_requested");

      await button(kitchenPage, "Refresh").click();
      const kitchenCard = kitchenPage.locator("li", { hasText: reference }).first();
      await expect(kitchenCard).toBeVisible();
      await expect(kitchenCard).toContainText("Accepted");
      await expect(kitchenCard).toContainText("Cancellation requested (routed to operations)");
      await expect(kitchenCard).toContainText(reason);

      const ops = await browser.newPage();
      try {
        await signIn(ops, "order-ops@example.test");
        await button(ops, "Platform").click();
        await button(ops, "Set up authenticator").click();
        await ops.getByLabel("Authenticator code").fill(authenticator(await ops.locator("code").innerText()));
        await button(ops, "Verify and enter").click();
        await ops.getByRole("link", { name: "Staff console" }).click();
        await ops.getByRole("link", { name: "Orders", exact: true }).click();
        const row = ops.getByRole("article").filter({ hasText: reference });
        await expect(row).toContainText(reason);
        await row.getByRole("link", { name: "Timeline" }).click();
        await expect(ops.getByRole("heading", { name: /Order timeline/ })).toContainText(reference);
        const timelineUrl = ops.url();
        expect((await page.request.get(timelineUrl)).status()).toBe(403);
        await ops.getByRole("link", { name: "Back to orders" }).click();
        await row.getByLabel("Operations cancellation reason").fill("Confirmed with the restaurant");
        await row.getByRole("button", { name: "Cancel order" }).click();
        await expect(row).toHaveCount(0);
        await ops.goto(timelineUrl);
        await expect(ops.getByRole("row").filter({ hasText: "ops_cancelled" })).toContainText(
          "Confirmed with the restaurant",
        );
        await button(page, "Refresh").click();
        const status = page.getByRole("region", { name: "Status" });
        await expect(status).toContainText("Cancelled");
        await expect(status).toContainText("Cash due on delivery");
      } finally {
        await ops.close();
      }
    } finally {
      await kitchenContext.close();
    }
  });
});
