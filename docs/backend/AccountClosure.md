# Customer account closure

A customer may cancel before confirming. Cancellation sends no request. Confirmation sends the current password to `POST /api/v1/account/close` over HTTPS. The authenticated customer is the sole target. The server rejects additional fields and leaves access unchanged if authentication fails.

The server records one closure timestamp and deactivates the identity in the same transaction that revokes all web and native sessions. This includes other workspaces associated with that identity. A retry after completion encounters a revoked session and receives HTTP 401. It cannot create a second request. A client that loses its connection must clear private data on denial and must not treat an unrelated authentication failure as proof that closure succeeded.

## Outstanding orders and retention

This release records a closure request and blocks access. It does not delete records, cancel orders or issue refunds. Order processing is outside this release. When order processing is connected, route any open delivery, cancellation, dispute or refund to support for resolution under the applicable order policy. Keep the order reference and contact details needed for that work available only to authorized staff. Provide a support contact outside sign-in before accepting live orders.

The account record, contact information, photo, preferences, grant history, session records and applicable audit entries remain stored. The email stays reserved. The profile and photo become inaccessible through the customer API. No scheduled purge or anonymization job is included.

Before production, obtain approval for the categories and durations of required order, payment, tax, dispute and audit records. Assign responsibility for support follow-up, define deletion or anonymization deadlines for remaining personal information and backups, and implement and verify that process. Publish the approved policy and contact channel alongside the confirmation screen.

## Profile data

Customers may update their own name, contact phone, theme, language and photo. Phone numbers do not establish identity. Email changes require a password and a verification code bound to the current account, session and destination address. Completing a change revokes other sessions.

Photos must be static JPEG, PNG or WebP files with matching content type, up to 5 MiB and 12 million pixels. The service stores a re-encoded JPEG of at most 768 pixels per side and serves it only to its owner with caching disabled.
