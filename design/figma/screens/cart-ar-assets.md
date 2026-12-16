# Arabic light Cart (frame 44)

Source: Figma `10 – App · Light · AR`, node `261:259`. The two original fills are reused from Search (`napoli.jpg`) and Home (`popular-burger.jpg`), verified against their respective Figma SHA-1 hashes `3744ab0031a4dd8b12bf7c325331f4500f4ea980` and `0e7bc94e5639ef656fbb9256e88a6323bf2685d7`. Original icon paths are in `src/components/checkout/cart-glyph.tsx`.

The local demo starts from the source cart: one 22 ₪ pizza and one 25 ₪ burger, 10 ₪ delivery and a 5 ₪ discount. Quantities and added product options update the totals. Cart changes stay in the current browser session and are never sent to a service.

Empty cart (336:339) reuses the V4 status layout and Cart-active tab bar. The Figma minus hotspots jump to this board; in the session demo, minus removes only the selected line when its quantity falls to zero, and the same empty board appears when the last line is gone. This keeps the other fixture lines intact. Browse Restaurants returns to the original Home destination.

Coupons (279:495) is the original Cart coupon destination. The three offers, amounts and expiration copy are static Figma fixtures, not current offers. Copy copies the displayed fixture into the local clipboard; Apply is inactive because the source has no apply transition. No coupon affects totals.

Payment failed (336:899) is Checkout's Apple Pay destination. The demo links Apple Pay to this static status screen without any wallet or charge; Retry and header Back return to Checkout, as the source's BACK/Checkout targets do.

Verified against the live source (2026-12-16): Change payment method is active and opens the Arabic Payment methods board 279:423, the mirror of the English 357:6245 Flutter already builds; Flutter wires it for the Arabic light flow too. Continue to payment opens the Arabic Checkout 261:403; its address row opens the Arabic Saved addresses 279:347, Schedule stays inactive, and the payment radios are local. The Figma minus hotspots jump to the Arabic Empty Cart 336:339; plus has no hotspot.

## Arabic light confirmation and cancellation (261:543, 336:995)

Verified against the live source (2026-12-16): Confirm order opens Order confirmation 261:543. Its Close and Back to Home return to Arabic Home 180:636, the Cancel link opens Order cancelled 336:995, and Track order live opens the Arabic live tracking board 278:347 - all three are active in the source, unlike the English board where only Close, Back to Home and Cancel are wired and tracking stays inactive. On the cancelled board, Back to Home returns to Arabic Home and Contact support opens the Arabic Help & support board 279:679. Entered from the confirmation, the tracking board's back arrow returns to Arabic Home 180:636 (verified in-flow), so Flutter wires that entry with a back-to-home behavior; the notifications entry keeps its own return. Cancellation remains a local fixture: no order, refund or support request exists.
