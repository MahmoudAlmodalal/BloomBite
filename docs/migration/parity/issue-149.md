# Case investigation (#149)

Parent #121. The platform workspace requires an active support grant, a browser session and verified MFA. Django checks each action against the active grant and the current record.

| Surface | Contract and destination | Verification |
| --- | --- | --- |
| Legacy GET /api/v1/staff/console/cases/detail | /admin/support/detail under the support rollout group. Keep the legacy renderer with legacy=1 or when disabled. | Existing deep links, refresh, and disabled rollout |
| Reads and filters | GET staff/support-cases/detail by reference and GET staff/support/agents by page | Isolated PostgreSQL schema tests in test_support_actions_contract.py |
| Actions | POST staff/support/cases/action for assign, reassign, investigate, status, escalate, reply, note and resolve | test_investigation_api.py and e2e/identity-dashboard-actions.spec.ts |
| Outputs | Show the actor, time and outcome in chronological history. Internal notes and reasons remain staff-only. Customer replies and resolution summaries use existing inbox rules. | Reload and restricted-account checks |

The admin overview, queue and case detail link to these views. The web proxy forwards CSRF and identity headers. Browser history retains permitted filters only. Never redirect writes. A conflict or lost response requires checking current data before retrying with the same submission key for an unchanged operation. Flutter endpoints and the customer sign-in flow remain unchanged.
