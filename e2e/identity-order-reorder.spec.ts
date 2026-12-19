import { expect, test, type Page } from "@playwright/test";
import { button, signIn } from "./identity-helpers";
import { fixture, placeOrder, prepareOrder, receiptId } from "./order-helpers";

const BACKEND = "http://127.0.0.1:3211";
const OTHER_CUSTOMER_EMAIL = "second@example.test";

type CartPayload = {
  revision: number;
  lines: {
    restaurant_id: string;
    item_id: string;
    quantity: number;
    amount?: string;
  }[];
};

async function getCart(page: Page): Promise<CartPayload> {
  const res = await page.request.get("/api/v1/account/cart");
  expect(res.status()).toBe(200);
  return (await res.json()) as CartPayload;
}

async function setCartLines(
  page: Page,
  lines: { restaurant_id: string; item_id: string; quantity: number; selections: never[] }[],
) {
  const current = await getCart(page);
  const { csrfToken } = (await (await page.request.get("/api/v1/auth/csrf")).json()) as {
    csrfToken: string;
  };
  const res = await page.request.post("/api/v1/account/cart", {
    headers: { "X-CSRFToken": csrfToken },
    data: {
      revision: current.revision,
      mutation_id: `reorder-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      lines,
    },
  });
  expect(res.status(), `setCartLines failed: ${await res.text()}`).toBe(200);
}

async function getOtherRestaurantLine(page: Page) {
  const res = await page.request.get(`${BACKEND}/api/v1/restaurants/samboro-ramen`);
  expect(res.status()).toBe(200);
  const data = (await res.json()) as {
    id: string;
    sections: { items: { id: string; option_groups?: { is_required?: boolean }[] }[] }[];
  };
  const item = data.sections
    .flatMap(section => section.items)
    .find(entry => !(entry.option_groups ?? []).some(group => group.is_required));
  expect(item, "Expected a samboro-ramen item without required options").toBeTruthy();
  return {
    restaurant_id: data.id,
    item_id: item!.id,
    quantity: 1,
    selections: [] as never[],
  };
}

async function createPastCancelledOrder(page: Page): Promise<{ id: string; reference: string }> {
  await prepareOrder(page);
  const reference = await placeOrder(page);
  const order = { id: receiptId(page), reference };
  await page.goto(`/en/orders/${order.id}`);
  await button(page, "Cancel order").click();
  await expect(page.getByText("Cancelled", { exact: true }).first()).toBeVisible();
  return order;
}

test.describe("customer order reorder", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("reorders a past order at today's price after a menu price edit without creating an order", async ({
    page,
  }) => {
    const order = await createPastCancelledOrder(page);
    await fixture(page, "quote-price");

    const placedRequests: string[] = [];
    page.on("request", req => {
      if (req.method() === "POST" && new URL(req.url()).pathname === "/api/v1/account/orders") {
        placedRequests.push(req.url());
      }
    });

    await button(page, "Reorder").click();
    const notice = page.getByRole("status");
    await expect(notice).toContainText("Added 1 item(s) at today's prices.");
    await expect(notice).toContainText("Price updates:");
    await expect(notice).toContainText("Lentil Soup");
    await expect(notice).toContainText("102.50 → 110.00 ILS");
    expect(placedRequests).toEqual([]);

    await notice.getByRole("link", { name: "Go to cart", exact: true }).click();
    await expect(page).toHaveURL(/\/en\/cart$/);
    await expect(page.getByRole("heading", { name: "2 × Lentil Soup" })).toBeVisible();
    await expect(page.getByRole("status")).toHaveText("110.00 ILS");
    expect(placedRequests).toEqual([]);

    await setCartLines(page, []);
    expect((await getCart(page)).lines).toEqual([]);
    expect(order.id).toBeTruthy();
  });

  test("reports sold-out dish explicitly without substituting or changing cart", async ({ page }) => {
    await createPastCancelledOrder(page);
    await fixture(page, "quote-sold-out");

    await button(page, "Reorder").click();
    const alert = page.getByRole("main").getByRole("alert");
    await expect(alert).toContainText(
      "None of the items from this order are currently available. Your cart was not changed.",
    );
    await expect(alert).toContainText("Lentil Soup");
    await expect(alert).toContainText("Sold out");

    expect((await getCart(page)).lines).toEqual([]);
  });

  test("protects existing cart from another restaurant until replacement is confirmed", async ({
    page,
  }) => {
    const order = await createPastCancelledOrder(page);
    const otherLine = await getOtherRestaurantLine(page);
    await setCartLines(page, [otherLine]);

    await page.goto(`/en/orders/${order.id}`);
    await button(page, "Reorder").click();

    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText(
      "Your cart has items from another restaurant. Replace cart and reorder?",
    );
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0);

    const preserved = await getCart(page);
    expect(preserved.lines).toHaveLength(1);
    expect(preserved.lines[0].restaurant_id).toBe(otherLine.restaurant_id);

    await button(page, "Reorder").click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Confirm Replace", exact: true }).click();
    await expect(page).toHaveURL(/\/en\/cart$/);

    const replaced = await getCart(page);
    expect(replaced.lines).toHaveLength(1);
    expect(replaced.lines[0].restaurant_id).not.toBe(otherLine.restaurant_id);

    await setCartLines(page, []);
  });

  test("enforces authentication and customer ownership on reorder endpoint", async ({
    page,
    browser,
  }) => {
    const order = await createPastCancelledOrder(page);

    const anonContext = await browser.newContext();
    try {
      const anonPage = await anonContext.newPage();
      const { csrfToken: anonCsrf } = (await (
        await anonPage.request.get("/api/v1/auth/csrf")
      ).json()) as { csrfToken: string };
      const anonRes = await anonPage.request.post(`/api/v1/account/orders/${order.id}/reorder`, {
        headers: { "X-CSRFToken": anonCsrf },
        data: { replace_cart: false },
      });
      expect(anonRes.status()).toBe(401);

      await signIn(anonPage, OTHER_CUSTOMER_EMAIL);
      const { csrfToken: otherCsrf } = (await (
        await anonPage.request.get("/api/v1/auth/csrf")
      ).json()) as { csrfToken: string };
      const otherRes = await anonPage.request.post(`/api/v1/account/orders/${order.id}/reorder`, {
        headers: { "X-CSRFToken": otherCsrf },
        data: { replace_cart: false },
      });
      expect(otherRes.status()).toBe(404);
    } finally {
      await anonContext.close();
    }
  });
});
