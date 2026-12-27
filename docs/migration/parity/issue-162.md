# Hosted payment simulator (#162)

The hosted attempt UUID is a private, test-only capability. It carries no account
session, workspace, staff grant, MFA or cookie authority. Never log or share a
live attempt link. The simulator does not consume a redirect result as payment
confirmation.

| Existing journey | Replacement and verification |
| --- | --- |
| Customer receipt and order detail, Flutter hosted browser | Keep the exact `payment_url` at `/api/v1/payments/simulator/{attempt_id}`. Only validated GET navigations can redirect to `/payments/simulator/{attempt_id}`. |
| Provider snapshot, masked method and net balance | GET the capability's `/session` resource through the same-origin proxy. No account or order identifiers in the data. |
| Approve, decline, delay or timeout | POST one action to the same resource. Django locks the order, checks eligibility and reads the provider ledger. An uncertain result requires reading the same attempt before another action. |
| Customer return, status lookup and signed callbacks | Keep the original authenticated order status and payment routes and signed callback. Never redirect a write. |
| Rollback | Disable `payment_simulator` in `DASHBOARD_ROLLOUT_GROUPS` or request `?legacy=1` on the old GET. Retain the hosted form until #163. |

Use the existing isolated sandbox settings only. For Flutter browsers opening
Django directly, configure a single trusted Next.js origin in
`CSRF_TRUSTED_ORIGINS` (via `WEB_ORIGINS`).
Only the language and theme preferences can travel with a simulator redirect.
Run the Django simulator contract and hosted tests, Playwright identity payments,
and Flutter customer payment tests against isolated data.
