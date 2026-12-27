import { expect, test } from "./catalog";

const oliveId = "11111111-1111-4111-8111-111111111111";
const closedId = "22222222-2222-4222-8222-222222222222";
const knafehId = "33333333-3333-4333-8333-333333333333";
const soldOutId = "44444444-4444-4444-8444-444444444444";
const sectionId = "55555555-5555-4555-8555-555555555555";

const oliveName = { ar: "مقهى الزيتون", en: "Olive Cafe" };
const closedName = { ar: "مطعم الأرز", en: "Cedar Kitchen" };

const oliveRestaurant = {
  type: "restaurant",
  id: oliveId,
  slug: "olive-cafe",
  name: oliveName,
  description: { ar: "مأكولات ومشروبات طازجة", en: "Fresh food and drinks" },
  image_url: null,
  availability: { open: true, paused: false },
};

const closedRestaurant = {
  type: "restaurant",
  id: closedId,
  slug: "cedar-kitchen",
  name: closedName,
  description: { ar: "مطبخ شامي", en: "Levantine kitchen" },
  image_url: null,
  availability: { open: false, paused: true },
};

const knafehProduct = {
  type: "product",
  id: knafehId,
  restaurant: { id: oliveId, slug: "olive-cafe", name: oliveName },
  name: { ar: "كنافة بالجبن", en: "Cheese Knafeh" },
  description: { ar: "كنافة ساخنة", en: "Warm cheese knafeh" },
  price: { amount: "18.50", currency: "ILS" },
  image_url: null,
  availability: { open: true, paused: false, in_stock: true },
};

const soldOutProduct = {
  type: "product",
  id: soldOutId,
  restaurant: { id: oliveId, slug: "olive-cafe", name: oliveName },
  name: { ar: "بقلاوة", en: "Baklava" },
  description: { ar: "بقلاوة بالفستق", en: "Pistachio baklava" },
  price: { amount: "12.00", currency: "ILS" },
  image_url: null,
  availability: { open: true, paused: false, in_stock: false },
};

function oliveMenu() {
  return {
    id: oliveId,
    slug: "olive-cafe",
    name: oliveName,
    description: oliveRestaurant.description,
    cover_url: null,
    sections: [{
      id: sectionId,
      name: { ar: "حلويات", en: "Desserts" },
      items: [
        {
          id: knafehId,
          name: knafehProduct.name,
          description: knafehProduct.description,
          price: knafehProduct.price,
          image_url: null,
        },
        {
          id: soldOutId,
          name: soldOutProduct.name,
          description: soldOutProduct.description,
          price: soldOutProduct.price,
          image_url: null,
        },
      ],
    }],
  };
}

function oliveProductDetail() {
  return {
    id: knafehId,
    restaurant_id: oliveId,
    section_id: sectionId,
    name: knafehProduct.name,
    description: knafehProduct.description,
    price: knafehProduct.price,
    image_url: null,
    groups: [],
    revision: "1",
    availability: knafehProduct.availability,
  };
}

function guestSession(page: import("@playwright/test").Page) {
  return page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ error: { code: "unauthorized" } }) }),
  );
}

test("curated picks preserve mixed order, show accurate availability and navigate to exact restaurant and dish", async ({ page, catalog }) => {
  await guestSession(page);
  catalog.reply("/restaurants", { restaurants: [] });
  catalog.reply("/discovery/categories", { categories: [] });
  catalog.reply("/discovery/featured?limit=20", {
    items: [knafehProduct, oliveRestaurant, soldOutProduct, closedRestaurant],
  });
  catalog.reply("/restaurants/olive-cafe", oliveMenu());
  catalog.reply(`/restaurants/${oliveId}/products/${knafehId}`, oliveProductDetail());
  catalog.reply(`/restaurants/${oliveId}/availability`, { open: true, paused: false, sold_out: [soldOutId] });

  await page.goto("/en");

  const section = page.locator('[data-curated-picks="true"]');
  await expect(section).toBeVisible();
  await expect(section.getByRole("heading", { name: "Curated picks" })).toBeVisible();
  await expect(section.getByText("Selected by BloomBite editors")).toBeVisible();

  // No fabricated claims or demo preview without ?preview=1
  await expect(page.getByRole("heading", { name: "Demo preview" })).toHaveCount(0);
  await expect(section).not.toContainText(/most ordered|popular|rating|★|delivery|min/i);

  // Preserves exact mixed placement order from API
  const entries = section.locator("[data-placement-id]");
  await expect(entries).toHaveCount(4);
  const actualOrder = await entries.evaluateAll((nodes) =>
    nodes.map((node) => `${node.getAttribute("data-placement-type")}:${node.getAttribute("data-placement-id")}`),
  );
  expect(actualOrder).toEqual([
    `product:${knafehId}`,
    `restaurant:${oliveId}`,
    `product:${soldOutId}`,
    `restaurant:${closedId}`,
  ]);

  // Availability badges
  await expect(entries.nth(0)).toContainText("Available");
  await expect(entries.nth(1)).toContainText("Available");
  await expect(entries.nth(2)).toContainText("Sold out");
  await expect(entries.nth(3)).toContainText("Paused");

  // Exact hrefs (?dish= for products, /restaurants/<slug> for restaurants)
  const knafehLink = entries.nth(0).getByRole("link", { name: "Cheese Knafeh" });
  await expect(knafehLink).toHaveAttribute("href", `/en/restaurants/olive-cafe?dish=${knafehId}`);
  await expect(entries.nth(1).getByRole("link", { name: "Olive Cafe" }))
    .toHaveAttribute("href", "/en/restaurants/olive-cafe");

  // Navigate to exact dish page
  await knafehLink.click();
  await expect(page).toHaveURL(new RegExp(`/en/restaurants/olive-cafe\\?dish=${knafehId}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Cheese Knafeh");
});

test("empty or failed curated listings omit the section without fixture fallback", async ({ page, catalog }) => {
  await guestSession(page);
  catalog.reply("/restaurants", { restaurants: [] });
  catalog.reply("/discovery/categories", { categories: [] });
  catalog.reply("/discovery/featured?limit=20", { items: [] });

  const empty = page.waitForResponse("**/api/discovery/featured");
  await page.goto("/");
  expect((await empty).status()).toBe(200);
  await expect(page.locator('[data-curated-picks="true"]')).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "معاينة تجريبية" })).toHaveCount(0);

  catalog.reply("/discovery/featured?limit=20", { error: { code: "unavailable" } }, 503);
  const failed = page.waitForResponse("**/api/discovery/featured");
  await page.goto("/ar/dark");
  expect((await failed).status()).toBe(503);
  await expect(page.locator('[data-curated-picks="true"]')).toHaveCount(0);
});

test("home ignores URL coordinate params and uses selected destination from DestinationProvider", async ({ page, catalog }) => {
  await page.route("**/api/v1/auth/session", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: 7,
        email: "customer@example.test",
        name: "Customer",
        phone: "",
        has_photo: false,
        language: "en",
        theme: "light",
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
      }),
    }),
  );
  await page.route("**/api/v1/account/addresses", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        addresses: [{
          id: 3,
          revision: 4,
          name: "Home",
          address: "10 Market Road",
          instructions: "",
          latitude: "31.500000",
          longitude: "34.500000",
          is_default: true,
        }],
      }),
    }),
  );

  catalog.reply("/restaurants", { restaurants: [] });
  catalog.reply("/discovery/categories", { categories: [] });
  catalog.reply("/discovery/search?q=olive&latitude=31.500000&longitude=34.500000&limit=20", { items: [oliveRestaurant] });
  catalog.reply("/discovery/featured?latitude=31.500000&longitude=34.500000&limit=20", { items: [oliveRestaurant] });
  catalog.reply("/discovery/featured?limit=20", { items: [closedRestaurant] });

  // URL coordinate query params on home are ignored
  await page.goto("/en?latitude=12.3456&longitude=65.4321");
  await expect(page.locator('[data-curated-picks="true"]')).toBeVisible();
  expect(catalog.calls("/discovery/featured?latitude=12.3456&longitude=65.4321&limit=20")).toBe(0);
  expect(catalog.calls("/discovery/featured?limit=20")).toBe(0);
  await expect(page.locator(`[data-placement-id="${oliveId}"]`)).toBeVisible();

  // Load default destination on /en/search then client-navigate back to /en
  await page.goto("/en/search?q=olive");
  await expect(page.getByRole("heading", { name: "Search results" })).toBeVisible();
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL(/\/en$/);

  const section = page.locator('[data-curated-picks="true"]');
  await expect(section).toBeVisible();
  await expect(section.locator(`[data-placement-id="${oliveId}"]`)).toBeVisible();
  expect(catalog.calls("/discovery/featured?latitude=31.500000&longitude=34.500000&limit=20")).toBeGreaterThanOrEqual(1);
});

test("explicit preview=1 shows demo preview sections while default hides them", { tag: "@qa" }, async ({ page, catalog }) => {
  await guestSession(page);
  catalog.reply("/restaurants", { restaurants: [] });
  catalog.reply("/discovery/categories", { categories: [] });
  catalog.reply("/discovery/featured?limit=20", { items: [] });

  await page.goto("/en?preview=1");
  await expect(page.getByRole("heading", { name: "Demo preview" })).toBeVisible();
});
