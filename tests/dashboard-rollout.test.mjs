import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server.js";
import { GET, POST } from "../src/app/api/v1/[...path]/route.ts";

const legacy = "/api/v1/staff/console";
const dashboard = "/admin/restaurants";
const id = "a1b2c3d4-e5f6-4789-abcd-555555555555";
const request = (path, options) => new NextRequest("https://shop.test" + path, options);

test("restaurant rollout redirects only safe navigation context in both directions", async () => {
  const query = "?restaurant_id=" + id + "&state=draft&page=2";
  for (const [flag, from, to] of [["next", legacy, dashboard], ["legacy", dashboard, legacy]]) {
    process.env.DASHBOARD_RESTAURANTS = flag;
    const result = await GET(request(from + query + "&token=secret&next=https://bad.test"));
    assert.equal(result.status, 307);
    assert.equal(result.headers.get("location"), to + query);
    assert.match(result.headers.get("cache-control"), /no-store/);
  }
});

test("a stale form saves once, then each switch reads once with the same session", async t => {
  const calls = [];
  let saved;
  t.mock.method(globalThis, "fetch", async (url, init) => {
    calls.push([init.method, url.pathname, init.headers.get("cookie"), init.headers.get("x-identity-id")]);
    if (init.method === "POST") {
      assert.equal(init.headers.get("x-csrftoken"), "proof");
      saved = await init.body.text();
    }
    return new Response(saved);
  });
  const headers = { cookie: "bb_session=staff; unrelated=drop", "x-identity-id": "42", "x-csrftoken": "proof" };
  for (const [flag, from, to] of [["next", legacy, dashboard], ["legacy", dashboard, legacy]]) {
    process.env.DASHBOARD_RESTAURANTS = flag;
    const body = "action=save&name=" + flag;
    const result = await POST(request(from, { method: "POST", headers, body }));
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("location"), null);
    const redirect = await GET(request(from, { headers }));
    assert.equal(redirect.headers.get("location"), to);
    assert.equal(await (await GET(request(to, { headers }))).text(), body);
    assert.deepEqual(calls.splice(0), [
      ["POST", legacy, "bb_session=staff", "42"],
      ["GET", legacy, "bb_session=staff", "42"],
    ]);
  }
});

test("unknown settings fall back to legacy and ambiguous filters never cross routes", async () => {
  for (const flag of [undefined, "true"]) {
    if (flag === undefined) delete process.env.DASHBOARD_RESTAURANTS;
    else process.env.DASHBOARD_RESTAURANTS = flag;
    const result = await GET(request(dashboard + "?restaurant_id=bad&state=draft&state=returned&page=-1"));
    assert.equal(result.headers.get("location"), legacy);
  }
});

test("both active routes preserve Django denials and leave sibling endpoints alone", async t => {
  t.mock.method(globalThis, "fetch", async url => new Response(url.pathname, { status: 403 }));
  for (const [flag, active] of [["next", dashboard], ["legacy", legacy]]) {
    process.env.DASHBOARD_RESTAURANTS = flag;
    for (const path of [active, legacy + "/cases"]) {
      const result = await GET(request(path));
      assert.equal(result.status, 403);
      assert.equal(await result.text(), path === active ? legacy : legacy + "/cases");
      assert.match(result.headers.get("cache-control"), /no-store/);
    }
  }
});
