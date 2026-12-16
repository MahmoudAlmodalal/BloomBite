# BloomBite Flutter

Flutter frontend for the BloomBite V4 Figma prototype. The Next.js app stays at the repository root; this app is independent in `mobile/`.

## Run locally

Use Flutter 3.50.3 stable or a compatible newer SDK. For Android, install the Android SDK and use a Gradle-compatible JDK (21 recommended). For iOS, run on macOS with Xcode and choose a simulator or connected device.

```sh
cd mobile
flutter pub get
flutter analyze
flutter test
flutter run -d chrome
# Locally built web preview, with the renderer bundled instead of fetched from a CDN:
flutter build web --no-web-resources-cdn --no-wasm-dry-run
```

The web preview starts in Arabic Light. Add `?lang=en`, `?theme=dark`, or `?lang=en&theme=dark` to preview the other variants. A native build uses the device's system chrome instead of the web preview's Figma status and home indicator.

For screenshot or layout QA, set `screen` to a key in [`test/screen_matrix_test.dart`](test/screen_matrix_test.dart), for example `?lang=en&theme=dark&screen=orders`. These are local prototype fixtures; query parameters do not affect native startup. The matrix checks each listed board in four language/theme variants at 280, 320, 390, 667, 768, 1024, 1440, and 2560 logical pixels. It checks initial screen layout, not every interaction or a Figma pixel match. The separate widget suites exercise navigation and the fixture controls.

Core browsing and ordering screens keep their compact Figma layout on phones, use a wider tablet canvas from 600 px, and rearrange content from 1024 px. Desktop Home places featured pizza and dishes side by side; Categories, Pizza, Restaurant and Orders add columns. Product, Cart, Checkout, Tracking and Account use distinct content sections rather than stretching a single phone column. Short forms and fixed welcome artwork keep a bounded measure.

## Implemented

- Home: Arabic Light `180:636`, English Light `357:1650`, Arabic Dark `338:1612`, English Dark `342:2303`.
- Exact original image fills and vector paths from the repository's Figma capture, documented in [`design/figma/screens`](../design/figma/screens). Almarai is bundled under the included SIL OFL.
- Featured pizza, categories, most ordered, demo menu browse, kitchens, restaurants, and pinned header and bottom navigation. Controls with unfinished destinations are inactive.

No server calls, real sign-in, checkout submission, payment, geolocation, live tracking, or persistence. Display text and the initial cart badge are fixtures. The platform project shells are not store-ready releases.

After an intentional change to shared Home art, run `python3 mobile/tool/sync_figma_art.py` from the repo root and review the diff.

### Discovery

Featured pizza opens the sample Pizza results, not an order. Its separate Sample coupons link opens the coupon preview. Home shows no offer countdown, percentage or automatic discount.

The Categories shortcut next to search opens All categories; the Sort and filter controls stay on Pizza Results. Home category shortcuts open the matching Pizza, Burgers and Pasta demo results. Shortcuts without matching results and decorative favorite hearts are omitted. The Home Browse the demo menu card opens All categories; it does not pick a dish or add anything to the cart.

The Home search field searches the local demo menu in either language, including common English and Arabic spellings and partial words. Margherita opens its own customization page, burger and pasta add the selected dish, and Samboro Ramen opens its restaurant preview. Unmatched searches show the typed term and a link to browse categories. Submitted terms stay in session-only recents, and no search leaves the app. The original fixed No Results image remains available through the isolated QA preview. Pizza Results searches and filters its three sample listings by real fixture price, rating and kitchen type, and sorts by price, rating or estimated time. Only Margherita can be customized; the other two cards are previews. Categories routes pizza, burger and pasta to matching demo results in both themes. Unsupported categories are labeled preview-only. Home’s Most ordered buttons add the named dish (Classic Burger or Pasta Bolognese) at the same price shown on Home and open the Cart. Tapping a photo no longer takes the user to the unrelated Margherita Pizza fixture; Pizza details remain accessible from Search and the Pizza results. Home restaurant and kitchen cards describe sample listings, not live delivery. Samboro is the only restaurant with a matching demo screen. Back preserves the Home scroll position. Size, crust, extras and quantity are local and update the price shown. The Cart is a session-only demo seeded with the same Figma fixtures. Product Add to cart opens it with the chosen options, quantities update totals, and removing the final item reaches Empty Cart. No search text leaves the app or is persisted to disk.


### Checkout fixtures

- Payment boards: Arabic Light `261:403`, English Light `368:1690`, Arabic Dark `365:1427`, English Dark `369:1168`. The payment step works in both themes and reads the session cart total. A note on checkout explains that no order will be placed and no money charged. The address is a fixture. Delivery shows a sample estimate only and clearly says that scheduling is unavailable. In light mode, tapping the address opens the matching Saved Addresses (`279:347` or `357:6101`), and Back or Confirm returns to Checkout without changing the address or payment selection. Bank card and cash are local radio choices; no card details or digital wallet are opened. English Light shows the completed Cart-to-Payment segment and the original forward arrows and card-mark order. English Light Cart and Checkout put the shekel symbol after the amount, as in Figma; the fixture arithmetic is unchanged.
- Apple Pay is a local radio choice. The mock failure opens only after Confirm order. Change payment method returns directly to the same checkout, preserving the cart and letting the user choose bank card or cash on delivery.
- Confirm order opens the fixed Figma confirmation (`261:543`, `368:1827`, `365:1562`, `369:1303`). Close and Back to home return to Home without clearing the fixture cart. English Light Cancel opens the existing Cancelled fixture (`357:5561`); Back restores the confirmation and Contact support opens local Help. Share, the driver note and Track order live do not open anything on that board. Order number, ETA, cancel timer and progress are static. No order, cancellation, message or tracking request is sent.


### Coupons

Cart opens the sample coupon board in all four variants. The board can also be opened from the Home Sample coupons link or Account where linked. Sample codes can be copied locally but not redeemed. There is no promo entry or Apply control, no live expiry, and the cart total never changes. The existing fixed discount in the mock total is labeled Demo discount.

### Restaurant information

Samboro Ramen’s menu is marked as a preview. It does not route unrelated dishes to pizza or offer demo orders. Menu items with no matching art use a neutral icon. The cart bar reads quantity and total from the shared session cart; it does not promise free delivery. The Italiano label on the Margherita product is read-only because there is no separate Italiano restaurant screen.

Restaurant tabs open source Reviews and About boards (English Light `357:3536` / `357:3408`, Arabic Dark `338:3302` / `338:3174`, English Dark `342:4156` / `342:4028`). Reviews show the original fixture photos, customer notes, and restaurant reply. About uses a bundled Figma illustration, not a map service or device location. Contact, reporting, helpful votes, filters, and sharing are inactive. Arabic Light Samboro Ramen (`180:808`) opens Reviews (`180:963`) from the rating or the Reviews tab, and opens About (`188:775`) from the About tab. About also opens Reviews. Back restores the exact previous board. The Menu tabs on About and Reviews, and About on Reviews, do not navigate.


### Profile and initial Android build

Profile (Arabic Light `269:295`, English Light `357:5606`, Arabic Dark `338:4837`, English Dark `342:5794`) uses fixture identity, avatar, photo, and stats. The pencil opens read-only Edit Profile (Arabic Light `337:576`, English Light `357:5754`, Arabic Dark `338:4957`, English Dark `342:5942`). In all four variants, Save changes follows the prototype back to Profile without saving anything. No camera or account access is used. The name chevron and Total orders stat are inactive in the source; Saved addresses opens Addresses and Favorites opens Favorites. Arabic Light Profile links Orders, Saved addresses, Favorites, Payment methods, Coupons, Notifications, Settings and Help & support; English Light Profile links Orders, Addresses, Payment methods, Offers & coupons, Notifications, Settings and Help & support. Home and Cart keep the active session.

An ARM64 debug APK has been built and package-verified. It has not been installed or launched on a device; no release-signing or iOS checks have been done.


Settings / Language (Arabic Light `279:576` / `337:903`, English Light `357:6452` / `357:6555`, Dark `338:5558` / `338:5661`, `342:6640` / `342:6743`) preserve the source controls. Every source board, Light and Dark, fills the Arabic option's radio, with a red outline around the board's displayed language. In Light, tapping a language applies it at once, following the source boards' direct links; Apply returns to the corresponding Home in the current session, preserving the cart, without saving settings. Back leaves the language unchanged. Dark language choices are fixed poses and Dark Apply returns to Settings without a language change. Arabic Light theme, notification, and other account controls remain inactive; its Sign out opens the local splash and onboarding. English Light Log out opens the settled source splash (`357:921`) without advancing to onboarding. Dark sign-out opens the local Sign-in fixture. None of these routes modify an account or the demo cart.

Saved Addresses / Add Address (`357:6101`, `357:6177`, `338:5233`, `338:5309`, `342:6289`, `342:6365`) link from Profile and Home. Confirm and Back return to the screen that opened the list without changing the delivery address. In all variants, Save address returns to the same saved-address list without changing it. The forms are static, maps are bundled art, and no addresses are selected, edited, or saved. No device location permission is requested.

Orders List (Arabic Light `268:295`, English Light `357:4888`, Arabic Dark `338:4210`, English Dark `342:5096`) opens from Home in all four variants and from Account where the Account board is available. The Dark filters switch among four fixed example orders. Arabic Light preserves the source filter poses. English Light Completed opens the No orders yet fixture without filtering or changing order history; Preparing and Out for delivery stay inactive. The two completed order fixtures are preview-only; neither pizza is currently orderable. Only the matching #258741 card opens the available details board. English Light uses the original Figma item photos and amounts.

Order Details (`278:492`, `357:5365`, `338:4608`, `342:5553`) and Tracking (`278:347`, `357:5220`, `338:4483`, `342:5428`) open the shared `#258741` example. Tracking uses static artwork, with no maps service, geolocation, live delivery or driver contact. Add from this order shows which fixture item can be added. On confirmation, the existing cart receives exactly one medium, classic-crust Margherita; unavailable Pasta Alfredo isn’t substituted. No order is placed and no money is charged. Help and Chat open the local Help board. In English Light, the header and footer both open the local Help screen, and platform Back returns to Orders.

Dark Notifications (`338:2351`, `342:3073`) show seven local Figma examples, linked from the Home, Orders and Profile bells. Tracking opens the static order. The stars open Rate Order (`338:4718`, `342:5663`); Submit review returns to Home without sending anything. English Light Notifications (`357:2453`) opens from Home or Profile and shows the same seven fixtures in the source light layout. Track order opens the static Tracking board; the rating card opens English Light Rate Order (`357:5475`) and Submit review returns to Home. Arabic Light Notifications (`211:762`) opens from Home, Orders and Profile. Track opens `278:347`; the rating card opens `337:438`. Back from either returns to Notifications. No notification permissions, account reads, or messages.

Empty Orders (Arabic Light `336:462`, English Light `357:5153`, Dark `338:4447` / `342:5361`) and Order Cancelled (Arabic Light `336:995`, English Light `357:5561`, Dark `338:4795` / `342:5749`) are available as direct previews, not state changes. English Light Completed also opens Empty Orders, where Back restores Orders and Cart and Account open their existing fixtures. Append `&screen=orders-empty` or `&screen=order-cancelled` to a supported Flutter preview URL. The English Light Orders bell opens Notifications (`357:2453`). Order now and Back to Home return to Home (`357:1650`). Contact support opens the read-only Help & support screen (`279:679` / `357:6598`). Arabic Light Empty Orders also opens the fixture Cart (`261:259`). Arabic Light Rate Order (`337:438`) also has a direct preview (`?screen=rate-order`); its displayed rating, chips, note and driver score are fixed, and Submit returns to Home without posting. The cancellation copy is illustrative; no order is changed and no refund is due.

Help & support (`279:679`, `357:6598`, `338:5704`, `342:6786`) is available from Profile, Order Details, Tracking Chat and the Cancelled fixture. All four boards keep the source pose: the first answer stays visible, the other questions stay closed, and FAQ rows are inert. Search, call, chat and report controls inside Help do not perform external actions; the shown contact and compensation copy are demo fixtures.

Arabic Light Saved Addresses (`279:347`) opens from the Home delivery address or the Profile address row or stat. Back and Confirm return to the entry screen; Add Address (`337:783`) uses a static Figma map illustration, and Save returns to the list without changing it. English Light Home opens Saved Addresses (`357:6101`), with the source icon column and dashed Add new address control. Back and Confirm address return to the same Home without changing its delivery address. The displayed addresses are fixtures; nothing is entered, stored or sent.

Payment Methods shows only source wallet and masked payment fixtures. The Arabic and English Dark boards (`338:5364`, `342:6433`) open from Profile or the simulated Payment Failed board; Back returns to the entry screen. Dark Add Card (`338:5436`, `342:6505`) contains only masked, read-only example fields. Save and Back return to the same methods list without changing it. English Light Payment Methods (`357:6245`) opens the masked Add Card board (`357:6317`); Save and Back return without changing the list. Arabic Light Payment Methods (`279:423`) opens from Profile. Add Card (`337:677`) stays masked and read-only; Save follows the prototype back to Payment Methods without changing the list. Top up, wallet setup and method selection are inactive. No payment information can be entered or saved.

Favorites opens from Profile in all four variants. The restaurant strips are read-only samples and never open an unrelated restaurant. Only the matching Margherita opens customization and Classic Burger can be added to the cart; other sample dishes show Preview only. Saving/removing favorites is not supported. Empty Favorites remains available as the independent `screen=favorites-empty` preview.

### Welcome and location previews

Arabic Light Sign out opens the white splash (`146:568`), which advances after 800 ms to Restaurants (`135:496`) with a 350 ms dissolve. Next opens Customize (`131:218`) and Delivery (`135:529`). Skip on any intro, or Let's start on Delivery, opens Location (`336:1186`). Manual address opens the same read-only Saved Addresses fixture; Confirm returns to Location. Current location opens the read-only Sign-in preview (`131:291`) without reading location. These Arabic Light boards also have `screen=welcome`, `screen=onboarding-restaurants`, `screen=onboarding-customize`, `screen=onboarding-delivery`, `screen=location`, and `screen=sign-in` preview URLs. The standalone Arabic Light Out of coverage board (`336:1091`, `screen=location-out-of-coverage`) does not request permissions or check an address. Change location opens Saved Addresses; Back or Confirm there returns to Out of coverage without writing anything. Notify is inactive and the direct preview has no prototype history for its own Back arrow. The Arabic Light Sign-in button opens the local Loading fixture without accepting credentials. Create account opens the read-only Arabic Light Register board (`158:555`, also `screen=register`). Its primary button opens the same local Loading fixture without creating an account or accepting terms. The top Back arrow returns to the existing Sign-in when entered there; the direct preview has no prototype history. The Register footer sign-in text is display only. Forgot password (`158:672`) opens the fixed OTP (`159:605`) and New password (`159:679`) poses. The OTP Edit email link returns to Forgot password, matching the source chain. Save returns to Sign-in without taking input or sending a code. Direct previews are `screen=forgot-password`, `screen=otp`, and `screen=new-password`.

`screen=home-loading` shows the source Home Loading skeleton in Arabic Light, English Light and both Dark modes. No source Loading board auto-routes. Arabic Light (`338:704`) and English Light (`357:1529`) stay on Loading until tapped; the tap opens the matching Offline fixture (`336:809` or `357:3215`) and Retry returns to the matching Home (`180:636` or `357:1650`). Both Dark boards (`338:1583`, `342:2246`) are fully static. Loading does not wait for a network response or simulate account login.

English Light and both Dark modes have `screen=welcome`, `screen=onboarding-restaurants`, `screen=onboarding-customize`, `screen=onboarding-delivery`, `screen=location`, and `screen=location-out-of-coverage`. Their splashes are static in the source, with no timed advance; only Arabic Light advances. English intro controls follow the captured destinations; Arabic Dark only links the last intro, because the earlier controls have no captured destinations. Location and coverage link to the matching read-only Saved Addresses. Notify is inactive; current location opens the local Sign-in fixture directly. No device permissions are requested. The default preview and native launch still open Home.

### Read-only authentication previews

All variants have `screen=sign-in`, `screen=register`, `screen=forgot-password`, `screen=otp`, and `screen=new-password`. Location and Dark Settings open Sign-in. English Light demo actions follow the local recovery and Home Loading routes without authenticating or transmitting anything, and its OTP Edit email link returns to Forgot password. English Dark preserves the captured inactive controls: its Sign in, Register and recovery boards are fully read-only, including Edit email and the Back arrows. Arabic Dark preserves the captured inactive primary actions and links. All field and code poses are read-only, including English Light. Social providers and legal controls have no action, and nothing is saved or sent.

`screen=offline` shows the Arabic Light `336:809`, English Light `357:3215`, Arabic Dark `338:3017`, or English Dark `342:3835` fixture. Try again returns to the matching Home without checking or changing the device connection.
