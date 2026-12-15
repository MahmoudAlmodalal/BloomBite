# Arabic light Cart (frame 44)

Source: Figma `10 – App · Light · AR`, node `261:259`. The two original fills are reused from Search (`napoli.jpg`) and Home (`popular-burger.jpg`), verified against their respective Figma SHA-1 hashes `3744ab0031a4dd8b12bf7c325331f4500f4ea980` and `0e7bc94e5639ef656fbb9256e88a6323bf2685d7`. Original icon paths are in `src/components/checkout/cart-glyph.tsx`.

The local demo starts from the source cart: one 22 ₪ pizza and one 25 ₪ burger, 10 ₪ delivery and a 5 ₪ discount. Quantities and added product options update the totals. Cart changes stay in the current browser session and are never sent to a service.

Empty cart (336:339) reuses the V4 status layout and Cart-active tab bar. The Figma minus hotspots jump to this board; in the session demo, minus removes only the selected line when its quantity falls to zero, and the same empty board appears when the last line is gone. This keeps the other fixture lines intact. Browse Restaurants returns to the original Home destination.

Coupons (279:495) is the original Cart coupon destination. The three offers, amounts and expiration copy are static Figma fixtures, not current offers. Copy copies the displayed fixture into the local clipboard; Apply is inactive because the source has no apply transition. No coupon affects totals.

Payment failed (336:899) is Checkout's Apple Pay destination. The demo links Apple Pay to this static status screen without any wallet or charge; Retry and header Back return to Checkout, as the source's BACK/Checkout targets do. "Change payment method" is inactive: its source target 279:423 lists stored card fixtures and sits outside the no-payment-data phase, so it is not reproduced.
