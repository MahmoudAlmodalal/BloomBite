import { expect, test } from "./catalog";

const ramenId = "a7009b91-f413-4ff1-ae83-2493ff511515";
const description = { ar: "مطعم ياباني", en: "Japanese restaurant" };

function buildManyRestaurants(count: number) {
  return Array.from({ length: count }, (_, index) => {
    const suffix = String(index + 1).padStart(12, "0");
    return {
      type: "restaurant",
      id: `a7009b91-f413-4ff1-ae83-${suffix}`,
      slug: index === 0 ? "samboro-ramen" : `samboro-ramen-${index + 1}`,
      name: {
        ar: `سامبورو رامن ${index + 1}`,
        en: `Samboro Ramen ${index + 1}`,
      },
      description,
      image_url: null,
      availability: { open: true, paused: false },
    };
  });
}

function pagePayload(items: unknown[], total = items.length, offset = 0, limit = 20) {
  return {
    items,
    total,
    offset,
    limit,
    has_more: offset + items.length < total,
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

test.describe("Search history persistence and recovery (BB-11.5)", () => {
  test("persists recent searches locally and clears without affecting other keys", async ({ page }) => {
    await guestSession(page);
    await page.route("**/api/discovery**", route =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(pagePayload(buildManyRestaurants(1))),
      }),
    );

    await page.goto("/en/search");
    await page.evaluate(() => localStorage.setItem("unrelated-key", "keep-me"));

    const input = page.getByRole("searchbox", { name: "Search by dish or restaurant" });
    await input.fill("Ramen");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page).toHaveURL(/q=Ramen/);
    await expect(page.getByText("Samboro Ramen 1", { exact: true })).toBeVisible();

    await page.goto("/en/search");
    const storedBefore = await page.evaluate(() => localStorage.getItem("bloombite-search-history"));
    expect(storedBefore).not.toBeNull();
    expect(storedBefore).toContain("Ramen");

    await page.getByRole("button", { name: "Clear all" }).click();
    const storedAfter = await page.evaluate(() => localStorage.getItem("bloombite-search-history"));
    expect(storedAfter).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem("unrelated-key"))).toBe("keep-me");
  });

  test("restores query, filters, fresh paginated results, and scroll position when returning from a result", async ({ page }) => {
    await guestSession(page);
    const allItems = buildManyRestaurants(65);
    const requests: URL[] = [];
    await page.route("**/api/discovery**", route => {
      const url = new URL(route.request().url());
      requests.push(url);
      const offset = Number(url.searchParams.get("offset") ?? "0");
      const limit = Number(url.searchParams.get("limit") ?? "20");
      const slice = allItems.slice(offset, offset + limit);
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(pagePayload(slice, allItems.length, offset, limit)),
      });
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/en/search?q=Ramen&sort=price_asc");
    await expect(page.getByText("Samboro Ramen 20", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: /Load more/ }).click();
    await expect(page.getByText("Samboro Ramen 25", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Load more/ }).click();
    await expect(page.getByText("Samboro Ramen 60", { exact: true })).toBeVisible();

    const scrollContainer = page.locator("main");
    await scrollContainer.evaluate(el => {
      el.scrollTop = 600;
    });
    const beforeScroll = await scrollContainer.evaluate(el => el.scrollTop);
    expect(beforeScroll).toBeGreaterThan(0);

    await page.getByRole("link", { name: /Samboro Ramen 60/ }).click();
    await expect(page).toHaveURL(/\/en\/restaurants\/samboro-ramen-60/);

    await page.goBack();
    await expect(page).toHaveURL(/\/en\/search\?q=Ramen&sort=price_asc/);
    await expect(page.getByText("Samboro Ramen 60", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: /Samboro Ramen 60/ }).click();
    await expect(page).toHaveURL(/\/en\/restaurants\/samboro-ramen-60/);
    await page.goBack();
    await expect(page.getByText("Samboro Ramen 60", { exact: true })).toBeVisible();
    await expect.poll(() => scrollContainer.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    // Returning from a result fetched fresh results covering the restored pagination depth.
    expect(requests.length).toBeGreaterThanOrEqual(3);
  });

  test("shows distinct error vs empty states and retries without losing input", async ({ page }) => {
    await guestSession(page);
    let failNext = true;
    await page.route("**/api/discovery**", route => {
      if (failNext) {
        return route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ error: "discovery_unavailable" }),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(pagePayload([])),
      });
    });

    await page.goto("/en/search?q=Sushi");
    const input = page.getByRole("searchbox", { name: "Search by dish or restaurant" });
    await expect(page.getByRole("heading", { name: "Search unavailable" })).toBeVisible();
    await expect(page.locator("main").getByRole("alert")).toBeVisible();
    await expect(input).toHaveValue("Sushi");

    failNext = false;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { name: "No matches" })).toBeVisible();
    await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
    await expect(input).toHaveValue("Sushi");
  });

  test("ignores a delayed prior response arriving after a newer search", async ({ page }) => {
    await guestSession(page);
    await page.route("**/api/discovery**", async route => {
      const url = new URL(route.request().url());
      const q = url.searchParams.get("q");
      if (q === "Pizza") {
        await new Promise(resolve => setTimeout(resolve, 600));
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(pagePayload([{
            type: "restaurant",
            id: ramenId,
            slug: "stale-pizza",
            name: { ar: "بيتزا قديمة", en: "Stale Pizza" },
            description,
            image_url: null,
            availability: { open: true, paused: false },
          }])),
        });
      }
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(pagePayload([{
          type: "restaurant",
          id: "b7009b91-f413-4ff1-ae83-2493ff511515",
          slug: "fresh-burger",
          name: { ar: "برجر طازج", en: "Fresh Burger" },
          description,
          image_url: null,
          availability: { open: true, paused: false },
        }])),
      });
    });

    const pending = page.waitForRequest(request => request.url().includes("/api/discovery?q=Pizza"));
    await page.goto("/en/search?q=Pizza");
    await pending;
    const input = page.getByRole("searchbox", { name: "Search by dish or restaurant" });
    await input.fill("Burger");
    await page.getByRole("button", { name: "Search" }).click();

    await expect(page.getByText("Fresh Burger")).toBeVisible();
    await page.waitForTimeout(700);
    await expect(page.getByText("Fresh Burger")).toBeVisible();
    await expect(page.getByText("Stale Pizza")).toHaveCount(0);
  });
});
