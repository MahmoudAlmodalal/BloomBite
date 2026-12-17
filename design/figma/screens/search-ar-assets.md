# Arabic light Search (frame 38)

Source: Figma `10 – App · Light · AR`, node `227:844`. The four original fills below come from the Figma source selection and were checked against its SHA-1. The Asian and recently viewed ramen images reuse `restaurant-ramen.png` and the shawarma category reuses `kitchen-souad.jpg`; these are the exact same fills.

| Asset | Original size | Figma image SHA-1 | SHA-256 |
|---|---:|---|---|
| `burger.png` | 735 × 684 | `07475ea6e849b016a7ea7263b8164d1096ad74a4` | `2a60ff45b70be6f36f61b1f57bb163ffdfd270ef8ecfc3bcb326c839e50f9ba5` |
| `pizza.png` | 736 × 736 | `e3a6d081605ccaa38004fdd37d19df4eb1a636f7` | `c64e02b285915c464d8aa778b53e3371275341a042c7296f6616d7905fc1705d` |
| `dessert.png` | 736 × 736 | `1249013fc394ed65b85e929378a5453be5d1f92a` | `9c65ddb4237e082c1683201b2a7ace7ad40d47d858618c8abcccbd6c9cf16222` |
| `napoli.jpg` | 736 × 1308 | `3744ab0031a4dd8b12bf7c325331f4500f4ea980` | `18800e2e9506a4e0fd335b03ae8c3d24578ea13577dc10493b8bb3b30c505b8a` |

Verified routes on `227:844`:

- The mic icon opens the fixed no-results example (`336:711`).
- The chip remove buttons and "مسح الكل" are inactive: every chip remains after tapping them.
- Every trending row and every category circle opens the shared Pizza category fixture (`257:879`).
- Under Recently viewed, only the Ramen House tile opens the restaurant fixture (`180:808`); Napoli Pizza is inactive.
- Back does not navigate from a direct link. Text submit cannot be exercised in the Figma player, which hijacks keystrokes as flow navigation; the mic's wired target matches the documented fixed example.
