import { expect, test, type Page } from "@playwright/test";
import { button } from "./identity-helpers";
import { fetchOrdersList, fixture, prepareOrder, receiptId, setCart } from "./order-helpers";

async function electronicCheckout(page: Page) {
  await prepareOrder(page);
  await fixture(page, "payments-mixed");
  await fixture(page, "simulator-on");
  await button(page, "Refresh quote").click();
  await button(page, "Review quote").click();
  await page.getByRole("radio", { name: /Electronic payment/ }).check();
}

async function hosted(page: Page, action: string) {
  const popup = page.waitForEvent("popup");
  await page.getByRole("link", { name: "Continue payment" }).click();
  const provider = await popup;
  await expect(provider).toHaveURL(/\/payments\/simulator\/[a-f0-9-]{36}\?lang=en&theme=light$/);
  await expect(provider.getByRole("heading", { name: "Payment simulator" })).toBeVisible();
  await Promise.all([
    provider.waitForResponse(response => response.request().method() === "POST" && response.url().endsWith("/session") && response.ok()),
    button(provider, action).click(),
  ]);
  await provider.close();
  await button(page, "Check payment status").click();
}

test.afterEach(async ({ page }) => {
  await fixture(page, "simulator-off");
  await fixture(page, "quote-reset");
});

test("hosted payment rechecks an uncertain write without replay and supports rollback", async ({ page }) => {
  await electronicCheckout(page);
  await button(page, "Place order").click();
  const link = page.getByRole("link", { name: "Continue payment" });
  await expect(link).toBeVisible();
  const href = (await link.getAttribute("href"))!;
  const provider = await page.context().newPage();
  const requests: string[] = [];
  await provider.route("**/api/v1/payments/simulator/*/session", async route => {
    const method = route.request().method();
    requests.push(method);
    if (method === "POST") {
      await route.fetch();
      return route.abort("failed");
    }
    return route.continue();
  });
  await provider.goto(href);
  await button(provider, "Approve").click();
  await button(provider, "Check attempt").click();
  await expect(provider.getByText("Approved", { exact: true })).toBeVisible();
  await expect(button(provider, "Approve")).toHaveCount(0);
  expect(requests).toEqual(["GET", "POST", "GET"]);
  await provider.reload();
  await expect(provider.getByText("Approved", { exact: true })).toBeVisible();
  await fixture(page, "simulator-off");
  await provider.reload();
  await expect(provider.getByRole("main").getByRole("alert")).toContainText("Payment attempt unavailable");
  await provider.goto(href);
  await expect(provider).toHaveURL(new URL(href, page.url()).href);
  await expect(provider.getByRole("heading", { name: "Payment simulator" })).toBeVisible();
  await provider.close();
  await button(page, "Check payment status").click();
  await expect(page.getByText("Paid", { exact: true })).toBeVisible();
});

test("resumes a pending hosted payment from order history and confirms the receipt", async ({ page }) => {
  await electronicCheckout(page);
  await button(page, "Place order").click();
  await expect(page.getByRole("link", { name: "Continue payment" })).toBeVisible();
  const id = receiptId(page);
  await page.goto("/en/orders");
  const card = page.getByRole("article").filter({ has: page.locator(`a[href="/en/orders/${id}"]`) });
  await expect(card).toBeVisible();
  await expect(card.getByRole("button", { name: "Reorder" })).toHaveCount(0);
  await card.getByRole("link").click();
  await expect(page.getByRole("heading", { name: "Order details" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Continue payment" })).toBeVisible();
  await expect(page.getByRole("main").getByText("Payment pending")).toBeVisible();
  await expect(button(page, "Cash on delivery")).toHaveCount(0);
  await expect(button(page, "Reorder")).toHaveCount(0);
  await hosted(page, "Approve");
  await expect(page.getByRole("main").getByText("Paid", { exact: true })).toBeVisible();
  await expect(page.getByText("Awaiting restaurant acceptance", { exact: true }).first()).toBeVisible();
  const orders = (await fetchOrdersList(page)).filter(order => order.id === id);
  expect(orders).toMatchObject([{ payment_status: "paid" }]);
  await button(page, "Cancel order").click();
  await expect(page.getByText(/Electronic refund.*Completed/)).toContainText(orders[0].total);
  await page.reload();
  await expect(page.getByText(/Electronic refund.*Completed/)).toHaveCount(1);
});

test("shows customer-safe refund progress on receipts and history after reopening", async ({ page }) => {
  await prepareOrder(page);
  await button(page, "Place order").click();
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible();
  const id = receiptId(page);
  const order = (await fetchOrdersList(page)).find(item => item.id === id)!;
  let result = { kind: "cash", status: "failed", amount: "3.50", currency: "ILS", created_at: order.created_at };
  const receipt = () => ({
    ...order,
    order_status: "delivered",
    payment_method: result.kind === "cash" ? "cash_on_delivery" : "electronic",
    payment_status: result.status === "completed" ? "refunded" : result.status === "partial" ? "partially_refunded" : "paid",
    returns: [result],
  });
  await page.route(`**/api/v1/account/orders/${id}`, route => route.fulfill({ json: receipt() }));
  await page.route("**/api/v1/account/orders?scope=all", route => route.fulfill({ json: { orders: [receipt()] } }));
  await page.reload();
  await expect(page.getByText(/Cash reimbursement.*Failed/)).toContainText("3.50 ILS");
  await expect(page.getByText(/Contact support/)).toBeVisible();
  result = { ...result, kind: "electronic", status: "pending", amount: order.total };
  await page.goto("/en/orders");
  await expect(page.getByText(/Electronic refund.*Pending/)).toContainText(order.total);
  result = { ...result, status: "partial", amount: "7.00" };
  await page.locator(`a[href="/en/orders/${id}"]`).click();
  await expect(page.getByText(/Electronic refund.*Partially refunded/)).toContainText("7.00 ILS");
  result = { ...result, status: "completed", amount: order.total };
  await page.reload();
  await expect(page.getByText(/Electronic refund.*Completed/)).toContainText(order.total);
});

test("decline allows one cash replacement without losing the order or notes", async ({ page }) => {
  await electronicCheckout(page);
  await page.getByLabel("Order / kitchen notes (optional)").fill("Ring twice");
  await button(page, "Place order").click();
  await expect(page.getByRole("link", { name: "Continue payment" })).toBeVisible();
  const id = receiptId(page);
  await hosted(page, "Decline");
  await expect(page.getByText("Payment failed", { exact: true })).toBeVisible();
  const second = await page.context().newPage();
  await second.goto(page.url());
  await expect(button(second, "Cash on delivery")).toBeVisible();
  await Promise.all([page, second].map(tab => button(tab, "Cash on delivery").click()));
  await expect.poll(async () => (await fetchOrdersList(page)).find(row => row.id === id)?.payment_status).toBe("cash_due");
  await second.close();
  await page.reload();
  await expect(page.getByText("Cash due on delivery")).toBeVisible();
  await expect(page.getByRole("main").getByText("Ring twice", { exact: true })).toBeVisible();
  expect(receiptId(page)).toBe(id);
  expect((await fetchOrdersList(page)).filter(order => order.id === id)).toMatchObject([
    { payment_status: "cash_due", order_status: "awaiting_acceptance" },
  ]);
});

test("a delayed capture can be checked and refunded after cancellation", async ({ page }) => {
  await electronicCheckout(page);
  await button(page, "Place order").click();
  const link = page.getByRole("link", { name: "Continue payment" });
  await expect(link).toBeVisible();
  const id = receiptId(page);
  const provider = await page.request.post((await link.getAttribute("href"))!, { form: { action: "delay" } });
  expect(provider.ok()).toBeTruthy();
  await page.goto(`/en/orders/${id}`);
  await expect(button(page, "Cancel order")).toBeVisible();
  await button(page, "Cancel order").click();
  await expect(link).toHaveCount(0);
  await page.reload();
  await button(page, "Check payment status").click();
  await expect(page.getByText(/Electronic refund.*Completed/)).toBeVisible();
  await expect(link).toHaveCount(0);
});

test("timeout and delayed confirmation resume the same hosted session", async ({ page }) => {
  await electronicCheckout(page);
  await button(page, "Place order").click();
  const link = page.getByRole("link", { name: "Continue payment" });
  await expect(link).toBeVisible();
  const url = await link.getAttribute("href");
  await hosted(page, "Timeout");
  await page.reload();
  await expect(link).toHaveAttribute("href", url!);
  await expect(button(page, "Cash on delivery")).toHaveCount(0);
  await hosted(page, "Delay");
  await expect(page.getByText("Paid", { exact: true })).toBeVisible();
});

test("saves a masked method during authorization, reuses it and removes it from the account", async ({ page }) => {
  await electronicCheckout(page);
  await page.getByLabel("Save this payment method").check({ timeout: 5000 });
  await button(page, "Place order").click();
  await hosted(page, "Approve");
  await expect(page.getByText("Paid", { exact: true })).toBeVisible();

  await setCart(page, 2);
  await page.goto("/en/checkout");
  await button(page, "Review quote").click();
  await page.getByRole("radio", { name: /Electronic payment/ }).check();
  await page.getByLabel("Use •••• 4242").check();
  const submission = page.waitForRequest(request =>
    request.method() === "POST" && request.url().endsWith("/account/orders"));
  await button(page, "Place order").click();
  expect((await submission).postDataJSON().saved_method_id).toBeTruthy();
  await hosted(page, "Approve");
  await expect(page.getByText("Paid", { exact: true })).toBeVisible();

  await page.goto("/en/account");
  await button(page, "Remove •••• 4242").click();
  await expect(page.getByText("No saved payment methods")).toBeVisible();
  await page.reload();
  await expect(page.getByText("No saved payment methods")).toBeVisible();
  await fixture(page, "quote-reset");
  const unsupported = page.waitForResponse(response => response.url().endsWith("/account/payment-methods"));
  await page.reload();
  expect((await (await unsupported).json()).supported).toBe(false);
  await expect(page.getByText("Saved payment methods", { exact: true })).toHaveCount(0);
});
