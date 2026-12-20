import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { fixture, prepareOrder, setCart } from "./order-helpers";
import { acceptOrder, kitchenOrderCard, openKitchen } from "./order-kitchen";

for (const method of ["cash", "electronic"]) {
  test(`Flutter retries a dropped ${method} response and the partner receives one order`, async ({ page, browser }) => {
    test.skip(process.env.BB_LIVE_FLUTTER !== "1", "Requires the Flutter SDK");
    test.setTimeout(240_000);
    await prepareOrder(page);
    if (method === "electronic") await fixture(page, "payments-mixed");
    const output = execFileSync(
      "flutter", ["test", "--no-pub", "--reporter", "expanded", "test/order_live_test.dart"],
      {
        cwd: "mobile",
        env: { ...process.env, BB_LIVE_ORDER: "1", BB_LIVE_PAYMENT: method === "electronic" ? "1" : "0" },
        encoding: "utf8",
        timeout: 180_000,
      },
    );
    const reference = output.match(/BB_LIVE_ORDER_REF=(BB-[A-F0-9]{8})/)?.[1];
    if (!reference) throw new Error(output);
    const kitchen = await browser.newPage();
    try {
      await openKitchen(kitchen);
      await expect(kitchenOrderCard(kitchen, reference)).toHaveCount(1);
      await acceptOrder(kitchen, reference);
      await page.goto("/en/orders");
      const order = page.getByRole("link").filter({ hasText: reference });
      await expect(order).toHaveCount(1);
      await expect(order).toContainText("Accepted");
    } finally {
      await kitchen.close();
    }
  });
}

test("Flutter saves, reuses and removes a simulator method across checkouts", async ({ page }) => {
  test.skip(process.env.BB_LIVE_FLUTTER !== "1", "Requires the Flutter SDK");
  test.setTimeout(300_000);
  await prepareOrder(page);
  await fixture(page, "payments-mixed");
  for (const mode of ["save", "reuse"]) {
    if (mode === "reuse") await setCart(page, 2);
    const output = execFileSync(
      "flutter", ["test", "--no-pub", "--reporter", "expanded", "test/order_live_test.dart"],
      {
        cwd: "mobile",
        env: { ...process.env, BB_LIVE_ORDER: "1", BB_LIVE_PAYMENT: "1", BB_METHOD: mode },
        encoding: "utf8",
        timeout: 140_000,
      },
    );
    expect(output).toContain("BB_LIVE_ORDER_REF=");
  }
});

test.afterEach(async ({ page }) => {
  await fixture(page, "quote-reset");
});
