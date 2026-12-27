import assert from "node:assert/strict";
import test from "node:test";
import { GET, POST } from "../src/app/api/v1/[...path]/route.ts";

test("the browser proxy returns safe console redirects only on reads", async t => {
  const path = "/api/v1/staff/console";
  let location = "/admin/restaurants?state=draft&page=2";
  t.mock.method(globalThis, "fetch", async (_, options) => {
    if (options.redirect !== "manual") throw new Error("redirect rejected");
    return new Response(null, { status: 302, headers: { location } });
  });
  const request = (method, pathname = path) => ({
    method, nextUrl: new URL(pathname, "https://example.test"),
    headers: new Headers(), cookies: new Map(),
  });
  const response = await GET(request("GET"));
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), location);
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal(response.headers.get("vary"), "Accept, Cookie");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("referrer-policy"), "same-origin");
  assert.equal((await POST(request("POST"))).status, 503);
  assert.equal((await GET(request("GET", "/api/v1/auth/session"))).status, 503);
  for (location of ["//outside.test", "/admin/../account", "/admin/restaurants?token=value", "/admin/restaurants?page=10001", "/admin/restaurants/12345678-1234-1234-1234-123456789012?page=2"]) {
    assert.equal((await GET(request("GET"))).status, 503);
  }
});

test("promotion redirects keep campaign context on the correct surface and reject writes", async t => {
  let location;
  t.mock.method(globalThis, "fetch", async () => new Response(null, {
    status: 302, headers: { location },
  }));
  for (const [from, to] of [
    ["workspace/promotions/dashboard", "/workspace/promotions?status=draft&page=2"],
    ["workspace/promotions/monitor", "/workspace/promotions?view=usage&campaign_id=1"],
    ["staff/console/promotions", "/admin/promotions?campaign_id=2"],
    ["staff/console/promotions/usage", "/admin/promotions?view=usage"],
    ["staff/console/banners", "/admin/banners"],
  ]) {
    const request = {
      method: "GET", nextUrl: new URL("/api/v1/" + from, "https://example.test"),
      headers: new Headers(), cookies: new Map(),
    };
    location = to;
    assert.equal((await GET(request)).headers.get("location"), to);
    assert.equal((await POST({ ...request, method: "POST" })).status, 503);
    for (location of [to + "&token=secret", "/admin/promotions?view=invalid", "//outside.test"]) {
      assert.equal((await GET(request)).status, 503);
    }
  }
});

test("checkout exposes only opaque request IDs issued by the API", async t => {
  const request = {
    method: "POST", nextUrl: new URL("/api/v1/account/orders", "https://web.example.test"),
    headers: new Headers({ "X-Request-ID": "untrusted" }), cookies: new Map(),
  };
  let id = "0123456789abcdef0123456789abcdef";
  t.mock.method(globalThis, "fetch", async (_, { headers }) => {
    assert.equal(headers.get("X-Request-ID"), null);
    return Response.json({}, { headers: { "X-Request-ID": id } });
  });
  assert.equal((await POST(request)).headers.get("X-Request-ID"), id);
  id = "email@example.test";
  assert.equal((await POST(request)).headers.get("X-Request-ID"), null);
});

test("support bookmarks keep the escalated-only filter without forwarding other values", async t => {
  const request = {
    method: "GET", nextUrl: new URL("/api/v1/staff/console/cases", "https://example.test"),
    headers: new Headers(), cookies: new Map(),
  };
  let location = "/admin/support?escalated=1&page=2";
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 302, headers: { location } }));
  assert.equal((await GET(request)).headers.get("location"), location);
  for (location of ["/admin/support?escalated=2", "/admin/support?escalated=1&escalated=1"]) {
    assert.equal((await GET(request)).status, 503);
  }
});
