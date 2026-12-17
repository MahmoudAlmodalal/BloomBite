import assert from "node:assert/strict";
import test from "node:test";
import { getRestaurants, getMenu } from "../src/lib/catalog.ts";

process.env.CATALOG_API_BASE_URL = "http://catalog.test/";
const name = { ar: "مطعم", en: "Restaurant" };
const restaurant = {
  id: "9e6d728e-2218-4ba3-b2a0-4ea4042c4188",
  slug: "samboro", name, description: name, cover_url: null,
};

test("list reads the latest published restaurants, including an empty catalog", async (t) => {
  const items = [];
  t.mock.method(globalThis, "fetch", () => Response.json({ items }));
  assert.deepEqual(await getRestaurants(), { status: "ok", data: [] });
  items.push(restaurant);
  assert.deepEqual(await getRestaurants(), { status: "ok", data: items });
});

test("a menu must belong to the requested slug and retain two-place prices", async (t) => {
  const dish = {
    id: "39fda1ce-dcee-4010-a2a6-61a7d6ebb672", name, description: name,
    image_url: null, price: { amount: "49.00", currency: "ILS" },
  };
  const menu = { ...restaurant, sections: [
    { id: "3eef238d-03b5-4eae-835a-fea31442b6ea", name, items: [dish] },
  ] };
  t.mock.method(globalThis, "fetch", () => Response.json(menu));
  assert.deepEqual(await getMenu("samboro"), { status: "ok", data: menu });
  assert.equal((await getMenu("another")).status, "failed");
  dish.price.amount = "49";
  assert.equal((await getMenu("samboro")).status, "failed");
});

test("only documented menu errors indicate missing restaurants", async (t) => {
  let status = 404;
  const error = { code: "restaurant_not_found", request_id: restaurant.id };
  t.mock.method(globalThis, "fetch", () => Response.json({ error }, { status }));
  assert.equal((await getMenu("hidden")).status, "missing");
  assert.equal((await getRestaurants()).status, "failed");
  status = 400;
  assert.equal((await getMenu("hidden")).status, "failed");
  error.code = "invalid_slug";
  assert.equal((await getMenu("INVALID")).status, "missing");
  delete error.request_id;
  assert.equal((await getMenu("INVALID")).status, "failed");
});

test("ambiguous identities are failures even when the entries are individually valid", async (t) => {
  let body;
  t.mock.method(globalThis, "fetch", () => Response.json(body));
  const otherId = "49aa7cfb-c634-46dc-bdb1-87dfa78839a1";
  for (const other of [{ ...restaurant, slug: "olive" }, { ...restaurant, id: otherId }]) {
    body = { items: [restaurant, other] };
    assert.equal((await getRestaurants()).status, "failed");
  }
  const dish = {
    id: "39fda1ce-dcee-4010-a2a6-61a7d6ebb672", name, description: name,
    image_url: null, price: { amount: "49.00", currency: "ILS" },
  };
  const section = { id: "3eef238d-03b5-4eae-835a-fea31442b6ea", name, items: [dish] };
  for (const other of [{ ...section, items: [] }, { ...section, id: otherId }]) {
    body = { ...restaurant, sections: [section, other] };
    assert.equal((await getMenu("samboro")).status, "failed");
  }
});
