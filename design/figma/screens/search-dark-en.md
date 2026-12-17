# English Dark: Search and No Results

Figma page 13: Search `342:2876` and No Results `342:3027`. Home opens the Dark Search screen. There is no search API.

Verified routes on `342:2876`:

- The mic icon opens the fixed No Results example (`342:3027`). The source wires text submit to the same example; the Figma player hijacks keystrokes as flow navigation, so submit cannot be exercised in the browser player.
- The chip remove buttons and "Clear all" are inactive: every chip remains after tapping them.
- Every trending row and every category circle opens the shared Dark Pizza results fixture (`369:816`).
- Under Recently viewed, both Ramen House and Napoli Pizza open the dark restaurant fixture (`342:3875`).

On No Results, the suggestion chips are inactive and "Browse all categories" opens Dark All Categories (`369:654`). The Arabic dark board `338:2157` mirrors the same behavior: mic opens `338:2308` (whose Browse button opens `365:942`), trending and categories open `365:1104`, and both recently-viewed tiles open `338:3057`.
