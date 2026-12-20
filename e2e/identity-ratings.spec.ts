import { expect, test, type Page } from "@playwright/test";
import { BACKEND } from "./order-helpers";

type StoredReview = {
  id: string;
  restaurant_id: string;
  slug: string;
  rating: number;
  text: string;
  status: "published" | "hidden" | "pending";
  published_at: string;
  created_at: string;
  order_id: string;
  customer_email: string;
  customer_phone: string;
};

type CatalogRestaurant = {
  id: string;
  slug: string;
  name: { ar: string; en: string };
};

function summarize(restaurant: CatalogRestaurant, stored: StoredReview[]) {
  const distribution: Record<"1" | "2" | "3" | "4" | "5", number> = {
    "1": 0,
    "2": 0,
    "3": 0,
    "4": 0,
    "5": 0,
  };
  let totalScore = 0;
  for (const row of stored) {
    if (row.restaurant_id !== restaurant.id || row.status !== "published") continue;
    distribution[String(row.rating) as "1" | "2" | "3" | "4" | "5"] += 1;
    totalScore += row.rating;
  }
  const count = Object.values(distribution).reduce((sum, n) => sum + n, 0);
  const average = count > 0 ? Math.round((totalScore / count) * 100) / 100 : null;
  return {
    restaurant_id: restaurant.id,
    slug: restaurant.slug,
    count,
    average,
    distribution,
  };
}

function toPublicReview(row: StoredReview) {
  return {
    id: row.id,
    restaurant_id: row.restaurant_id,
    rating: row.rating,
    text: row.text,
    published_at: row.published_at,
    created_at: row.created_at,
  };
}

async function mountPublicReviews(
  page: Page,
  restaurants: CatalogRestaurant[],
  getStore: () => StoredReview[],
) {
  await page.route(/\/api\/v1\/account\/public-ratings(?:\?|$)/, async route => {
    const stored = getStore();
    await route.fulfill({
      headers: { "Cache-Control": "no-store" },
      json: { items: restaurants.map(item => summarize(item, stored)) },
    });
  });

  await page.route(/\/api\/v1\/account\/public-reviews(?:\?|$)/, async route => {
    const url = new URL(route.request().url());
    const slug = url.searchParams.get("slug");
    const restaurantId = url.searchParams.get("restaurant_id");
    const ratingParam = url.searchParams.get("rating");
    const restaurant = restaurants.find(item =>
      slug ? item.slug === slug : item.id === restaurantId,
    );
    if (!restaurant) {
      await route.fulfill({ status: 404, json: { error: "restaurant_not_found" } });
      return;
    }
    const rating = ratingParam && /^[1-5]$/.test(ratingParam) ? Number(ratingParam) : null;
    if (ratingParam !== null && rating === null) {
      await route.fulfill({ status: 400, json: { error: "invalid_rating" } });
      return;
    }
    const stored = getStore();
    const published = stored.filter(
      row => row.restaurant_id === restaurant.id && row.status === "published",
    );
    const filtered = rating === null ? published : published.filter(row => row.rating === rating);
    await route.fulfill({
      headers: { "Cache-Control": "no-store" },
      json: {
        restaurant: { id: restaurant.id, slug: restaurant.slug, name: restaurant.name },
        summary: summarize(restaurant, stored),
        filter: { rating },
        filtered_count: filtered.length,
        reviews: filtered.map(toPublicReview),
      },
    });
  });
}

function restaurantCard(page: Page, name: string) {
  return page.getByRole("article").filter({
    has: page.getByRole("link", { name, exact: true }),
  });
}

test("anonymous visitors see live zero-review states and empty filters without authentication", async ({ page }) => {
  const ratingsRes = await page.request.get("/api/v1/account/public-ratings");
  expect(ratingsRes.status()).toBe(200);
  expect(ratingsRes.headers()["cache-control"]).toContain("no-store");
  const ratingsBody = (await ratingsRes.json()) as {
    items: Array<{ slug: string; count: number; average: number | null }>;
  };
  const cafeSummary = ratingsBody.items.find(item => item.slug === "quote-cafe");
  const ramenSummary = ratingsBody.items.find(item => item.slug === "samboro-ramen");
  expect(cafeSummary).toMatchObject({ slug: "quote-cafe", count: 0, average: null });
  expect(ramenSummary).toMatchObject({ slug: "samboro-ramen", count: 0, average: null });

  const detailRes = await page.request.get("/api/v1/account/public-reviews?slug=quote-cafe");
  expect(detailRes.status()).toBe(200);
  expect(detailRes.headers()["cache-control"]).toContain("no-store");
  expect(await detailRes.json()).toMatchObject({
    restaurant: { slug: "quote-cafe" },
    summary: { slug: "quote-cafe", count: 0, average: null },
    filter: { rating: null },
    filtered_count: 0,
    reviews: [],
  });

  await page.goto("/en");
  await expect(restaurantCard(page, "Quote Cafe").getByText("No ratings yet")).toBeVisible();
  await expect(restaurantCard(page, "Samboro Ramen").getByText("No ratings yet")).toBeVisible();

  await page.goto("/en/restaurants/quote-cafe");
  const region = page.getByRole("region", { name: "Customer reviews" });
  await expect(region.getByText("No ratings yet")).toBeVisible();
  await expect(region.getByText("No published reviews yet.")).toBeVisible();
  await region.locator("[data-star-filter='5']").click();
  await expect(page).toHaveURL(/rating=5/);
  await expect(region.getByText("No 5-star reviews yet.")).toBeVisible();
  await region.getByRole("button", { name: "Show all reviews", exact: true }).click();
  await expect(page).not.toHaveURL(/rating=/);
  await expect(region.getByText("No published reviews yet.")).toBeVisible();

  await page.goto("/restaurants/quote-cafe");
  await expect(page.getByRole("main")).toHaveAttribute("dir", "rtl");
  const arRegion = page.getByRole("region", { name: "تقييمات العملاء" });
  await expect(arRegion.getByText("لا توجد تقييمات بعد")).toBeVisible();
  await expect(arRegion.getByText("لا توجد تقييمات منشورة بعد.")).toBeVisible();

  await page.goto("/en/dark/restaurants/quote-cafe");
  await expect(page.getByRole("main")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("region", { name: "Customer reviews" }).getByText("No ratings yet")).toBeVisible();

  await page.goto("/ar/dark/restaurants/quote-cafe");
  await expect(page.getByRole("main")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("main")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("region", { name: "تقييمات العملاء" }).getByText("لا توجد تقييمات بعد")).toBeVisible();
});

test("mixed publication states, multiple restaurants, star filters, privacy, and status changes stay consistent", async ({ page }) => {
  const catalogRes = await page.request.get(`${BACKEND}/api/v1/restaurants`);
  expect(catalogRes.ok()).toBe(true);
  const { items: restaurants } = (await catalogRes.json()) as { items: CatalogRestaurant[] };
  const cafe = restaurants.find(item => item.slug === "quote-cafe")!;
  const ramen = restaurants.find(item => item.slug === "samboro-ramen")!;
  expect(cafe).toBeTruthy();
  expect(ramen).toBeTruthy();

  const store: StoredReview[] = [
    {
      id: "10000000-0000-4000-8000-000000000001",
      restaurant_id: cafe.id,
      slug: cafe.slug,
      rating: 5,
      text: "Crisp lentil soup",
      status: "published",
      published_at: "2026-12-20T09:00:00+00:00",
      created_at: "2026-12-20T09:00:00+00:00",
      order_id: "90000000-0000-4000-8000-000000000001",
      customer_email: "private-buyer@example.test",
      customer_phone: "+970599123456",
    },
    {
      id: "10000000-0000-4000-8000-000000000002",
      restaurant_id: cafe.id,
      slug: cafe.slug,
      rating: 4,
      text: "Warm bread on time",
      status: "published",
      published_at: "2026-12-20T08:00:00+00:00",
      created_at: "2026-12-20T08:00:00+00:00",
      order_id: "90000000-0000-4000-8000-000000000002",
      customer_email: "private-buyer2@example.test",
      customer_phone: "+970599654321",
    },
    {
      id: "10000000-0000-4000-8000-000000000003",
      restaurant_id: cafe.id,
      slug: cafe.slug,
      rating: 4,
      text: "Quick pickup",
      status: "published",
      published_at: "2026-12-20T07:00:00+00:00",
      created_at: "2026-12-20T07:00:00+00:00",
      order_id: "90000000-0000-4000-8000-000000000003",
      customer_email: "private-buyer3@example.test",
      customer_phone: "+970599777888",
    },
    {
      id: "10000000-0000-4000-8000-000000000004",
      restaurant_id: cafe.id,
      slug: cafe.slug,
      rating: 1,
      text: "HIDDEN_MODERATION_TEXT",
      status: "hidden",
      published_at: "2026-12-20T06:00:00+00:00",
      created_at: "2026-12-20T06:00:00+00:00",
      order_id: "90000000-0000-4000-8000-000000000004",
      customer_email: "hidden-buyer@example.test",
      customer_phone: "+970599000999",
    },
    {
      id: "10000000-0000-4000-8000-000000000005",
      restaurant_id: cafe.id,
      slug: cafe.slug,
      rating: 2,
      text: "PENDING_MODERATION_TEXT",
      status: "pending",
      published_at: "2026-12-20T05:00:00+00:00",
      created_at: "2026-12-20T05:00:00+00:00",
      order_id: "90000000-0000-4000-8000-000000000005",
      customer_email: "pending-buyer@example.test",
      customer_phone: "+970599000888",
    },
    {
      id: "20000000-0000-4000-8000-000000000001",
      restaurant_id: ramen.id,
      slug: ramen.slug,
      rating: 3,
      text: "Savory broth",
      status: "published",
      published_at: "2026-12-20T09:00:00+00:00",
      created_at: "2026-12-20T09:00:00+00:00",
      order_id: "90000000-0000-4000-8000-000000000006",
      customer_email: "ramen-buyer@example.test",
      customer_phone: "+970599333222",
    },
  ];

  await mountPublicReviews(page, restaurants, () => store);

  // Listing shows accurate published-only summaries for multiple restaurants.
  await page.goto("/en");
  const cafeBadge = restaurantCard(page, "Quote Cafe").locator("[data-rating-average]");
  await expect(cafeBadge).toHaveAttribute("data-rating-average", "4.3");
  await expect(cafeBadge).toHaveAttribute("data-rating-count", "3");
  const ramenBadge = restaurantCard(page, "Samboro Ramen").locator("[data-rating-average]");
  await expect(ramenBadge).toHaveAttribute("data-rating-average", "3.0");
  await expect(ramenBadge).toHaveAttribute("data-rating-count", "1");

  // Detail matches listing and hides unpublished/private details.
  await page.goto("/en/restaurants/quote-cafe");
  const region = page.getByRole("region", { name: "Customer reviews" });
  const summary = region.locator("[data-rating-summary]");
  await expect(summary).toHaveAttribute("data-rating-average", "4.3");
  await expect(summary).toHaveAttribute("data-rating-count", "3");
  await expect(region.locator("[data-review-id]")).toHaveCount(3);
  await expect(region).toContainText("Crisp lentil soup");
  await expect(region).toContainText("Warm bread on time");
  await expect(region).toContainText("Quick pickup");
  for (const secret of [
    "HIDDEN_MODERATION_TEXT",
    "PENDING_MODERATION_TEXT",
    "private-buyer@example.test",
    "+970599123456",
    "90000000-0000-4000-8000-000000000001",
    "Savory broth",
  ]) {
    await expect(page.getByRole("main")).not.toContainText(secret);
  }

  // Star filter works, persists on reload, and keeps summary consistent.
  await region.locator("[data-star-filter='5']").click();
  await expect(page).toHaveURL(/rating=5/);
  await expect(region.locator("[data-review-id]")).toHaveCount(1);
  await expect(region).toContainText("Crisp lentil soup");
  await expect(summary).toHaveAttribute("data-rating-average", "4.3");
  await expect(summary).toHaveAttribute("data-rating-count", "3");

  await page.reload();
  await expect(region.locator("[data-star-filter='5']")).toHaveAttribute("aria-pressed", "true");
  await expect(region.locator("[data-review-id]")).toHaveCount(1);

  // Filtering to a star with only unpublished reviews shows an accurate empty state.
  await region.locator("[data-star-filter='2']").click();
  await expect(region.getByText("No 2-star reviews yet.")).toBeVisible();
  await expect(region).not.toContainText("PENDING_MODERATION_TEXT");
  await expect(summary).toHaveAttribute("data-rating-count", "3");

  await region.getByRole("button", { name: "Show all reviews", exact: true }).click();
  await expect(region.locator("[data-review-id]")).toHaveCount(3);

  // Switching language preserves summary and RTL layout.
  await page.getByRole("link", { name: "العربية" }).click();
  await expect(page.getByRole("main")).toHaveAttribute("dir", "rtl");
  const arSummary = page.getByRole("region", { name: "تقييمات العملاء" }).locator("[data-rating-summary]");
  await expect(arSummary).toHaveAttribute("data-rating-average", "4.3");
  await expect(arSummary).toHaveAttribute("data-rating-count", "3");

  // Unpublish one 4-star review: listing and detail both move to 4.5 (2 reviews).
  store[2].status = "hidden";
  await page.goto("/en");
  await expect(cafeBadge).toHaveAttribute("data-rating-average", "4.5");
  await expect(cafeBadge).toHaveAttribute("data-rating-count", "2");
  await page.goto("/en/restaurants/quote-cafe");
  await expect(summary).toHaveAttribute("data-rating-average", "4.5");
  await expect(summary).toHaveAttribute("data-rating-count", "2");
  await expect(region).not.toContainText("Quick pickup");

  // Hide all remaining published reviews for quote-cafe: zero-review state everywhere.
  store[0].status = "hidden";
  store[1].status = "pending";
  await page.goto("/en");
  await expect(restaurantCard(page, "Quote Cafe").getByText("No ratings yet")).toBeVisible();
  await expect(restaurantCard(page, "Samboro Ramen").locator("[data-rating-average]")).toHaveAttribute("data-rating-average", "3.0");
  await page.goto("/en/restaurants/quote-cafe");
  await expect(region.getByText("No ratings yet")).toBeVisible();
  await expect(region.getByText("No published reviews yet.")).toBeVisible();
  await expect(region).not.toContainText("Crisp lentil soup");
  await expect(region).not.toContainText("Warm bread on time");

  // Republish 5-star review: updates listing and detail immediately.
  store[0].status = "published";
  await page.goto("/en");
  await expect(cafeBadge).toHaveAttribute("data-rating-average", "5.0");
  await expect(cafeBadge).toHaveAttribute("data-rating-count", "1");
  await page.goto("/en/restaurants/quote-cafe");
  await expect(summary).toHaveAttribute("data-rating-average", "5.0");
  await expect(summary).toHaveAttribute("data-rating-count", "1");
  await expect(region).toContainText("Crisp lentil soup");
});
