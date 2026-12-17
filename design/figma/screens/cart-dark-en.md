# English Dark: Cart and Cart Empty

Source: Figma `369:1033` and `342:4727`. The Cart starts with the two pictured products, English fixture descriptions, and the source totals. Quantity updates, removal and empty-state rendering use local session state, kept separate from the other demos. The Figma white bottom fade is preserved. Cart entry points from Home, Loading, Pizza results, Restaurant, and Product use the Dark route. The Product CTA adds the selected fixture to the local cart. The coupon control remains inactive; no order or payment is submitted.

Verified against the live source (2026-12-16): the Dark Cart is fully static - Continue to payment, the coupon row, both steppers and back have no prototype routes, so the Dark Checkout is unreachable in the dark flow and stays preview-only in Flutter (screen= parameter). The Dark Checkout 369:1168 is likewise static: Confirm order, Apple Pay, the address row and Schedule have no routes. The Dark Payment failed board 342:4927 is wired: Try again returns to Dark Checkout 369:1168 and Change payment method opens Dark Payment methods 342:6433, where Add new card opens 342:6505 and Top up is inactive. The Dark confirmation 369:1303 draws only the celebration pose; its close and share glyphs have no routes. Quantity updates stay a local session demo in Flutter, as in light.

## Checkout

Figma `369:1168`. Step 2 uses the Dark session cart totals, the source's existing delivery-address fixture, and locally selectable card and cash choices. Address and schedule do not open real services. In the source this board is static (verified 2026-12-16): Confirm order and Apple Pay have no routes, so Flutter leaves both inactive in dark variants. No payment details are collected. The simulated confirmation and failure states remain reachable through the Flutter web preview screen= parameters.

## Outcome screens

Confirmation `369:1303` and Payment Failed `342:4927` are local fixtures. The confirmation uses the source's visible confetti, status, and timer pose; it does not create an order, run a live timer, or track a driver. The failure screen offers the Figma Try again route back to Checkout. Change payment method opens the source Dark Payment Methods board `342:6433`.
