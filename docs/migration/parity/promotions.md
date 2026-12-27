# Promotions, usage and banners (#121, #163)

Enable the `promotions` group with `DASHBOARD_ROLLOUT_GROUPS` to send authorized HTML GET navigations to the Next.js dashboard. Omit the group to roll back or add `legacy=1` to the authorized legacy URL for a single view. Existing form POSTs stay on Django. The new dashboard reads and writes JSON through the same-origin proxy.

| Legacy path under `/api/v1` | Next.js destination | JSON contract under `/api/v1` |
| --- | --- | --- |
| `workspace/promotions/dashboard` | `/workspace/promotions` | `workspace/promotions/board` |
| `workspace/promotions/monitor` | `/workspace/promotions?view=usage` | `workspace/promotions/board?view=usage` |
| `staff/console/promotions` | `/admin/promotions` | `staff/promotions` |
| `staff/console/promotions/usage` | `/admin/promotions?view=usage` | `staff/promotions?view=usage` |
| `staff/console/banners` | `/admin/banners` | `staff/banners` |

- The campaign queue keeps status, page and campaign UUID. Usage keeps the selected campaign UUID and shows reserved and consumed totals, remaining funds and limits. Grant IDs are resolved from the active session after navigation.
- Restaurant owners create and revise offers and submit drafts for review. They can target managed restaurants and eligible items. Platform operations staff with MFA review version history, approve, reject with a reason, pause or resume campaigns. Revision conflicts require reloading the latest state.
- Platform operations staff can schedule bilingual banners, preview HTTPS media, change the destination and toggle visibility. Updates and toggles require the timestamp of the version inspected. If a write outcome is unknown, reload before deciding whether to take another action.
- Test the HTTP contracts, permission denials, stale writes and fallback with `pytest apps/promotions/tests` against disposable PostgreSQL. Run `npx playwright test -c playwright.identity.config.ts identity-promotions` to check the owner-to-reviewer journey and legacy link behavior. Existing customer and native campaign APIs are unchanged.
