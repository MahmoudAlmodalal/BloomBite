# Arabic Dark Home and Search

Source: Figma `338:1582`. Home `338:1612` and Loading `338:1583` use the Arabic source layout and existing shared components. The thirteen visible photo bytes match the AR source hashes, including the Figma pasta image paired with the pasta card. The loading frame is fully static in the source. The Arabic Dark cart badge uses separate demo session state. Search `338:2157` opens the local empty-result fixture `338:2308` when a query is submitted. Links to sections not yet built remain inactive. The source-linked delivery label opens Saved Addresses, which is a fictional read-only demo. Back returns to Home.

## Notifications and No internet

- `338:2351` Notifications: the outer frame is white in the source. The dark header, RTL segmented control, seven cards and original glyphs follow this board. The Home bell targets this fixture. Tracking and rating render with no action until their matching Dark AR boards are built. No notification, order or payment data is fetched.
- `338:3017` No internet: the white footer fade is intentional. Retry returns to local Home per the prototype. This is a direct fixture, not a simulated outage for the rest of the app.

## Category discovery

- `365:942` All categories: source RTL layout and nine original category photos. Home's filter icon and see-all controls land here; the no-results CTA lands here with a back route to that pose. Tiles and banner have no active prototype targets on this board.
- `365:1104` Pizza: source card photos and RTL hero. Home's source-linked categories and Search's source-linked trend/category rows open this local fixture. Its three cards have no active prototype targets on this board.
- `338:2812` Filter and Sort: uses the source alternate hero, scrim and 698 px sheet. The selections are local UI state; the apply button returns to the unchanged source result fixture. There is no search service or live ranking.
