# Request financial review (#150)

Parent #121. The platform workspace requires an active support grant, a browser session and verified MFA. Django checks each action against the active grant and the current record.

| Surface | Contract and destination | Verification |
| --- | --- | --- |
| Legacy GET /api/v1/staff/console/support-refunds | /admin/support/refunds under the support rollout group. Keep the legacy renderer with legacy=1 or when disabled. | Existing deep links, refresh, and disabled rollout |
| Reads and filters | GET staff/support/refund-options by case reference and GET staff/support/refunds by reference, order, claim, status and page | Isolated PostgreSQL schema tests in test_support_actions_contract.py |
| Actions | POST staff/support/refunds for the linked order, decimal amount, staff rationale and optional escalation key | test_case_finance.py and e2e/identity-dashboard-actions.spec.ts |
| Outputs | Display recent cases and their remaining amounts in order currency, request status and event history. Submission reserves a review and never confirms payment. | Reload and restricted-account checks |

The admin overview, queue and case detail link to these views. The web proxy forwards CSRF and identity headers. Browser history retains permitted filters only. Never redirect writes. A conflict or lost response requires checking current data before retrying with the same submission key for an unchanged operation. Flutter endpoints and the customer sign-in flow remain unchanged.
