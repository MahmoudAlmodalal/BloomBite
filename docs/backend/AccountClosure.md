# Customer account closure

A customer may cancel before confirming. Cancellation sends no request. Confirmation sends the current password to `POST /api/v1/account/close` over HTTPS. The authenticated customer is the sole target. The server rejects additional fields and leaves access unchanged if authentication fails.

The server records one closure timestamp and deactivates the identity in the same transaction that revokes all web and native sessions. This includes other workspaces associated with that identity. A retry after completion encounters a revoked session and receives HTTP 401. It cannot create a second request. A client that loses its connection must clear private data on denial and must not treat an unrelated authentication failure as proof that closure succeeded.

## Outstanding orders and retention

Closure does not cancel orders or issue refunds. Route open deliveries, cancellations, disputes and refunds to support. Provide customers a contact channel outside sign-in. At closure the service keeps account data, preferences, access history and audit entries. The email stays reserved.

## Controlled profile minimization

Before enabling this process, approve retention periods by data category, publish the policy and support contact alongside the confirmation screen, and assign an owner for legal holds, complaints, backups and restored data. There is no default retention period or automatic removal. Use a private case UUID for a single reviewed account, recording legal clearance, scope and the approved administrator. Restrict shell access to trusted operators. The command verifies an eligible platform administrator record but cannot authenticate the shell user or inspect external approval records.

From the backend directory run a dry run first with the approved whole days since closure. Repeat with the same values and the additional options only after independent review. Use disposable data for rehearsals.

```sh
python manage.py minimize_closed_profile --account-id "$CUSTOMER_ID" --retention-days "$DAYS"
python manage.py minimize_closed_profile --account-id "$CUSTOMER_ID" --retention-days "$DAYS" \
  --apply --operator-id "$ADMIN_ID" --approval "$CASE_UUID"
```

- Active identities, multiple roles, unrevoked sessions, unresolved support or refunds, disputed or unsettled orders, electronic payments and unsupported states require separate review. Avoid concurrent operational updates during cleanup. A failed transaction must be rechecked before retrying.
- The command removes name, phone, profile photo, usable password, saved addresses, cart, favorites, test payment method, push devices/preferences and associated verification challenges. It resets language and theme. Each successful change writes one `minimize_closed_profile` audit event in the same transaction. Repeating it leaves the account unchanged.
- This is limited profile minimization. The reserved email, identity, grants, session and audit records, invitations, inbox, review and support content, order snapshots including destination, and accounting records remain. Review their separate retention requirements and outstanding holds independently. Expire backups and reapply approved decisions after restoring older data before reopening access.

## Profile data

Customers may update their own name, contact phone, theme, language and photo. Phone numbers do not establish identity. Email changes require a password and a verification code bound to the current account, session and destination address. Completing a change revokes other sessions.

Photos must be static JPEG, PNG or WebP files with matching content type, up to 5 MiB and 12 million pixels. The service stores a re-encoded JPEG of at most 768 pixels per side and serves it only to its owner with caching disabled.
