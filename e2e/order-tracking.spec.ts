import { expect, test } from "@playwright/test";

const id = "e2988bad-1ba3-462e-9eae-f61724c4ce38";
const detail = `/en/orders/${id}`;
const api = `**/api/v1/account/orders/${id}`;

function event(id: number, event_type: string, from_status: string, to_status: string) {
  return { id, event_type, from_status, to_status, created_at: "2026-06-14T14:05:00Z" };
}

const preparing = event(1, "stage_preparing", "accepted", "preparing");
const ready = event(2, "stage_ready", "preparing", "ready");
const pickup = event(3, "picked_up", "ready", "out_for_delivery");
const order = {
  id, reference: "BB-432", restaurant_name: { en: "Cafe" }, lines: [],
  destination: { address: "Main Street" }, prep_time_minutes: null,
  currency: "USD", total: "15.00", subtotal: "15.00", fee: "0.00", discount: "0.00",
  order_status: "out_for_delivery", delivery_status: "picked_up", payment_status: "paid",
  timeline: [preparing, ready, pickup],
};

test("shows confirmed milestones once without GPS and refreshes after reconnect", async ({ page }) => {
  let current = { ...order, order_status: "ready", delivery_status: "assigned", timeline: [preparing, ready] };
  await page.route(api, route => route.fulfill({ json: current }));
  await page.goto(detail);
  const timeline = page.getByRole("region", { name: "Timeline" }).locator("strong");
  await expect(timeline).toHaveText(["Preparing", "Ready for pickup"]);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByText("Showing last confirmed status")).toBeVisible();
  await expect(timeline).toHaveText(["Preparing", "Ready for pickup"]);
  current = { ...order, timeline: [preparing, ready, pickup, pickup] };
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(timeline).toHaveText(["Preparing", "Ready for pickup", "Picked up"]);
  await expect(page.getByText("Showing last confirmed status")).toHaveCount(0);
});

for (const [outcome, label] of [
  ["failed", "Delivery failed"], ["cancelled", "Cancelled"], ["delivered", "Delivered"],
]) {
  test(`polls until confirmed ${outcome} and then stops`, async ({ page }) => {
    await page.clock.install();
    let outcomeConfirmed = false;
    let reads = 0;
    await page.route(api, route => {
      reads++;
      return route.fulfill({ json: outcomeConfirmed ? {
        ...order,
        order_status: outcome,
        delivery_status: outcome,
        timeline: [...order.timeline, event(4, outcome, "out_for_delivery", outcome)],
      } : order });
    });
    await page.goto(detail);
    const timeline = page.getByRole("region", { name: "Timeline" }).locator("strong");
    await expect(timeline.last()).toHaveText("Picked up");
    outcomeConfirmed = true;
    await page.clock.fastForward(16_000);
    await expect(timeline).toHaveText(["Preparing", "Ready for pickup", "Picked up", label]);
    const finalReads = reads;
    await page.clock.fastForward(31_000);
    await page.waitForLoadState("networkidle");
    expect(reads).toBe(finalReads);
  });
}

test("expires stale GPS, hides it on disconnect, and clears the order if access is lost", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-06-14T14:05:10Z") });
  let recorded_at = "2026-06-14T14:04:20Z";
  let denied = false;
  await page.route(api, route => route.fulfill(denied
    ? { status: 404, json: { error: "order_not_found" } }
    : { json: { ...order, driver_location: { latitude: 31.5, longitude: 34.45, recorded_at } } }));
  await page.goto(detail);
  const position = page.getByText("31.5, 34.45");
  await expect(position).toBeVisible();
  await expect(page.getByText(/^Updated /).locator("time")).toHaveAttribute("datetime", recorded_at);
  await page.clock.fastForward(11_000);
  await expect(position).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Timeline" })).toContainText("Picked up");
  recorded_at = "2026-06-14T14:05:20Z";
  await page.clock.fastForward(5_000);
  await expect(position).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(position).toHaveCount(0);
  denied = true;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByRole("heading", { name: "Order not found" })).toBeVisible();
  await expect(position).toHaveCount(0);
  await expect(page.getByText(order.reference)).toHaveCount(0);
});
