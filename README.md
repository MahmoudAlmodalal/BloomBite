# BloomBite

Next.js implementation of the BloomBite V4 Figma design. The Arabic light flow uses the design's original icons and image fills. Source snapshots are in `design/figma/`.

## Run locally

```bash
npm ci
npm run dev
```

Open http://localhost:3000. Use `npm run lint` and `npm run build` to check the project.

## Arabic light prototype

Home, Search, All Categories, the shared pizza Category results, Restaurant, Product, Cart, Checkout, and Order confirmed are available. The Home restaurant and kitchen cards use the same restaurant detail, as in the Figma prototype. The cart starts with the two Figma sample items and retains changes only in the current browser session.

Checkout and confirmation are local demos. Selecting a payment method or clicking Confirm does not charge, send an order, or connect to a payment provider. The address, arrival estimate, status and order number are design fixtures. Live tracking, sharing, order cancellation and driver notes are not connected.
