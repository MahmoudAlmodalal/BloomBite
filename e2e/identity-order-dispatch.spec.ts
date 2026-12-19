import { expect, test } from "@playwright/test";
import { authenticator, button, signIn } from "./identity-helpers";
import { fixture, placeOrder, prepareOrder, setCart } from "./order-helpers";
import { acceptOrder, kitchenOrderCard, openKitchen } from "./order-kitchen";

test("kitchen updates appear only in the dispatch queue selected at checkout", async ({ page, browser }) => {
  const kitchen = await browser.newPage();
  const manager = await browser.newPage();
  const ops = await browser.newPage();
  try {
    await prepareOrder(page);
    const platformOrder = await placeOrder(page);
    await fixture(page, "quote-merchant");
    await setCart(page, 2);
    await page.goto("/en/checkout");
    await button(page, "Review quote").click();
    const merchantOrder = await placeOrder(page);
    await fixture(page, "quote-reset");

    await openKitchen(kitchen);
    await expect(kitchen.getByRole("region", { name: "Merchant dispatch" })).toHaveCount(0);
    await acceptOrder(kitchen, platformOrder);
    await acceptOrder(kitchen, merchantOrder);

    await signIn(manager, "quote-manager@example.test");
    await button(manager, "Restaurant · Quote Cafe").click();
    const queue = manager.getByRole("region", { name: "Merchant dispatch" });
    const trip = queue.getByRole("listitem").filter({ hasText: merchantOrder });
    await expect(trip).toContainText("Accepted");
    await expect(queue).not.toContainText(platformOrder);

    await signIn(ops, "dispatch@example.test");
    await button(ops, "Platform").click();
    await button(ops, "Set up authenticator").click();
    await ops.getByLabel("Authenticator code").fill(authenticator(await ops.locator("code").innerText()));
    await button(ops, "Verify and enter").click();
    await ops.getByRole("link", { name: "Staff console" }).click();
    await ops.getByRole("link", { name: "Dispatch", exact: true }).click();
    const platformTrip = ops.getByRole("article").filter({ hasText: platformOrder });
    await expect(platformTrip).toContainText("Quote Cafe");
    await expect(platformTrip).toContainText("Accepted");
    await expect(ops.getByRole("main")).not.toContainText(merchantOrder);

    await expect(trip.getByRole("option", { name: /Platform rider/ })).toHaveCount(0);
    await trip.getByLabel("Driver").selectOption({ index: 1 });
    await trip.getByRole("button", { name: "Offer trip" }).click();
    await expect(trip).toContainText("Cafe rider");
    await expect(trip).toContainText("Offered until");

    for (const reference of [merchantOrder, platformOrder]) {
      const card = kitchenOrderCard(kitchen, reference);
      await card.getByRole("button", { name: "Start preparing" }).click();
      await card.getByRole("button", { name: "Mark ready for pickup" }).click();
      await expect(card).toContainText("Ready for pickup");
    }
    // Leave both dispatch sessions open through the next automatic refresh.
    await Promise.all([
      expect(trip).toContainText("Ready for pickup", { timeout: 20_000 }),
      expect(platformTrip).toContainText("Ready for pickup", { timeout: 20_000 }),
    ]);

    await expect(platformTrip.getByRole("option", { name: /Cafe rider/ })).toHaveCount(0);
    await platformTrip.getByLabel("Driver").selectOption({ index: 1 });
    await platformTrip.getByRole("button", { name: "Offer trip" }).click();
    await expect(platformTrip).toContainText("Platform rider");
    await expect(platformTrip).toContainText("Offered until");

    for (const card of [trip, platformTrip]) {
      await card.getByRole("button", { name: "Withdraw" }).click();
      await expect(card).not.toContainText("Offered until");
    }
  } finally {
    await Promise.all([kitchen.close(), manager.close(), ops.close(), fixture(page, "quote-reset")]);
  }
});
