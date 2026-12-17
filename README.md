# BloomBite

A local Next.js prototype built from the BloomBite V4 Figma design. Source notes and component details are in [`design/figma`](design/figma).

The [Django catalog backend](backend/README.md) runs separately with PostgreSQL 16. It serves the bilingual restaurant list and menu. The web and [Flutter](mobile/README.md) prototypes still use local fixtures.

## Run locally

```bash
npm ci
npm run dev
```

Open `http://localhost:3000`. Entry points:

| Prototype | Route |
|---|---|
| Arabic Light | `/` |
| English Light | `/en` |
| Arabic Dark | `/ar/dark` |
| English Dark | `/en/dark` |

Use `npm run lint` and `npm run build` to check the project. `npm start` serves the production build after it succeeds.

## Demo behavior

Cart and checkout use local sample data. Payment choices and order confirmation do not charge, submit orders, or contact a payment provider. The Dark Saved Addresses and Add Address screens use fictional values and static Figma map art. No address is selected or saved, and the map does not use device location. Account actions and order-tracking details are demo fixtures, not a live account or delivery connection.

Home quick add updates the local cart in place and offers a View cart link. Classic Burger uses the same ₪25 demo price on Home and in Cart. The pizza results link only Margherita to a matching product page; the other two sample cards are previews. Apple Pay only opens the simulated failure screen after the user chooses that option and activates the separate simulation button. Change payment method returns to the options in checkout. An empty session cart cannot be checked out.

Search matches a small local catalog in Arabic or English. Results distinguish configurable dishes, quick-add items, restaurants and preview-only cards; it does not query a live catalog.

The restaurant menu is view-only, with filters for the dishes shown. Its cart dock reflects the current demo cart count and total, not a restaurant-specific offer.

## Responsive layout

Phone previews keep the Figma layout. At 768 CSS pixels and up, the web app
switches to tablet and desktop layouts: wider navigation, multi-column lists,
side-by-side product/checkout panes, and split onboarding and sign-in views.
Reading and shopping areas grow up to 1660px rather than stretching on ultra-wide
screens. Both writing directions and themes use the same breakpoints.
