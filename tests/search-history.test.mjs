import assert from "node:assert/strict";
import test from "node:test";
import {
  SEARCH_HISTORY_KEY,
  SEARCH_SNAPSHOT_KEY,
  SearchRequestTracker,
  clearSearchHistory,
  clearSearchSnapshot,
  loadSearchHistory,
  normalizeSearchQuery,
  readSearchSnapshot,
  recordSearchQuery,
  removeSearchQuery,
  saveSearchSnapshot,
} from "../src/lib/search-history.ts";

function memoryStorage() {
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

test("normalizes search queries cleanly and ignores blanks", () => {
  assert.equal(normalizeSearchQuery("  chicken   shawarma  "), "chicken shawarma");
  assert.equal(normalizeSearchQuery("   "), "");
  assert.equal(normalizeSearchQuery(null), "");
  assert.equal(normalizeSearchQuery("a".repeat(120)).length, 80);
});

test("recent queries persist locally, deduplicate, cap length, and clear without touching other storage", () => {
  const deviceA = memoryStorage();
  const deviceB = memoryStorage();

  assert.deepEqual(loadSearchHistory(deviceA), []);

  assert.deepEqual(recordSearchQuery("  Pizza  ", deviceA, { maxItems: 3 }), ["Pizza"]);
  assert.deepEqual(recordSearchQuery("Burger", deviceA, { maxItems: 3 }), ["Burger", "Pizza"]);
  assert.deepEqual(recordSearchQuery("pizza", deviceA, { maxItems: 3 }), ["pizza", "Burger"]);
  assert.deepEqual(recordSearchQuery("Pasta", deviceA, { maxItems: 3 }), ["Pasta", "pizza", "Burger"]);
  assert.deepEqual(recordSearchQuery("Ramen", deviceA, { maxItems: 3 }), ["Ramen", "Pasta", "pizza"]);

  assert.deepEqual(loadSearchHistory(deviceA), ["Ramen", "Pasta", "pizza"]);

  // Device B stays isolated (no remote sync)
  assert.deepEqual(loadSearchHistory(deviceB), []);
  recordSearchQuery("Falafel", deviceB);

  assert.deepEqual(removeSearchQuery("PASTA", deviceA), ["Ramen", "pizza"]);

  clearSearchHistory(deviceA);
  assert.deepEqual(loadSearchHistory(deviceA), []);
  assert.equal(deviceA.getItem(SEARCH_HISTORY_KEY), null);
  assert.deepEqual(loadSearchHistory(deviceB), ["Falafel"]);
});

test("corrupted or unavailable local history fails closed to empty list", () => {
  const corrupt = memoryStorage();
  corrupt.setItem(SEARCH_HISTORY_KEY, "{not-json");
  assert.deepEqual(loadSearchHistory(corrupt), []);

  corrupt.setItem(SEARCH_HISTORY_KEY, JSON.stringify({ items: "wrong" }));
  assert.deepEqual(loadSearchHistory(corrupt), []);

  const throwing = {
    getItem() {
      throw new Error("denied");
    },
    setItem() {
      throw new Error("denied");
    },
    removeItem() {
      throw new Error("denied");
    },
  };
  assert.deepEqual(loadSearchHistory(throwing), []);
  assert.deepEqual(recordSearchQuery("Pizza", throwing), ["Pizza"]);
  assert.deepEqual(loadSearchHistory(throwing), []);
  clearSearchHistory(throwing);
});

test("search snapshot stores settings, pagination offset, and scroll without caching stale items", () => {
  const session = memoryStorage();
  const key = {
    query: "ramen",
    point: "31.500000,34.500000",
    filters: { minPrice: "10", maxPrice: "60", sort: "price_asc", coverage: "serviceable" },
  };

  saveSearchSnapshot(
    {
      ...key,
      offset: 20,
      scrollTop: 420,
      savedAt: 1_000,
    },
    session,
  );

  // Filter key order does not break restoration
  const restored = readSearchSnapshot(
    {
      query: "  ramen ",
      point: "31.500000,34.500000",
      filters: { coverage: "serviceable", sort: "price_asc", maxPrice: "60", minPrice: "10" },
    },
    session,
    { now: 60_000, maxAgeMs: 600_000 },
  );

  assert.ok(restored);
  assert.equal(restored.query, "ramen");
  assert.equal(restored.offset, 20);
  assert.equal(restored.scrollTop, 420);
  assert.equal("items" in restored, false);

  // Different filters or expired snapshots are ignored
  assert.equal(
    readSearchSnapshot({ ...key, filters: { sort: "price_desc" } }, session, { now: 60_000 }),
    null,
  );
  assert.equal(
    readSearchSnapshot(key, session, { now: 700_000, maxAgeMs: 600_000 }),
    null,
  );

  clearSearchSnapshot(session);
  assert.equal(session.getItem(SEARCH_SNAPSHOT_KEY), null);
});

test("malformed search snapshot is rejected instead of restoring invalid state", () => {
  const session = memoryStorage();
  session.setItem(
    SEARCH_SNAPSHOT_KEY,
    JSON.stringify({
      query: "ramen",
      point: "",
      filters: {},
      offset: -5,
      scrollTop: 100,
      savedAt: 1_000,
    }),
  );
  assert.equal(
    readSearchSnapshot({ query: "ramen", point: "" }, session, { now: 2_000 }),
    null,
  );
});

test("delayed prior response arriving after a newer search is ignored and retry preserves input", () => {
  const tracker = new SearchRequestTracker();

  const first = tracker.begin("pizza");
  const second = tracker.begin("burger");

  assert.equal(first.signal.aborted, true);
  assert.equal(tracker.isCurrent(first.token, "pizza"), false);
  assert.equal(tracker.isCurrent(second.token, "burger"), true);
  assert.equal(tracker.activeQuery, "burger");

  const retry = tracker.retry();
  assert.ok(retry);
  assert.equal(retry.query, "burger");
  assert.equal(second.signal.aborted, true);
  assert.equal(tracker.isCurrent(second.token, "burger"), false);
  assert.equal(tracker.isCurrent(retry.token, "burger"), true);
});
