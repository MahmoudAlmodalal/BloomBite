import assert from "node:assert/strict";
import test from "node:test";
import { GET, POST } from "../src/app/api/v1/[...path]/route.ts";

test("hosted attempts can only redirect to their own page on GET", async t => {
  const id = "12345678-1234-1234-1234-123456789012";
  const target = "/payments/simulator/" + id;
  const request = {
    method: "GET", nextUrl: new URL("/api/v1" + target, "https://web.example.test"),
    headers: new Headers(), cookies: new Map(),
  };
  let location = target + "?lang=en&theme=dark";
  t.mock.method(globalThis, "fetch", async (_, { headers }) => {
    if (!request.nextUrl.pathname.endsWith("/session")) {
      assert.equal(headers.get("x-bloombite-proxy"), "web");
    }
    return new Response(null, { status: 302, headers: { location } });
  });
  const response = await GET(request);
  assert.equal(response.headers.get("location"), location);
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.equal((await POST({ ...request, method: "POST" })).status, 503);
  for (location of [target + "?next=evil", target + "?lang=en&lang=ar", "//external.test",
    target.replace("1234", "4567"), target + "#sensitive"]) {
    assert.equal((await GET(request)).status, 503);
  }
  request.nextUrl.pathname += "/session";
  location = target;
  assert.equal((await GET(request)).status, 503);
});
