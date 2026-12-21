# BloomBite Dashboard Design System

Shared UI primitives in `src/components/dashboard/` align restaurant, driver, and platform dashboard screens with BloomBite's Figma customer design tokens while enforcing Arabic RTL / English LTR parity, accessible keyboard behavior, and touch-friendly controls.

Interactive preview (static fixture data, no backend calls or secrets):
`/design-system?lang=ar|en&theme=light|dark&state=ready|loading|empty|denied|error|conflict`

## Figma Token Mapping

All dashboard styling in `src/components/dashboard/dashboard.module.css` consumes tokens from `src/styles/figma-tokens.css` — never hard-coded palette hexes.

| Role | Token | Light | Dark |
| --- | --- | --- | --- |
| Page canvas | `--bb-background-secondary` | `#F9FAFB` | `#15181E` |
| Card surface | `--bb-surface-card` | `#FFFFFF` | `#1A1D24` |
| Elevated surface (drawer/dialog) | `--bb-surface-elevated` | `#FFFFFF` | `#22262E` |
| Primary text | `--bb-text-primary` | `#111827` | `#ECEDEF` |
| Secondary text | `--bb-text-secondary` | `#4B5563` | `#A6ABB5` |
| Brand accent / active nav | `--bb-brand-primary` / `--bb-text-brand` | `#EC0800` | `#E5342A` / `#FF6B61` |
| Soft brand surface | `--bb-background-brand` | `#FFF1F0` | `#2A1517` |
| Borders | `--bb-border-default`, `--bb-border-subtle` | `#E5E7EB`, `#F3F4F6` | `#2A2E37`, `#20242B` |
| Focus ring | `--bb-border-focus` | `#EC0800` | `#FF6B61` |
| Error border | `--bb-border-error` | `#B91C1C` | `#FF8A80` |
| Status pairs | `--bb-status-{success,error,warning,info}-{text,background}` | Paired WCAG tokens | Paired WCAG tokens |
| Spacing scale | `--spacing-bb-{0..96}` | `4px`–`96px` steps | Same |
| Radii | `--radius-bb-{sm,md,lg,xl,2xl,full}` | `8px`–`24px`, `999px` | Same |
| Elevation | `--shadow-bb-{xs,sm,md,lg,xl}` | Soft customer shadows | Same |
| Touch target min | `--bb-size-touchtarget` | `48px` | Same |
| Default input height | `--bb-size-input-default` | `56px` | Same |
| Typography | `--bb-font`, `--bb-type-*` | Inter (`:lang(en)`), Cairo (`:lang(ar)`) | Same |

## Component Catalog

Import everything from `@/components/dashboard`.

- **`DashboardShell`** (`shell.tsx`): Topbar, workspace pill, skip-to-content link, desktop inline-start sidebar (`>= 1024px`), and accessible mobile/tablet drawer (`< 1024px`, Escape closes and returns focus to menu toggle). Accepts `lang`, `dir`, and `theme` so `[data-theme="dark"]` and `:lang(ar)`/`:lang(en)` cascade cleanly.
- **`DataTable`** (`table.tsx`): Semantic `<table>` with `<caption>`, `<th scope="col">`, `<th scope="row">`, and optional `<tfoot>`. Wraps the table inside a keyboard-focusable `.tableScroll` region (`role="region"`, `tabIndex={0}`) so wide tables scroll internally without causing horizontal page overflow. Supports `wide`, `scrollHint` (phone-only), `priority: "primary" | "secondary"`, and optional `mobileStacked` cards on narrow viewports (`< 640px`).
- **`FilterBar` & `FilterField`** (`filters.tsx`): Responsive `<form role="search">` grid with `48px` touch-friendly inputs/selects and `Apply` / `Clear` actions using `Button` (`size="md"`).
- **`DetailGrid`** (`detail.tsx`): Responsive `<dl>` summary grid (1 column phone, 2 tablet, 3 desktop when `columns={3}`).
- **`StatusBadge`** (`detail.tsx`): Pill badge pairing status label text with semantic tone (`neutral`, `brand`, `success`, `warning`, `error`, `info`) and optional `Icon`. Never convey status by color alone.
- **`Money`** (`detail.tsx`): Preserves **exact server decimal strings** (for example `"142.50"`, `"-4.20"`, `"0.00"`). Renders with `dir="ltr"`, `unicode-bidi: isolate`, and `font-variant-numeric: tabular-nums`. Never converts to `Number` or calls `toFixed()`.
- **`LtrValue`** (`detail.tsx`): Isolates LTR references (`BB-2026-0412`), emails, phone numbers, and UTC/ISO timestamps inside Arabic RTL layouts using `dir="ltr"` and `unicode-bidi: isolate`.
- **`FormCard` & `FormField`** (`form.tsx`): Elevated Figma form card with `56px` input/select height (`--bb-size-input-default`), `noValidate` support for deterministic inline validation, and automatic `aria-invalid="true"` + `aria-describedby` linking hints and `role="alert"` error messages. Valid sibling fields remain untouched on error.
- **`ConfirmDialog`** (`dialog.tsx`): Native `<dialog>` modal (`showModal()`) with explicit Tab / Shift+Tab focus trap, Escape close, backdrop close, destructive/primary variants using `Button` (`size="md"`), and deterministic focus restoration to the trigger element (via `returnFocusRef` or captured `document.activeElement`).
- **Feedback components** (`feedback.tsx`):
  - `LoadingState`: `role="status"`, `aria-live="polite"`, `aria-busy="true"`, and reduced-motion-safe spinner + skeleton bars.
  - `EmptyState`: Centered icon badge, clear next action.
  - `AccessDeniedState`: `role="alert"`, optional LTR `code` (e.g. `403`).
  - `ErrorRetryState`: `role="alert"`, optional LTR `errorCode`, retry button via `Button variant="secondary" size="md"`.
  - `NoticeBanner`: Inline status banner (`info`, `success`, `warning`, `error`).
  - `ConflictBanner`: Warning-toned `role="alert"` banner for stale revision conflicts with reload action.

## RTL/LTR and Mixed-Direction Rules

- Use **logical CSS properties only**: `padding-inline`, `margin-inline`, `border-inline-start`, `border-inline-end`, `inset-inline-start`, `text-align: start | end`.
- Never hard-code `left`, `right`, `margin-left`, `padding-right`, or `border-left`.
- Wrap every order/settlement reference, ID, email, phone number, and timestamp in `<LtrValue>` (add `mono` for tabular IDs/timestamps).
- Wrap every monetary figure in `<Money value={serverString} currency={currency} />`. Never parse floats or round on the client.

## Focus, Keyboard, and Touch Targets

- Interactive buttons, nav links, drawer toggles, filter controls, and dialog actions meet `--bb-size-touchtarget` (`48px`). Default to `Button size="md"` (`48px`) or `size="lg"` (`56px`), not `size="sm"` (`40px`).
- Form inputs and selects use `--bb-size-input-default` (`56px`).
- All interactive elements use `2px solid var(--bb-border-focus)` on `:focus-visible` and preserve forced-colors outlines.
- `ConfirmDialog` traps Tab navigation inside the dialog, closes on Escape (when not busy), and returns focus to the trigger control. Destructive confirmations focus the cancel action first to avoid accidental submission.

## Responsive Breakpoints

- **Phone (`< 768px`, tested at `390×844`)**: Single-column grids, drawer navigation, full-width card padding, wide tables scroll inside `.tableScroll` with optional `scrollHint`.
- **Tablet (`>= 768px`, tested at `768×1024`)**: 2-column detail/form grids, auto-fit filter bar, spacious gutters.
- **Desktop (`>= 1024px`, tested at `1440×900`)**: Persistent `260px` inline-start sidebar, 3-column detail grid (`max-inline-size: 1280px`).
- **Rule**: `document.documentElement.scrollWidth <= window.innerWidth` at every breakpoint. Only `.tableScroll` may scroll horizontally.

## Do / Don't

- **Do** consume `var(--bb-*)` and `var(--spacing-bb-*)` tokens so both light and dark modes update automatically.
- **Don't** introduce hard-coded hex colors like `#ffffff` or `#ec0800` inside component CSS modules.
- **Do** pass raw decimal strings (`"12.50"`) to `<Money value={row.total} />`.
- **Don't** format money with `Number(row.total).toFixed(2)`.
- **Do** keep user-entered valid fields intact when another field fails validation.
- **Don't** clear the entire form or drop values on a 400 validation error.
- **Do** wrap wide tables in `<DataTable wide scrollHint={...} />`.
- **Don't** put `overflow-x: auto` on the page body or allow tables to push out the viewport.

## Verification

```bash
npx next typegen && npx tsc --noEmit
npm run lint
npm run build
npx playwright test e2e/dashboard-design-system.spec.ts
```
