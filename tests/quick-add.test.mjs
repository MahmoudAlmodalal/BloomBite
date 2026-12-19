import assert from "node:assert/strict";
import test from "node:test";
import {
  hasRequiredChoices,
  isDiscoveryProductEligible,
  performQuickAdd,
  productConfigHref,
} from "../src/lib/quick-add.ts";

const REST_A = "11111111-1111-4111-8111-111111111111";
const REST_B = "22222222-2222-4222-8222-222222222222";
const DISH_1 = "33333333-3333-4333-8333-333333333333";
const DISH_2 = "44444444-4444-4444-8444-444444444444";
const GRP_1 = "55555555-5555-4555-8555-555555555555";
const CH_1 = "66666666-6666-4666-8666-666666666666";

function discoveryProduct(overrides = {}) {
  return {
    type: "product",
    id: DISH_1,
    restaurant: {
      id: REST_A,
      slug: "samboro-ramen",
      name: { en: "Samboro Ramen", ar: "سامبورو رامن" },
    },
    name: { en: "Miso Ramen", ar: "رامن ميسو" },
    description: { en: "Rich broth", ar: "مرق غني" },
    price: { amount: "49.00", currency: "ILS" },
    image_url: null,
    availability: { open: true, paused: false, in_stock: true },
    ...overrides,
  };
}

function detailProduct(overrides = {}) {
  return {
    id: DISH_1,
    restaurant_id: REST_A,
    name: { en: "Miso Ramen", ar: "رامن ميسو" },
    description: { en: "Rich broth", ar: "مرق غني" },
    price: { amount: "49.00", currency: "ILS" },
    image_url: null,
    revision: "rev-1",
    groups: [],
    availability: { open: true, paused: false, in_stock: true },
    ...overrides,
  };
}

test("eligibility hides quick-add for restaurants, closed, paused, or sold-out dishes", () => {
  assert.equal(isDiscoveryProductEligible(discoveryProduct()), true);
  assert.equal(
    isDiscoveryProductEligible({
      type: "restaurant",
      id: REST_A,
      slug: "samboro-ramen",
      name: { en: "Samboro", ar: "سامبورو" },
      description: { en: "Ramen", ar: "رامن" },
      image_url: null,
      availability: { open: true, paused: false },
    }),
    false,
  );
  assert.equal(
    isDiscoveryProductEligible(discoveryProduct({ availability: { open: false, paused: false, in_stock: true } })),
    false,
  );
  assert.equal(
    isDiscoveryProductEligible(discoveryProduct({ availability: { open: true, paused: true, in_stock: true } })),
    false,
  );
  assert.equal(
    isDiscoveryProductEligible(discoveryProduct({ availability: { open: true, paused: false, in_stock: false } })),
    false,
  );
});

test("hasRequiredChoices distinguishes optional groups from required groups", () => {
  assert.equal(hasRequiredChoices(detailProduct({ groups: [] })), false);
  assert.equal(
    hasRequiredChoices(detailProduct({
      groups: [{
        id: GRP_1,
        name: { en: "Extras", ar: "إضافات" },
        min: 0,
        max: 1,
        choices: [{ id: CH_1, name: { en: "Egg", ar: "بيض" }, delta: "4.50", available: true }],
      }],
    })),
    false,
  );
  assert.equal(
    hasRequiredChoices(detailProduct({
      groups: [{
        id: GRP_1,
        name: { en: "Spice", ar: "الحرارة" },
        min: 1,
        max: 1,
        choices: [{ id: CH_1, name: { en: "Mild", ar: "خفيف" }, delta: "0.00", available: true }],
      }],
    })),
    true,
  );
});

test("disabled cart blocks quick-add without fetching product or mutating cart", async () => {
  let called = false;
  const result = await performQuickAdd({
    item: discoveryProduct(),
    root: "/en",
    cartEnabled: false,
    mode: "guest",
    fetchProduct: async () => { called = true; return { status: "ok", product: detailProduct() }; },
    readGuestCart: () => [],
    addGuestLine: async () => { called = true; },
    saveServerCart: async () => { called = true; return { revision: 1, lines: [] }; },
    createMutationId: () => "m1",
  });
  assert.deepEqual(result, { status: "disabled" });
  assert.equal(called, false);
});

test("simple dish quick-add updates guest cart with server-confirmed quantity and price", async () => {
  let guestLines = [];
  const result = await performQuickAdd({
    item: discoveryProduct(),
    root: "/en",
    cartEnabled: true,
    mode: "guest",
    fetchProduct: async () => ({ status: "ok", product: detailProduct() }),
    readGuestCart: () => guestLines,
    addGuestLine: async (base, line) => {
      guestLines = [...base, { ...line, quantity: 1, amount: "51.50" }];
    },
    saveServerCart: async () => { throw new Error("should not call server cart"); },
    createMutationId: () => "m1",
  });
  assert.deepEqual(result, {
    status: "added",
    quantity: 1,
    amount: "51.50",
    currency: "ILS",
    mode: "guest",
  });
  assert.equal(guestLines.length, 1);
});

test("simple dish quick-add updates signed-in cart using server snapshot", async () => {
  let savedPayload = null;
  const confirmedCart = {
    revision: 4,
    lines: [{
      restaurant_id: REST_A,
      restaurant_slug: "samboro-ramen",
      item_id: DISH_1,
      name: { en: "Miso Ramen", ar: "رامن ميسو" },
      quantity: 2,
      selections: [],
      choice_names: [],
      amount: "98.00",
      currency: "ILS",
    }],
  };
  const result = await performQuickAdd({
    item: discoveryProduct(),
    root: "/en",
    cartEnabled: true,
    mode: "customer",
    serverCart: {
      revision: 3,
      lines: [{ ...confirmedCart.lines[0], quantity: 1, amount: "49.00" }],
    },
    fetchProduct: async () => ({ status: "ok", product: detailProduct() }),
    readGuestCart: () => [],
    addGuestLine: async () => { throw new Error("should not call guest cart"); },
    saveServerCart: async mutation => {
      savedPayload = mutation;
      return confirmedCart;
    },
    createMutationId: () => "mut-simple-1",
  });
  assert.equal(savedPayload.revision, 3);
  assert.equal(savedPayload.mutation_id, "mut-simple-1");
  assert.equal(savedPayload.lines[0].quantity, 2);
  assert.deepEqual(result, {
    status: "added",
    quantity: 2,
    amount: "98.00",
    currency: "ILS",
    mode: "customer",
    cart: confirmedCart,
  });
});

test("dish with required options returns configure target without mutating cart", async () => {
  let mutated = false;
  const item = discoveryProduct();
  const result = await performQuickAdd({
    item,
    root: "/en",
    cartEnabled: true,
    mode: "customer",
    serverCart: { revision: 0, lines: [] },
    fetchProduct: async () => ({
      status: "ok",
      product: detailProduct({
        groups: [{
          id: GRP_1,
          name: { en: "Size", ar: "الحجم" },
          min: 1,
          max: 1,
          choices: [{ id: CH_1, name: { en: "Regular", ar: "عادي" }, delta: "0.00", available: true }],
        }],
      }),
    }),
    readGuestCart: () => [],
    addGuestLine: async () => { mutated = true; },
    saveServerCart: async () => { mutated = true; return { revision: 1, lines: [] }; },
    createMutationId: () => "m1",
  });
  assert.deepEqual(result, {
    status: "configure",
    href: productConfigHref("/en", item),
  });
  assert.equal(result.href, `/en/restaurants/samboro-ramen?dish=${DISH_1}`);
  assert.equal(mutated, false);
});

test("conflicting restaurant rejects without replacing signed-in or guest cart", async () => {
  const existingLine = {
    restaurant_id: REST_B,
    restaurant_slug: "cedar-cafe",
    item_id: DISH_2,
    name: { en: "Flat White", ar: "فلات وايت" },
    quantity: 1,
    selections: [],
    choice_names: [],
    amount: "18.00",
    currency: "ILS",
  };
  let saved = false;
  const customerResult = await performQuickAdd({
    item: discoveryProduct(),
    root: "/en",
    cartEnabled: true,
    mode: "customer",
    serverCart: { revision: 1, lines: [existingLine] },
    fetchProduct: async () => ({ status: "ok", product: detailProduct() }),
    readGuestCart: () => [],
    addGuestLine: async () => { saved = true; },
    saveServerCart: async () => { saved = true; return { revision: 2, lines: [] }; },
    createMutationId: () => "m1",
  });
  assert.deepEqual(customerResult, { status: "conflict", currentRestaurant: "Cedar Cafe" });
  assert.equal(saved, false);

  const guestResult = await performQuickAdd({
    item: discoveryProduct(),
    root: "/en",
    cartEnabled: true,
    mode: "guest",
    fetchProduct: async () => ({ status: "ok", product: detailProduct() }),
    readGuestCart: () => [existingLine],
    addGuestLine: async () => { saved = true; },
    saveServerCart: async () => { saved = true; return { revision: 2, lines: [] }; },
    createMutationId: () => "m1",
  });
  assert.deepEqual(guestResult, { status: "conflict", currentRestaurant: "Cedar Cafe" });
  assert.equal(saved, false);
});

test("availability changing between display and add rejects without mutating cart", async () => {
  let mutated = false;
  const result = await performQuickAdd({
    item: discoveryProduct(),
    root: "/en",
    cartEnabled: true,
    mode: "guest",
    fetchProduct: async () => ({
      status: "ok",
      product: detailProduct({ availability: { open: true, paused: false, in_stock: false } }),
    }),
    readGuestCart: () => [],
    addGuestLine: async () => { mutated = true; },
    saveServerCart: async () => { mutated = true; return { revision: 1, lines: [] }; },
    createMutationId: () => "m1",
  });
  assert.deepEqual(result, { status: "unavailable" });
  assert.equal(mutated, false);
});

test("stale server cart conflict returns stale without claiming success", async () => {
  const result = await performQuickAdd({
    item: discoveryProduct(),
    root: "/en",
    cartEnabled: true,
    mode: "customer",
    serverCart: { revision: 0, lines: [] },
    fetchProduct: async () => ({ status: "ok", product: detailProduct() }),
    readGuestCart: () => [],
    addGuestLine: async () => {},
    saveServerCart: async () => {
      const err = new Error("stale_cart");
      err.status = 409;
      throw err;
    },
    createMutationId: () => "m1",
  });
  assert.deepEqual(result, { status: "stale" });
});
