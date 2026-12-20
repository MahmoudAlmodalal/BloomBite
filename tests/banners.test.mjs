import assert from "node:assert/strict";
import test from "node:test";
import * as banners from "../src/lib/banners.ts";

const RESTAURANT_ID = "11111111-1111-4111-8111-111111111111";
const ITEM_ID = "22222222-2222-4222-8222-222222222222";

const RESTAURANT_BANNER = {
  id: 1,
  title: "Fresh Lunch Deal",
  image_url: "https://cdn.example.com/banners/lunch.jpg",
  restaurant_id: RESTAURANT_ID,
  restaurant_slug: "olive-cafe",
  item_id: null,
};

const ITEM_BANNER = {
  id: 2,
  title: "Knafeh Special",
  image_url: "https://cdn.example.com/banners/knafeh.jpg",
  restaurant_id: RESTAURANT_ID,
  restaurant_slug: "olive-cafe",
  item_id: ITEM_ID,
};

test("decodeBanners accepts valid localized banners and rejects malformed or duplicate entries", () => {
  assert.deepEqual(banners.decodeBanners({ banners: [RESTAURANT_BANNER, ITEM_BANNER] }), [
    RESTAURANT_BANNER,
    ITEM_BANNER,
  ]);
  assert.deepEqual(banners.decodeBanners({ banners: [] }), []);
  // Duplicate id rejected
  assert.equal(banners.decodeBanners({ banners: [RESTAURANT_BANNER, RESTAURANT_BANNER] }), null);
  // Unsafe image URL rejected
  assert.equal(
    banners.decodeBanners({
      banners: [{ ...RESTAURANT_BANNER, image_url: "javascript:alert(1)" }],
    }),
    null,
  );
  // Invalid slug rejected
  assert.equal(
    banners.decodeBanners({
      banners: [{ ...RESTAURANT_BANNER, restaurant_slug: "../admin" }],
    }),
    null,
  );
  // Invalid item_id rejected
  assert.equal(
    banners.decodeBanners({
      banners: [{ ...RESTAURANT_BANNER, item_id: "not-a-uuid" }],
    }),
    null,
  );
});

test("bannerHref builds safe restaurant and item destination links", () => {
  assert.equal(
    banners.bannerHref(RESTAURANT_BANNER, "/en"),
    "/en/restaurants/olive-cafe",
  );
  assert.equal(
    banners.bannerHref(ITEM_BANNER, ""),
    `/restaurants/olive-cafe?dish=${ITEM_ID}`,
  );
  assert.equal(
    banners.bannerHref(ITEM_BANNER, "/ar/dark"),
    `/ar/dark/restaurants/olive-cafe?dish=${ITEM_ID}`,
  );
});

test("getBanners and getBanner call CATALOG_API_BASE_URL with no-store and handle 404/failures", async () => {
  const origEnv = process.env.CATALOG_API_BASE_URL;
  const origFetch = globalThis.fetch;
  process.env.CATALOG_API_BASE_URL = "http://catalog.internal:8000";
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("/banners/2")) {
      return new Response(JSON.stringify(ITEM_BANNER), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (String(url).includes("/banners/99")) {
      return new Response(JSON.stringify({ error: "not_found" }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ banners: [RESTAURANT_BANNER] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    assert.deepEqual(await banners.getBanners("ar"), {
      status: "ok",
      data: [RESTAURANT_BANNER],
    });
    assert.equal(calls[0].url, "http://catalog.internal:8000/api/v1/promotions/banners?locale=ar");
    assert.equal(calls[0].init.cache, "no-store");
    assert.equal(calls[0].init.redirect, "error");

    assert.deepEqual(await banners.getBanner(2, "en"), {
      status: "ok",
      data: ITEM_BANNER,
    });
    assert.equal(calls[1].url, "http://catalog.internal:8000/api/v1/promotions/banners/2?locale=en");

    assert.deepEqual(await banners.getBanner(99, "en"), { status: "missing" });
    assert.deepEqual(await banners.getBanner(0, "en"), { status: "failed" });
  } finally {
    process.env.CATALOG_API_BASE_URL = origEnv;
    globalThis.fetch = origFetch;
  }
});
