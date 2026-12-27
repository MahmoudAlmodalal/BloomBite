# Marketplace rehearsal (#173)

Use a disposable PostgreSQL 16 instance with a test-only database user and the [backend setup](../../backend/README.md). Run from `backend/`. Never point this exercise at a production database, credentials or payment provider. Keep test gateways restricted to the isolated test process.

```sh
DJANGO_ENV=test uv run --locked pytest -q --junitxml=/tmp/bloombite-marketplace.xml \
  apps/finance/tests/test_marketplace_rehearsal.py \
  apps/catalog/tests/api/test_catalog.py::test_committed_edits_and_visibility \
  apps/finance/tests/test_119.py::test_reviewed_campaign_through_delivery_edit_and_partial_refund \
  apps/orders/tests/test_cancellation.py::test_cancel_before_acceptance_persists_reason_preserves_uncollected_and_records_event \
  apps/orders/tests/test_kitchen_queue.py::test_decline_order_requires_reason_and_cancels_delivery \
  apps/orders/tests/test_placement.py::test_lost_response_retry_replays_identical_order_after_cart_cleared \
  apps/orders/tests/test_hosted.py::test_expired_payment_stays_out_of_kitchen_and_reverses_late_capture \
  apps/cart/tests/test_quotes.py::test_quote_rejects_empty_tampered_unauthorized_hidden_and_currency_mismatch \
  apps/accounts/tests/test_finance_permissions.py::test_suspend_restore_and_dropping_flag_revoke_sessions_and_invitations
```

## Expected evidence

The marketplace test starts from a published fixture and uses authenticated Django HTTP clients. Repeat the same check for merchant and platform dispatch, each with cash and with the simulator. Each combination uses one order, a distinct kitchen session, an assigned driver, an owner, a customer, and separate financial operators.

| Check | Expected result |
| --- | --- |
| Customer, kitchen and dispatch | The alert identifies the submitted order. The kitchen accepts and prepares it, dispatch assigns it and a driver collects it. The customer sees the same reference as delivered and can review that order. |
| Handoff retry | Replaying the completed handoff returns the same receipt. One trip appears in the driver's shift and one sale in the restaurant statement. |
| Collection | A 51.25 ILS dish plus a 3.00 driver fee yields 54.25. The cash balance clears after recording the handover. The electronic path imports a simulated provider report and owes no cash. |
| Commission and payout | Fixture terms apply 10% with half-even rounding. The statement shows 5.12 commission and 46.13 payable. Only the matching entry goes into the restaurant batch. Separate actors approve, record and reconcile. Recording twice leaves 46.13 reconciled and zero outstanding. No money moves. |
| Failed handoff | A driver reports a failed trip. The customer submits and retries an order-linked support case. Support assigns and escalates it. Operations confirms failure twice. The timeline contains one failure, cash stays uncollected, and the customer sees one resolution without the internal escalation note. |

The extra checks cover two published catalog entries, a price edit from 49.00 to 51.25, funded discounts and partial refunds, cancellation, rejection, lost placement response, late payment reversal, a hidden item and staff suspension. These run on separate fixtures. The driver retry simulates a lost response and does not reproduce device connectivity loss.

## Candidate acceptance

Use the [release register](../Release.md) to link the revision, build, test environment, operator and redacted results. Retain the test report privately after reviewing failures for sensitive data. In the repository root with Flutter and the isolated identity browser prerequisites available, run the following against the matching build.

```sh
BB_LIVE_FLUTTER=1 npx playwright test -c playwright.identity.config.ts identity-menu.spec.ts identity-order-flutter.spec.ts
```

Keep #173 pending until the operator repeats the full journey on isolated staging. Approve the restaurant, publish both menus, check the price on both clients, configure the dish, and follow a single reference across the screens through reconciliation. Verify the offline handoff after reconnect on a device. Retain test orders awaiting acceptance, in delivery, and awaiting reconciliation for the restore exercise. Record their references and balances before backup and compare after restore. The local pytest run rolls back its data and cannot supply those persisted orders.
