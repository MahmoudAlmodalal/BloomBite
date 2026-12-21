# Settlement payouts (#159)

| Existing surface | Next.js route and contract | Verification |
| --- | --- | --- |
| Platform overview and `finance/payouts.html` | `/admin/finance/settlements/payouts` for active MFA-verified platform grants with payout recording or reconciliation. The group is `finance_settlement`. | `test_settlements_contract.py` checks authentication, MFA, native, role, grant and CSRF denials. |
| GET `/api/v1/staff/console/payouts` | GET `/api/v1/staff/payouts` with page or selected batch UUID. Up to 25 approved batches with beneficiary, UTC period, exact currency amounts, transfer reference, evidence, actors and statement checks. | A seeded approved batch can be opened directly in `identity-dashboard-actions.spec.ts` without entering batch preparation. |
| Record completed transfer | JSON POST `/api/v1/staff/payouts` with grant, batch, reference, evidence, CSRF and identity. Django checks eligibility and uniqueness. Recording sends no money. | HTTP tests check concurrent submissions, duplicate references, replay and the unchanged ledger. |
| Reconcile independently | JSON POST to the same endpoint with the statement amount as a decimal string. Discrepancies remain visible until matched. | Browser and HTTP tests check refresh, correction, evidence and final status. See also `test_100.py` for payout history after refund. |

Keep `legacy=1` for HTML fallback and `format=json` for existing clients. Preserve only safe GET context. Never redirect a write or automatically repeat one after a conflict or connection loss. Re-read the selected batch before another decision.
