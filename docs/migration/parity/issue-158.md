# Settlement batches (#158)

| Existing surface | Next.js route and contract | Verification |
| --- | --- | --- |
| Staff overview and `finance/batches.html` | `/admin/finance/settlements/batches` for active platform grants with settlement preparation or review and verified MFA. The group is `finance_settlement`. | `test_settlements_contract.py` checks native, missing MFA, unrelated capabilities, changed identities and CSRF. |
| GET `/api/v1/staff/console/batches` | GET `/api/v1/staff/batches`. Keep UTC start and exclusive end, currency, beneficiary type and ID, status, selected batch ID, page and links to original batches. List pages contain up to 25 batches. The preview covers the requested period and separates eligible, carried, reserved, held, disputed, unposted and unreconciled entries by currency. | Compare the preview, amounts and item IDs with the legacy JSON in `test_settlements_contract.py`. |
| Selection, preparation and correction | JSON POST to the same API with active grant, CSRF and identity header. Preparation names every selected entry. Resubmission recalculates the selection. | Browser journey in `identity-dashboard-actions.spec.ts` verifies a real preparation and reload. HTTP tests check overlapping entries, stale revisions and original audit history. |
| Approval or return | Review with batch UUID, revision and reason. Django checks independence and rechecks eligibility. Open approved payouts only with the corresponding grant. | HTTP tests verify independent decisions and prevent duplicate approvals. See also `test_99.py` for stale approval after a refund. |

Use `legacy=1` for the HTML fallback during rollout. Keep `format=json` for existing API consumers. Writes never redirect. After an uncertain outcome, refresh the current view and inspect the server record before any new action.
