# Controlled pilot (#171)

Do not activate a pilot until the owner approves its customers, service areas, delivery modes, operators and observation period. Run the `rollout` migration before upgrading the API. Keep the API on this version or newer while relying on these controls.

In staging and production, missing `PILOT_APPROVED` or a missing policy disables new orders, payments, promotions and dispatch. The deployment owner sets `PILOT_APPROVED=true` consistently across workers and API instances only after sign-off. Development and test retain their normal behavior unless this flag is true, in which case they exercise the same controls. Never point a local rehearsal at shared data.

## Operating procedure

1. Use an MFA-verified platform administrator browser session to GET `/api/v1/staff/rollout`. Verify the active identity and approval status. Before enabling a previously used environment, check the latest persisted revision. Previous approvals survive restarts.
2. POST a full replacement with the current revision, active grant ID, CSRF token, approved customer account IDs, areas, four switches and a reason. Follow the OpenAPI contract. Each area pins the restaurant UUID, delivery zone ID, zone revision and selected mode. Editing a zone requires renewed approval. Use only non-sensitive incident or change references in reasons.
3. A successful response records the new revision, actor and UTC time. Every accepted revision retains the grant and complete scope in `rollout_pilotrevision`. On conflict, re-read before making another decision. Verify any ambiguous response by reading back the state.
4. To stop intake, turn off orders first or submit a combined pause. Keep all four switches false before removing deployment approval. Confirm receipts, outstanding deliveries and reconciliation remain available. Reconcile pending work before resuming.

## What pauses affect

- **Orders** gates coverage, quotes, review and placement. Public previews show only approved coverage. Saved addresses and checkout also require an approved customer. Existing submissions remain replayable.
- **Payments** prevents new payment commitments, including new cash orders and retries. Signed provider callbacks, lookup, cancellation, refunds and reconciliation stay available. It cannot activate a real gateway.
- **Promotions** suppresses public discovery and reprices pending coupons without altering existing order snapshots. The separate finance approval flag still applies.
- **Dispatch** blocks new offers, reassignments and driver acceptance. Assigned trips, release, withdrawal and delivery remain available. Resolve stranded orders or pause orders alongside dispatch.

Each request uses its database snapshot. Review in-flight requests after a pause. Do not roll back to an API that predates these checks while traffic can reach it.

The isolated HTTP exercise is `python -m pytest -q apps/rollout/tests/test_rollout_contract.py` in the backend test environment. This does not grant operational approval.
