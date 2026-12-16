# Dark EN Account

Profile `342:5794` and Edit Profile `342:5942` reproduce the source's local demo profile, linked from Dark Home and Orders. The edit fields are read-only fixtures; Save changes and Change photo do not update an account. Saved Addresses opens a local read-only fixture.

Favorites `369:1827` and Favorites – Empty `342:6223` use the captured Figma frames. All six pictures match their Figma image hashes. Both restaurant strips open the one source restaurant detail; all dish cards open the one source product detail. Discover meals in the empty variant opens the source All categories frame (`369:654`). The empty variant is a direct demo; favorites and cart state are not changed by this screen.

Payment Methods `342:6433` and Add Card `342:6505` are local fixtures reached from Profile and the Payment Failed demo. The add form masks the same card-number segments as its Figma preview, including in source code; it cannot collect or save payment credentials. Save card returns to Payment Methods without storing anything. Wallet top-up and payment actions are inactive.

Offers & Coupons `342:6559` has three Figma code fixtures. Copy can copy the visible demo code locally; Apply remains inactive and totals do not change. Help & Support `342:6786` is the local destination for Profile, tracking Chat, Order Details help, and cancellation Contact support. It does not call, message or file a report. Only the first FAQ has source answer text.

Settings `342:6640` and Language `342:6743` keep the exact visible selection and switch poses, including the off Dark mode switch in the Dark source board. The Language board outlines English while its filled radio stays on Arabic; tapping the rows leaves this pose unchanged. Apply returns to Settings as Figma's Back interaction does. Log out only opens the source Dark sign-in screen; no account session is touched. Delete account and unlinked settings do not act.

Saved Addresses `342:6289` and Add Address `342:6365` use the source layout and static vector map with fictional address text. Add new address opens `342:6365`. Save goes back to Saved Addresses without adding a row. Confirm and Back return to the entry screen, including Profile `342:5794`. Edit, choice and map controls do not change the address. No address action makes a service call or persists anything. Home, manual location and out of coverage open the local fixture, and Back preserves the entry.
