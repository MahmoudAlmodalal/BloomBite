import assert from "node:assert/strict";
import test from "node:test";
import {
  decodeInboxEntries,
  inboxApiPath,
  inboxKindLabel,
  orderAlertHref,
  resolveInboxFilter,
} from "../src/lib/inbox.ts";

const ORDER_ID = "a1b2c3d4-e5f6-4789-abcd-555555555555";

test("builds localized inbox API path with validated filter", () => {
  assert.equal(resolveInboxFilter("unread"), "unread");
  assert.equal(resolveInboxFilter("all"), "all");
  assert.equal(resolveInboxFilter("other"), "all");
  assert.equal(resolveInboxFilter(null), "all");
  assert.equal(inboxApiPath("en", "all"), "account/inbox?locale=en&filter=all");
  assert.equal(inboxApiPath("ar", "unread"), "account/inbox?locale=ar&filter=unread");
});

test("decodes valid inbox entries, drops malformed rows, deduplicates ids, and sanitizes order ids", () => {
  const result = decodeInboxEntries({
    entries: [
      {
        id: "evt-1",
        kind: "order_accepted",
        message: "Order accepted",
        order_id: ORDER_ID,
        case_reference: null,
        read: false,
        created_at: "2026-12-20T10:00:00Z",
      },
      {
        id: "evt-1",
        kind: "order_accepted",
        message: "Order accepted (replay)",
        order_id: ORDER_ID,
        case_reference: null,
        read: true,
        created_at: "2026-12-20T10:00:01Z",
      },
      {
        id: "evt-2",
        kind: "refund_pending",
        message: "Refund requested",
        order_id: "../account",
        case_reference: "CASE-42",
        read: false,
        created_at: "2026-12-20T10:05:00Z",
      },
      { id: "", kind: "broken", message: "skip", order_id: null, case_reference: null, read: false, created_at: "" },
      { id: "evt-bad", kind: "broken", message: 123, order_id: null, case_reference: null, read: false, created_at: "" },
      null,
    ],
  });

  assert.equal(result.length, 2);
  assert.deepEqual(result[0], {
    id: "evt-1",
    kind: "order_accepted",
    message: "Order accepted",
    order_id: ORDER_ID,
    case_reference: null,
    read: true,
    created_at: "2026-12-20T10:00:00Z",
  });
  assert.equal(result[1].order_id, null);
  assert.equal(result[1].case_reference, "CASE-42");
  assert.deepEqual(decodeInboxEntries(null), []);
  assert.deepEqual(decodeInboxEntries({}), []);
});

test("builds safe order deep links only for canonical lowercase UUIDs", () => {
  assert.equal(orderAlertHref("/en", ORDER_ID), `/en/orders/${ORDER_ID}`);
  assert.equal(orderAlertHref("", ORDER_ID), `/orders/${ORDER_ID}`);
  assert.equal(orderAlertHref("/ar/dark", ORDER_ID), `/ar/dark/orders/${ORDER_ID}`);
  assert.equal(orderAlertHref("/en", null), null);
  assert.equal(orderAlertHref("/en", "258741"), null);
  assert.equal(orderAlertHref("/en", ORDER_ID.toUpperCase()), null);
  assert.equal(orderAlertHref("/en", `../${ORDER_ID}`), null);
  assert.equal(orderAlertHref("/en", `${ORDER_ID}?x=1`), null);
});

test("labels pending refund kinds without claiming money was returned", () => {
  for (const kind of ["refund_pending", "refund_requested", "cancellation_requested"]) {
    const en = inboxKindLabel(kind, "en").toLowerCase();
    const ar = inboxKindLabel(kind, "ar");
    assert.ok(!en.includes("refunded") && !en.includes("returned") && !en.includes("completed"), `${kind}: ${en}`);
    assert.ok(!ar.includes("تم الاسترداد") && !ar.includes("مسترد"), `${kind}: ${ar}`);
  }
  assert.equal(inboxKindLabel("order_accepted", "en"), "Order accepted");
  assert.equal(inboxKindLabel("order_rejected", "ar"), "تم رفض الطلب");
  assert.equal(inboxKindLabel("order_picked_up", "en"), "Picked up");
  assert.equal(inboxKindLabel("order_delivered", "en"), "Delivered");
  assert.equal(inboxKindLabel("refund_confirmed", "en"), "Refund confirmed");
  assert.equal(inboxKindLabel("custom_unknown_event", "en"), "Update");
  assert.equal(inboxKindLabel("custom_unknown_event", "ar"), "تحديث");
});
