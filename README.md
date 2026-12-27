# BloomBite

A local Next.js prototype built from the BloomBite V4 Figma design. Source notes and component details are in [`design/figma`](design/figma).

The [Django catalog backend](backend/README.md) runs separately with PostgreSQL 16. Next.js and [Flutter](mobile/README.md) read the same published restaurant list and menus without signing in.
See [account setup](docs/backend/Identity.md) for email verification, sign-in, profile settings and staff access. Checkout requires a customer session.
The [restaurant onboarding guide](docs/backend/Onboarding.md) covers platform permissions, owner invitations, profile review and publication.
See [dashboard rollout and recovery](docs/backend/DashboardRollout.md) for the restaurant console switch.

## Local release preview

With Docker Compose and OpenSSL, run `bash deploy/local.sh build` at the repository root. This builds both release images, starts an isolated PostgreSQL 16 database, seeds a sample restaurant and sends registration messages to a local Mailpit inbox. The default `bash deploy/local.sh start` reuses the local images. Rebuild after changing the code.

Open [the local catalog](http://127.0.0.1:3100/en/restaurants/samboro-ramen) or [the Arabic home page](http://127.0.0.1:3100/). Only use fictional accounts. The [local mailbox](http://127.0.0.1:8125) is visible to anyone on this machine. No external SMTP delivery or real payments are configured. Run `python3 deploy/test_local.py` to verify the menu, registration, email confirmation and session with a synthetic account. The preview uses development settings and is unsuitable for public access.

Run `bash deploy/local.sh stop` to discard the temporary accounts and messages. Keep the database running for the session. See [the separate staging and production guide](deploy/README.md) for deployment and recovery checks.

## Run locally

Follow the [backend setup and seed instructions](backend/README.md) first. In a second terminal at the repository root, use Node.js 22.23 or newer and set the service origin without an API path.

```bash
npm ci
export CATALOG_API_BASE_URL=http://127.0.0.1:8000
npm run dev
```

Open `http://localhost:3000`. Entry points:

| Prototype | Route |
|---|---|
| Arabic Light | `/` |
| English Light | `/en` |
| Arabic Dark | `/ar/dark` |
| English Dark | `/en/dark` |

Append `/restaurants/samboro-ramen` to any entry point (for example `/en/dark/restaurants/samboro-ramen`). A refresh reads the current data. Section filters work locally. An unreachable or unconfigured service shows a retry action. Set the same origin for `npm start` in production.

## API contracts

After changing [OpenAPI](docs/backend/openapi.yaml), run `npm run api:generate` at the repository root and commit `src/lib/api.generated.d.ts`. The web session client uses these types with `openapi-fetch` through the same-origin proxy. Run `npm run api:check` to detect stale output.

With PostgreSQL configured, run `uv run --locked pytest -q apps/catalog/tests/api apps/accounts/tests/test_session_contract.py` in `backend/`. This CI job tests Django directly, including native bearer sessions, without Next.js or a browser.

## Web checks

Run the web checks from the repository root. The browser tests start their own production server and controlled upstream on ports 3110 and 3111. For real PostgreSQL edits, use the [backend walkthrough](backend/README.md) and point both clients at its origin.

```sh
npm run lint
npx tsc --noEmit
npm run test:catalog
npm run build
npx playwright install chromium
npm run test:e2e
npx playwright test -c playwright.identity.config.ts
```

To exercise real Flutter checkout and lost-response recovery against the same
disposable Django database as the partner browser, put Flutter on PATH,
run `flutter pub get` in `mobile`, then run from the repository root.

```sh
BB_LIVE_FLUTTER=1 npx playwright test -c playwright.identity.config.ts identity-order
```

Signed-in checkout submits reviewed quotes to Django and stores real orders.
The reviewed quote lists [available payment methods](backend/README.md#checkout-payment-methods).
Cash orders enter the restaurant queue when cash is enabled. Electronic methods
are available only in isolated tests until a provider is integrated.

## Customer builds and QA previews

Customer builds use the published catalog, the signed-in customer's orders and the live inbox. Guests can build a cart and sign in to continue. Old preview bookmarks lead to live pages in the same language and theme. Neither `?preview=1` nor `?demo=1` can enable sample data in this build. Browser push delivery stays unavailable while the provider is in testing. Customers can still read the inbox and manage their preferences.

To inspect Figma fixtures, use a separate local QA build with isolated test data. Set the flag for both the build and the appropriate Playwright runs.

```sh
NEXT_PUBLIC_BB_QA_PREVIEWS=1 npm run build
NEXT_PUBLIC_BB_QA_PREVIEWS=1 npx playwright test --grep @qa
NEXT_PUBLIC_BB_QA_PREVIEWS=1 npx playwright test -c playwright.identity.config.ts --grep @qa
```

The QA build includes sample addresses, fixed order tracking, simulated checkout, browser test alerts and the singular `/restaurant` preview. Live menus at `/restaurants/<slug>` use a separate cart. See [Menu publishing and kitchen controls](docs/backend/Menus.md) for partner access and cross-client checks.

Keep the QA build out of staging and production. Run `npm run build` again with the flag unset before running release checks. Both browser suites include the shared scenarios and select the matching `@release` or `@qa` tests.

## Responsive layout

Phone previews keep the Figma layout. At 768 CSS pixels and up, the web app
switches to tablet and desktop layouts: wider navigation, multi-column lists,
side-by-side product/checkout panes, and split onboarding and sign-in views.
Reading and shopping areas grow up to 1660px rather than stretching on ultra-wide
screens. Both writing directions and themes use the same breakpoints.
