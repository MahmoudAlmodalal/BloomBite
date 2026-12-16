# English light Search and No Results

Search (`357:2256`) and No Results (`357:2407`) are in Figma page `10 — App · Light · AR`, under the English Home & Discovery section. The LTR layout, text, fills, and scroll offsets are taken from those frames. The original photos in Search use the same verified image hashes as Arabic Search, so the components share the assets.

Verified routes on `357:2256`:

- The Search field is local. The source wires submit to the fixed "vegan sushi" example (`357:2407`) and does not query a catalog. (The Figma player intercepts keystrokes as flow navigation, so typing a submit cannot be exercised in the browser player; the wired mic target below confirms the same destination.)
- The mic icon opens the No Results example (`357:2407`).
- Tapping a recent-search chip does not navigate. The chip remove buttons and "Clear all" are inactive: every chip remains after tapping them.
- Every category circle (Burger, Shawarma, Pizza, Asian, Desserts) and every trending row opens the shared Pizza category fixture (`368:1332`).
- Under Recently viewed, both Ramen House and Napoli Pizza open the restaurant fixture (`357:3255`). The Arabic light board links only Ramen House; Napoli is inactive there.
- Back does not navigate from a direct link, matching the shared back behavior.

On No Results (`357:2407`), the Pizza, Burger, and Shawarma chips are inactive, and "Browse all categories" opens All categories (`368:1158`).
