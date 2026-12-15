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

## Implemented

- Home: Arabic Light `180:636`, English Light `357:1650`, Arabic Dark `338:1612`, English Dark `342:2303`.
- Exact original image fills and vector paths from the repository's Figma capture, documented in [`design/figma/screens`](../design/figma/screens). Almarai is bundled under the included SIL OFL.
- Offers, categories, most ordered, Decide For Me, kitchens, restaurants, and pinned header and bottom navigation. Controls with unfinished destinations are inactive.

No server calls, sign-in, checkout, payment, geolocation, live tracking, or persistence. Display text, countdown, and initial cart badge are fixtures. The platform project shells are not store-ready releases.

After an intentional change to shared Home art, run `python3 mobile/tool/sync_figma_art.py` from the repo root and review the diff.

### Discovery

The Home search field opens the Search board, where sample recents can be selected, removed, or cleared. A nonempty submission always opens the original fixed No Results fixture, not a catalog search. The footer and the Home category controls open All Categories. Back returns to the actual previous route. Pizza is the shared Figma results fixture, not a live catalog. Sort, price, rating and delivery choices in the sheet are local and do not change that fixture. The Restaurant and Product boards use the same shared destinations as Figma, without substituting product names or photos. Size, crust, extras and quantity are local and update the price shown. The Cart is a session-only demo seeded with the same Figma fixtures. Product Add to cart opens it with the chosen options, quantities update totals, and removing the final item reaches Empty Cart. Checkout, coupons, Restaurant Reviews and About are not linked until their slices land. No search text leaves the app or is persisted to disk.
