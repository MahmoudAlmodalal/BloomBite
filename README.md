# BloomBite

A local Next.js prototype built from the BloomBite V4 Figma design. Source notes and component details are in [`design/figma`](design/figma).

The [Django catalog backend](backend/README.md) runs separately with PostgreSQL 16. Next.js and [Flutter](mobile/README.md) read the same published restaurant list and menus without signing in.
See [account setup](docs/backend/Identity.md) for email verification, sign-in, profile settings and staff access. Checkout requires a customer session.
The [restaurant onboarding guide](docs/backend/Onboarding.md) covers platform permissions, owner invitations, profile review and publication.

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

## Demo behavior

Cart and checkout use local sample data. Payment choices and order confirmation do not charge, submit orders, or contact a payment provider. The Dark Saved Addresses and Add Address screens use fictional values and static Figma map art. No address is selected or saved, and the map does not use device location. Order tracking uses sample data.

Home quick add updates the local cart in place and offers a View cart link. Classic Burger uses the same ₪25 demo price on Home and in Cart. The pizza results link only Margherita to a matching product page; the other two sample cards are previews. Apple Pay only opens the simulated failure screen after the user chooses that option and activates the separate simulation button. Change payment method returns to the options in checkout. An empty session cart cannot be checked out.

Search matches a small local catalog in Arabic or English. Results distinguish configurable dishes, quick-add items, restaurants and preview-only cards; it does not query a live catalog.

The singular `/restaurant` routes retain the Samboro preview and its demo cart dock. On live menus under `/restaurants/<slug>`, open a dish to select options and see quantity totals. Live dishes cannot change the demo cart. See [Menu publishing and kitchen controls](docs/backend/Menus.md) for partner access, photos, hours and cross-client checks.

## Responsive layout

Phone previews keep the Figma layout. At 768 CSS pixels and up, the web app
switches to tablet and desktop layouts: wider navigation, multi-column lists,
side-by-side product/checkout panes, and split onboarding and sign-in views.
Reading and shopping areas grow up to 1660px rather than stretching on ultra-wide
screens. Both writing directions and themes use the same breakpoints.
