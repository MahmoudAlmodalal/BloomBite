import { expect, test } from "./catalog";

const ramenId = "a7009b91-f413-4ff1-ae83-2493ff511515";
const burgerHouseId = "d7bf6c6e-5c59-4d7d-9a6a-1a2b3c4d5e6f";
const chickenId = "1c517840-ff90-40bb-8531-55827fa7d96e";
const closedBurgerId = "2b5d8d33-4d4e-4f4b-9ad4-6f6a5b4c3d2e";
const ramenCategoryId = "44444444-4444-4444-8444-444444444441";
const burgersCategoryId = "44444444-4444-4444-8444-444444444442";
const sectionId = "b6ac17ac-a0c3-4f5e-84ca-578709ca178f";

const ramenName = { ar: "سامبورو رامن", en: "Samboro Ramen" };
const burgerHouseName = { ar: "بيت البرجر", en: "Burger House" };
const ramenDescription = { ar: "مطعم ياباني", en: "Japanese restaurant" };
const burgerDescription = { ar: "برجر مشوي", en: "Grilled burgers" };

const chicken = {
  id: chickenId,
  name: { ar: "رامن الدجاج", en: "Chicken Ramen" },
  description: { ar: "مرق الدجاج", en: "Chicken broth" },
  price: { amount: "49.00", currency: "ILS" },
  image_url: null as string | null,
};

function ramenCategory(sortOrder: number) {
  return {
    id: ramenCategoryId,
    slug: "ramen",
    name: { ar: "رامن", en: "Ramen" },
    image_url: null as string | null,
    sort_order: sortOrder,
    item_count: 2,
    items: [
      {
        type: "restaurant",
        id: ramenId,
        slug: "samboro-ramen",
        name: ramenName,
        description: ramenDescription,
        image_url: null,
        availability: { open: true, paused: false },
      },
      {
        type: "product",
        id: chickenId,
        restaurant: { id: ramenId, slug: "samboro-ramen", name: ramenName },
        name: chicken.name,
        description: chicken.description,
        price: chicken.price,
        image_url: null,
        availability: { open: true, paused: false, in_stock: true },
      },
    ],
  };
}

function burgersCategory(sortOrder: number) {
  return {
    id: burgersCategoryId,
    slug: "burgers",
    name: { ar: "برجر", en: "Burgers" },
    image_url: null as string | null,
    sort_order: sortOrder,
    item_count: 1,
    items: [
      {
        type: "product",
        id: closedBurgerId,
        restaurant: { id: burgerHouseId, slug: "burger-house", name: burgerHouseName },
        name: { ar: "برجر كلاسيك", en: "Classic Burger" },
        description: burgerDescription,
        price: { amount: "38.00", currency: "ILS" },
        image_url: null,
        availability: { open: false, paused: true, in_stock: false },
      },
    ],
  };
}

async function guestSession(page: import("@playwright/test").Page) {
  await page.route("**/api/v1/auth/session", route =>
    route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: "unauthenticated" }),
    }),
  );
}

async function customerSessionWithAddress(
  page: import("@playwright/test").Page,
  point: { latitude: string; longitude: string },
  language: "ar" | "en",
  theme: "light" | "dark",
) {
  await page.route("**/api/v1/auth/session", route =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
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
      }),
    }),
  );
  await page.route("**/api/v1/account/addresses", route =>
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
          latitude: point.latitude,
          longitude: point.longitude,
          is_default: true,
        }],
      }),
    }),
  );
}

test.describe("Platform-managed discovery categories (BB-11.3)", () => {
  test("follows configured order, displays availability badges, and navigates to restaurant and dish", async ({ page, catalog }) => {
    await guestSession(page);
    catalog.reply("/discovery/categories", {
      items: [ramenCategory(1), burgersCategory(2)],
    });
    catalog.reply("/restaurants/samboro-ramen", {
      id: ramenId,
      slug: "samboro-ramen",
      name: ramenName,
      description: ramenDescription,
      cover_url: null,
      sections: [{ id: sectionId, name: { ar: "رامن", en: "Ramen" }, items: [chicken] }],
    });
    catalog.reply("/restaurants/samboro-ramen/availability", {
      open: true,
      paused: false,
      sold_out: [],
    });
    catalog.reply(`/restaurants/${ramenId}/products/${chickenId}`, {
      ...chicken,
      restaurant_id: ramenId,
      revision: "1",
      groups: [],
      availability: { open: true, paused: false, in_stock: true },
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/en/categories");

    await expect(page.getByRole("heading", { level: 1, name: "All categories" })).toBeVisible();
    const region = page.getByRole("region", { name: "Marketplace categories" });
    const chips = region.locator("ul").first().getByRole("link");
    await expect(chips).toHaveCount(2);
    await expect(chips.nth(0)).toContainText("Ramen");
    await expect(chips.nth(0)).toContainText("2");
    await expect(chips.nth(0)).toHaveAttribute("aria-current", "true");
    await expect(chips.nth(0)).toHaveAttribute("href", "/en/categories?category=ramen");
    await expect(chips.nth(1)).toContainText("Burgers");
    await expect(chips.nth(1)).toContainText("1");
    await expect(chips.nth(1)).toHaveAttribute("href", "/en/categories?category=burgers");
    await expect(region.getByRole("heading", { level: 2 })).toHaveText("Ramen");

    await chips.nth(1).click();
    await expect(page).toHaveURL("/en/categories?category=burgers");
    await expect(region.getByRole("heading", { level: 2 })).toHaveText("Burgers");
    await expect(page.getByText("Closed", { exact: true })).toBeVisible();
    await expect(page.getByText("Ordering paused", { exact: true })).toBeVisible();
    await expect(page.getByText("Sold out", { exact: true })).toBeVisible();
    await expect(region.getByRole("link", { name: /Classic Burger/ }))
      .toHaveAttribute("href", `/en/restaurants/burger-house?dish=${closedBurgerId}`);

    await region.getByRole("link", { name: /Ramen/ }).first().click();
    await expect(page).toHaveURL("/en/categories?category=ramen");
    const dishLink = region.getByRole("link", { name: /Chicken Ramen/ });
    await expect(dishLink).toHaveAttribute("href", `/en/restaurants/samboro-ramen?dish=${chickenId}`);
    await dishLink.click();
    await expect(page).toHaveURL(`/en/restaurants/samboro-ramen?dish=${chickenId}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chicken Ramen");

    await page.goto("/en/categories?category=ramen");
    const restaurantLink = region.getByRole("link", { name: /Samboro Ramen.*Japanese restaurant/ });
    await expect(restaurantLink).toHaveAttribute("href", "/en/restaurants/samboro-ramen");
    await restaurantLink.click();
    await expect(page).toHaveURL("/en/restaurants/samboro-ramen");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Samboro Ramen");
    await expect(page.locator("main[data-restaurant-id]")).toHaveAttribute("data-restaurant-id", ramenId);
  });

  test("Arabic categories forward selected area, reflect reordering, and omit unpublished empty categories", async ({ page, catalog }) => {
    const point = { latitude: "31.500000", longitude: "34.500000" };
    await customerSessionWithAddress(page, point, "ar", "dark");

    const requested: string[] = [];
    page.on("request", request => {
      const url = new URL(request.url());
      if (url.pathname === "/api/discovery/categories") {
        requested.push(url.pathname + url.search);
      }
    });

    const scopedPath = "/discovery/categories?latitude=31.500000&longitude=34.500000";
    catalog.reply(scopedPath, {
      items: [burgersCategory(0), ramenCategory(1)],
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/ar/dark/categories");

    await expect(page.getByRole("heading", { level: 1, name: "كل الأصناف" })).toBeVisible();
    const region = page.getByRole("region", { name: "أصناف السوق" });
    const chips = region.locator("ul").first().getByRole("link");
    await expect(chips).toHaveCount(2);
    await expect(chips.nth(0)).toContainText("برجر");
    await expect(chips.nth(1)).toContainText("رامن");
    await expect(region.getByRole("heading", { level: 2 })).toHaveText("برجر");
    await expect(page.getByText("مغلق", { exact: true })).toBeVisible();
    await expect(page.getByText("الطلبات متوقفة", { exact: true })).toBeVisible();
    await expect(page.getByText("نفد المخزون", { exact: true })).toBeVisible();
    await expect(region.getByRole("link", { name: /برجر كلاسيك/ }))
      .toHaveAttribute("href", `/ar/dark/restaurants/burger-house?dish=${closedBurgerId}`);
    expect(catalog.calls(scopedPath)).toBe(1);
    expect(requested).toEqual(["/api/discovery/categories?latitude=31.500000&longitude=34.500000"]);

    // Simulate unpublishing the last listing in Burgers and keeping Ramen only.
    catalog.reply(scopedPath, {
      items: [ramenCategory(0)],
    });
    await page.reload();
    await expect(chips).toHaveCount(1);
    await expect(chips.nth(0)).toContainText("رامن");
    await expect(region.getByRole("heading", { level: 2 })).toHaveText("رامن");
    await expect(region.getByRole("link", { name: /رامن الدجاج/ }))
      .toHaveAttribute("href", `/ar/dark/restaurants/samboro-ramen?dish=${chickenId}`);
  });

  test("renders bilingual empty and unavailable states cleanly", async ({ page, catalog }) => {
    await guestSession(page);
    catalog.reply("/discovery/categories", { items: [] });

    await page.goto("/en/categories");
    await expect(page.getByText("No categories have available listings for this area.")).toBeVisible();

    await page.goto("/categories");
    await expect(page.getByText("لا توجد أصناف بها عروض متاحة لهذه المنطقة.")).toBeVisible();

    catalog.reply("/discovery/categories", { error: "categories_unavailable" }, 503);

    await page.goto("/en/categories");
    await expect(page.getByText("Categories are currently unavailable.")).toBeVisible();

    await page.goto("/categories");
    await expect(page.getByText("الأصناف غير متوفرة حالياً.")).toBeVisible();
  });
});
