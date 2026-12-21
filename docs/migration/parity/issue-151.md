# Finance decisions (#151)

Parent #121. The platform workspace requires an active finance grant, a browser session and verified MFA. Django checks each action against the active grant and the current record.

| Surface | Contract and destination | Verification |
| --- | --- | --- |
| Legacy GET /api/v1/staff/console/finance-refunds | /admin/support/finance-refunds under the support rollout group. Keep the legacy renderer with legacy=1 or when disabled. | Existing deep links, refresh, and disabled rollout |
| Reads and filters | GET staff/support/refunds by reference, order, claim, status and page | Isolated PostgreSQL schema tests in test_support_actions_contract.py |
| Actions | POST staff/support/refunds/decision for approve, reject, retry, complete, fail and reconcile | test_case_finance.py and e2e/identity-dashboard-actions.spec.ts |
| Outputs | Show customer-safe payment status, exact amounts, evidence, requester and reviewer identities, and chronological events to authorized finance staff. Customer views exclude staff details and unreviewed requests. | Reload and restricted-account checks |

The admin overview, queue and case detail link to these views. The web proxy forwards CSRF and identity headers. Browser history retains permitted filters only. Never redirect writes. A conflict or lost response requires checking current data before retrying with the same submission key for an unchanged operation. Flutter endpoints and the customer sign-in flow remain unchanged.
