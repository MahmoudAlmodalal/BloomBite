import { expect, test } from "@playwright/test";
import { authenticator, button, signIn } from "./identity-helpers";
import { csrfPost, fixture, placeOrder, prepareOrder } from "./order-helpers";
import { acceptOrder, kitchenOrderCard, openKitchen } from "./order-kitchen";

test("kitchen handoff updates the customer's order in a separate session", async ({ page, browser }) => {
  const kitchen = await browser.newPage();
  const manager = await browser.newPage();
  const ops = await browser.newPage();
  const driver = await browser.newPage();
  try {
    await prepareOrder(page);
    await fixture(page, "quote-merchant");
    await page.reload();
    await button(page, "Review quote").click();
    const reference = await placeOrder(page);
    await openKitchen(kitchen);
    const card = kitchenOrderCard(kitchen, reference);
    await card.getByLabel("Pickup address").fill("42 Olive Street");
    await acceptOrder(kitchen, reference);

    await signIn(manager, "quote-manager@example.test");
    await button(manager, "Restaurant · Quote Cafe").click();
    const queue = manager.getByRole("region", { name: "Merchant dispatch" });
    const trip = queue.getByRole("listitem").filter({ hasText: reference });
    await trip.getByLabel("Driver").selectOption({ index: 1 });
    await trip.getByRole("button", { name: "Offer trip" }).click();
    await expect(trip).toContainText("Offered until");

    const login = await csrfPost(driver, "auth/login", {
      email: "cafe-rider@example.test",
      password: process.env.BB02_PASSWORD,
      workspace: "driver",
    });
    expect(login.status()).toBe(200);
    const { grant_id } = await login.json();
    async function driverTrip() {
      const inbox = await driver.request.get(`/api/v1/delivery/driver?grant_id=${grant_id}`);
      expect(inbox.status()).toBe(200);
      return (await inbox.json()).trips.find((item: { reference: string }) => item.reference === reference);
    }
    const assignment = { grant_id, offer_id: (await driverTrip()).offer_id };
    expect((await csrfPost(driver, "delivery/offers", { ...assignment, action: "accept" })).ok()).toBe(true);

    expect((await driverTrip()).pickup_address).toBe("42 Olive Street");
    await card.getByRole("button", { name: "Start preparing" }).click();
    await card.getByRole("button", { name: "Mark ready for pickup" }).click();
    const secret = card.getByText(/^\d{6}$/);
    await expect(secret).toBeVisible();
    const code = await secret.innerText();
    const pickup = await csrfPost(driver, "delivery/pickup", { ...assignment, code });
    expect(pickup.status()).toBe(200);
    await expect(card).toContainText("Out for delivery", { timeout: 20_000 });
    await expect(card).toContainText("Picked up");
    await expect(secret).toHaveCount(0);

    await page.goto("/en/orders");
    await page.getByRole("link").filter({ has: page.getByText(reference, { exact: true }) }).click();
    const receipt = page.getByRole("main");
    await expect(receipt).toContainText("Out for delivery");
    await expect(receipt).toContainText("Picked up");
    await expect(receipt).not.toContainText("Pickup code");
    const deliveryCode = receipt.getByText(/^\d{6}$/);
    await expect(deliveryCode).toBeVisible();
    const { cash_due, currency, attempt } = await driverTrip();
    const position = {
      ...assignment, attempt, latitude: 31.52, longitude: 34.45,
      recorded_at: new Date().toISOString(),
    };
    expect((await csrfPost(driver, "delivery/location", position)).status()).toBe(200);
    await button(page, "Refresh").click();
    await expect(receipt).toContainText("31.52, 34.45");
    expect(currency).toBe("ILS");
    expect(cash_due).toMatch(/^\d+\.\d{2}$/);
    const proof = { ...assignment, code: await deliveryCode.innerText(), cash_collected: cash_due };

    const report = {
      ...assignment, attempt, reason: "cash_discrepancy", details: "Customer offered less",
      cash_offered: "12.50",
    };
    const first = await csrfPost(driver, "delivery/cases", report);
    expect(first.ok()).toBe(true);
    expect(await (await csrfPost(driver, "delivery/cases", report)).json()).toEqual(await first.json());
    expect((await csrfPost(driver, "delivery/complete", proof)).status()).toBe(409);
    await button(page, "Refresh").click();
    const status = page.getByRole("region", { name: "Status" });
    await expect(status).toContainText("Delivery under review");
    await expect(receipt).not.toContainText("31.52, 34.45");
    await expect(deliveryCode).toHaveCount(0);
    await expect(receipt).not.toContainText(report.details);

    await signIn(ops, "cases@example.test");
    await button(ops, "Platform").click();
    await button(ops, "Set up authenticator").click();
    await ops.getByLabel("Authenticator code").fill(authenticator(await ops.locator("code").innerText()));
    await button(ops, "Verify and enter").click();
    await ops.getByRole("link", { name: "Staff console" }).click();
    await ops.getByRole("link", { name: "Orders", exact: true }).click();
    const row = ops.getByRole("article").filter({ hasText: reference });
    await expect(row).toContainText(report.details);
    await row.getByRole("combobox").selectOption("approve_cash");
    await row.getByLabel("Internal reason for decision").fill("Service credit");
    await row.getByRole("checkbox").check();
    await row.getByRole("button", { name: "Record decision" }).click();
    await expect(row).toHaveCount(0);
    await button(page, "Refresh").click();
    await expect(status).toContainText("Approved cash amount 12.50 ILS");
    await expect(receipt).not.toContainText("31.52, 34.45");
    expect((await csrfPost(driver, "delivery/location", position)).status()).toBe(409);
    await expect(receipt).not.toContainText("Service credit");
    await expect(deliveryCode).toBeVisible();
    expect((await driverTrip()).cash_due).toBe(report.cash_offered);
    proof.code = await deliveryCode.innerText();
    proof.cash_collected = report.cash_offered;
    for (let retry = 0; retry < 2; retry++) {
      expect((await csrfPost(driver, "delivery/complete", proof)).status()).toBe(200);
    }
    expect(await driverTrip()).toBeUndefined();
    await button(page, "Refresh").click();
    await expect(receipt).toContainText("Delivered");
    await expect(receipt).toContainText("Paid");
    await expect(receipt).not.toContainText("Driver location");
    await expect(deliveryCode).toHaveCount(0);
  } finally {
    await Promise.all([ops.close(), driver.close(), manager.close(), kitchen.close(), fixture(page, "quote-reset")]);
  }
});
