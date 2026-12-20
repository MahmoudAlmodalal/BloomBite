import { expect, type Browser, type Page } from "@playwright/test";
import { button, signIn } from "./identity-helpers";
import { csrfPost, fixture, placeOrder, prepareOrder, receiptId } from "./order-helpers";
import { acceptOrder, kitchenOrderCard, openKitchen } from "./order-kitchen";

export async function placeMerchantOrder(page: Page, email?: string) {
  await prepareOrder(page, email);
  await fixture(page, "quote-merchant");
  await page.reload();
  await button(page, "Review quote").click();
  await expect(button(page, "Place order")).toBeEnabled();
  const reference = await placeOrder(page);
  return { reference, id: receiptId(page) };
}

export async function deliverMerchantOrder(
  page: Page,
  browser: Browser,
  reference: string,
  orderId: string,
) {
  const kitchenContext = await browser.newContext();
  const managerContext = await browser.newContext();
  const driverContext = await browser.newContext();
  try {
    const kitchen = await kitchenContext.newPage();
    const manager = await managerContext.newPage();
    const driver = await driverContext.newPage();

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
    const { grant_id } = (await login.json()) as { grant_id: number };

    async function driverTrip() {
      const inbox = await driver.request.get(`/api/v1/delivery/driver?grant_id=${grant_id}`);
      expect(inbox.status()).toBe(200);
      const data = (await inbox.json()) as {
        trips: { reference: string; offer_id: string; cash_due: string }[];
      };
      return data.trips.find(item => item.reference === reference);
    }

    const offered = await driverTrip();
    expect(offered).toBeTruthy();
    const assignment = { grant_id, offer_id: offered!.offer_id };
    expect((await csrfPost(driver, "delivery/offers", { ...assignment, action: "accept" })).ok()).toBe(
      true,
    );

    await card.getByRole("button", { name: "Start preparing" }).click();
    await card.getByRole("button", { name: "Mark ready for pickup" }).click();
    const pickupSecret = card.getByText(/^\d{6}$/);
    await expect(pickupSecret).toBeVisible();
    const pickupCode = await pickupSecret.innerText();
    expect((await csrfPost(driver, "delivery/pickup", { ...assignment, code: pickupCode })).status()).toBe(
      200,
    );

    await page.goto(`/en/orders/${orderId}`);
    const receipt = page.getByRole("main");
    await expect(receipt).toContainText("Out for delivery");
    const deliverySecret = receipt.getByText(/^\d{6}$/);
    await expect(deliverySecret).toBeVisible();
    const deliveryCode = await deliverySecret.innerText();
    const active = await driverTrip();
    expect(active).toBeTruthy();
    const complete = await csrfPost(driver, "delivery/complete", {
      ...assignment,
      code: deliveryCode,
      cash_collected: active!.cash_due,
    });
    expect(complete.status()).toBe(200);
    await button(page, "Refresh").click();
    await expect(page.getByRole("region", { name: "Status" })).toContainText("Delivered");
  } finally {
    await Promise.all([kitchenContext.close(), managerContext.close(), driverContext.close()]);
  }
}
