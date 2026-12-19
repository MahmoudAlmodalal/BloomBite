import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeDiscoveryPage,
  searchDiscoveryPage,
  validPrice,
  validPriceRange,
  validSort,
} from "../src/lib/discovery.ts";

process.env.CATALOG_API_BASE_URL = "http://catalog.test/";

const name = { ar: "بيتزا", en: "Pizza" };
const restaurantId = "9e6d728e-2218-4ba3-b2a0-4ea4042c4188";
const productA = {
  type: "product",
  id: "11111111-1111-4111-8111-111111111111",
  restaurant: { id: restaurantId, slug: "alpha-pizza", name },
  name,
  description: name,
  price: { amount: "30.00", currency: "ILS" },
  image_url: null,
  availability: { open: true, paused: false, in_stock: true },
};
const productB = {
  ...productA,
  id: "22222222-2222-4222-8222-222222222222",
  price: { amount: "30.00", currency: "ILS" },
};

test("validPrice and validPriceRange enforce decimal bounds without float drift", () => {
  assert.equal(validPrice(undefined), true);
  assert.equal(validPrice("0"), true);
  assert.equal(validPrice("30.00"), true);
  assert.equal(validPrice("9999999999.99"), true);
  assert.equal(validPrice("-1.00"), false);
  assert.equal(validPrice("10.123"), false);
  assert.equal(validPrice("abc"), false);

  assert.equal(validPriceRange("30.00", "30"), true);
  assert.equal(validPriceRange("10.00", "50.5"), true);
  assert.equal(validPriceRange("30.01", "30.00"), false);
  assert.equal(validPriceRange(undefined, "25.00"), true);
});

test("validSort accepts only supported sort orders and rejects rating", () => {
  assert.equal(validSort("relevance"), true);
  assert.equal(validSort("price_asc"), true);
  assert.equal(validSort("price_desc"), true);
  assert.equal(validSort("rating"), false);
  assert.equal(validSort("newest"), false);
});

test("decodeDiscoveryPage validates pagination metadata strictly", () => {
  const page = {
    items: [productA, productB],
    total: 5,
    offset: 0,
    limit: 2,
    has_more: true,
  };
  assert.deepEqual(decodeDiscoveryPage(page), page);

  const empty = { items: [], total: 0, offset: 0, limit: 20, has_more: false };
  assert.deepEqual(decodeDiscoveryPage(empty), empty);

  assert.equal(decodeDiscoveryPage({ items: [productA] }), null);
  assert.equal(decodeDiscoveryPage({ ...page, total: -1 }), null);
  assert.equal(decodeDiscoveryPage({ ...page, offset: 10001 }), null);
  assert.equal(decodeDiscoveryPage({ ...page, limit: 51 }), null);
  assert.equal(decodeDiscoveryPage({ ...page, has_more: "yes" }), null);
});

test("searchDiscoveryPage forwards filters, sort, coverage point and offset", async () => {
  const seen = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    seen.push(new URL(String(url)));
    return new Response(
      JSON.stringify({
        items: [productA],
        total: 3,
        offset: 1,
        limit: 1,
        has_more: true,
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  try {
    const result = await searchDiscoveryPage(
      "Pizza",
      { latitude: "31.500000", longitude: "34.500000" },
      { minPrice: "20.00", maxPrice: "30.00", sort: "price_asc", limit: 1, offset: 1 },
    );
    assert.equal(result.status, "ok");
    assert.equal(result.data.total, 3);
    assert.equal(result.data.has_more, true);

    const request = seen[0];
    assert.equal(request.pathname, "/api/v1/discovery/search");
    assert.deepEqual(Object.fromEntries(request.searchParams.entries()), {
      q: "Pizza",
      latitude: "31.500000",
      longitude: "34.500000",
      min_price: "20.00",
      max_price: "30.00",
      sort: "price_asc",
      limit: "1",
      offset: "1",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("searchDiscoveryPage rejects invalid price ranges or sort before calling fetch", async () => {
  let called = false;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => {
    called = true;
    throw new Error("should not be called");
  };
  try {
    assert.equal(
      (await searchDiscoveryPage("Pizza", undefined, { minPrice: "40", maxPrice: "30" })).status,
      "failed",
    );
    assert.equal(
      (await searchDiscoveryPage("Pizza", undefined, { sort: "rating" })).status,
      "failed",
    );
    assert.equal(
      (await searchDiscoveryPage("Pizza", undefined, { offset: -1 })).status,
      "failed",
    );
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
