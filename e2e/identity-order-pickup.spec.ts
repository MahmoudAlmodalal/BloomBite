import { expect, test } from "@playwright/test";
import { button, signIn } from "./identity-helpers";
import { csrfPost, fixture, placeOrder, prepareOrder } from "./order-helpers";
import { acceptOrder, kitchenOrderCard, openKitchen } from "./order-kitchen";

test("kitchen handoff updates the customer's order in a separate session", async ({ page, browser }) => {
  const kitchen = await browser.newPage();
  const manager = await browser.newPage();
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
    const { cash_due, currency } = await driverTrip();
    expect(currency).toBe("ILS");
    expect(cash_due).toMatch(/^\d+\.\d{2}$/);
    const proof = { ...assignment, code: await deliveryCode.innerText(), cash_collected: cash_due };
    for (let attempt = 0; attempt < 2; attempt++) {
      expect((await csrfPost(driver, "delivery/complete", proof)).status()).toBe(200);
    }
    expect(await driverTrip()).toBeUndefined();
    await button(page, "Refresh").click();
    await expect(receipt).toContainText("Delivered");
    await expect(receipt).toContainText("Paid");
    await expect(deliveryCode).toHaveCount(0);
  } finally {
    await Promise.all([driver.close(), manager.close(), kitchen.close(), fixture(page, "quote-reset")]);
  }
});
