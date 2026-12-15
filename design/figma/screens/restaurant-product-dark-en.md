# English Dark: Restaurant and Product

- Restaurant `342:3875` contains the Samboro Ramen fixture. The six Home restaurant/kitchen cards and the Search recently viewed cards reach this same prototype board. All four Restaurant menu cards target Product `342:4395`. The fixed cart action will link to Dark Cart `369:1033` when that source board is built. The About and Reviews tabs open their source boards.
- Product `342:4395` is always Margherita Pizza, matching the shared prototype destination even where the preceding card describes a different item. The product restaurant card returns to `342:3875`. Size, crust, add-ons and quantity change local demo state only. The add-to-cart action stays inactive until Dark Cart is available.
- Both use the original images already checked into the repo and vectors from the decoded Dark EN frames. The original source uses dark Restaurant status indicators on the photo and dark icons on some red buttons.

- About `342:4028` and Reviews `342:4156` are read-only fixtures. The location illustration uses Figma vector geometry, not geolocation or a map service. Review text/photos and ratings use the source fixtures. External contact, shares, report, review submission, sorting and filtering are disabled. Back and Menu return to Restaurant; About links to Reviews as in Figma.
