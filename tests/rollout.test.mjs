import assert from "node:assert/strict";
import test from "node:test";
import {
  ROLLOUT_GROUPS,
  isRolloutEnabled,
  isSafeRelativePath,
  parseRolloutGroups,
  resolveConsoleHref,
} from "../src/lib/rollout.ts";

const EXPECTED_GROUPS = [
  "overview",
  "onboarding",
  "platform_admin",
  "workspace",
  "orders",
  "delivery",
  "payments_ops",
  "support",
  "reports",
  "promotions",
  "finance_core",
  "finance_reconcile",
  "finance_settlement",
  "finance_reports",
  "payment_simulator",
];

test("registry lists all 15 canonical rollout groups and defaults off", () => {
  assert.deepEqual([...ROLLOUT_GROUPS], EXPECTED_GROUPS);
  assert.equal(parseRolloutGroups(undefined).size, 0);
  assert.equal(parseRolloutGroups(null).size, 0);
  assert.equal(parseRolloutGroups("").size, 0);
  for (const group of EXPECTED_GROUPS) {
    assert.equal(isRolloutEnabled(group), false);
    assert.equal(isRolloutEnabled(group, ""), false);
  }
});

test("parseRolloutGroups supports lists, wildcards, case normalization, and ignores unknowns", () => {
  assert.deepEqual(
    [...parseRolloutGroups(" Onboarding , unknown , ORDERS ")].sort(),
    ["onboarding", "orders"],
  );
  assert.deepEqual([...parseRolloutGroups(["Support", "bad", "delivery"])].sort(), [
    "delivery",
    "support",
  ]);
  assert.equal(parseRolloutGroups("*").size, EXPECTED_GROUPS.length);
  assert.equal(parseRolloutGroups("all").size, EXPECTED_GROUPS.length);
  assert.equal(parseRolloutGroups("onboarding,all").size, EXPECTED_GROUPS.length);
  assert.equal(isRolloutEnabled("onboarding", "onboarding"), true);
  assert.equal(isRolloutEnabled("onboarding", new Set(["onboarding"])), true);
  assert.equal(isRolloutEnabled("orders", "onboarding"), false);
  assert.equal(isRolloutEnabled("unknown_group", "*"), false);
});

test("isSafeRelativePath accepts single-slash relative paths and rejects open redirects", () => {
  assert.equal(isSafeRelativePath("/admin/restaurants"), true);
  assert.equal(isSafeRelativePath("/admin/restaurants/123?state=submitted"), true);
  assert.equal(isSafeRelativePath("/api/v1/staff/console"), true);

  for (const unsafe of [
    "",
    "admin/restaurants",
    "https://evil.example/admin",
    "javascript:alert(1)",
    "//evil.example/admin",
    "/\\evil.example",
    "/admin\\restaurants",
    "/admin/restaurants\r\n",
    "/admin/restaurants\x00",
    "/admin/../secret",
  ]) {
    assert.equal(isSafeRelativePath(unsafe), false, `expected unsafe: ${JSON.stringify(unsafe)}`);
  }
});

test("resolveConsoleHref switches targets cleanly, filters sensitive params, and validates paths", () => {
  assert.equal(
    resolveConsoleHref("onboarding", "", "/admin/restaurants", "/api/v1/staff/console", {
      state: "submitted",
      page: 2,
      empty: "",
      missing: null,
      email: "secret@x.test",
      phone: "0599",
      token: "tok",
      csrfmiddlewaretoken: "csrf",
    }),
    "/api/v1/staff/console?state=submitted&page=2",
  );

  assert.equal(
    resolveConsoleHref(
      "onboarding",
      "onboarding",
      "/admin/restaurants",
      "/api/v1/staff/console",
      {
        state: "submitted",
        page: 2,
        email: "secret@x.test",
        extra: "drop",
      },
      ["state", "page", "email"],
    ),
    "/admin/restaurants?state=submitted&page=2",
  );

  assert.equal(
    resolveConsoleHref(
      "onboarding",
      "onboarding",
      "/admin/restaurants?tab=queue#top",
      "/api/v1/staff/console",
      { page: 3 },
    ),
    "/admin/restaurants?tab=queue&page=3#top",
  );

  assert.throws(() =>
    resolveConsoleHref("onboarding", "onboarding", "https://evil.example", "/api/v1/staff/console"),
  );
  assert.throws(() =>
    resolveConsoleHref("onboarding", "", "/admin/restaurants", "//evil.example"),
  );
});
