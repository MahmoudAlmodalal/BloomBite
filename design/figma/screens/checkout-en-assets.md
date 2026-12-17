# English light Checkout

V4 Checkout `368:1690` is the English payment-step destination from Cart. It uses the same local demo fixture; no wallet, card fields, payment request, address lookup or order submission exists.

Verified against the live source (2026-12-16): the delivery-address row opens the English Saved addresses board `357:6101`, whose Confirm address and header back return to Checkout in-flow. The Schedule card and the Bank card/Cash on delivery radios have no prototype routes; the radio selection stays a local Flutter control. Confirm order opens the English Order confirmation `368:1827`. Apple Pay opens the English Payment failed board `357:4307`: its Try again and header back return to Checkout, and Change payment method opens the English Payment methods board `357:6245`. On Payment methods, Top up has no route, card selection is local, Add new card opens the English Add card form `357:6317`, and back returns to Payment failed in-flow.
