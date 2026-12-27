# Bilingual Visual Regression Checks

Playwright checks the platform dashboard, restaurant and driver workspaces, payment simulator and shared design system in both writing directions and themes.

## What Is Covered

| Surface | Matrix | States & Stress Cases |
| --- | --- | --- |
| `/admin` (Admin overview) | `ar`/`en` × `light`/`dark` × `phone`/`tablet`/`desktop` (12 PNGs) | Workspace switcher with long bilingual restaurant name, session summary grid, Next.js & Legacy badges, mobile nav drawer |
| `/admin/restaurants` (Onboarding queue) | `ar`/`en` × `light`/`dark` × `phone`/`tablet`/`desktop` (12 PNGs) | Long AR/EN titles, long LTR slug, UTC timestamps, Draft/Submitted/Returned/Approved + Published/Private/Suspended badges, internal horizontal table scroll on phone, pagination bar |
| `/admin/restaurants/[id]` (Detail) | Full matrix (12 PNGs) | Long bilingual descriptions, review feedback banner, LTR email/phone, setup warnings, active owners |
| Private drafts, staff, audit and customer lookup | Full matrix (48 PNGs) | Empty forms, support permissions, failed audit entry and bounded initial reads |
| Menu, kitchen, zones and driver balance | Full matrix (48 PNGs) | Stock controls, incoming alerts, delivery mode selection and exact shift amounts |
| Orders, dispatch, support cases, payments and finance ledger | Full matrix (60 PNGs) | Long restaurant names, order and case references, assignment and payment controls, exact totals, one scoped request per queue |
| Payment simulator | Full matrix (12 PNGs) | Pending attempt with masked reference, keyboard focus and a single session read |
| Drivers, refunds, cash reimbursement, case details, refund requests, finance review and moderation | Full matrix (84 PNGs) | Assigned fleets, refund decisions, case references, moderation controls and bounded reads |
| Finance history, terms, adjustments, cash handovers, provider reconciliation, batches, payouts, restaurant statements and performance | Full matrix (108 PNGs) | Mixed-direction beneficiaries, statement balances, payout discrepancies, scoped downloads and bounded reads |
| Empty & error states | `desktop` targeted `ar`/`en` × `light`/`dark` pairs (8 PNGs) | Overview empty/503 error, queue empty/503 error |
| `/design-system` (Reference primitives) | `ar-light` (`phone`, `desktop`), `en-dark` (`tablet`, `desktop`) (4 PNGs) | Mixed-direction `<Money>` decimal amounts (`142.50 ILS`, `-12.75 ILS`, `318.95 ILS`), wide 8-column settlement table with totals footer |
| Dialogs | `ConfirmDialog` (`phone` `ar-light`, `desktop` `en-dark`); nav drawer (`phone` `ar-dark`, `tablet` `en-light`) (4 PNGs, viewport-only) | Native `<dialog role="alertdialog">` modal with backdrop, mobile navigation drawer |

The full matrix covers Arabic and English in both themes at all three viewport sizes. Baselines live at `visual/baselines/{phone,tablet,desktop}/{name}.png` with `deviceScaleFactor: 1` and no OS filename suffix.

The suite also verifies that sign-out controls do not cover the workspace label at narrow widths and that a queue returning HTTP 403 after sign-in hides operational data. These tests use fixed responses. Run the Django HTTP contracts and identity browser tests against an isolated database to verify server-side authorization and persisted changes.

## Viewports & Determinism Controls

Configured in [playwright.visual.config.ts](../../playwright.visual.config.ts) and [visual/helpers.ts](../../visual/helpers.ts):

- **Server**: Production Next.js server (`npm run start`) on `http://127.0.0.1:3310`. Backend env vars point to unused loopback sentinel `127.0.0.1:3311`.
- **Network isolation**: The suite intercepts requests using [dashboard fixtures](../../visual/fixtures.ts), [workspace fixtures](../../visual/workspace-fixtures.ts) and the [simulator session](../../visual/simulator.spec.ts). Unmocked `/api/v1/*` paths fail closed with HTTP `500` (`unmocked_visual_api`). All external origins are aborted.
- **Viewports**: `phone` (`390×844`), `tablet` (`768×1024`), `desktop` (`1440×900`), `deviceScaleFactor: 1`.
- **Browser & OS**: Pinned Chromium bundled with `@playwright/test` (`package-lock.json`) on `ubuntu-24.04` in CI, launched with `--font-render-hinting=none --disable-lcd-text`.
- **Fonts**: `next/font/google` self-hosts `Inter` and `Cairo` `.woff2` files during `npm run build` (no external CDN requests). Before every screenshot, `waitForFontsAndStableLayout` awaits `document.fonts.ready` and asserts `Inter` loaded (plus `Cairo` for Arabic).
- **Time & motion**: Fixed UTC clock (`2026-12-20T12:00:00Z`), `timezoneId: "UTC"`, `reducedMotion: "reduce"`, `animations: "disabled"`, `caret: "hide"`, and injected `FREEZE_MOTION_CSS` disabling transitions, animations, smooth scrolling, and blinking carets.
- **Overflow guard**: Every capture asserts `document.documentElement.scrollWidth <= window.innerWidth` (horizontal scroll stays inside `.tableScroll`).
- **Thresholds & retries**: `retries: 0`, `maxDiffPixelRatio: 0.002`, `threshold: 0.1`. CI runs with `--update-snapshots=none` so missing baselines always fail.

## Running Locally

```bash
# 1. Verify fixture contracts without starting a browser
node --experimental-strip-types --test visual/visual-helpers.test.mjs

# 2. Build production bundle (self-hosts fonts)
npm run build

# 3. Generate or refresh baselines (run in the pinned Linux/Chromium environment)
npx playwright test --config=playwright.visual.config.ts --update-snapshots=all

# 4. Run checks against committed baselines
npx playwright test --config=playwright.visual.config.ts --update-snapshots=none
```

To reuse an already-running production server on port `3310`, pass `VISUAL_REUSE_SERVER=1`.

## Verifying a Deliberate Regression

An opt-in CSS mutation (`VISUAL_REGRESSION_MUTATION=1`) shifts `main h1` inline-start margin and applies a magenta accent stripe so teams can confirm failures produce readable diffs without editing product code.

- **Local drill**:
  ```bash
  VISUAL_REGRESSION_MUTATION=1 npx playwright test --config=playwright.visual.config.ts --project=desktop --grep "admin overview - ar - light"
  npx playwright show-report playwright-report/visual
  ```
- **CI drill**: Trigger the **Visual regression** workflow via `workflow_dispatch` with **`demonstrate_regression: true`**. The job fails intentionally, appends a failure note to the job summary, and uploads artifact `visual-regression-diff-<run_id>-<run_attempt>` containing:
  - `playwright-report/visual/` — interactive expected / actual / diff / slider report.
  - `test-results/visual/` — raw diff PNGs and failure traces.

## Reviewing Baseline Updates in PRs

Before approving any PR that adds or updates files in `visual/baselines/`:

1. Confirm baselines were generated in the pinned `ubuntu-24.04` / Chromium environment (never bypass OS/font mismatches by relaxing thresholds).
2. Inspect every changed image in both **Arabic (`rtl`)** and **English (`ltr`)**, **light** and **dark**:
   - Logical mirroring (`sidebar`, chevrons, borders, focus rings, drawer edge) is correct.
   - No clipped, overlapping, or overflowing text (especially long Arabic/English restaurant names and slugs).
   - Mixed-direction `<Money>` amounts, IDs, emails, phones, and UTC timestamps remain isolated (`dir="ltr"`).
   - Contrast and semantic status badge colors read clearly in both themes.
   - Tables scroll inside `.tableScroll` on `phone` without causing horizontal page overflow.
   - Dialogs and backdrops center cleanly inside the viewport.
3. Verify no excessive image bloat: prefer `deviceScaleFactor: 1`, concise fixture row counts, and viewport-only captures (`fullPage: false`) for fixed modal overlays.
4. Keep baseline updates in the same PR as the intentional UI change, explaining *why* each pixel diff is expected.

## Adding Coverage for Subsequent Screens

Follow these rules when migrating additional dashboard screens (orders, finance, support, payouts):

1. **Add typed fixtures** in `visual/fixtures.ts` using `components["schemas"][...]` from `src/lib/api.generated.d.ts` with deterministic UUIDs, exact decimal strings (never floats), and fixed UTC ISO timestamps.
2. **Route through `resolveVisualApiRoute`** so unmocked `/api/v1/*` requests keep failing closed with HTTP `500`. Extend `visual/visual-helpers.test.mjs` for every new route branch.
3. **Keep the matrix lean**:
   - Reserve full `ar`/`en` × `light`/`dark` × `phone`/`tablet`/`desktop` coverage for primary entry screens.
   - Capture secondary states (empty, error, conflict, detail, dialogs) across targeted viewport/theme slices instead of multiplying every state by 12.
   - Exercise real edge cases directly in fixtures (long bilingual strings, mixed-direction amounts/references, wide tables, empty/error states).
4. **Never mask meaningful changes**:
   - Do **not** raise `maxDiffPixelRatio` or `threshold`, enable `retries`, or pass broad `mask` locators to hide flaky layouts or font drift.
   - If a screenshot fluctuates, fix the root cause (unstable clock, unblocked network call, missing font check, CSS animation, or dynamic fixture data).
5. **Update baselines deliberately** with `--update-snapshots=all` only in the pinned Linux/Chromium environment, review the diffs, and inspect file sizes (`git diff --stat visual/baselines/`).
