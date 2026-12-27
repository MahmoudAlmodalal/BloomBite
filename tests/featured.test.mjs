import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";
import { pathToFileURL } from "node:url";

const discoveryUrl = pathToFileURL(new URL("../src/lib/discovery.ts", import.meta.url).pathname).href;
const featuredSource = readFileSync(new URL("../src/lib/featured.ts", import.meta.url), "utf8").replace(
  '"./discovery"',
  JSON.stringify(discoveryUrl),
);
const jsSource = stripTypeScriptTypes(featuredSource, { mode: "strip" });
const featured = await import(
  `data:text/javascript;base64,${Buffer.from(jsSource, "utf8").toString("base64")}`
);

const RESTAURANT = {
  type: "restaurant",
  id: "11111111-1111-4111-8111-111111111111",
  slug: "olive-cafe",
  name: { ar: "مقهى الزيتون", en: "Olive Cafe" },
  description: { ar: "مشروبات", en: "Drinks" },
  image_url: null,
  availability: { open: true, paused: false },
};

const PRODUCT = {
  type: "product",
  id: "22222222-2222-4222-8222-222222222222",
  restaurant: {
    id: RESTAURANT.id,
    slug: RESTAURANT.slug,
    name: RESTAURANT.name,
  },
  name: { ar: "كنافة", en: "Knafeh" },
  description: { ar: "كنافة بالجبن", en: "Cheese knafeh" },
  price: { amount: "18.50", currency: "ILS" },
  image_url: null,
  availability: { open: true, paused: false, in_stock: true },
};

test("getFeaturedDiscovery requests curated listings with location and preserves order", async () => {
  const origEnv = process.env.CATALOG_API_BASE_URL;
  const origFetch = globalThis.fetch;
  process.env.CATALOG_API_BASE_URL = "http://catalog.internal:8000";
  let requested = null;
  globalThis.fetch = async (url, init) => {
    requested = { url: String(url), init };
    return new Response(JSON.stringify({ items: [PRODUCT, RESTAURANT] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  try {
    const result = await featured.getFeaturedDiscovery(
      { latitude: "31.5012", longitude: "34.4668" },
      12,
    );
    assert.equal(result.status, "ok");
    assert.deepEqual(
      result.data.map((item) => [item.type, item.id]),
      [
        ["product", PRODUCT.id],
        ["restaurant", RESTAURANT.id],
      ],
    );
    assert.equal(
      requested.url,
      "http://catalog.internal:8000/api/v1/discovery/featured?latitude=31.5012&longitude=34.4668&limit=12",
    );
    assert.equal(requested.init.cache, "no-store");
    assert.equal(requested.init.redirect, "error");
  } finally {
    process.env.CATALOG_API_BASE_URL = origEnv;
    globalThis.fetch = origFetch;
  }
});

test("getFeaturedDiscovery omits invalid coordinates, invalid limits, duplicates, and failures", async () => {
  const origEnv = process.env.CATALOG_API_BASE_URL;
  const origFetch = globalThis.fetch;
  process.env.CATALOG_API_BASE_URL = "http://catalog.internal:8000";
  try {
    assert.deepEqual(
      await featured.getFeaturedDiscovery({ latitude: "99.0", longitude: "34.0" }),
      { status: "failed" },
    );
    assert.deepEqual(await featured.getFeaturedDiscovery(undefined, 0), { status: "failed" });
    assert.deepEqual(await featured.getFeaturedDiscovery(undefined, 51), { status: "failed" });

    // Duplicate IDs rejected
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ items: [PRODUCT, PRODUCT] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    assert.deepEqual(await featured.getFeaturedDiscovery(), { status: "failed" });

    // Empty live response succeeds with empty array (no fixture fallback)
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    assert.deepEqual(await featured.getFeaturedDiscovery(), { status: "ok", data: [] });

    // Non-200 fails cleanly
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ error: { code: "unavailable" } }), {
        status: 503,
        headers: { "content-type": "application/json" },
      });
    assert.deepEqual(await featured.getFeaturedDiscovery(), { status: "failed" });
  } finally {
    process.env.CATALOG_API_BASE_URL = origEnv;
    globalThis.fetch = origFetch;
  }
});

test("preview requires both a QA build and an explicit single query value", async () => {
  delete process.env.NEXT_PUBLIC_BB_QA_PREVIEWS;
  const release = await import("../src/lib/qa-preview.ts?release");
  assert.equal(release.parsePreview("1"), false);
  process.env.NEXT_PUBLIC_BB_QA_PREVIEWS = "1";
  const qa = await import("../src/lib/qa-preview.ts?qa");
  assert.equal(qa.parsePreview("1"), true);
  assert.equal(qa.parsePreview(["1", "0"]), false);
  assert.equal(qa.parsePreview("0"), false);
  assert.equal(qa.parsePreview(undefined), false);
  delete process.env.NEXT_PUBLIC_BB_QA_PREVIEWS;
});

test("parsePoint validates home search params strictly", () => {
  assert.deepEqual(featured.parsePoint("31.5", "34.4"), { latitude: "31.5", longitude: "34.4" });
  assert.equal(featured.parsePoint("31.5", undefined), undefined);
  assert.equal(featured.parsePoint("95", "34.4"), undefined);
});
