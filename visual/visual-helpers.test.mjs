import assert from "node:assert/strict";
import test from "node:test";
import {
  FIXED_NOW_ISO,
  MUTATION_CSS,
  RESTAURANT_IDS,
  VIEW_MATRIX,
  createAdminOverview,
  createPlatformSession,
  createRestaurantDetail,
  createRestaurantQueue,
  isVisualMutationEnabled,
  resolveVisualApiRoute,
} from "./fixtures.ts";

test("VIEW_MATRIX covers Arabic/English and light/dark combinations", () => {
  assert.deepEqual(
    VIEW_MATRIX.map(entry => `${entry.lang}-${entry.theme}`),
    ["ar-light", "ar-dark", "en-light", "en-dark"],
  );
  assert.equal(FIXED_NOW_ISO, "2026-12-20T12:00:00Z");
});

test("createPlatformSession exposes MFA-verified platform grant plus long bilingual restaurant name", () => {
  const session = createPlatformSession({ lang: "ar", theme: "dark" });
  assert.equal(session.language, "ar");
  assert.equal(session.theme, "dark");
  assert.equal(session.mfa_verified, true);
  assert.equal(session.grant_id, 1);
  assert.ok(session.grants.some(g => g.role === "platform" && g.operations && g.finance));
  const restaurantGrant = session.grants.find(g => g.role === "restaurant");
  assert.ok(restaurantGrant?.restaurant_name && restaurantGrant.restaurant_name.length > 40);
});

test("createAdminOverview covers populated and empty states matching rollout groups", () => {
  const overview = createAdminOverview();
  assert.ok(overview.rollout_groups.includes("overview"));
  assert.ok(overview.rollout_groups.includes("onboarding"));
  assert.ok(overview.sections.length >= 4);

  const empty = createAdminOverview({ empty: true });
  assert.deepEqual(empty.sections, []);
});

test("createRestaurantQueue includes long text, mixed-direction slugs/timestamps, all states, and pagination", () => {
  const arQueue = createRestaurantQueue({ lang: "ar" });
  assert.equal(arQueue.items.length, 4);
  assert.equal(arQueue.total_pages, 3);
  assert.equal(arQueue.has_next, true);
  assert.equal(arQueue.has_previous, false);
  const states = new Set(arQueue.items.map(item => item.state));
  assert.deepEqual(states, new Set(["submitted", "approved", "returned", "draft"]));
  assert.ok(arQueue.items.some(item => item.suspended));
  assert.ok(arQueue.items.some(item => item.published));
  assert.ok(arQueue.items.some(item => item.title.length > 40));

  const empty = createRestaurantQueue({ lang: "en", empty: true });
  assert.deepEqual(empty.items, []);
  assert.equal(empty.total_count, 0);
  assert.equal(empty.total_pages, 1);
});

test("createRestaurantDetail returns fixed UUID, bilingual copy, warnings, owners, and service links", () => {
  const detail = createRestaurantDetail({ lang: "en" });
  assert.equal(detail.id, RESTAURANT_IDS.yasmin);
  assert.ok(detail.description_en.length > 80);
  assert.ok(detail.description_ar.length > 50);
  assert.ok(detail.warnings.length >= 1);
  assert.ok(detail.owners.length >= 1);
  assert.match(detail.phone, /^\+\d+/);
  assert.match(detail.email, /@/);
  assert.ok(detail.service_links.legacy_detail_href.includes(RESTAURANT_IDS.yasmin));
});

test("resolveVisualApiRoute handles success, empty, error, and fails closed on unmocked paths", () => {
  const sessionRes = resolveVisualApiRoute("/api/v1/auth/session", {
    lang: "en",
    theme: "light",
  });
  assert.equal(sessionRes.status, 200);

  const errorOverview = resolveVisualApiRoute("/api/v1/staff/overview", {
    lang: "ar",
    theme: "dark",
    overviewMode: "error",
  });
  assert.equal(errorOverview.status, 503);
  assert.deepEqual(errorOverview.body, { error: "service_unavailable" });

  const errorQueue = resolveVisualApiRoute("/api/v1/staff/restaurants", {
    lang: "en",
    theme: "light",
    queueMode: "error",
  });
  assert.equal(errorQueue.status, 503);

  const detailRes = resolveVisualApiRoute(
    `/api/v1/staff/restaurants/${RESTAURANT_IDS.yasmin}`,
    { lang: "ar", theme: "light" },
  );
  assert.equal(detailRes.status, 200);

  const unmocked = resolveVisualApiRoute("/api/v1/orders", {
    lang: "en",
    theme: "light",
  });
  assert.equal(unmocked.status, 500);
  assert.equal(unmocked.body.error, "unmocked_visual_api");
});

test("staff queues use scoped, related records and support a denied response", () => {
  const options = { lang: "en", theme: "light" };
  for (const [path, collection, field] of [
    ["orders", "items", "reference"],
    ["dispatch", "trips", "reference"],
    ["support-cases", "items", "order_reference"],
    ["payments", "items", "reference"],
    ["ledger", "entries", "order_reference"],
  ]) {
    const url = `/api/v1/staff/${path}`;
    const result = resolveVisualApiRoute(url, options);
    assert.equal(result.status, 200, url);
    assert.equal(result.body[collection][0][field], "BB-2026-1041");
    assert.deepEqual(resolveVisualApiRoute(url, { ...options, staffDenied: true }), {
      status: 403, body: { error: "forbidden" },
    });
  }
  assert.equal(resolveVisualApiRoute("/api/v1/staff/ledger/export", options).status, 500);
});

test("isVisualMutationEnabled is strictly opt-in and MUTATION_CSS is non-empty", () => {
  assert.equal(isVisualMutationEnabled({}), false);
  assert.equal(isVisualMutationEnabled({ VISUAL_REGRESSION_MUTATION: "0" }), false);
  assert.equal(isVisualMutationEnabled({ VISUAL_REGRESSION_MUTATION: "false" }), false);
  assert.equal(isVisualMutationEnabled({ VISUAL_REGRESSION_MUTATION: "1" }), true);
  assert.ok(MUTATION_CSS.includes("!important"));
});

test("additional screen fixtures are scoped to exact GET paths", () => {
  const record = { currency: "ILS", total: "54.25" };
  const options = { lang: "ar", theme: "light", resources: { "/staff/finance-history": record } };
  assert.deepEqual(resolveVisualApiRoute("/api/v1/staff/finance-history", options), { status: 200, body: record });
  assert.equal(resolveVisualApiRoute("/api/v1/staff/finance-history", options, "POST").status, 500);
  assert.equal(resolveVisualApiRoute("/api/v1/staff/finance-history/extra", options).status, 500);
  assert.equal(resolveVisualApiRoute("/api/v1/staff/finance-history", VIEW_MATRIX[0]).status, 500);
});
