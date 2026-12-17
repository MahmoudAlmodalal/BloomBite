# Arabic Dark Home and Search

Source: Figma `338:1582`. Home `338:1612` and Loading `338:1583` use the Arabic source layout and existing shared components. The thirteen visible photo bytes match the AR source hashes, including the Figma pasta image paired with the pasta card. The loading frame is fully static in the source. The Arabic Dark cart badge uses separate demo session state. Search `338:2157` opens the local empty-result fixture `338:2308` when a query is submitted. Links to sections not yet built remain inactive. The source-linked delivery label opens Saved Addresses, which is a fictional read-only demo. Back returns to Home.

Verified in the live source prototype (December 16, 2026): the bell opens Notifications `338:2351`, the delivery row opens Saved Addresses `338:5233`, the search field opens Search `338:2157`, and the filter button, عرض كل الأصناف and the Most ordered عرض الكل open All Categories `365:942`. Today's Deals اطلب الآن, the بيتزا chip and the مش عارف شو تاكل؟ card open the Pizza results fixture `365:1104`. Both Most ordered dish cards open Product `338:3541`, and their small أضف إلى السلة buttons open the Dark Cart `365:1292` without adding anything; the Cart tab opens `365:1292` as well. The مطابخ من الحي عرض الكل pill has no prototype target, and its kitchen cards open Restaurant `338:3057`.

## Notifications and No internet

- `338:2351` Notifications: the outer frame is white in the source. The dark header, RTL segmented control, seven cards and original glyphs follow this board. The Home bell targets this fixture. Tracking and rating render with no action until their matching Dark AR boards are built. No notification, order or payment data is fetched.
- `338:3017` No internet: the white footer fade is intentional. Retry returns to local Home per the prototype. This is a direct fixture, not a simulated outage for the rest of the app.

## Category discovery

- `365:942` All categories: source RTL layout and nine original category photos. Home's filter icon and see-all controls land here; the no-results CTA lands here with a back route to that pose. Tiles and banner have no active prototype targets on this board.
- `365:1104` Pizza: source card photos and RTL hero. Home's source-linked categories and Search's source-linked trend/category rows open this local fixture. Its three cards have no active prototype targets on this board. The filter button is inactive here; submitting the search field opens the Dark Filter & Sort sheet `338:2812` (verified in the live source 2026-12-16).
- `338:2812` Filter and Sort: uses the source alternate hero, scrim and 698 px sheet. The selections are local UI state; the apply button returns to the unchanged source result fixture. There is no search service or live ranking.
