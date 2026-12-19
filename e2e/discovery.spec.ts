import { expect, test } from "./catalog";

const ramenId = "a7009b91-f413-4ff1-ae83-2493ff511515";
const houseId = "d7bf6c6e-5c59-4d7d-9a6a-1a2b3c4d5e6f";
const chickenId = "1c517840-ff90-40bb-8531-55827fa7d96e";
const spicyId = "2b5d8d33-4d4e-4f4b-9ad4-6f6a5b4c3d2e";
const sectionId = "b6ac17ac-a0c3-4f5e-84ca-578709ca178f";
const groupId = "36d0adbb-d975-47e4-afa9-a329d178c59f";
const eggId = "b57b383f-68ab-4a89-87f2-0507ad10160c";

const ramenName = { ar: "سامبورو رامن", en: "Samboro Ramen" };
const houseName = { ar: "سامبورو رامن هاوس", en: "Samboro Ramen House" };
const description = { ar: "مطعم ياباني", en: "Japanese restaurant" };
const chicken = {
  id: chickenId,
  name: { ar: "رامن الدجاج", en: "Chicken Ramen" },
  description: { ar: "مرق الدجاج", en: "Chicken broth" },
  price: { amount: "49.00", currency: "ILS" },
  image_url: null as string | null,
};
const spicy = {
  id: spicyId,
  name: { ar: "رامن حار", en: "Spicy Ramen" },
  description: { ar: "مرق حار", en: "Spicy broth" },
  price: { amount: "51.25", currency: "ILS" },
  image_url: null as string | null,
};

function ramenMenu() {
  return {
    id: ramenId,
    slug: "samboro-ramen",
    name: ramenName,
    description,
    cover_url: null as string | null,
    sections: [{ id: sectionId, name: { ar: "رامن", en: "Ramen" }, items: [chicken, spicy] }],
  };
}

function houseMenu() {
  return {
    id: houseId,
    slug: "samboro-ramen-house",
    name: houseName,
    description,
    cover_url: null as string | null,
    sections: [{
      id: "b6ac17ac-a0c3-4f5e-84ca-578709ca1790",
      name: { ar: "رامن", en: "Ramen" },
      items: [chicken],
    }],
  };
}

function discoveryItems() {
  return [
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
      type: "restaurant",
      id: houseId,
      slug: "samboro-ramen-house",
      name: houseName,
      description,
      image_url: null,
      availability: { open: false, paused: true },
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
    {
      type: "product",
      id: spicyId,
      restaurant: { id: ramenId, slug: "samboro-ramen", name: ramenName },
      name: spicy.name,
      description: spicy.description,
      price: spicy.price,
      image_url: null,
      availability: { open: false, paused: true, in_stock: false },
    },
  ];
}

function searchPath(query: string, point?: { latitude: string; longitude: string }) {
  const params = new URLSearchParams();
  params.set("q", query);
  if (point) {
    params.set("latitude", point.latitude);
    params.set("longitude", point.longitude);
  }
  params.set("limit", "20");
  return `/discovery/search?${params}`;
}

async function guestSession(page: import("@playwright/test").Page) {
  await page.route("**/api/v1/auth/session", route => route.fulfill({
    status: 401,
    contentType: "application/json",
    body: JSON.stringify({ error: "unauthenticated" }),
  }));
}

test("live search finds bilingual targets, labels availability and opens exact destinations", async ({ page, catalog }) => {
  await guestSession(page);
  catalog.reply(searchPath("ramen"), { items: discoveryItems() });
  catalog.reply("/restaurants/samboro-ramen", ramenMenu());
  catalog.reply("/restaurants/samboro-ramen/availability", { open: true, paused: false, sold_out: [] });
  catalog.reply("/restaurants/samboro-ramen-house", houseMenu());
  catalog.reply("/restaurants/samboro-ramen-house/availability", { open: false, paused: true, sold_out: [] });
  catalog.reply(`/restaurants/${ramenId}/products/${chickenId}`, {
    ...chicken,
    restaurant_id: ramenId,
    revision: "1",
    groups: [{
      id: groupId,
      name: { ar: "الإضافات", en: "Extras" },
      min: 0,
      max: 1,
      choices: [{ id: eggId, name: { ar: "بيض", en: "Egg" }, delta: "2.25", available: true }],
    }],
    availability: { open: true, paused: false, in_stock: true },
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en/search?q=ramen");
  await expect(page.getByRole("heading", { name: "Search results" })).toBeVisible();
  await expect(page.getByText("4 matches")).toBeVisible();

  const ramen = page.getByRole("link", { name: "Samboro Ramen, View menu", exact: true });
  const house = page.getByRole("link", { name: "Samboro Ramen House, Restaurant closed, Ordering paused, View menu", exact: true });
  const chickenLink = page.getByRole("link", { name: "Samboro Ramen, Chicken Ramen, View dish", exact: true });
  const spicyLink = page.getByRole("link", { name: "Samboro Ramen, Spicy Ramen, Restaurant closed, Ordering paused, Sold out, View dish", exact: true });
  await expect(ramen).toHaveAttribute("href", "/en/restaurants/samboro-ramen");
  await expect(house).toHaveAttribute("href", "/en/restaurants/samboro-ramen-house");
  await expect(chickenLink).toHaveAttribute("href", `/en/restaurants/samboro-ramen?dish=${chickenId}`);
  await expect(spicyLink).toHaveAttribute("href", `/en/restaurants/samboro-ramen?dish=${spicyId}`);
  await expect(page.getByText("Sold out")).toBeVisible();
  expect(catalog.calls(searchPath("ramen"))).toBe(1);

  await chickenLink.click();
  await expect(page).toHaveURL(`/en/restaurants/samboro-ramen?dish=${chickenId}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Chicken Ramen");
  await expect(page.getByRole("checkbox", { name: /Egg/ })).toBeVisible();
  await page.getByRole("checkbox", { name: /Egg/ }).check();
  await expect(page.getByRole("status", { name: "Total" })).toHaveText("51.25 ILS");

  await page.goto("/en/search?q=ramen");
  await expect(page.getByRole("heading", { name: "Search results" })).toBeVisible();
  await house.click();
  await expect(page).toHaveURL("/en/restaurants/samboro-ramen-house");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Samboro Ramen House");
  await expect(page.locator("main[data-restaurant-id]")).toHaveAttribute("data-restaurant-id", houseId);
});

test("Arabic search forwards the selected destination and renders Arabic labels", async ({ page, catalog }) => {
  let identityHeader: string | undefined;
  await page.route("**/api/v1/auth/session", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      id: 7,
      email: "customer@example.test",
      name: "Customer",
      phone: "",
      has_photo: false,
      language: "ar",
      theme: "dark",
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
  }));
  await page.route("**/api/v1/account/addresses", route => {
    identityHeader = route.request().headers()["x-identity-id"];
    return route.fulfill({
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
    });
  });
  const point = { latitude: "31.500000", longitude: "34.500000" };
  catalog.reply(searchPath("رامن", point), { items: discoveryItems() });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ar/dark/search?q=رامن");
  await expect(page.getByRole("heading", { name: "نتائج البحث" })).toBeVisible();
  await expect(page.getByText("عدد النتائج: 4")).toBeVisible();
  expect(identityHeader).toBe("7");
  expect(catalog.calls(searchPath("رامن", point))).toBe(1);
  expect(catalog.calls(searchPath("رامن"))).toBe(0);

  await expect(page.getByRole("link", { name: "سامبورو رامن، عرض القائمة", exact: true }))
    .toHaveAttribute("href", "/ar/dark/restaurants/samboro-ramen");
  await expect(page.getByRole("link", { name: "سامبورو رامن هاوس، المطعم مغلق، الطلبات متوقفة مؤقتًا، عرض القائمة", exact: true }))
    .toHaveAttribute("href", "/ar/dark/restaurants/samboro-ramen-house");
  await expect(page.getByRole("link", { name: "سامبورو رامن، رامن الدجاج، عرض الطبق", exact: true }))
    .toHaveAttribute("href", `/ar/dark/restaurants/samboro-ramen?dish=${chickenId}`);
  await expect(page.getByRole("link", { name: "سامبورو رامن، رامن حار، المطعم مغلق، الطلبات متوقفة مؤقتًا، نفد المخزون، عرض الطبق", exact: true }))
    .toHaveAttribute("href", `/ar/dark/restaurants/samboro-ramen?dish=${spicyId}`);
});

test("search failures stay retryable and empty results never substitute demo records", async ({ page, catalog }) => {
  await guestSession(page);
  catalog.reply(searchPath("zzz"), {
    error: { code: "catalog_unavailable", request_id: ramenId },
  }, 503);
  await page.route("**/api/discovery?*", route => route.continue());

  await page.goto("/en/search?q=zzz");
  await expect(page.getByRole("heading", { name: "Search unavailable" })).toBeVisible();
  await expect(page.locator("main").getByRole("alert")).toContainText("Search is unavailable right now.");
  await expect(page.getByText("No matches")).toHaveCount(0);
  await expect(page.getByText("0 matches")).toHaveCount(0);
  await expect(page.getByText("Margherita Pizza")).toHaveCount(0);
  await expect(page.getByText("Classic Burger")).toHaveCount(0);
  expect(catalog.calls(searchPath("zzz"))).toBe(1);

  catalog.reply(searchPath("zzz"), { items: [] });
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "No matches" })).toBeVisible();
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
  await expect(page.getByText("0 matches")).toBeVisible();
  await expect(page.getByText("Try a different dish or restaurant name, or pick one of the suggested searches.")).toBeVisible();
  await expect(page.getByText("Margherita Pizza")).toHaveCount(0);
  expect(catalog.calls(searchPath("zzz"))).toBe(2);
});
