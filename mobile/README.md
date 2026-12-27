# BloomBite Flutter

Flutter frontend for the BloomBite V4 Figma prototype. The Next.js app stays at the repository root; this app is independent in `mobile/`.

## Run locally

Use Flutter 3.50.3 stable or a compatible newer SDK. For Android, install the Android SDK and use a Gradle-compatible JDK (21 recommended). For iOS, run on macOS with Xcode and choose a simulator or connected device.

Start the [Django catalog](../backend/README.md) with `CATALOG_CORS_ALLOWED_ORIGINS=http://localhost:7357` in its environment for local Flutter Web. Use the service origin without an API path. For devices, use a reachable HTTPS service.

```sh
cd mobile
flutter pub get
flutter analyze
flutter test
flutter run -d chrome --web-hostname localhost --web-port 7357 --dart-define=CATALOG_API_BASE_URL=http://127.0.0.1:8000
# Locally built web preview, with the renderer bundled instead of fetched from a CDN:
flutter build web --no-web-resources-cdn --no-wasm-dry-run --dart-define=CATALOG_API_BASE_URL=http://127.0.0.1:8000
```

## Signed candidate checks

Use the same role for Flutter's flavor, the Dart entry point and the store listing.

| Flavor | Entry point | Android and iOS identifier | Display name |
| --- | --- | --- | --- |
| `customer` (default) | `lib/main.dart` | `com.bloombite.bloombite` | BloomBite |
| `driver` | `lib/main_driver.dart` | `com.bloombite.bloombite.driver` | BloomBite Driver |

The old identifier stays with the customer. Drivers with an older shared-ID
build must install the new driver app and sign in again. In a controlled test,
finish active deliveries and sign out of the old driver build before replacing
it with the customer app. Verify the identifiers are registered before submission.

Keep upload keys outside the checkout. Supply the ignored `android/key.properties`
for customers and `android/driver-key.properties` for drivers in the Android build
environment. Each file needs `storeFile` (absolute keystore path), `storePassword`,
`keyAlias` and `keyPassword`. Debug builds work without signing files. On macOS
configure the approved team and matching provisioning profile for each Xcode
scheme. Keep credentials out of version control.

Replace the Flutter launcher icons with approved, role-specific artwork and
verify the icons on actual devices before store submission. Export
`BB_SUPPORT_EMAIL` as a public monitored mailbox before building a signed
candidate. The build helper passes this value to Flutter with
`--dart-define=BB_SUPPORT_EMAIL=...`. It appears on the sign-in screens
even when an account has been closed. Rebuild to change the mailbox.

From `mobile/`, set `API_ORIGIN` to the isolated staging HTTPS origin and
`BUILD` to an increment over the last build for that role. Run the appropriate
platform command once per role. Save each IPA and archive in separate private
artifact storage before building the next scheme because output paths can overlap.

```sh
role=customer  # set to driver for the second app
python3 tool/build_candidate.py "$role" appbundle --build "$BUILD" --origin "$API_ORIGIN"
python3 tool/build_candidate.py "$role" ipa --build "$BUILD" --origin "$API_ORIGIN"
```

Check the final artifact with `python3 tool/verify_native.py "$role" "$ARTIFACT"`.
Supply the file path as `ARTIFACT`. APK inspection needs Android SDK
`apkanalyzer`, AAB inspection needs `bundletool` on PATH, and IPA or Runner.app
inspection uses Python alone. Check signing separately by comparing the Android
upload certificate (`keytool -printcert -jarfile "$ARTIFACT"` for AAB) and the
iOS signing identity (`codesign -dv --verbose=4` on the extracted app) to the
approved records. Install both roles side by side, open each and check that
neither can resume the other's session.

Record the revision, target, build number, signing certificate fingerprint,
device model, OS version, environment and observed results for each test.
Avoid storing credentials, customer details or location traces in evidence.

1. Test clean install and upgrade on physical Android and iOS devices. Resume a
   signed-in active order, then revoke a session and verify loss of access.
2. Check allowed and denied location access, manual destination entry, deep
   links, foreground restoration and driver sharing controls. Test push consent
   when an approved provider is available. Keep that check pending otherwise.
3. Disconnect during order submission and during handoff. Reconnect and verify
   one persisted order and one handoff across both clients and the backend.
4. Repeat checkout and tracking in both languages and themes with TalkBack and
   VoiceOver. Record focus order, spoken status changes and any clipped controls.

Keep signed-device acceptance pending when only debug builds, unsigned builds,
emulators or widget tests are available.

## Driver app

Use an [approved driver account](../backend/README.md#driver-rosters-and-availability).
Run the dedicated entry point from `mobile/` with the same account API origin
and security requirements as the customer app.

```sh
flutter run --flavor driver -t lib/main_driver.dart --dart-define=ACCOUNT_API_BASE_URL=https://your-api.example
flutter test test/driver_test.dart
```

Native driver credentials have their own secure storage key. Web builds use
the same-origin session cookie. The availability switch saves to the server
and persists across devices and sign-ins. Turn it off to end availability.
A paused fleet cannot receive offers. The app verifies access before showing
the controls on resume and refreshes every 30 seconds while open.

Each offer shows the restaurant, order reference, readiness and local expiry
time. Choose **Accept** or **Decline** before expiry. An accepted trip shows
**Assigned to you**. Tap **Pickup directions** to open Google Maps with the
kitchen's pickup address, or the restaurant name if no address was provided.
Check the branch before travelling. When the order is ready, match the order
reference with the kitchen and enter its six-digit code at handoff. Tap
**Confirm pickup**. If the connection drops, use **Refresh** to check for
**Picked up · Out for delivery** before retrying.

After pickup, check the customer's address and instructions. **Delivery
directions** opens the destination pin in Google Maps. **Share location**
requests device permission and shares fresh readings with this order's
customer while the driver app is open. Choose **Stop sharing** to end updates.
The last confirmed reading expires after one minute. If permission is denied,
GPS is unavailable or the app is in the background, the customer can still
follow order status. Return from Maps and choose **Share location** again
after the app refreshes the assignment.

To check on Android and iOS, use a test trip and open its order details on
the customer website. Deny permission first, confirm status still works,
then grant permission in device settings and start sharing. Compare the
website's coordinates and timestamp to a fresh reading from the phone. Stop
sharing and wait a minute to check expiry. Start again, complete the trip
and check that both the delivery address on the driver screen and the
position on the website disappear on refresh. Repeat with a failed handoff
and a cancelled assignment. Use test destinations and no real customer data.

At the destination, check the payment instructions. **Prepaid** requires no
cash. For cash orders, enter the exact amount collected. Ask the customer
to open **Orders → Order details** and refresh for their six-digit delivery
code. Enter it at handoff and tap **Confirm delivery**. The app retries a
lost response once. If the result is still unclear, refresh the trip list
and check with operations before taking further action. Never collect twice.

**Completed trips** shows confirmed handoffs for one UTC day, newest first.
Use **Previous day** and **Next day** to browse, then **Refresh** to reconcile
cash received in each currency. Prepaid deliveries contribute no cash. For
shifts spanning midnight UTC, check both dates.

If the destination is unreachable, the handoff fails or the customer offers
a different amount, tap **Report a problem**. Choose the reason, describe
what happened and enter any disputed amount under **Cash offered**. Omit
codes and personal details. Tap **Send report** and wait for operations.
After approval, refresh to check the amount and ask the customer to refresh
for a new code. A failed or cancelled trip disappears from the list.

## Live accounts

Run a native build with `flutter run --dart-define=ACCOUNT_API_BASE_URL=https://your-api.example` and point the catalog at the same service. Use an origin without a path. Debug builds additionally accept HTTP on localhost, 127.0.0.1 and the Android emulator host 10.0.2.2. Native credentials live in secure storage and are checked with Django on restart and resume. Android backup is disabled. Test this integration on each supported device before release.

Serve the Flutter web build behind an HTTPS proxy forwarding the same origin’s `/api/v1/` to Django, including cookies and CSRF headers. Catalog CORS alone only enables public browsing. Account requests always use same-origin cookies on the web.

Open Account to sign in, register or reset a password. Checkout resumes after sign-in. Account settings include language, theme, profile, verified email changes, sign-out and closure. Use `flutter test test/identity_test.dart` for widget and HTTP transport checks.

Signed-in checkout uses the [payment methods from Django](../backend/README.md#checkout-payment-methods).
The native iOS app checks PassKit before requesting Apple Pay. Other Flutter
targets omit that route. When there are no methods, refresh and review the quote
again. Run `flutter test test/checkout_quote_test.dart test/order_placement_test.dart`
to check payment options, placement and retries.

The web app starts in Arabic Light. Add `?lang=en`, `?theme=dark`, or `?lang=en&theme=dark` to preview the other variants. Saved settings take precedence on sign-in. Regular builds ignore the `screen` parameter and keep the live session and catalog.

Use a separate web build for isolated design fixtures. Omit the flag from all
customer builds. Verify both startup modes from `mobile/`.

```sh
flutter run -d chrome --dart-define=BB_QA_PREVIEWS=true
flutter test test/customer_launch_test.dart
flutter test --dart-define=BB_QA_PREVIEWS=true test/customer_launch_test.dart
```

For screenshot or layout QA, set `screen` to a key in [`test/screen_matrix_test.dart`](test/screen_matrix_test.dart), for example `?lang=en&theme=dark&screen=orders`. These are local prototype fixtures; query parameters do not affect native startup. The matrix checks each listed board in four language/theme variants at 280, 320, 390, 667, 768, 1024, 1440, and 2560 logical pixels. It checks initial screen layout, not every interaction or a Figma pixel match. The separate widget suites exercise navigation and the fixture controls.

Core browsing and ordering screens keep their compact Figma layout on phones, use a wider tablet canvas from 600 px, and rearrange content from 1024 px. Desktop Home places featured pizza and dishes side by side; Categories, Pizza, Restaurant and Orders add columns. Product, Cart, Checkout, Tracking and Account use distinct content sections rather than stretching a single phone column. Short forms and fixed welcome artwork keep a bounded measure.

Open `http://localhost:7357/?lang=en&theme=dark#/restaurants/samboro-ramen` to check a published menu after seeding. Reopen a menu to read edits. The build-time origin stays the same throughout the [isolated PostgreSQL exercise](../backend/README.md), so use the walkthrough server's port when building for that exercise.

## Implemented

- Home: Arabic Light `180:636`, English Light `357:1650`, Arabic Dark `338:1612`, English Dark `342:2303`.
- Exact original image fills and vector paths from the repository's Figma capture, documented in [`design/figma/screens`](../design/figma/screens). Almarai is bundled under the included SIL OFL.
- Featured pizza, categories, most ordered, demo menu browse, kitchens, restaurants, and pinned header and bottom navigation. Controls with unfinished destinations are inactive.

Restaurant lists, menus and dish details read the live catalog. Open a dish to select options and adjust the quantity. Reopen the menu to refresh stock and operating hours. Only the isolated `screen` fixtures use demo sign-in. Published dishes cannot change the preview cart. The platform project shells are not store-ready releases.

After an intentional change to shared Home art, run `python3 mobile/tool/sync_figma_art.py` from the repo root and review the diff.

### Discovery

Featured pizza opens the sample Pizza results, not an order. Its separate Sample coupons link opens the coupon preview. Home shows no offer countdown, percentage or automatic discount.

The Categories shortcut next to search opens All categories; the Sort and filter controls stay on Pizza Results. Home category shortcuts open the matching Pizza, Burgers and Pasta demo results. Shortcuts without matching results and decorative favorite hearts are omitted. The Home Browse the demo menu card opens All categories; it does not pick a dish or add anything to the cart.

The Home search field searches the local demo menu in either language, including common English and Arabic spellings and partial words. Margherita opens its own customization page, burger and pasta add the selected dish, and Samboro Ramen opens its restaurant preview. Unmatched searches show the typed term and a link to browse categories. Submitted terms stay in session-only recents, and no search leaves the app. The original fixed No Results image remains available through the isolated QA preview. Pizza Results searches and filters its three sample listings by real fixture price, rating and kitchen type, and sorts by price, rating or estimated time. Only Margherita can be customized; the other two cards are previews. Categories routes pizza, burger and pasta to matching demo results in both themes. Unsupported categories are labeled preview-only. Home’s Most ordered buttons add the named dish (Classic Burger or Pasta Bolognese) at the same price shown on Home and open the Cart. Tapping a photo no longer takes the user to the unrelated Margherita Pizza fixture; Pizza details remain accessible from Search and the Pizza results. Home restaurant and kitchen cards describe sample listings, not live delivery. Samboro is the only restaurant with a matching demo screen. Back preserves the Home scroll position. Size, crust, extras and quantity are local and update the price shown. The Cart is a session-only demo seeded with the same Figma fixtures. Product Add to cart opens it with the chosen options, quantities update totals, and removing the final item reaches Empty Cart. No search text leaves the app or is persisted to disk.


### Checkout fixtures

- Payment boards: Arabic Light `261:403`, English Light `368:1690`, Arabic Dark `365:1427`, English Dark `369:1168`. The payment step works in both themes and reads the session cart total. A note on checkout explains that no order will be placed and no money charged. The address is a fixture. Delivery shows a sample estimate only and clearly says that scheduling is unavailable. In all variants, the sample address opens the read-only address preview. Back returns to the same Checkout without changing the address or payment selection. Bank card and cash are local radio choices; no card details or digital wallet are opened. English Light shows the completed Cart-to-Payment segment and the original forward arrows and card-mark order. English Light Cart and Checkout put the shekel symbol after the amount, as in Figma; the fixture arithmetic is unchanged.
- Apple Pay is a local radio choice. Simulate checkout is the only action that opens the mock failure. Change payment method returns directly to the same checkout, preserving the cart and selection.
- With bank card or cash selected, Simulate checkout opens a completion screen that says no order was placed and nothing was charged. It leaves the cart unchanged and offers Back to payment or Back to home. There is no order number, ETA, tracking or cancellation on this path. The legacy `screen=order-confirmed` preview URL now opens the same honest result screen. The independent Cancelled and Tracking fixtures are not destinations from checkout.


### Coupons

Cart opens the sample coupon board in all four variants. The board can also be opened from the Home Sample coupons link or Account where linked. Sample codes can be copied locally but not redeemed. There is no promo entry or Apply control, no live expiry, and the cart total never changes. The existing fixed discount in the mock total is labeled Demo discount.

### Restaurant information

Samboro Ramen’s menu is marked as a preview. It does not route unrelated dishes to pizza or offer demo orders. Menu items with no matching art use a neutral icon. The cart bar reads quantity and total from the shared session cart; it does not promise free delivery. The Italiano label on the Margherita product is read-only because there is no separate Italiano restaurant screen.

Restaurant tabs behave the same in every variant: the Menu tab returns to the Samboro Ramen menu, and the Reviews and About tabs switch sections in place. Back returns to the screen that opened the preview. Both sections state that the restaurant, its details and its reviews are samples. Reviews (English Light `357:3536`, Arabic Dark `338:3302`, English Dark `342:4156`) keep the original fixture photos, customer notes, and restaurant reply; the All, With photos, 5 stars, 4 stars and Lowest rated chips and the newest/oldest sort work on the two local sample reviews. About (English Light `357:3408`, Arabic Dark `338:3174`, English Dark `342:4028`) uses a bundled Figma illustration, not a map service or device location. The source's contact, Open in Maps, reporting, sharing, favorite and helpful-vote controls were removed because they have no matching action. Arabic Light Samboro Ramen (`180:808`) opens Reviews (`180:963`) from the rating or the Reviews tab, and About (`188:775`) from the About tab.


### Profile and initial Android build

Profile (Arabic Light `269:295`, English Light `357:5606`, Arabic Dark `338:4837`, English Dark `342:5794`) uses fixture identity, avatar, photo, and stats. The pencil opens read-only Edit Profile (Arabic Light `337:576`, English Light `357:5754`, Arabic Dark `338:4957`, English Dark `342:5942`). In all four variants, Save changes follows the prototype back to Profile without saving anything. No camera or account access is used. The name chevron and Total orders stat are inactive in the source; Sample addresses opens the address preview and Favorites opens Favorites. Arabic Light Profile links Orders, Addresses, Favorites, Payment methods, Coupons, Notifications, Settings and Help & support; English Light Profile links Orders, Addresses, Payment methods, Offers & coupons, Notifications, Settings and Help & support. Home and Cart keep the active session.

An ARM64 debug APK has been built and package-verified. It has not been installed or launched on a device; no release-signing or iOS checks have been done.


Settings / Language (Arabic Light `279:576` / `337:903`, English Light `357:6452` / `357:6555`, Dark `338:5558` / `338:5661`, `342:6640` / `342:6743`) preserve the source controls. Every source board, Light and Dark, fills the Arabic option's radio, with a red outline around the board's displayed language. In Light, tapping a language applies it at once, following the source boards' direct links; Apply returns to the corresponding Home in the current session, preserving the cart, without saving settings. Back leaves the language unchanged. Dark language choices are fixed poses and Dark Apply returns to Settings without a language change. Arabic Light theme, notification, and other account controls remain inactive; its Sign out opens the local splash and onboarding. English Light Log out opens the settled source splash (`357:921`) without advancing to onboarding. Dark sign-out opens the local Sign-in fixture. None of these routes modify an account or the demo cart.

Sample addresses opens from Home, Profile, Checkout and the location previews. The same fictional addresses are shown in both themes. The list has no editing or selection controls, and View sample map opens a bundled illustration with no form. Back returns to the screen that opened the list. Nothing is entered, saved, read from device location, or sent. The `screen=addresses` and `screen=add-address` preview URLs open the list and map respectively.

Orders List (Arabic Light `268:295`, English Light `357:4888`, Arabic Dark `338:4210`, English Dark `342:5096`) opens from Home in all four variants and from Account where the Account board is available. The list is labeled as sample orders, not order history, and doesn’t show an arrival estimate. The Dark filters switch among four fixed example orders. Arabic Light preserves the source filter poses. English Light Completed opens the No orders yet fixture without filtering or changing order history; Preparing and Out for delivery stay inactive. The two completed order fixtures are preview-only; neither pizza is currently orderable. Only the matching #258741 card opens the available details board. English Light uses the original Figma item photos and amounts.

Order Details (`278:492`, `357:5365`, `338:4608`, `342:5553`) and Tracking (`278:347`, `357:5220`, `338:4483`, `342:5428`) open the shared `#258741` example. The Tracking preview shows a static map and sample delivery steps. The illustration shares one continuous route and the same pin positions in English and Arabic, in both themes. It doesn’t display an ETA or driver profile, and has no Share or Recenter controls, maps service, geolocation, live delivery, or driver contact. Its Back button returns to the screen that opened it. The details link opens the matching sample order; the details tracking button returns to that map without creating a duplicate route. Add from this order shows which fixture item can be added. On confirmation, the existing cart receives exactly one medium, classic-crust Margherita; unavailable Pasta Alfredo isn’t substituted. No order is placed and no money is charged. Demo Help opens the local Help board. In all four variants, Order Details has separate Back and Help controls.

Notifications (`211:762`, `357:2453`, `338:2351`, `342:3073`) opens from Home, Orders, and the relevant Account entries. The sample inbox has seven fictional examples and working All, Orders, Offers and Account filters, with no unread indicators, recent timestamps, live offers, actual payments, or account events. Preview tracking and Preview rating open only local examples. Back restores the source route and selected filter. No notification permissions, account reads or messages.

Empty Orders (Arabic Light `336:462`, English Light `357:5153`, Dark `338:4447` / `342:5361`) and Order Cancelled (Arabic Light `336:995`, English Light `357:5561`, Dark `338:4795` / `342:5749`) are available as direct previews, not state changes. English Light Completed also opens Empty Orders, where Back restores Orders and Cart and Account open their existing fixtures. Append `&screen=orders-empty` or `&screen=order-cancelled` to a supported Flutter preview URL. The English Light Orders bell opens Notifications (`357:2453`). Order now and Back to Home return to Home (`357:1650`). View demo help opens the local Help & support screen. Arabic Light Empty Orders also opens the fixture Cart (`261:259`). Rating preview (Arabic Light `337:438`, English Light `357:5475`, Dark `338:4718` / `342:5663`) shows a sample restaurant score, an example note and a sample delivery score. It has no input or submission. Done and Back close it and restore its source screen and the inbox filter, if applicable. The direct `?screen=rate-order` QA preview also returns to Home. The cancellation copy is illustrative; no order is changed and no refund is due.

Help & support opens from Profile, Order Details, Tracking and the Cancelled fixture. Four expandable FAQs explain what can be tried without placing an order, contacting a driver, changing an address or requesting a refund. They link to the demo cart, sample tracking and sample addresses. Back returns to the screen that opened Help. No phone number, live chat, compensation, or external contact is offered.

Payment Methods opens from Account and shows read-only sample methods and a fictional wallet balance. View masked card example opens a matching mock Visa card. Neither screen requests, edits, selects, or saves card or wallet data. Back preserves the list and its origin. The legacy `screen=add-card` preview URL opens the masked card example.

Favorites opens from Profile in all four variants. The restaurant strips are read-only samples and never open an unrelated restaurant. Only the matching Margherita opens customization and Classic Burger can be added to the cart; other sample dishes show Preview only. Saving/removing favorites is not supported. Empty Favorites remains available as the independent `screen=favorites-empty` preview.

### Welcome and location previews

Arabic Light Sign out opens the white splash (`146:568`), which advances after 800 ms to Restaurants (`135:496`) with a 350 ms dissolve. Next opens Customize (`131:218`) and Delivery (`135:529`). Skip on any intro, or Let's start on Delivery, opens Location (`336:1186`). View sample addresses opens the read-only address list; Back returns to Location. Continue to demo sign-in opens the read-only Sign-in preview (`131:291`) without asking for or reading location. These Arabic Light boards also have `screen=welcome`, `screen=onboarding-restaurants`, `screen=onboarding-customize`, `screen=onboarding-delivery`, `screen=location`, and `screen=sign-in` preview URLs. The standalone `screen=location-out-of-coverage` board is a coverage preview, not a coverage result. It checks no address and offers no notifications. View sample addresses opens the address list; Back returns to the coverage preview, and Back again returns to the original screen. The Arabic Light Sign-in button opens the local Loading fixture without accepting credentials. Create account opens the read-only Arabic Light Register board (`158:555`, also `screen=register`). Its primary button opens the same local Loading fixture without creating an account or accepting terms. The top Back arrow returns to the existing Sign-in when entered there; the direct preview has no prototype history. The Register footer sign-in text is display only. Forgot password (`158:672`) opens the fixed OTP (`159:605`) and New password (`159:679`) poses. The OTP Edit email link returns to Forgot password, matching the source chain. Save returns to Sign-in without taking input or sending a code. Direct previews are `screen=forgot-password`, `screen=otp`, and `screen=new-password`.

`screen=home-loading` shows the source Home Loading skeleton in Arabic Light, English Light and both Dark modes. No source Loading board auto-routes. Arabic Light (`338:704`) and English Light (`357:1529`) stay on Loading until tapped; the tap opens the matching Offline fixture (`336:809` or `357:3215`) and Retry returns to the matching Home (`180:636` or `357:1650`). Both Dark boards (`338:1583`, `342:2246`) are fully static. Loading does not wait for a network response or simulate account login.

English Light and both Dark modes have `screen=welcome`, `screen=onboarding-restaurants`, `screen=onboarding-customize`, `screen=onboarding-delivery`, `screen=location`, and `screen=location-out-of-coverage`. Their splashes are static in the source, with no timed advance; only Arabic Light advances. English intro controls follow the captured destinations; Arabic Dark only links the last intro, because the earlier controls have no captured destinations. Location and coverage link to the read-only sample addresses. The location preview links to demo sign-in, and the coverage preview makes no availability claim. No device permissions are requested. The default preview and native launch still open Home.

### Read-only authentication previews

All variants have `screen=sign-in`, `screen=register`, `screen=forgot-password`, `screen=otp`, and `screen=new-password`. Location and Dark Settings open Sign-in. English Light demo actions follow the local recovery and Home Loading routes without authenticating or transmitting anything, and its OTP Edit email link returns to Forgot password. English Dark preserves the captured inactive controls: its Sign in, Register and recovery boards are fully read-only, including Edit email and the Back arrows. Arabic Dark preserves the captured inactive primary actions and links. All field and code poses are read-only, including English Light. Social providers and legal controls have no action, and nothing is saved or sent.

`screen=offline` shows the Arabic Light `336:809`, English Light `357:3215`, Arabic Dark `338:3017`, or English Dark `342:3835` fixture. Try again returns to the matching Home without checking or changing the device connection.
