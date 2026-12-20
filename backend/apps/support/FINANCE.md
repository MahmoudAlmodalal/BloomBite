# Support refunds

Support staff open **Refund requests** from a case. They document the order,
amount and rationale. Opening, escalating or resolving a case cannot transfer
money. The finance reviewer uses **Review refund requests** in the account
workspace. Both consoles require a verified platform session and MFA.

The support console is at `/api/v1/staff/console/support-refunds`.
Finance decisions use `/api/v1/staff/console/finance-refunds`. Preserve the
same submission key when retrying an interrupted request. A conflict calls
for refreshing the case and checking the existing request before retrying.
A failed or pending payout reserves its amount against the order limit.

The customer sees the linked payment state on the case and order receipt.
Submitted requests stay private until a decision. Pending, failed and
declined decisions generate case alerts. Completion uses the original
order refund alert for both cash and electronic payouts. Reconciliation
reads the payment record without submitting a second refund.

Run the support HTTP suite against a disposable PostgreSQL test database
using `.venv/bin/pytest apps/support` from the backend directory. The
Playwright case finance journey uses the hosted payment simulator.
