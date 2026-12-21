import { expect, test, type Page } from "@playwright/test";
import type { LiveOrder } from "../src/lib/live-orders";
import { button, signIn } from "./identity-helpers";
import { fixture, placeOrder, prepareOrder } from "./order-helpers";
import { kitchenOrderCard, kitchenQueue } from "./order-kitchen";

async function activeGrantId(page: Page): Promise<number> {
  const response = await page.request.get("/api/v1/auth/session");
  expect(response.ok()).toBe(true);
  const { grant_id: grantId } = (await response.json()) as { grant_id: number | null };
  if (typeof grantId !== "number") {
    throw new Error("Expected an active workspace grant on the session");
  }
  return grantId;
}

async function findOrderByReference(page: Page, grantId: number, reference: string): Promise<LiveOrder | undefined> {
  const response = await page.request.get(`/api/v1/workspace/orders?grant_id=${grantId}&scope=all`);
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { orders: LiveOrder[] };
  return body.orders.find(order => order.reference === reference);
}

async function signInToWorkspaceKitchen(page: Page, email: string) {
  await signIn(page, email);
  const workspaceLink = page.getByRole("link", { name: "Workspace overview" });
  const selectCafe = button(page, "Restaurant · Quote Cafe");
  await expect(workspaceLink.or(selectCafe)).toBeVisible();
  if (!(await workspaceLink.isVisible())) {
    await selectCafe.click();
    await expect(workspaceLink).toBeVisible();
  }
  await workspaceLink.click();
  await expect(page).toHaveURL(/\/workspace(?:\?|$)/);
  const selectBtn = page.getByRole("button", { name: /Restaurant · Quote Cafe/ });
  if (await selectBtn.isVisible()) {
    await selectBtn.click();
  }
  await page.goto("/workspace/kitchen");
  await expect(kitchenQueue(page)).toBeVisible();
}

async function assertNoHorizontalOverflow(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe("workspace kitchen display (#139)", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("deep link strips sensitive params, kitchen accepts/advances order, updates persist across reload and reach tracking, and initial fetches stay bounded", async ({
    page,
    browser,
  }) => {
    await prepareOrder(page);
    const reference = await placeOrder(page);

    const kitchenContext = await browser.newContext();
    const kitchen = await kitchenContext.newPage();
    try {
      // Unauthenticated deep link strips sensitive query params.
      await kitchen.goto("/workspace/kitchen?token=secret-drop&email=leak@example.test&grant_id=999");
      await expect(kitchen).toHaveURL(/\/sign-in\?returnTo=/);
      expect(new URL(kitchen.url()).searchParams.get("returnTo")).toBe("/workspace/kitchen");

      const orderGets: string[] = [];
      const alertGets: string[] = [];
      kitchen.on("request", req => {
        const path = new URL(req.url()).pathname;
        if (req.method() === "GET" && path === "/api/v1/workspace/orders") orderGets.push(req.url());
        if (req.method() === "GET" && path === "/api/v1/workspace/alerts") alertGets.push(req.url());
      });

      await signIn(kitchen, "quote-kitchen@example.test");
      const workspaceLink = kitchen.getByRole("link", { name: "Workspace overview" });
      const selectCafe = button(kitchen, "Restaurant · Quote Cafe");
      await expect(workspaceLink.or(selectCafe)).toBeVisible();
      if (!(await workspaceLink.isVisible())) {
        await selectCafe.click();
        await expect(workspaceLink).toBeVisible();
      }
      // Exercise real navigation via /workspace before opening /workspace/kitchen.
      await workspaceLink.click();
      await expect(kitchen).toHaveURL(/\/workspace(?:\?|$)/);

      orderGets.length = 0;
      alertGets.length = 0;
      await kitchen.goto("/workspace/kitchen");
      await expect(kitchenQueue(kitchen)).toBeVisible();

      const grantId = await activeGrantId(kitchen);
      const order = await findOrderByReference(kitchen, grantId, reference);
      expect(order).toBeTruthy();

      // Single bounded initial read per endpoint on mount.
      await expect(kitchenOrderCard(kitchen, reference)).toBeVisible();
      expect(orderGets).toHaveLength(1);
      expect(alertGets.length).toBeLessThanOrEqual(2);

      // Live alert opens and highlights the order.
      const alertCard = kitchen
        .getByRole("region", { name: "Incoming order alerts" })
        .locator(`[data-alert-id="new-order:${order!.id}"]`);
      await expect(alertCard).toHaveCount(1, { timeout: 15_000 });
      await alertCard.getByRole("button", { name: "Open order", exact: true }).click();
      const card = kitchenOrderCard(kitchen, reference);
      await expect(card).toHaveAttribute("data-highlighted", "true");

      // Accept, reload, and verify state persisted from Django.
      await card.getByLabel("Prep time (minutes)").fill("25");
      await card.getByRole("button", { name: "Accept", exact: true }).click();
      await expect(card).toContainText("Accepted");
      await kitchen.reload();
      await expect(kitchenOrderCard(kitchen, reference)).toContainText("Accepted");

      // Advance preparation stages.
      await kitchenOrderCard(kitchen, reference).getByRole("button", { name: "Start preparing", exact: true }).click();
      await expect(kitchenOrderCard(kitchen, reference)).toContainText("Preparing");
      await kitchenOrderCard(kitchen, reference).getByRole("button", { name: "Mark ready for pickup", exact: true }).click();
      await expect(kitchenOrderCard(kitchen, reference)).toContainText("Ready for pickup");

      // Fallback link back to /account preserves safe returnTo context.
      const accountLink = kitchen.getByRole("link", { name: "Account tools" });
      await expect(accountLink).toHaveAttribute("href", /\/account\?returnTo=%2Fworkspace%2Fkitchen/);

      // Updates reach customer order tracking.
      await page.goto("/en/orders");
      await button(page, "Current").click();
      const trackingLink = page.getByRole("link").filter({ has: page.getByText(reference, { exact: true }) });
      await expect(trackingLink).toBeVisible();
      await trackingLink.click();
      await expect(page.getByRole("main")).toContainText("Ready for pickup");
      await expect(page.getByRole("main")).toContainText("Estimated prep time: 25 min");

      // Phone, tablet, and desktop zero horizontal overflow.
      for (const [width, height] of [
        [390, 844],
        [768, 1024],
        [1440, 900],
      ] as const) {
        await assertNoHorizontalOverflow(kitchen, width, height);
      }
    } finally {
      await kitchenContext.close();
    }
  });

  test("handles competing staff decisions, stale alerts, reconnect reconciliation, and uncertain writes without replay", async ({
    page,
    browser,
  }) => {
    await prepareOrder(page);
    const reference = await placeOrder(page);

    const kitchenContext = await browser.newContext();
    const managerContext = await browser.newContext();
    const kitchen = await kitchenContext.newPage();
    const manager = await managerContext.newPage();
    try {
      await signInToWorkspaceKitchen(kitchen, "quote-kitchen@example.test");
      await signInToWorkspaceKitchen(manager, "quote-manager@example.test");

      const kitchenCard = kitchenOrderCard(kitchen, reference);
      const managerCard = kitchenOrderCard(manager, reference);
      await expect(kitchenCard).toBeVisible();
      await expect(managerCard).toBeVisible();

      const grantId = await activeGrantId(kitchen);
      const order = await findOrderByReference(kitchen, grantId, reference);
      expect(order).toBeTruthy();

      // Uncertain write (503) never auto-replays POST and refreshes GET orders.
      let acceptPosts = 0;
      let forceFail = true;
      await kitchen.route(new RegExp(`/api/v1/workspace/orders/${order!.id}/accept$`), async route => {
        acceptPosts += 1;
        if (forceFail) {
          forceFail = false;
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ error: "unavailable" }),
          });
          return;
        }
        await route.continue();
      });
      await kitchenCard.getByRole("button", { name: "Accept", exact: true }).click();
      await expect(kitchenCard.getByRole("alert")).toContainText(
        "Could not confirm this action. Check the refreshed queue before retrying.",
      );
      expect(acceptPosts).toBe(1);

      // Manager accepts while kitchen view is still awaiting acceptance.
      await managerCard.getByRole("button", { name: "Accept", exact: true }).click();
      await expect(managerCard).toContainText("Accepted");

      // Competing accept from kitchen receives 409 and refreshes cleanly without duplicating decisions.
      await kitchenCard.getByRole("button", { name: "Accept", exact: true }).click();
      await expect(kitchenCard).toContainText("This order status has changed. Queue refreshed.");
      await expect(kitchenCard).toContainText("Accepted");

      // Reconnect reconciliation pulls stage changes made while offline.
      await managerCard.getByRole("button", { name: "Start preparing", exact: true }).click();
      await expect(managerCard).toContainText("Preparing");
      await kitchen.evaluate(() => window.dispatchEvent(new Event("online")));
      await expect(kitchenCard).toContainText("Preparing");
    } finally {
      await kitchenContext.close();
      await managerContext.close();
    }
  });

  test("denies driver access with zero kitchen API calls, isolates other restaurants, and clears UI on grant switch", async ({
    page,
    browser,
  }) => {
    await prepareOrder(page);
    const reference = await placeOrder(page);

    const driverContext = await browser.newContext();
    const otherContext = await browser.newContext();
    const switchContext = await browser.newContext();
    const driver = await driverContext.newPage();
    const other = await otherContext.newPage();
    const switcher = await switchContext.newPage();
    try {
      // Driver receives 403 access denied with zero kitchen or alert requests.
      const driverKitchenRequests: string[] = [];
      driver.on("request", req => {
        const path = new URL(req.url()).pathname;
        if (path.startsWith("/api/v1/workspace/orders") || path.startsWith("/api/v1/workspace/alerts")) {
          driverKitchenRequests.push(req.url());
        }
      });
      await signIn(driver, "cafe-rider@example.test");
      await driver.goto("/workspace/kitchen");
      await driver.getByRole("button", { name: /سائق.*فتح|Driver.*Open/ }).click();
      await expect(driver.locator("main").getByRole("alert")).toContainText("403");
      await expect(kitchenQueue(driver)).toHaveCount(0);
      expect(driverKitchenRequests).toHaveLength(0);

      // Other restaurant sees neither the order nor its alert.
      await signIn(other, "other-owner@example.test");
      const otherWorkspace = other.getByRole("link", { name: "Workspace overview" });
      const otherBtn = button(other, "Restaurant · Other");
      await expect(otherWorkspace.or(otherBtn)).toBeVisible();
      if (!(await otherWorkspace.isVisible())) {
        await otherBtn.click();
        await expect(otherWorkspace).toBeVisible();
      }
      await other.goto("/workspace/kitchen");
      await expect(kitchenQueue(other)).toBeVisible();
      await expect(kitchenOrderCard(other, reference)).toHaveCount(0);

      // Switching from Restaurant · Quote Cafe to Customer immediately clears the kitchen queue.
      await signInToWorkspaceKitchen(switcher, "quote-kitchen@example.test");
      await expect(kitchenOrderCard(switcher, reference)).toBeVisible();
      const select = switcher.getByRole("region", { name: "Workspace switcher" }).getByRole("combobox");
      const customerValue = await select.locator("option", { hasText: "Customer" }).getAttribute("value");
      expect(customerValue).toBeTruthy();
      await select.selectOption(customerValue!);
      await switcher.getByRole("button", { name: "Switch workspace", exact: true }).click();
      await expect(kitchenQueue(switcher)).toHaveCount(0);
      await expect(switcher).toHaveURL(/\/account(?:\?|$)/);
    } finally {
      await driverContext.close();
      await otherContext.close();
      await switchContext.close();
    }
  });
});
