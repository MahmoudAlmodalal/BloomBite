# Arabic light Category products (frame 42)

Source: Figma `10 – App · Light · AR`, node `257:879`. The pizza cover and first two photos reuse the identical source fills already in the repo. The third photo is the original fill, verified against its Figma image SHA-1 `32207dafd80bd9f5e7491f73441d0de0b54d5b53`.

The five Home categories, offer CTA and Decide card link to the same pizza frame, as do the five Search trend rows and five Search category cards. The prototype's three pizza cards all open the shared Product fixture `260:259`, with its original Margherita title. The 23-product label is from the frame; three card instances are drawn in the source. This is a prototype, not an inventory search service. The category filter opens the Figma `338:485` sheet. Its radio buttons, chips, switches and clear action work locally; its CTA returns to the drawn category list without querying or changing a catalog.

Verified against the live source (2026-12-16): pressing Enter on this board's search field opens the same `338:485` filter sheet (the English twin `368:1332` maps Enter to `357:2970`); Flutter wires search submit to the filter sheet. The fixed Arabic `Search – No results` demo (`336:711`), whose copy names the sample query `سوشي نباتي`, is reached from the Search board's input instead. The user-entered query is not sent or stored. The empty-state footer points to `257:672` in Figma; it opens the implemented All Categories board; its back link returns to the empty state.

## All Categories (257:672)

The Home Category and Most Ordered “see all” actions and the Search no-results footer all open this board. Both source buttons and all nine cards open the common pizza results fixture. The burger banner opens the shared Restaurant fixture. The filter chips have no prototype destinations on this frame.

Four newly checked-in images are unmodified Figma fills: `arabic-meals.jpg` (`d0130d32447601362bed493b0709e5407df4509b`), `dessert.jpg` (`db94af101e6cd77eaad569eb373308da3cb4ad9f`), `drinks.jpg` (`7bfc00f8e18b6d488f9bcf41482bf3ab095a2b71`) and `starters.jpg` (`50ec87a930a57aa80c7f108ab326e1c15ffac4f5`). Other photos reuse exact, previously committed fills.
