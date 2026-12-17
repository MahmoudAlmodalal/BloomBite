# BB-02 accounts and access

See [restaurant onboarding and operations](Onboarding.md) for the staff console, partner workspace, additional grant fields and upgrade steps.

Django serves accounts and the public catalog from the same PostgreSQL database. The accounts app has its own initial migration and depends on the existing catalog. The original catalog migration stays unchanged. A verified email identifies a single principal. Customer, restaurant, driver and platform access are explicit grants. There is no shared demo identity.

## Start locally

1. Follow [backend setup](../../backend/README.md). For existing installations, run `uv sync --locked` and `uv run python manage.py migrate` from the backend directory. Confirm that the migration history is the catalog-only baseline or already uses `accounts.User`. Investigate a pre-existing Django auth user table before migrating.
2. Set `WEB_ORIGINS=http://localhost:3000,http://127.0.0.1:3000` in the backend environment for the local Next.js origin. Restart Django after editing settings. Configure [email delivery](ChallengeDelivery.md), including the scheduled worker. For development use an isolated SMTP inbox with its own port and TLS settings.
3. Start Next.js. Its server uses `IDENTITY_API_BASE_URL` with default `http://127.0.0.1:8000`. Browser requests for accounts use the current origin. Set `CATALOG_API_BASE_URL` separately for the menu. Open `/en/register` or `/register`. Use the verification code and original password, then sign in. Follow the [Flutter instructions](../../mobile/README.md) to connect a second device.
4. For staff use the [audited bootstrap procedure](Platform.md). Platform access requires an authenticator after every new sign-in. A managing operator can invite staff, inspect active sessions by user ID, revoke one session or suspend a user. Invitations expire in 24 hours. New staff register through the invitation form. Existing users enter their invitation in Account. A new platform grant requires fresh sign-in.

Use HTTPS for production. Configure the exact public web origins and Django hosts, a unique secret key, a verified sender and an approved [closure policy](AccountClosure.md). Keep cookies, authorization headers, request bodies and delivery contents out of logging and tracing. Configure ingress request size limits for uploads and rate limits for authentication routes. Never run the isolated test servers against production infrastructure.

## HTTP contract

Paths below are relative to `/api/v1/`, with no trailing slash. Use JSON POST unless indicated. Failures return a non-success status. Handle missing or rejected sessions by clearing private state. A conflict on a concurrent write can require retrying or reloading the session.

| Operation | Endpoint and input |
| --- | --- |
| Browser session | GET `auth/csrf` returns `csrfToken`. Send it as `X-CSRFToken` on writes with the cookies, including `auth/login` with email and password. Login and logout rotate CSRF tokens. |
| Native session | POST `auth/native-login` directly to Django with email and password. Use `X-BloomBite-Native: 1` without cookies for public calls. Send the returned token as a Bearer credential on private calls. |
| Current account | GET `auth/session` returns identity, profile, preferences, active grants, selected grant ID and MFA state. Login returns the same information. POST `auth/logout` ends this session. Clients can send `X-Identity-ID` to reject stale requests after an account switch. |
| Verification | `auth/register` takes email and password. `auth/resend` takes email. `auth/verify` takes email, password and code. |
| Recovery | `auth/recover` takes email. `auth/reset` takes email, replacement password and code. Success revokes all prior sessions. |
| Profile | GET or POST `account/profile` with name, phone, language (ar/en), theme (light/dark) or multipart photo. GET `account/photo` returns a private JPEG. |
| Ownership | `account/email` takes email and current password. `account/email/verify` takes email and code from the same session. `account/close` takes the current password. |
| Workspace | `workspace/select` takes grant_id. GET `workspace` returns the selected scope. `auth/mfa/enroll` returns a setup secret and `auth/mfa/verify` takes code. |
| Invitations | `staff/invite` takes email, role and restaurant_id for restaurant assignments. `auth/invite/register` takes email, password and token. `auth/invite/accept` takes token for an existing signed-in recipient. |
| Operator actions | `staff/sessions` and `staff/suspend` take user_id. `staff/revoke` takes session_id. A managing platform grant and completed MFA are mandatory. |

## Verification

From the backend directory run `uv run python -m scripts.rehearse_identity` for fresh and seeded upgrade checks on disposable local databases, then `uv run pytest -q`. The test database role needs permission to create databases.

From the repository root run `npm run build` followed by `npx playwright test -c playwright.identity.config.ts`. The harness starts Next.js on port 3210 and Django on port 3211 using a temporary PostgreSQL database, random passwords and in-memory mail. Browser tests use the same API and CSRF checks as the live application. Use `flutter test` in the mobile directory for widget and session tests. Check OS secure storage on target hardware before release.
