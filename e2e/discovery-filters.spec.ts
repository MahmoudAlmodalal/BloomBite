import { expect, test } from "./catalog";

const ramenId = "a7009b91-f413-4ff1-ae83-2493ff511515";
const description = { ar: "مطعم ياباني", en: "Japanese restaurant" };

function productItem(
  index: number,
  amount: string,
  overrides: {
    open?: boolean;
    paused?: boolean;
    in_stock?: boolean;
    enName?: string;
    arName?: string;
  } = {},
) {
  const suffix = String(index).padStart(12, "0");
  return {
    type: "product" as const,
    id: `1c517840-ff90-40bb-8531-${suffix}`,
    restaurant: {
      id: ramenId,
      slug: "samboro-ramen",
      name: { ar: "سامبورو رامن", en: "Samboro Ramen" },
    },
    name: {
      ar: overrides.arName ?? `رامن ${index}`,
      en: overrides.enName ?? `Ramen Dish ${index}`,
    },
    description,
    price: { amount, currency: "ILS" },
    image_url: null as string | null,
    availability: {
      open: overrides.open ?? true,
      paused: overrides.paused ?? false,
      in_stock: overrides.in_stock ?? true,
    },
  };
}

function pagePayload(items: unknown[], total: number, offset = 0, limit = 20) {
  return {
    items,
    total,
    offset,
    limit,
    has_more: offset + items.length < total,
  };
}

function searchPath(
  query: string,
  options: {
    point?: { latitude: string; longitude: string };
    minPrice?: string;
    maxPrice?: string;
    sort?: "relevance" | "price_asc" | "price_desc";
    limit?: number;
    offset?: number;
  } = {},
) {
  const params = new URLSearchParams();
  params.set("q", query);
  if (options.point) {
    params.set("latitude", options.point.latitude);
    params.set("longitude", options.point.longitude);
  }
  if (options.minPrice !== undefined) params.set("min_price", options.minPrice);
  if (options.maxPrice !== undefined) params.set("max_price", options.maxPrice);
  if (options.sort && options.sort !== "relevance") params.set("sort", options.sort);
  params.set("limit", String(options.limit ?? 20));
  if (options.offset && options.offset > 0) params.set("offset", String(options.offset));
  return `/discovery/search?${params}`;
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

test.describe("Discovery filtering, sorting, and pagination (BB-11.2)", () => {
  test("keeps equal-price results stably ordered across pages without duplicates or rating filter", async ({ page, catalog }) => {
    await guestSession(page);
    const items = Array.from({ length: 22 }, (_, i) => productItem(i + 1, "25.00"));
    const page1Path = searchPath("ramen", { sort: "price_asc", limit: 20, offset: 0 });
    const page2Path = searchPath("ramen", { sort: "price_asc", limit: 20, offset: 20 });

    catalog.reply(page1Path, pagePayload(items.slice(0, 20), 22, 0, 20));
    catalog.reply(page2Path, pagePayload(items.slice(20, 22), 22, 20, 20));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/en/search?q=ramen&sort=price_asc");

    await expect(page.getByRole("heading", { name: "Search results" })).toBeVisible();
    await expect(page.getByText("20 of 22 matches")).toBeVisible();

    const controls = page.getByLabel("Filters and sorting");
    await expect(controls).toBeVisible();
    await expect(controls.getByText(/rating|stars/i)).toHaveCount(0);

    const renderedTitles = page.locator("main ul li h3");
    await expect(renderedTitles).toHaveCount(20);
    await expect(renderedTitles.first()).toHaveText("Ramen Dish 1");
    await expect(renderedTitles.last()).toHaveText("Ramen Dish 20");

    await page.getByRole("button", { name: "Load more (20 of 22)" }).click();
    await expect(page.getByText("22 of 22 matches")).toBeVisible();
    await expect(renderedTitles).toHaveCount(22);

    const allTitles = await renderedTitles.allTextContents();
    expect(new Set(allTitles).size).toBe(22);
    expect(allTitles[20]).toBe("Ramen Dish 21");
    expect(allTitles[21]).toBe("Ramen Dish 22");
    await expect(page.getByRole("button", { name: /Load more/ })).toHaveCount(0);

    expect(catalog.calls(page1Path)).toBe(1);
    expect(catalog.calls(page2Path)).toBe(1);
  });

  test("validates price boundaries, resets pagination on filter or sort change, and handles empty results", async ({ page, catalog }) => {
    await guestSession(page);
    const defaultItems = Array.from({ length: 21 }, (_, i) => productItem(i + 1, `${15 + i}.00`));
    const boundedItems = [
      productItem(101, "20.00", { enName: "Boundary Low" }),
      productItem(102, "30.00", { enName: "Middle Dish" }),
      productItem(103, "40.00", { enName: "Boundary High" }),
    ];

    const defaultPage1 = searchPath("ramen", { limit: 20, offset: 0 });
    const defaultPage2 = searchPath("ramen", { limit: 20, offset: 20 });
    const boundedPath = searchPath("ramen", { minPrice: "20", maxPrice: "40", limit: 20 });
    const boundedOffset20 = searchPath("ramen", { minPrice: "20", maxPrice: "40", limit: 20, offset: 20 });
    const sortedDescPath = searchPath("ramen", {
      minPrice: "20",
      maxPrice: "40",
      sort: "price_desc",
      limit: 20,
    });
    const emptyPath = searchPath("ramen", { minPrice: "90", maxPrice: "100", sort: "price_desc", limit: 20 });

    catalog.reply(defaultPage1, pagePayload(defaultItems.slice(0, 20), 21, 0, 20));
    catalog.reply(defaultPage2, pagePayload(defaultItems.slice(20, 21), 21, 20, 20));
    catalog.reply(boundedPath, pagePayload(boundedItems, 3, 0, 20));
    catalog.reply(sortedDescPath, pagePayload([...boundedItems].reverse(), 3, 0, 20));
    catalog.reply(emptyPath, pagePayload([], 0, 0, 20));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/en/search?q=ramen");

    await expect(page.getByText("20 of 21 matches")).toBeVisible();
    await page.getByRole("button", { name: "Load more (20 of 21)" }).click();
    await expect(page.getByText("21 of 21 matches")).toBeVisible();

    await page.getByLabel("Min price").fill("50");
    await page.getByLabel("Max price").fill("20");
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page.locator("main").getByRole("alert")).toHaveText("Enter valid prices with minimum not greater than maximum.");
    await expect(page).toHaveURL("/en/search?q=ramen");

    await page.getByLabel("Min price").fill("20");
    await page.getByLabel("Max price").fill("40");
    await page.getByRole("button", { name: "Apply" }).click();

    await expect(page).toHaveURL("/en/search?q=ramen&min_price=20&max_price=40");
    await expect(page.getByText("3 of 3 matches")).toBeVisible();
    await expect(page.locator("main ul li h3")).toHaveText(["Boundary Low", "Middle Dish", "Boundary High"]);
    expect(catalog.calls(boundedPath)).toBe(1);
    expect(catalog.calls(boundedOffset20)).toBe(0);

    await page.getByLabel("Sort results").selectOption("price_desc");
    await expect(page).toHaveURL("/en/search?q=ramen&min_price=20&max_price=40&sort=price_desc");
    await expect(page.locator("main ul li h3")).toHaveText(["Boundary High", "Middle Dish", "Boundary Low"]);
    expect(catalog.calls(sortedDescPath)).toBe(1);

    await page.getByLabel("Min price").fill("90");
    await page.getByLabel("Max price").fill("100");
    await page.getByRole("button", { name: "Apply" }).click();

    await expect(page).toHaveURL("/en/search?q=ramen&min_price=90&max_price=100&sort=price_desc");
    await expect(page.getByRole("heading", { name: "No matches" })).toBeVisible();
    await expect(page.getByText("0 of 0 matches")).toBeVisible();
    await expect(
      page.getByText("No results match these filters. Try adjusting price or broadening delivery coverage."),
    ).toBeVisible();

    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(page).toHaveURL("/en/search?q=ramen");
    await expect(page.getByText("20 of 21 matches")).toBeVisible();
  });

  test("Arabic coverage toggle resets pagination and switches between selected area and all areas", async ({ page, catalog }) => {
    const point = { latitude: "31.500000", longitude: "34.500000" };
    await customerSessionWithAddress(page, point, "ar");

    const areaItems = Array.from({ length: 21 }, (_, i) =>
      productItem(i + 1, "30.00", { arName: `طبق منطقة ${i + 1}` }),
    );
    const broadItems = [
      productItem(201, "22.00", { arName: "طبق كل المناطق 1" }),
      productItem(202, "28.00", { arName: "طبق كل المناطق 2" }),
    ];

    const areaPage1 = searchPath("رامن", { point, limit: 20, offset: 0 });
    const areaPage2 = searchPath("رامن", { point, limit: 20, offset: 20 });
    const broadPage1 = searchPath("رامن", { limit: 20, offset: 0 });
    const broadOffset20 = searchPath("رامن", { limit: 20, offset: 20 });

    catalog.reply(areaPage1, pagePayload(areaItems.slice(0, 20), 21, 0, 20));
    catalog.reply(areaPage2, pagePayload(areaItems.slice(20, 21), 21, 20, 20));
    catalog.reply(broadPage1, pagePayload(broadItems, 2, 0, 20));

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/search?q=رامن");

    await expect(page.getByRole("heading", { name: "نتائج البحث" })).toBeVisible();
    await expect(page.getByText("20 من 21 نتيجة")).toBeVisible();

    const controls = page.getByLabel("التصفية والترتيب");
    await expect(controls.getByText(/تقييم|نجوم/)).toHaveCount(0);
    await expect(page.getByLabel("ترتيب النتائج").locator("option")).toHaveText([
      "الأكثر صلة",
      "السعر: من الأقل للأعلى",
      "السعر: من الأعلى للأقل",
    ]);

    const coverageBtn = page.getByRole("button", { name: "ضمن منطقة التوصيل المختارة" });
    await expect(coverageBtn).toHaveAttribute("aria-pressed", "false");
    expect(catalog.calls(areaPage1)).toBe(1);
    expect(catalog.calls(broadPage1)).toBe(0);

    await page.getByRole("button", { name: "عرض المزيد (20 من 21)" }).click();
    await expect(page.getByText("21 من 21 نتيجة")).toBeVisible();

    await coverageBtn.click();
    await expect(page).toHaveURL(/coverage=all/);
    await expect(page.getByRole("button", { name: "عرض كل المناطق المنشورة" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("2 من 2 نتيجة")).toBeVisible();
    await expect(page.locator("main ul li h3")).toHaveText(["طبق كل المناطق 1", "طبق كل المناطق 2"]);

    expect(catalog.calls(broadPage1)).toBe(1);
    expect(catalog.calls(broadOffset20)).toBe(0);
  });

  test("discards stale discovery responses when a newer sort resolves first", async ({ page, catalog }) => {
    await guestSession(page);
    const oldPath = searchPath("ramen", { sort: "price_asc", limit: 20 });
    const newPath = searchPath("ramen", { sort: "price_desc", limit: 20 });
    catalog.reply(oldPath, pagePayload([productItem(301, "19.00", { enName: "Slow Old Dish" })], 1, 0, 20));
    catalog.reply(newPath, pagePayload([productItem(302, "89.00", { enName: "Fresh New Dish" })], 1, 0, 20));

    let releaseOld!: () => void;
    let oldHeld!: () => void;
    const holdOld = new Promise<void>(resolve => {
      releaseOld = resolve;
    });
    const oldStarted = new Promise<void>(resolve => {
      oldHeld = resolve;
    });

    await page.route("**/api/discovery?*", async route => {
      const url = new URL(route.request().url());
      if (url.searchParams.get("sort") === "price_asc") {
        oldHeld();
        await holdOld;
      }
      await route.continue();
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/en/search?q=ramen&sort=price_asc");
    await oldStarted;

    await page.getByLabel("Sort results").selectOption("price_desc");
    await expect(page).toHaveURL("/en/search?q=ramen&sort=price_desc");
    await expect(page.getByText("Fresh New Dish", { exact: true })).toBeVisible();

    releaseOld();
    await page.waitForTimeout(250);
    await expect(page.getByText("Fresh New Dish", { exact: true })).toBeVisible();
    await expect(page.getByText("Slow Old Dish", { exact: true })).toHaveCount(0);
  });
});
