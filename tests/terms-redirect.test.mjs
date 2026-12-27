import assert from "node:assert/strict";
import test from "node:test";
import { GET, POST } from "../src/app/api/v1/[...path]/route.ts";

test("terms bookmarks retain a single order reference without redirecting writes", async t => {
  const request = {
    method: "GET",
    nextUrl: new URL("https://example.test/api/v1/staff/console/terms?reference=BB-12AB34CD"),
    headers: new Headers(), cookies: new Map(),
  };
  const destination = "/admin/finance/terms?reference=BB-12AB34CD";
  let location = destination;
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 302, headers: { location } }));
  const read = await GET(request);
  assert.equal(read.status, 302);
  assert.equal(read.headers.get("location"), destination);
  assert.match(read.headers.get("cache-control"), /no-store/);
  assert.equal((await POST({ ...request, method: "POST" })).status, 503);
  for (location of [destination + "&reference=BB-34CD56EF", destination + "&grant_id=9"]) {
    assert.equal((await GET(request)).status, 503);
  }
});

test("payment bookmarks retain the selected page and order reference", async t => {
  const target = "/admin/payments?reference=BB-12AB34CD&page=2";
  t.mock.method(globalThis, "fetch", async () =>
    new Response(null, { status: 302, headers: { location: target } }));
  const request = {
    method: "GET",
    nextUrl: new URL("https://example.test/api/v1/staff/console/payments?reference=BB-12AB34CD&page=2"),
    headers: new Headers(), cookies: new Map(),
  };
  assert.equal((await GET(request)).headers.get("location"), target);
  assert.equal((await POST({ ...request, method: "POST" })).status, 503);
});
