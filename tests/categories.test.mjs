import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { decodeCategories, fetchCategories, categoryHref } from "../src/lib/categories.ts";

const RESTAURANT_ID = "11111111-1111-4111-8111-111111111111";
const PRODUCT_ID = "22222222-2222-4222-8222-222222222222";
const CATEGORY_ID = "33333333-3333-4333-8333-333333333333";

const samplePayload = {
  items: [
    {
      id: CATEGORY_ID,
      slug: "pizza",
      name: { ar: "بيتزا", en: "Pizza" },
      image_url: null,
      sort_order: 1,
      item_count: 2,
      items: [
        {
          type: "product",
          id: PRODUCT_ID,
          restaurant: {
            id: RESTAURANT_ID,
            slug: "samboro-ramen",
            name: { ar: "سامبورو رامن", en: "Samboro Ramen" },
          },
          name: { ar: "مارغريتا", en: "Margherita" },
          description: { ar: "وصف", en: "Desc" },
          price: { amount: "24.00", currency: "ILS" },
          image_url: null,
          availability: { open: true, paused: false, in_stock: true },
        },
        {
          type: "restaurant",
          id: RESTAURANT_ID,
          slug: "samboro-ramen",
          name: { ar: "سامبورو رامن", en: "Samboro Ramen" },
          description: { ar: "وصف", en: "Desc" },
          image_url: null,
          availability: { open: false, paused: true },
        },
      ],
    },
  ],
};

const originalFetch = globalThis.fetch;
const originalOrigin = process.env.CATALOG_API_BASE_URL;

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalOrigin === undefined) delete process.env.CATALOG_API_BASE_URL;
  else process.env.CATALOG_API_BASE_URL = originalOrigin;
});

test("decodeCategories validates category order, metadata, and nested discovery items", () => {
  const decoded = decodeCategories(samplePayload);
  assert.ok(decoded);
  assert.equal(decoded.length, 1);
  assert.equal(decoded[0].slug, "pizza");
  assert.equal(decoded[0].items.length, 2);

  assert.equal(decodeCategories({ items: [{ ...samplePayload.items[0], items: [] }] }), null);
  assert.equal(decodeCategories({ items: [{ ...samplePayload.items[0], slug: "BAD SLUG" }] }), null);
});

test("categoryHref builds locale-aware category links", () => {
  assert.equal(categoryHref("", "pizza"), "/categories?category=pizza");
  assert.equal(categoryHref("/en", "burgers"), "/en/categories?category=burgers");
});

test("fetchCategories forwards location and slug to backend endpoint", async () => {
  process.env.CATALOG_API_BASE_URL = "https://catalog.example.test";
  let requestedUrl = "";
  globalThis.fetch = async (url) => {
    requestedUrl = String(url);
    return new Response(JSON.stringify(samplePayload), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const result = await fetchCategories({ latitude: "31.5", longitude: "34.5" }, "pizza");
  assert.equal(result.status, "ok");
  assert.equal(
    requestedUrl,
    "https://catalog.example.test/api/v1/discovery/categories?latitude=31.5&longitude=34.5&slug=pizza",
  );
});
