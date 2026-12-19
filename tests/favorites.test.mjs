import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeFavorites,
  favoriteKey,
  favoritesPath,
  safeReturnTo,
} from "../src/lib/favorites.ts";

const restaurantId = "11111111-1111-4111-8111-111111111111";
const productId = "22222222-2222-4222-8222-222222222222";
const localized = { ar: "بيت الزعتر", en: "Zaatar House" };

const restaurantTarget = {
  type: "restaurant",
  id: restaurantId,
  slug: "zaatar-house",
  name: localized,
  description: { ar: "وصف", en: "Description" },
  image_url: null,
  availability: { open: true, paused: false },
};

const productTarget = {
  type: "product",
  id: productId,
  restaurant: { id: restaurantId, slug: "zaatar-house", name: localized },
  name: { ar: "مناقيش", en: "Manakeesh" },
  description: { ar: "وصف", en: "Description" },
  price: { amount: "18.50", currency: "ILS" },
  image_url: "https://media.example/dish.png",
  availability: { open: true, paused: false, in_stock: true },
};

test("decodes available restaurant, product, and hidden/unavailable favorites safely", () => {
  const result = decodeFavorites({
    favorites: [
      {
        target_type: "restaurant",
        target_id: restaurantId,
        available: true,
        target: restaurantTarget,
        created_at: "2026-12-19T12:00:00Z",
      },
      {
        target_type: "product",
        target_id: productId,
        available: false,
        target: null,
        created_at: "2026-12-19T11:00:00Z",
      },
    ],
  });
  assert.equal(result?.length, 2);
  assert.equal(result?.[0].target?.type, "restaurant");
  assert.equal(result?.[1].available, false);
  assert.equal(result?.[1].target, null);
});

test("rejects hidden entries that leak target details or mismatched keys", () => {
  assert.equal(
    decodeFavorites({
      favorites: [
        {
          target_type: "product",
          target_id: productId,
          available: false,
          target: productTarget,
          created_at: "2026-12-19T11:00:00Z",
        },
      ],
    }),
    null,
  );
  assert.equal(
    decodeFavorites({
      favorites: [
        {
          target_type: "restaurant",
          target_id: restaurantId,
          available: true,
          target: productTarget,
          created_at: "2026-12-19T11:00:00Z",
        },
      ],
    }),
    null,
  );
  assert.equal(
    decodeFavorites({
      favorites: [
        {
          target_type: "restaurant",
          target_id: restaurantId,
          available: true,
          target: restaurantTarget,
          created_at: "2026-12-19T11:00:00Z",
        },
        {
          target_type: "restaurant",
          target_id: restaurantId.toUpperCase(),
          available: true,
          target: restaurantTarget,
          created_at: "2026-12-19T11:00:00Z",
        },
      ],
    }),
    null,
  );
});

test("favoriteKey normalizes UUID casing and target type", () => {
  assert.equal(
    favoriteKey("restaurant", restaurantId.toUpperCase()),
    `restaurant:${restaurantId}`,
  );
});

test("favoritesPath validates optional coordinates", () => {
  assert.equal(favoritesPath(), "account/favorites");
  assert.equal(
    favoritesPath({ latitude: "31.500000", longitude: "34.450000" }),
    "account/favorites?latitude=31.500000&longitude=34.450000",
  );
  assert.equal(favoritesPath({ latitude: "99.0", longitude: "34.45" }), null);
});

test("safeReturnTo rejects external/unsafe URLs and keeps local originating paths", () => {
  assert.equal(safeReturnTo("/search?q=pizza"), "/search?q=pizza");
  assert.equal(safeReturnTo("/en/account/favorites"), "/en/account/favorites");
  assert.equal(safeReturnTo("https://evil.example/phish"), "/account/favorites");
  assert.equal(safeReturnTo("//evil.example"), "/account/favorites");
  assert.equal(safeReturnTo(""), "/account/favorites");
});
