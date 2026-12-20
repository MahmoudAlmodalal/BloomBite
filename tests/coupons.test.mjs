import assert from "node:assert/strict";
import test from "node:test";
import * as coupons from "../src/lib/coupons.ts";

const ACTIVE_COUPON = {
  code: "SAVE10",
  title: "10% off lunch",
  terms: "Valid on orders over 50 ILS",
  benefit: "10% off up to 20.00 ILS",
  targets: "Olive Cafe",
  minimum_spend: "50.00",
  currency: "ILS",
  usage: "1 use per customer",
  expires_at: "2099-01-01T12:00:00Z",
};

const EXPIRED_COUPON = {
  ...ACTIVE_COUPON,
  code: "OLD5",
  expires_at: "2020-01-01T00:00:00Z",
};

test("decodeCoupons accepts valid localized coupons and rejects duplicates or malformed entries", () => {
  assert.deepEqual(coupons.decodeCoupons({ coupons: [ACTIVE_COUPON] }), [ACTIVE_COUPON]);
  assert.deepEqual(coupons.decodeCoupons({ coupons: [] }), []);
  // Duplicate code rejected
  assert.equal(coupons.decodeCoupons({ coupons: [ACTIVE_COUPON, ACTIVE_COUPON] }), null);
  // Invalid ISO expiry rejected
  assert.equal(
    coupons.decodeCoupons({ coupons: [{ ...ACTIVE_COUPON, expires_at: "not-a-date" }] }),
    null,
  );
  // Missing readable benefit rejected
  assert.equal(
    coupons.decodeCoupons({ coupons: [{ ...ACTIVE_COUPON, benefit: "   " }] }),
    null,
  );
});

test("filterActiveCoupons excludes expired coupons at the provided timestamp", () => {
  const now = Date.parse("2026-12-20T12:00:00Z");
  assert.deepEqual(coupons.filterActiveCoupons([ACTIVE_COUPON, EXPIRED_COUPON], now), [
    ACTIVE_COUPON,
  ]);
});

test("getCoupons calls CATALOG_API_BASE_URL with locale and no-store and handles failures", async () => {
  const origEnv = process.env.CATALOG_API_BASE_URL;
  const origFetch = globalThis.fetch;
  process.env.CATALOG_API_BASE_URL = "http://catalog.internal:8000";
  let requested = null;
  globalThis.fetch = async (url, init) => {
    requested = { url: String(url), init };
    return new Response(JSON.stringify({ coupons: [ACTIVE_COUPON] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    assert.deepEqual(await coupons.getCoupons("ar"), {
      status: "ok",
      data: [ACTIVE_COUPON],
    });
    assert.equal(requested.url, "http://catalog.internal:8000/api/v1/promotions/coupons?locale=ar");
    assert.equal(requested.init.cache, "no-store");
    assert.equal(requested.init.redirect, "error");

    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: "unavailable" }), {
        status: 503,
        headers: { "content-type": "application/json" },
      });
    assert.deepEqual(await coupons.getCoupons("en"), { status: "failed" });
  } finally {
    process.env.CATALOG_API_BASE_URL = origEnv;
    globalThis.fetch = origFetch;
  }
});
