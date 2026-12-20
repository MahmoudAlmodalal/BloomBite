import assert from "node:assert/strict";
import test from "node:test";
import {
  decodePublicReviews,
  decodeRatingSummaries,
  fetchPublicRatings,
  fetchPublicReviews,
  formatRating,
  parseStarRating,
} from "../src/lib/reviews.ts";

const REST_ID = "9e6d728e-2218-4ba3-b2a0-4ea4042c4188";
const REVIEW_ID = "39fda1ce-dcee-4010-a2a6-61a7d6ebb672";

const emptySummary = {
  restaurant_id: REST_ID,
  slug: "quote-cafe",
  count: 0,
  average: null,
  distribution: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 },
};

const activeSummary = {
  restaurant_id: REST_ID,
  slug: "quote-cafe",
  count: 3,
  average: 4.33,
  distribution: { "1": 0, "2": 0, "3": 0, "4": 2, "5": 1 },
};

test("parses valid star filter values and formats averages consistently", () => {
  for (const star of ["1", "2", "3", "4", "5"]) {
    assert.equal(parseStarRating(star), Number(star));
  }
  for (const bad of [null, undefined, "", "0", "6", "4.0", "five", ["5"]]) {
    assert.equal(parseStarRating(bad), null);
  }
  assert.equal(formatRating(4.33), "4.3");
  assert.equal(formatRating(4.5), "4.5");
  assert.equal(formatRating(5), "5.0");
});

test("decodes rating summaries and rejects inconsistent totals or duplicates", () => {
  assert.deepEqual(decodeRatingSummaries({ items: [emptySummary, { ...activeSummary, restaurant_id: "49aa7cfb-c634-46dc-bdb1-87dfa78839a1", slug: "other-cafe" }] }), [
    emptySummary,
    { ...activeSummary, restaurant_id: "49aa7cfb-c634-46dc-bdb1-87dfa78839a1", slug: "other-cafe" },
  ]);
  assert.equal(decodeRatingSummaries({ items: [{ ...emptySummary, average: 4.0 }] }), null);
  assert.equal(decodeRatingSummaries({ items: [{ ...activeSummary, average: null }] }), null);
  assert.equal(decodeRatingSummaries({ items: [{ ...activeSummary, count: 4 }] }), null);
  assert.equal(decodeRatingSummaries({ items: [emptySummary, emptySummary] }), null);
});

test("decodes public reviews while tolerating forward-compatible #109/#110 fields", () => {
  const payload = {
    restaurant: { id: REST_ID, slug: "quote-cafe", name: { ar: "مقهى", en: "Quote Cafe" } },
    summary: activeSummary,
    filter: { rating: 5 },
    filtered_count: 1,
    reviews: [{
      id: REVIEW_ID,
      restaurant_id: REST_ID,
      rating: 5,
      text: "Great food",
      published_at: "2026-12-20T10:00:00+00:00",
      created_at: "2026-12-20T10:00:00+00:00",
      photos: [],
      reply: null,
    }],
  };
  const decoded = decodePublicReviews(payload);
  assert.equal(decoded?.filtered_count, 1);
  assert.equal(decoded?.reviews[0].id, REVIEW_ID);
  assert.equal(decodePublicReviews({ ...payload, filter: { rating: 4 } }), null);
  assert.equal(decodePublicReviews({ ...payload, filtered_count: 2 }), null);
  assert.equal(decodePublicReviews({ ...payload, reviews: [{ ...payload.reviews[0], restaurant_id: "49aa7cfb-c634-46dc-bdb1-87dfa78839a1" }] }), null);
});

test("fetches ratings and reviews with no-store and handles 404/failure", async (t) => {
  const seen = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    seen.push([String(url), init?.cache]);
    if (String(url).includes("public-ratings")) {
      return Response.json({ items: [emptySummary] });
    }
    if (String(url).includes("missing-cafe")) {
      return Response.json({ error: "restaurant_not_found" }, { status: 404 });
    }
    if (String(url).includes("broken-cafe")) {
      return Response.json({ error: "unavailable" }, { status: 503 });
    }
    return Response.json({
      restaurant: { id: REST_ID, slug: "quote-cafe", name: { ar: "مقهى", en: "Quote Cafe" } },
      summary: emptySummary,
      filter: { rating: 3 },
      filtered_count: 0,
      reviews: [],
    });
  });

  assert.deepEqual(await fetchPublicRatings(), { status: "ok", data: [emptySummary] });
  assert.equal((await fetchPublicReviews({ slug: "quote-cafe", rating: 3 })).status, "ok");
  assert.equal((await fetchPublicReviews({ slug: "missing-cafe" })).status, "missing");
  assert.equal((await fetchPublicReviews({ slug: "broken-cafe" })).status, "failed");
  assert.deepEqual(seen, [
    ["/api/v1/account/public-ratings", "no-store"],
    ["/api/v1/account/public-reviews?slug=quote-cafe&rating=3", "no-store"],
    ["/api/v1/account/public-reviews?slug=missing-cafe", "no-store"],
    ["/api/v1/account/public-reviews?slug=broken-cafe", "no-store"],
  ]);
});
