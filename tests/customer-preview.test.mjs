import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server.js";
import { proxy } from "../src/proxy.ts";

delete process.env.NEXT_PUBLIC_BB_QA_PREVIEWS;

function visit(path, method = "GET") {
  return proxy(new NextRequest("https://app.test" + path, { method }));
}

test("release bookmarks point to localized live routes even with a preview query", () => {
  for (const prefix of ["", "/en", "/ar/dark", "/en/dark"]) {
    for (const [bookmark, destination] of [
      ["/notifications", "/inbox"],
      ["/location/out-of-coverage", "/account/addresses"],
      ["/account/addresses/add", "/account/addresses"],
      ["/account/help", "/help"],
      ["/orders/258741/tracking", "/orders"],
      ["/orders/258741/rate", "/orders"],
      ["/checkout/payment-failed", "/orders"],
      ["/account/payment-methods/add", "/account"],
      ["/cart/empty", "/cart"],
      ["/search/no-results", "/search"],
      ["/search/results", "/search"],
      ["/product", "/search"],
      ["/restaurant", ""],
      ["/onboarding/customize", ""],
    ]) {
      const response = visit(prefix + bookmark + "?preview=1&demo=1&next=https://example.org");
      assert.equal(response.status, 307);
      assert.equal(response.headers.get("location"), "https://app.test" + ((prefix + destination) || "/"));
    }
  }
});

test("encoded and prefetched preview links stay isolated, writes are never redirected", () => {
  for (const path of ["/en/%70roduct", "/en/product/", "/en/product.rsc", "/en/product.segments/_tree.segment.rsc"]) {
    assert.equal(visit(path, "HEAD")?.headers.get("location"), "https://app.test/en/search");
  }
  const post = visit("/en/orders/258741/rate", "POST");
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("location"), null);
});

test("live routes remain untouched and only the QA build enables fixture routes", () => {
  for (const path of [
    "/ar/dark/restaurants/samboro-ramen", "/en/account/addresses", "/account/favorites",
    "/cart/coupons", "/en/dark/account/coupons", "/en/orders/99404430-6ab8-4a0c-9164-a701576743b9",
    "/en/checkout", "/en/order-confirmed?order=99404430-6ab8-4a0c-9164-a701576743b9", "/payments/simulator/id",
  ]) assert.equal(visit(path), undefined);
  try {
    process.env.NEXT_PUBLIC_BB_QA_PREVIEWS = "true";
    assert.equal(visit("/en/product").status, 307);
    process.env.NEXT_PUBLIC_BB_QA_PREVIEWS = "1";
    assert.equal(visit("/en/product"), undefined);
  } finally {
    delete process.env.NEXT_PUBLIC_BB_QA_PREVIEWS;
  }
});
