# Arabic light Home (frame 21)

Source: Figma `10 — App · Light · AR`, node `180:636`. The image bytes below are embedded in the frame’s Copy as SVG export. The `use` transform is the Figma image placement within its pattern, not a crop baked into the bitmap.

| Asset | Original size | SVG pattern transform | SHA-256 |
|---|---:|---|---|
| `offer-pizza.jpg` | 736 × 1096 | `matrix(0.0013587 0 0 0.00283554 0 -1.05388)` | `5a8629c77f74a8b4e005cbb9e0fba4ee7c13f63cb86c0c52fbbc3c6ce51f73ec` |
| `category-pizza.png` | 736 × 736 | `scale(0.0013587)` | `c64e02b285915c464d8aa778b53e3371275341a042c7296f6616d7905fc1705d` |
| `category-burger.png` | 735 × 684 | `translate(0 0.0346939) scale(0.00136054)` | `2a60ff45b70be6f36f61b1f57bb163ffdfd270ef8ecfc3bcb326c839e50f9ba5` |
| `category-fish.png` | 120 × 120 | `scale(0.00833333)` | `45d5892853068155060e7cbb4857119694cc635534c10778fc200159192a08d7` |
| `category-chicken.png` | 120 × 120 | `scale(0.00833333)` | `4f52603f763f6ccc014c47c5bb8a1de158f879de139e54b727134ab1d5e920bf` |
| `category-shawarma.png` | 120 × 120 | `scale(0.00833333)` | `23a566d381512e61487ebb4bff509adf40d6dc85824c53f4899b397cf2e9d155` |
| `popular-burger.jpg` | 736 × 1104 | `matrix(0.0013587 0 0 0.00177676 0 -0.480769)` | `eb26eab93354096adaa3b0ec9866382f41c51fca90a7f128039f48e0dd9c984a` |
| `popular-pasta.jpg` | 736 × 736 | `matrix(0.0013587 0 0 0.00177676 0 -0.153846)` | `a5b10fc80de887cd08bb8642a82625fbfbb42109c6d7f1e2872a79551e05ab01` |

## Scrollable content source fills

The Figma Copy selection for `Content` (`246:678`, in Home `180:636`) identifies the image fills even where the editor SVG clips them. Each local file is the original full-resolution Figma image, verified against the source SHA-1. Image placement and clipping are separate from these files.

| Asset | Original size | Figma image SHA-1 | SHA-256 |
|---|---:|---|---|
| `decide-combo.png` | 640 × 640 | `fd889d36fcc5bc75261ca8f5da6c97d6a8684732` | `741f5c66efad45044841d151e664a74f2fff89ca2a839191583ded581ae7a2e2` |
| `kitchen-grandma.jpg` | 736 × 1104 | `657f4271d7b8e7f94dcbb764b12ea9c654242ad2` | `affbc7cfc1c4fa160a81015b2ba65d991a1fd615da2118d89acc9455aa82543b` |
| `kitchen-souad.jpg` | 736 × 1103 | `86792a42aa2009354d0287b0cd7d024eb78e89aa` | `eb243fa9b3bec8f35332d6ef52a45615545c4deee091f4ac404e7d91bd8d646b` |
| `kitchen-mohammad.jpg` | 736 × 736 | `2dc385e1bd6fc4587c197f812700bb9a6ff8fbf9` | `a5b10fc80de887cd08bb8642a82625fbfbb42109c6d7f1e2872a79551e05ab01` |
| `restaurant-ramen.png` | 1536 × 1024 | `505fb0ca5ae87691e9732c0fa266554e7ae8ce2f` | `98b7126b036c5dd4f1c910340bc4a2c5be23ec0b981685bb24fb3dd24bfc2f45` |
| `restaurant-wings.jpg` | 736 × 1104 | `8d3f841a2dbfcfad2aaab32072a1417b8251a10a` | `6be4305ded06ba264bdb6bf680fe16ce470719f874eca6800f2a8ba2f1c3a54a` |
| `restaurant-green-bowl.png` | 500 × 500 | `c8df3960b38c05b85f70db26c76886716be1d859` | `1d94be43d06222030a794af20b6ed9cc252f9d880216fadd0010088e68bb725e` |

Figma paint sizing for the six food photos below the prompt is Fill (center crop with no custom transform); the prompt illustration is Fill in a square layer. The original lower-section glyph paths and paints are attached to individual Figma nodes in `src/components/home/home-discovery-glyph.tsx`.
