# English Dark: Cart and Cart Empty

Source: Figma `369:1033` and `342:4727`. The Cart starts with the two pictured products, English fixture descriptions, and the source totals. Quantity updates, removal and empty-state rendering use local session state, kept separate from the other demos. The Figma white bottom fade is preserved. Cart entry points from Home, Loading, Pizza results, Restaurant, and Product use the Dark route. The Product CTA adds the selected fixture to the local cart. The coupon control remains inactive; Continue to payment opens Dark Checkout. No order or payment is submitted.

## Checkout

Figma `369:1168`. Step 2 uses the Dark session cart totals, the source's existing delivery-address fixture, and locally selectable card and cash choices. Address and schedule do not open real services. Confirm order opens the simulated confirmation. Apple Pay opens the simulated failure state, without initiating a payment. No payment details are collected.

## Outcome screens

Confirmation `369:1303` and Payment Failed `342:4927` are local fixtures. The confirmation uses the source's visible confetti, status, and timer pose; it does not create an order, run a live timer, or track a driver. The failure screen offers the Figma Try again route back to Checkout. Change payment method stays inactive until its Dark Account destination `342:6433` is built.
