import assert from "node:assert/strict";
import test from "node:test";
import {
  decodePushOpenResult,
  decodePushPreferences,
  decodePushTestPayload,
  genericLockScreenPreview,
  isValidDeviceToken,
  normalizeBrowserPermission,
  safePushDestination,
} from "../src/lib/push.ts";

const ORDER_ID = "a1b2c3d4-e5f6-4789-abcd-555555555555";
const ENTRY_ID = "11111111-2222-4333-8444-555555555555";
const DELIVERY_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

test("decodes push preferences strictly and drops malformed payloads", () => {
  const valid = decodePushPreferences({
    operational_enabled: true,
    promotional_enabled: false,
    promotional_opted_in_at: null,
    channel: "test",
    credentials_approved: false,
    consent_approved: false,
    device: {
      platform: "web",
      permission_state: "granted",
      locale: "en",
      active: true,
    },
  });
  assert.deepEqual(valid, {
    operational_enabled: true,
    promotional_enabled: false,
    promotional_opted_in_at: null,
    channel: "test",
    credentials_approved: false,
    consent_approved: false,
    device: {
      platform: "web",
      permission_state: "granted",
      locale: "en",
      active: true,
    },
  });

  const withoutDevice = decodePushPreferences({
    operational_enabled: false,
    promotional_enabled: true,
    promotional_opted_in_at: "2026-12-20T10:00:00Z",
    channel: "test",
    credentials_approved: false,
    consent_approved: false,
    device: null,
  });
  assert.equal(withoutDevice?.device, null);
  assert.equal(withoutDevice?.promotional_enabled, true);

  assert.equal(decodePushPreferences(null), null);
  assert.equal(decodePushPreferences({}), null);
  assert.equal(
    decodePushPreferences({
      operational_enabled: true,
      promotional_enabled: true,
      promotional_opted_in_at: null,
      channel: "test",
      credentials_approved: false,
      consent_approved: false,
      device: null,
    }),
    null,
  );
  assert.equal(
    decodePushPreferences({
      operational_enabled: true,
      promotional_enabled: false,
      promotional_opted_in_at: null,
      channel: "fcm",
      credentials_approved: false,
      consent_approved: false,
      device: null,
    }),
    null,
  );
});

test("normalizes browser Notification permission safely including unsupported", () => {
  assert.equal(normalizeBrowserPermission("granted"), "granted");
  assert.equal(normalizeBrowserPermission("denied"), "denied");
  assert.equal(normalizeBrowserPermission("default"), "default");
  assert.equal(normalizeBrowserPermission(undefined), "unsupported");
  assert.equal(normalizeBrowserPermission("prompt"), "unsupported");
});

test("validates device token format", () => {
  assert.equal(isValidDeviceToken("web-token-1234567890"), true);
  assert.equal(isValidDeviceToken("short"), false);
  assert.equal(isValidDeviceToken("has space 1234567890"), false);
  assert.equal(isValidDeviceToken("x".repeat(513)), false);
  assert.equal(isValidDeviceToken(12345678901234567), false);
});

test("sanitizes push open destinations against open redirects", () => {
  assert.equal(safePushDestination("/inbox", "/en"), "/en/inbox");
  assert.equal(safePushDestination("/inbox", ""), "/inbox");
  assert.equal(safePushDestination("/help?case=SC-1234ABCD", "/en"), "/en/help?case=SC-1234ABCD");
  assert.equal(safePushDestination("/help?case=SC-1234ABCD&next=evil", ""), "/inbox");
  assert.equal(safePushDestination(`/orders/${ORDER_ID}`, "/en"), `/en/orders/${ORDER_ID}`);
  assert.equal(safePushDestination(`/orders/${ORDER_ID}`, ""), `/orders/${ORDER_ID}`);
  assert.equal(safePushDestination("https://evil.example/steal", "/en"), "/en/inbox");
  assert.equal(safePushDestination("//evil.example", "/en"), "/en/inbox");
  assert.equal(safePushDestination(`/orders/${ORDER_ID.toUpperCase()}`, "/en"), "/en/inbox");
  assert.equal(safePushDestination("/orders/../account", "/en"), "/en/inbox");
});

test("decodes generic test payload and open access recheck payload", () => {
  const testPayload = decodePushTestPayload({
    channel: "test",
    category: "operational",
    title: "BloomBite",
    body: "You have a new order or account update. Open the app to view it.",
    destination: "/inbox",
  });
  assert.equal(testPayload?.channel, "test");
  assert.equal(testPayload?.title, "BloomBite");
  assert.equal(
    decodePushTestPayload({
      channel: "live",
      category: "operational",
      title: "BloomBite",
      body: "text",
      destination: "/inbox",
    }),
    null,
  );

  const openPayload = decodePushOpenResult({
    id: DELIVERY_ID,
    inbox_entry_id: ENTRY_ID,
    category: "operational",
    destination: `/orders/${ORDER_ID}`,
    order_id: ORDER_ID,
  });
  assert.deepEqual(openPayload, {
    id: DELIVERY_ID,
    inbox_entry_id: ENTRY_ID,
    category: "operational",
    destination: `/orders/${ORDER_ID}`,
    order_id: ORDER_ID,
  });
  assert.equal(decodePushOpenResult({ id: "bad" }), null);

  for (const locale of ["ar", "en"]) {
    for (const category of ["operational", "promotional"]) {
      const preview = genericLockScreenPreview(locale, category);
      assert.equal(preview.title, "BloomBite");
      assert.ok(preview.body.length > 0);
      assert.ok(!preview.body.includes("BB-"));
      assert.ok(!preview.body.includes("059"));
    }
  }
});

test("deployed push preferences keep inbox access without an active test channel", () => {
  const deployed = {
    operational_enabled: true,
    promotional_enabled: false,
    promotional_opted_in_at: null,
    channel: "test",
    delivery_enabled: false,
    credentials_approved: false,
    consent_approved: false,
    device: { platform: "web", permission_state: "granted", locale: "en", active: true },
  };
  const state = decodePushPreferences(deployed);
  assert.equal(state?.delivery_enabled, false);
  assert.equal(state?.device?.active, false);
  assert.equal(state?.device?.permission_state, "granted");
  assert.equal(decodePushPreferences({ ...deployed, delivery_enabled: "false" }), null);
});
