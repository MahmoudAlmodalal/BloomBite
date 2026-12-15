# BloomBite

A local Next.js prototype built from the BloomBite V4 Figma design. Source notes and component details are in [`design/figma`](design/figma).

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
