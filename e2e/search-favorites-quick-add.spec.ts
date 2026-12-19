import { expect, test } from "./catalog";

const ramenId = "a7009b91-f413-4ff1-ae83-2493ff511515";
const otherRestaurantId = "d7bf6c6e-5c59-4d7d-9a6a-1a2b3c4d5e6f";
const simpleDishId = "1c517840-ff90-40bb-8531-55827fa7d96e";
const choiceDishId = "2b5d8d33-4d4e-4f4b-9ad4-6f6a5b4c3d2e";
const soldOutDishId = "3b5d8d33-4d4e-4f4b-9ad4-6f6a5b4c3d2f";
const groupId = "36d0adbb-d975-47e4-afa9-a329d178c59f";
const choiceId = "b57b383f-68ab-4a89-87f2-0507ad10160c";

const ramenName = { ar: "سامبورو رامن", en: "Samboro Ramen" };
const description = { ar: "مطعم ياباني", en: "Japanese restaurant" };

const discoveryPayload = {
  items: [
    {
      type: "restaurant",
      id: ramenId,
      slug: "samboro-ramen",
      name: ramenName,
      description,
      image_url: null,
      availability: { open: true, paused: false },
    },
    {
      type: "product",
      id: simpleDishId,
      requires_choices: false,
      restaurant: { id: ramenId, slug: "samboro-ramen", name: ramenName },
      name: { ar: "رامن الدجاج", en: "Chicken Ramen" },
      description: { ar: "مرق الدجاج", en: "Chicken broth" },
      price: { amount: "49.00", currency: "ILS" },
      image_url: null,
      availability: { open: true, paused: false, in_stock: true },
    },
    {
      type: "product",
      id: choiceDishId,
      requires_choices: true,
      restaurant: { id: ramenId, slug: "samboro-ramen", name: ramenName },
      name: { ar: "رامن مخصص", en: "Custom Ramen" },
      description: { ar: "اختر المرق", en: "Pick broth" },
      price: { amount: "52.00", currency: "ILS" },
      image_url: null,
      availability: { open: true, paused: false, in_stock: true },
    },
    {
      type: "product",
      id: soldOutDishId,
      restaurant: { id: ramenId, slug: "samboro-ramen", name: ramenName },
      name: { ar: "رامن نافد", en: "Sold Out Ramen" },
      description: { ar: "غير متوفر", en: "Unavailable" },
      price: { amount: "45.00", currency: "ILS" },
      image_url: null,
      availability: { open: true, paused: false, in_stock: false },
    },
  ],
  total: 4,
  offset: 0,
  limit: 20,
  has_more: false,
};

function customerSession(language: "en" | "ar" = "en", theme: "light" | "dark" = "light") {
  return {
    id: 7,
    email: "customer@example.test",
    name: "Customer",
    phone: "",
    has_photo: false,
    language,
    theme,
    grant_id: 11,
    grants: [{
      id: 11,
      role: "customer",
      restaurant_name: null,
      restaurant_id: null,
      can_manage: false,
      member_role: "",
      operations: false,
      support: false,
      finance: false,
    }],
    mfa_verified: true,
  };
}

function mockProducts(page: import("@playwright/test").Page, simpleInStock = true) {
  return page.route("**/api/discovery/product**", route => {
    const url = new URL(route.request().url());
    const itemId = url.searchParams.get("item_id");
    if (itemId === simpleDishId) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          product: {
            id: simpleDishId,
            restaurant_id: ramenId,
            revision: "1",
            name: { ar: "رامن الدجاج", en: "Chicken Ramen" },
            description: { ar: "مرق الدجاج", en: "Chicken broth" },
            price: { amount: "49.00", currency: "ILS" },
            image_url: null,
            groups: [],
            availability: { open: true, paused: false, in_stock: simpleInStock },
          },
        }),
      });
    }
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        product: {
          id: choiceDishId,
          restaurant_id: ramenId,
          revision: "1",
          name: { ar: "رامن مخصص", en: "Custom Ramen" },
          description: { ar: "اختر المرق", en: "Pick broth" },
          price: { amount: "52.00", currency: "ILS" },
          image_url: null,
          groups: [{
            id: groupId,
            name: { ar: "المرق", en: "Broth" },
            min: 1,
            max: 1,
            choices: [{ id: choiceId, name: { ar: "ميسو", en: "Miso" }, delta: "0.00", available: true }],
          }],
          availability: { open: true, paused: false, in_stock: true },
        },
      }),
    });
  });
}

test.describe("Search favorites and quick-add integration (BB-11.6 & BB-11.7)", () => {
  test("guest save prompts sign-in with safe search return including query, filters, and anchor", async ({ page }) => {
    await page.route("**/api/v1/auth/session", route =>
      route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: "unauthenticated" }) }),
    );
    await page.route("**/api/v1/auth/csrf", route =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ csrfToken: "csrf-1" }) }),
    );
    await page.route("**/api/v1/auth/login", route =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(customerSession("ar", "dark")) }),
    );
    await page.route("**/api/discovery**", route =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(discoveryPayload) }),
    );
    await mockProducts(page);

    await page.goto("/en/search?q=ramen&sort=price_asc");
    await expect(page.getByRole("heading", { name: "Search results" })).toBeVisible();

    await page.getByRole("button", { name: "Save Chicken Ramen to favorites" }).click();
    const signInLink = page.getByRole("link", { name: "Sign in" });
    await expect(signInLink).toBeVisible();
    const href = await signInLink.getAttribute("href");
    expect(href).toContain("/en/sign-in?returnTo=");
    expect(decodeURIComponent(href!)).toContain(`#result-product-${simpleDishId}`);

    await signInLink.click();
    await expect(page).toHaveURL(/\/en\/sign-in\?returnTo=/);

    await page.getByLabel("Email").fill("customer@example.test");
    await page.getByLabel("Password").fill("StrongPass123!");
    await page.getByRole("button", { name: "Sign in" }).click();

    // Redirects under user's preferred root (/ar/dark) with query, filter, and item anchor intact.
    await expect(page).toHaveURL(new RegExp(`/ar/dark/search\\?q=ramen&sort=price_asc#result-product-${simpleDishId}`));
  });

  test("rejects open redirect attempts on sign-in returnTo", async ({ page }) => {
    await page.route("**/api/v1/auth/csrf", route =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ csrfToken: "csrf-1" }) }),
    );
    await page.route("**/api/v1/auth/login", route =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(customerSession("en", "light")) }),
    );

    await page.goto("/en/sign-in?returnTo=" + encodeURIComponent("//evil.example/search?q=ramen"));
    await page.getByLabel("Email").fill("customer@example.test");
    await page.getByLabel("Password").fill("StrongPass123!");
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL(/\/en\/account$/);
  });

  test("shows quick-add only for eligible simple dishes and handles failed favorite write rollback", async ({ page }) => {
    let failFavoriteWrite = false;
    await page.route("**/api/v1/auth/session", route =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(customerSession("en", "light")) }),
    );
    await page.route("**/api/v1/auth/csrf", route =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ csrfToken: "csrf-1" }) }),
    );
    await page.route("**/api/v1/account/addresses", route =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ addresses: [] }) }),
    );
    await page.route("**/api/v1/account/cart", route => {
      if (route.request().method() === "GET") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ revision: 1, lines: [] }) });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          revision: 2,
          lines: [{
            restaurant_id: ramenId,
            restaurant_slug: "samboro-ramen",
            item_id: simpleDishId,
            name: { ar: "رامن الدجاج", en: "Chicken Ramen" },
            quantity: 1,
            selections: [],
            choice_names: [],
            amount: "49.00",
            currency: "ILS",
          }],
        }),
      });
    });
    await page.route("**/api/v1/account/favorites**", route => {
      if (route.request().method() === "GET") {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ favorites: [] }) });
      }
      if (failFavoriteWrite) {
        return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "unavailable" }) });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          favorites: [{
            target_type: "restaurant",
            target_id: ramenId,
            available: true,
            target: discoveryPayload.items[0],
            created_at: "2026-12-19T12:00:00Z",
          }],
        }),
      });
    });
    await page.route("**/api/discovery**", route =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(discoveryPayload) }),
    );
    await mockProducts(page, true);

    await page.goto("/en/search?q=ramen");
    await expect(page.getByRole("heading", { name: "Search results" })).toBeVisible();

    // Only eligible simple dish gets Quick add; required-choices dish gets Choose options; sold-out dish gets neither.
    await expect(page.getByRole("button", { name: "Quick add Chicken Ramen" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Quick add Custom Ramen" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Quick add Sold Out Ramen" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Choose options" })).toHaveAttribute(
      "href",
      `/en/restaurants/samboro-ramen?dish=${choiceDishId}`,
    );

    // Quick-add confirms server quantity and price.
    await page.getByRole("button", { name: "Quick add Chicken Ramen" }).click();
    await expect(page.getByText(/Added · Qty 1 · 49\.00 ILS/)).toBeVisible();

    // Failed favorite save restores unsaved state and shows retry recovery.
    failFavoriteWrite = true;
    const saveRestaurant = page.getByRole("button", { name: "Save Samboro Ramen to favorites" });
    await saveRestaurant.click();
    await expect(page.getByText("Could not update favorite. Previous state restored.")).toBeVisible();
    await expect(saveRestaurant).toHaveAttribute("aria-pressed", "false");

    failFavoriteWrite = false;
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByRole("button", { name: "Remove Samboro Ramen from favorites" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("saved targets open exact destinations and refresh waits for pending removal", async ({ page }) => {
    let removed = false;
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/v1/auth/session", route => route.fulfill({ json: customerSession("en", "light") }));
    await page.route("**/api/v1/auth/csrf", route => route.fulfill({ json: { csrfToken: "csrf-1" } }));
    await page.route("**/api/v1/account/favorites**", async route => {
      if (route.request().method() === "POST") {
        await gate;
        removed = true;
      }
      const favorites = discoveryPayload.items.slice(removed ? 1 : 0, 2).map(target => ({
        target_type: target.type, target_id: target.id, available: true, target,
        created_at: "2026-12-19T12:00:00Z",
      }));
      await route.fulfill({ json: { favorites } });
    });
    await page.goto("/en/account/favorites");
    const restaurant = page.getByRole("link", { name: "Samboro Ramen" });
    await expect(restaurant).toHaveAttribute("href", "/en/restaurants/samboro-ramen");
    const dish = page.getByRole("link", { name: "Chicken Ramen" });
    await expect(dish).toHaveAttribute("href", `/en/restaurants/samboro-ramen?dish=${simpleDishId}`);
    const pending = page.waitForRequest(req => req.method() === "POST" && req.url().endsWith("/account/favorites"));
    await page.getByRole("button", { name: "Remove" }).first().click();
    await pending;
    await page.getByRole("button", { name: "Refresh" }).click();
    release();
    await expect(restaurant).toHaveCount(0);
    await expect(dish).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove" })).toBeEnabled();
  });

  test("checks account cart conflicts and availability even during a favorites outage", async ({ page }) => {
    let simpleInStock = true;
    await page.route("**/api/v1/auth/session", route =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(customerSession("en", "light")) }),
    );
    await page.route("**/api/v1/account/addresses", route =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ addresses: [] }) }),
    );
    await page.route("**/api/v1/account/favorites**", route =>
      route.fulfill({ status: 503, json: { error: "unavailable" } }),
    );
    await page.route("**/api/v1/account/cart", route =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          revision: 3,
          lines: [{
            restaurant_id: otherRestaurantId,
            restaurant_slug: "zaatar-house",
            item_id: "99999999-9999-4999-8999-999999999999",
            name: { ar: "زعتر", en: "Zaatar" },
            quantity: 1,
            selections: [],
            choice_names: [],
            amount: "12.00",
            currency: "ILS",
          }],
        }),
      }),
    );
    await page.route("**/api/discovery**", route =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(discoveryPayload) }),
    );
    await page.route("**/api/discovery/product**", route => {
      const url = new URL(route.request().url());
      const itemId = url.searchParams.get("item_id");
      if (itemId === simpleDishId) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            product: {
              id: simpleDishId,
              restaurant_id: ramenId,
              revision: "1",
              name: { ar: "رامن الدجاج", en: "Chicken Ramen" },
              description: { ar: "مرق الدجاج", en: "Chicken broth" },
              price: { amount: "49.00", currency: "ILS" },
              image_url: null,
              groups: [],
              availability: { open: true, paused: false, in_stock: simpleInStock },
            },
          }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          product: {
            id: choiceDishId,
            restaurant_id: ramenId,
            revision: "1",
            name: { ar: "رامن مخصص", en: "Custom Ramen" },
            description: { ar: "اختر المرق", en: "Pick broth" },
            price: { amount: "52.00", currency: "ILS" },
            image_url: null,
            groups: [{
              id: groupId,
              name: { ar: "المرق", en: "Broth" },
              min: 1,
              max: 1,
              choices: [{ id: choiceId, name: { ar: "ميسو", en: "Miso" }, delta: "0.00", available: true }],
            }],
            availability: { open: true, paused: false, in_stock: true },
          },
        }),
      });
    });

    await page.goto("/en/search?q=ramen");
    const quickAdd = page.getByRole("button", { name: "Quick add Chicken Ramen" });
    await expect(quickAdd).toBeVisible();

    await quickAdd.click();
    await expect(page.getByText(/Your cart has items from Zaatar House\. It was not changed\./)).toBeVisible();

    simpleInStock = false;
    await quickAdd.click();
    await expect(page.getByText("This dish is no longer available.")).toBeVisible();
  });
});
