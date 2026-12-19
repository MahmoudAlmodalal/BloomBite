import assert from "node:assert/strict";
import test from "node:test";
import { decodeDiscovery, searchDiscovery, validPoint } from "../src/lib/discovery.ts";

process.env.CATALOG_API_BASE_URL = "http://catalog.test/";
const name = { ar: "مطعم", en: "Restaurant" };
const restaurantId = "9e6d728e-2218-4ba3-b2a0-4ea4042c4188";
const dishId = "39fda1ce-dcee-4010-a2a6-61a7d6ebb672";
const restaurant = {
  type: "restaurant",
  id: restaurantId,
  slug: "samboro",
  name,
  description: name,
  image_url: null,
  availability: { open: true, paused: false },
};
const product = {
  type: "product",
  id: dishId,
  restaurant: { id: restaurantId, slug: "samboro", name },
  name,
  description: name,
  price: { amount: "49.00", currency: "ILS" },
  image_url: "https://media.example/dish.png",
  availability: { open: false, paused: true, in_stock: false },
};

test("published restaurant and product targets decode as distinct typed results", () => {
  assert.deepEqual(decodeDiscovery({ items: [restaurant, product] }), [restaurant, product]);
  assert.deepEqual(decodeDiscovery({ items: [] }), []);
});

test("malformed or ambiguous discovery results are failures, never empty results", () => {
  const cases = [
    null,
    {},
    { items: null },
    { items: [{ ...restaurant, id: "broken" }] },
    { items: [{ ...restaurant, slug: "Bad Slug" }] },
    { items: [{ ...restaurant, name: { ar: " ", en: "Restaurant" } }] },
    { items: [{ ...restaurant, image_url: "http://media.example/dish.png" }] },
    { items: [restaurant, { ...restaurant }] },
    { items: [restaurant, { ...restaurant, id: restaurantId.toUpperCase() }] },
    { items: [restaurant, { ...restaurant, slug: "s".repeat(81) }] },
    { items: [product, { ...product }] },
    { items: [product, { ...product, id: dishId.toUpperCase() }] },
    { items: [{ ...product, restaurant: { ...product.restaurant, id: "broken" } }] },
    { items: [{ ...product, price: { amount: "49.0", currency: "ILS" } }] },
    { items: [{ ...product, price: { amount: "49.00", currency: "usd" } }] },
    { items: [{ ...product, availability: { open: true, paused: false } }] },
    { items: Array.from({ length: 51 }, (_, index) => ({
      ...restaurant,
      id: `00000000-0000-0000-0000-${String(index).padStart(12, "0")}`,
    })) },
  ];
  for (const body of cases) assert.equal(decodeDiscovery(body), null);
});

test("location pairs are validated before forwarding", () => {
  assert.equal(validPoint(undefined), true);
  assert.equal(validPoint({ latitude: "31.500000", longitude: "34.500000" }), true);
  assert.equal(validPoint({ latitude: "-90", longitude: "180" }), true);
  assert.equal(validPoint({ latitude: "91", longitude: "34.5" }), false);
  assert.equal(validPoint({ latitude: "31.5", longitude: "181" }), false);
  assert.equal(validPoint({ latitude: "31.1234567", longitude: "34.5" }), false);
  assert.equal(validPoint({ latitude: "abc", longitude: "34.5" }), false);
});

test("search forwards the normalized query, selected point and limit", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push({ url: String(url), init });
    return Response.json({ items: [restaurant, product] });
  });

  assert.deepEqual(
    await searchDiscovery("  chicken   shawarma ", { latitude: "31.5", longitude: "34.5" }, 7),
    { status: "ok", data: [restaurant, product] },
  );
  assert.equal(calls.length, 1);
  const url = new URL(calls[0].url);
  assert.equal(url.origin + url.pathname, "http://catalog.test/api/v1/discovery/search");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    q: "chicken shawarma",
    latitude: "31.5",
    longitude: "34.5",
    limit: "7",
  });
  assert.equal(calls[0].init.cache, "no-store");
  assert.equal(calls[0].init.redirect, "error");
});

test("invalid terms and failed responses are not treated as matches", async (t) => {
  let calls = 0;
  const fetch = async () => {
    calls++;
    return Response.json({ items: [] });
  };
  t.mock.method(globalThis, "fetch", fetch);

  for (const query of ["", "   ", "x".repeat(81)]) {
    assert.equal((await searchDiscovery(query)).status, "failed");
  }
  assert.equal((await searchDiscovery("pizza", { latitude: "91", longitude: "35" })).status, "failed");
  assert.equal(calls, 0);

  for (const response of [
    Response.json({ error: { code: "discovery_unavailable" } }, { status: 503 }),
    Response.json({ items: [restaurant] }, { status: 201 }),
    new Response("{bad", { status: 200, headers: { "Content-Type": "application/json" } }),
    new Response(JSON.stringify({ items: [restaurant] }), {
      status: 200, headers: { "Content-Type": "text/html" },
    }),
    Response.json({ items: [{ ...restaurant, id: "broken" }] }),
  ]) {
    t.mock.method(globalThis, "fetch", async () => response);
    assert.equal((await searchDiscovery("pizza")).status, "failed");
  }
});
