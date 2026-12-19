import { expect, type Page } from "@playwright/test";
import { button, signIn } from "./identity-helpers";

const BACKEND = "http://127.0.0.1:3211";
export const QUOTE_EMAIL = "quote@example.test";

export async function fixture(page: Page, action: "quote-price" | "quote-sold-out" | "quote-coverage" | "quote-reset") {
  const response = await page.request.post(`${BACKEND}/fixtures/${action}`, {
    headers: { Authorization: "Bearer " + process.env.BB02_MAIL_KEY },
  });
  expect(response.status()).toBe(204);
}

async function post(page: Page, path: string, data: object) {
  const { csrfToken } = await (await page.request.get("/api/v1/auth/csrf")).json();
  const response = await page.request.post("/api/v1/" + path, {
    headers: { "X-CSRFToken": csrfToken },
    data,
  });
  expect(response.ok(), `${path} failed with ${response.status()}: ${await response.text()}`).toBe(true);
  return response.json();
}

async function getQuoteCafeIds(page: Page) {
  const response = await page.request.get(`${BACKEND}/api/v1/restaurants/quote-cafe`);
  expect(response.ok()).toBe(true);
  const data = await response.json();
  const restaurantId: string = data.id;
  const soup = data.sections
    .flatMap((section: { items: { id: string; name: { en: string } }[] }) => section.items)
    .find((item: { name: { en: string } }) => item.name.en === "Lentil Soup");
  expect(soup).toBeTruthy();
  return { restaurantId, itemId: soup.id as string };
}

export async function setCart(page: Page, quantity: number) {
  const { restaurantId, itemId } = await getQuoteCafeIds(page);
  const current = await (await page.request.get("/api/v1/account/cart")).json();
  const lines =
    quantity === 0
      ? []
      : [{ restaurant_id: restaurantId, item_id: itemId, quantity, selections: [] }];
  return post(page, "account/cart", {
    revision: current.revision,
    mutation_id: `quote-test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    lines,
  });
}

export async function ensureAddresses(page: Page) {
  const { addresses } = await (await page.request.get("/api/v1/account/addresses")).json();
  const byName = new Map<string, { id: number; revision: number; is_default: boolean }>(
    addresses.map((row: { id: number; name: string; revision: number; is_default: boolean }) => [row.name, row]),
  );
  if (!byName.has("Home")) {
    const { destination } = await post(page, "delivery/confirm", {
      address: "10 Olive Street",
      instructions: "Ring bell",
      latitude: "31.5",
      longitude: "34.5",
    });
    await post(page, "account/addresses", { action: "create", name: "Home", destination });
  }
  if (!byName.has("Outside")) {
    const { destination } = await post(page, "delivery/confirm", {
      address: "99 Far Road",
      instructions: "Gate 2",
      latitude: "33.5",
      longitude: "34.5",
    });
    await post(page, "account/addresses", { action: "create", name: "Outside", destination });
  }
  const refreshed = await (await page.request.get("/api/v1/account/addresses")).json();
  const home = refreshed.addresses.find((row: { name: string }) => row.name === "Home");
  if (home && !home.is_default) {
    await post(page, "account/addresses", { action: "default", id: home.id, revision: home.revision });
  }
}

export async function prepareOrder(page: Page, email = QUOTE_EMAIL) {
  await fixture(page, "quote-reset");
  await signIn(page, email);
  await ensureAddresses(page);
  await setCart(page, 2);
  await page.goto("/en/checkout");
  await button(page, "Review quote").click();
  await expect(button(page, "Place order")).toBeEnabled();
}

export async function placeOrder(page: Page) {
  await button(page, "Place order").click();
  await expect(page.getByRole("heading", { name: "Order placed" })).toBeVisible();
  return page.getByText(/^BB-[A-F0-9]{8}$/).innerText();
}

export function receiptId(page: Page) {
  const id = new URL(page.url()).searchParams.get("order");
  if (!id) throw new Error("Missing order ID on the confirmation page");
  return id;
}
