import { expect, test, type Page } from "@playwright/test";
import type { InboxEntry } from "../src/lib/inbox";
import { button, signIn } from "./identity-helpers";
import { acceptOrder, openKitchen } from "./order-kitchen";
import { csrfPost, fixture, placeOrder, prepareOrder, QUOTE_EMAIL, receiptId } from "./order-helpers";

const STALE_ORDER_ID = "00000000-0000-4000-8000-000000000099";

test("a kitchen acceptance reaches only the buyer and keeps its read state", async ({ page, browser }) => {
  await prepareOrder(page);
  const reference = await placeOrder(page);
  const orderId = receiptId(page);
  const kitchen = await browser.newPage();
  const stranger = await browser.newPage();
  try {
    await openKitchen(kitchen);
    await acceptOrder(kitchen, reference);
    await page.goto("/en/inbox");
    const entry = page.getByRole("article").filter({ hasText: reference });
    await expect(entry).toHaveCount(1);
    const id = await entry.getAttribute("data-entry-id");
    await signIn(stranger, process.env.BB02_EMAIL2!);
    const response = await csrfPost(stranger, "account/inbox/read", { id });
    expect(response.status()).toBe(404);
    await entry.getByRole("button", { name: "Mark read" }).click();
    await expect(entry).toHaveAttribute("data-read", "true");
    await page.goto("/inbox");
    await expect(entry).toHaveAttribute("data-read", "true");
    await entry.getByRole("link").click();
    await expect(page).toHaveURL(new RegExp("/orders/" + orderId + "$"));
  } finally {
    await kitchen.close();
    await stranger.close();
  }
});

async function mountInboxStore(
  page: Page,
  getEntries: (locale: string, filter: string) => InboxEntry[],
  options: {
    onRead?: (id: string, headers: Record<string, string>) => { status: number; json: object } | null;
    overrideGet?: () => { status: number; json: object } | null;
  } = {},
) {
  await page.route("**/api/v1/account/inbox/read", async route => {
    const request = route.request();
    expect(request.method()).toBe("POST");
    const headers = request.headers();
    expect(headers["x-csrftoken"]).toBeTruthy();
    const body = request.postDataJSON() as { id?: string };
    expect(typeof body.id).toBe("string");
    const custom = options.onRead?.(body.id!, headers);
    if (custom) {
      await route.fulfill(custom);
      return;
    }
    await route.fulfill({ json: { ok: true, id: body.id } });
  });

  await page.route(/\/api\/v1\/account\/inbox(?:\?|$)/, async route => {
    const override = options.overrideGet?.();
    if (override) {
      await route.fulfill(override);
      return;
    }
    const url = new URL(route.request().url());
    const locale = url.searchParams.get("locale") ?? "en";
    const filter = url.searchParams.get("filter") ?? "all";
    const entries = getEntries(locale, filter).filter(entry => filter !== "unread" || !entry.read);
    await route.fulfill({ json: { entries } });
  });
}

test("opens localized inbox from account in English, Arabic, and dark themes", async ({ page }) => {
  const seenLocales: string[] = [];
  await page.route(/\/api\/v1\/account\/inbox(?:\?|$)/, async route => {
    const url = new URL(route.request().url());
    const locale = url.searchParams.get("locale") ?? "";
    seenLocales.push(locale);
    await route.fulfill({
      json: {
        entries: [{
          id: "loc-1",
          kind: "order_accepted",
          message: locale === "ar" ? "تم قبول طلبك." : "Your order was accepted.",
          order_id: null,
          case_reference: null,
          read: false,
          created_at: "2026-12-20T10:00:00Z",
        }],
      },
    });
  });

  await signIn(page, process.env.BB02_EMAIL!);
  await page.getByRole("link", { name: "Inbox", exact: true }).click();
  await expect(page).toHaveURL(/\/en\/inbox$/);
  const enMain = page.getByRole("main");
  await expect(enMain).toHaveAttribute("lang", "en");
  await expect(enMain).toHaveAttribute("dir", "ltr");
  await expect(enMain).toHaveAttribute("data-theme", "light");
  await expect(page.getByRole("heading", { name: "Inbox", exact: true })).toBeVisible();
  await expect(page.getByText("Your order was accepted.")).toBeVisible();

  await page.goto("/inbox");
  const arMain = page.getByRole("main");
  await expect(arMain).toHaveAttribute("lang", "ar");
  await expect(arMain).toHaveAttribute("dir", "rtl");
  await expect(arMain).toHaveAttribute("data-theme", "light");
  await expect(page.getByRole("heading", { name: "صندوق الوارد", exact: true })).toBeVisible();
  await expect(page.getByText("تم قبول طلبك.")).toBeVisible();

  await page.goto("/en/dark/inbox");
  await expect(page.getByRole("main")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("main")).toHaveAttribute("lang", "en");

  await page.goto("/ar/dark/inbox");
  await expect(page.getByRole("main")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("main")).toHaveAttribute("dir", "rtl");

  expect(seenLocales).toContain("en");
  expect(seenLocales).toContain("ar");
});

test("deduplicates entries, catches up after reconnect, filters unread, retries failed reads, and persists across clients", async ({ page, browser }) => {
  const accepted: InboxEntry = {
    id: "evt-accepted",
    kind: "order_accepted",
    message: "Kitchen accepted your order.",
    order_id: null,
    case_reference: null,
    read: false,
    created_at: "2026-12-20T10:00:00Z",
  };
  const rejected: InboxEntry = {
    id: "evt-rejected",
    kind: "order_rejected",
    message: "Restaurant declined your order.",
    order_id: null,
    case_reference: "CASE-102",
    read: false,
    created_at: "2026-12-20T10:05:00Z",
  };

  let store: InboxEntry[] = [accepted, { ...accepted }];
  let failNextRead = true;
  let forceUnauthorized = false;

  const markServerRead = (id: string) => {
    store = store.map(entry => (entry.id === id ? { ...entry, read: true } : entry));
  };

  await mountInboxStore(page, () => store, {
    overrideGet: () => (forceUnauthorized ? { status: 403, json: { error: "forbidden" } } : null),
    onRead: id => {
      if (failNextRead) {
        failNextRead = false;
        return { status: 503, json: { error: "unavailable" } };
      }
      markServerRead(id);
      return { status: 200, json: { ok: true, id } };
    },
  });

  await signIn(page, process.env.BB02_EMAIL!);
  await page.goto("/en/inbox");

  await expect(page.locator('[data-entry-id="evt-accepted"]')).toHaveCount(1);
  await expect(page.locator('[data-entry-id="evt-accepted"]').getByRole("link", { name: "View order" })).toHaveCount(0);
  await expect(page.getByText("Kitchen accepted your order.")).toBeVisible();

  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.getByText(/You are offline/)).toBeVisible();
  store = [accepted, rejected];
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText("Restaurant declined your order.")).toBeVisible();
  await expect(page.getByText("CASE-102")).toBeVisible();

  await button(page, "Unread").click();
  await expect(page).toHaveURL(/\/en\/inbox\?filter=unread$/);
  await expect(page.locator("article")).toHaveCount(2);

  const acceptedCard = page.locator('[data-entry-id="evt-accepted"]');
  await acceptedCard.getByRole("button", { name: "Mark read", exact: true }).click();
  await expect(acceptedCard.getByRole("alert")).toContainText("Could not mark this alert as read");
  await expect(acceptedCard).toHaveAttribute("data-read", "false");

  await acceptedCard.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(acceptedCard).toHaveCount(0);
  await expect(page.locator('[data-entry-id="evt-rejected"]')).toHaveCount(1);

  await page.reload();
  await expect(page.locator('[data-entry-id="evt-accepted"]')).toHaveCount(0);
  await expect(page.locator('[data-entry-id="evt-rejected"]')).toHaveCount(1);

  await button(page, "All").click();
  await expect(acceptedCard).toHaveAttribute("data-read", "true");
  await expect(acceptedCard.getByRole("button", { name: "Mark read" })).toHaveCount(0);

  const otherContext = await browser.newContext();
  const otherPage = await otherContext.newPage();
  try {
    await mountInboxStore(otherPage, () => store, {
      onRead: id => {
        markServerRead(id);
        return { status: 200, json: { ok: true, id } };
      },
    });
    await signIn(otherPage, process.env.BB02_EMAIL!);
    await otherPage.goto("/en/inbox");
    await expect(otherPage.locator('[data-entry-id="evt-accepted"]')).toHaveAttribute("data-read", "true");
    await expect(otherPage.locator('[data-entry-id="evt-rejected"]')).toHaveAttribute("data-read", "false");
  } finally {
    await otherContext.close();
  }

  forceUnauthorized = true;
  await button(page, "Refresh").click();
  await expect(page.getByRole("heading", { name: "Sign in required" })).toBeVisible();
  await expect(page.locator("article")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Sign in", exact: true })).toHaveAttribute(
    "href",
    "/en/sign-in?returnTo=%2Finbox",
  );
  forceUnauthorized = false;
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/en\/sign-in\?returnTo=%2Finbox$/);
  await page.getByLabel("Email", { exact: true }).fill(process.env.BB02_EMAIL!);
  await page.getByLabel("Password", { exact: true }).fill(process.env.BB02_PASSWORD!);
  await button(page, "Sign in").click();
  await expect(page).toHaveURL(/\/en\/inbox$/);
  await expect(page.locator('[data-entry-id="evt-accepted"]')).toHaveAttribute("data-read", "true");
});

test.describe("order alert deep links, sign-in redirects, stale links, and account switches", () => {
  test.afterEach(async ({ page }) => {
    await fixture(page, "quote-reset");
  });

  test("reaches the latest order state, distinguishes pending refunds, redirects after sign-in, and denies foreign access", async ({ page, browser }) => {
    await prepareOrder(page, QUOTE_EMAIL);
    const reference = await placeOrder(page);
    const orderId = receiptId(page);

    const entries: InboxEntry[] = [
      {
        id: "ord-accepted",
        kind: "order_accepted",
        message: "Order accepted by kitchen.",
        order_id: orderId,
        case_reference: null,
        read: false,
        created_at: "2026-12-20T10:00:00Z",
      },
      {
        id: "ord-rejected",
        kind: "order_rejected",
        message: "Update for declined order.",
        order_id: orderId,
        case_reference: null,
        read: false,
        created_at: "2026-12-20T10:01:00Z",
      },
      {
        id: "ord-picked-up",
        kind: "order_picked_up",
        message: "Driver picked up your order.",
        order_id: orderId,
        case_reference: null,
        read: false,
        created_at: "2026-12-20T10:02:00Z",
      },
      {
        id: "ord-delivered",
        kind: "order_delivered",
        message: "Order delivered.",
        order_id: orderId,
        case_reference: null,
        read: false,
        created_at: "2026-12-20T10:03:00Z",
      },
      {
        id: "ord-refund-pending",
        kind: "refund_pending",
        message: "Your refund request is under review.",
        order_id: orderId,
        case_reference: "RF-PENDING",
        read: false,
        created_at: "2026-12-20T10:04:00Z",
      },
      {
        id: "ord-refund-confirmed",
        kind: "refund_confirmed",
        message: "Your refund was confirmed.",
        order_id: orderId,
        case_reference: "RF-DONE",
        read: false,
        created_at: "2026-12-20T10:05:00Z",
      },
      {
        id: "ord-stale",
        kind: "order_delivered",
        message: "Old order alert.",
        order_id: STALE_ORDER_ID,
        case_reference: null,
        read: false,
        created_at: "2026-12-20T09:00:00Z",
      },
    ];

    await mountInboxStore(page, () => entries);
    await page.goto("/en/inbox");

    const pendingCard = page.locator('[data-entry-id="ord-refund-pending"]');
    await expect(pendingCard).toContainText("Refund pending");
    await expect(pendingCard).not.toContainText(/Refunded|Refund confirmed|returned/i);
    await expect(page.locator('[data-entry-id="ord-refund-confirmed"]')).toContainText("Refund confirmed");
    for (const id of [
      "ord-accepted",
      "ord-rejected",
      "ord-picked-up",
      "ord-delivered",
      "ord-refund-pending",
      "ord-refund-confirmed",
    ]) {
      await expect(page.locator(`[data-entry-id="${id}"]`).getByRole("link", { name: "View order" })).toHaveAttribute(
        "href",
        `/en/orders/${orderId}`,
      );
    }

    await page.locator('[data-entry-id="ord-stale"]').getByRole("link", { name: "View order" }).click();
    await expect(page).toHaveURL(new RegExp(`/en/orders/${STALE_ORDER_ID}$`));
    await expect(page.getByRole("heading", { name: "Order not found" })).toBeVisible();
    await expect(page.getByText(reference)).toHaveCount(0);

    await page.goto("/en/inbox");
    await page.locator('[data-entry-id="ord-picked-up"]').getByRole("link", { name: "View order" }).click();
    await expect(page).toHaveURL(new RegExp(`/en/orders/${orderId}$`));
    await expect(page.getByRole("main").getByText(reference, { exact: true })).toBeVisible();

    const logout = await csrfPost(page, "auth/logout", {});
    expect(logout.ok()).toBe(true);

    await page.goto(`/en/orders/${orderId}`);
    await expect(page.getByRole("heading", { name: "Sign in required" })).toBeVisible();
    await expect(page.getByText(reference)).toHaveCount(0);
    await page.getByRole("link", { name: "Sign in", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/en/sign-in\\?next=%2Fen%2Forders%2F${orderId}$`));
    await page.getByLabel("Email", { exact: true }).fill(QUOTE_EMAIL);
    await page.getByLabel("Password", { exact: true }).fill(process.env.BB02_PASSWORD!);
    await button(page, "Sign in").click();
    await expect(page).toHaveURL(new RegExp(`/en/orders/${orderId}$`));
    await expect(page.getByRole("main").getByText(reference, { exact: true })).toBeVisible();

    const switchContext = await browser.newContext();
    const otherPage = await switchContext.newPage();
    try {
      await otherPage.goto(`/en/orders/${orderId}`);
      await expect(otherPage.getByRole("heading", { name: "Sign in required" })).toBeVisible();
      await otherPage.getByRole("link", { name: "Sign in", exact: true }).click();
      await otherPage.getByLabel("Email", { exact: true }).fill(process.env.BB02_EMAIL2!);
      await otherPage.getByLabel("Password", { exact: true }).fill(process.env.BB02_PASSWORD!);
      await button(otherPage, "Sign in").click();
      await expect(otherPage).toHaveURL(new RegExp(`/en/orders/${orderId}$`));
      await expect(otherPage.getByRole("heading", { name: "Order not found" })).toBeVisible();
      await expect(otherPage.getByText(reference)).toHaveCount(0);
      await expect(otherPage.getByText("Quote Cafe")).toHaveCount(0);
      await expect(otherPage.getByText("10 Olive Street")).toHaveCount(0);
    } finally {
      await switchContext.close();
    }

    const tabB = await page.context().newPage();
    try {
      await tabB.goto("/en/account");
      await button(tabB, "Sign out").click();
      await expect(tabB).toHaveURL(/\/sign-in$/);
      await expect(page.getByRole("heading", { name: "Sign in required" })).toBeVisible();
      await expect(page.getByText(reference)).toHaveCount(0);

      await tabB.goto("/en/sign-in?next=https://example.com");
      await tabB.getByLabel("Email", { exact: true }).fill(process.env.BB02_EMAIL2!);
      await tabB.getByLabel("Password", { exact: true }).fill(process.env.BB02_PASSWORD!);
      await button(tabB, "Sign in").click();
      await expect(tabB).toHaveURL(/\/en\/account$/);

      await expect(page.getByRole("heading", { name: "Order not found" })).toBeVisible();
      await expect(page.getByText(reference)).toHaveCount(0);

      await button(tabB, "Sign out").click();
      await expect(tabB).toHaveURL(/\/sign-in$/);
      await tabB.goto("/en/sign-in?next=/en/orders/not-a-uuid");
      await tabB.getByLabel("Email", { exact: true }).fill(process.env.BB02_EMAIL2!);
      await tabB.getByLabel("Password", { exact: true }).fill(process.env.BB02_PASSWORD!);
      await button(tabB, "Sign in").click();
      await expect(tabB).toHaveURL(/\/en\/account$/);
    } finally {
      await tabB.close();
    }
  });
});
