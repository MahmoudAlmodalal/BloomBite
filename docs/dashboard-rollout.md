# Dashboard rollout and recovery

The restaurant queue and detail share one server-side switch. Set
`DASHBOARD_RESTAURANTS=next` on Next.js to select `/admin/restaurants`.
Unset, `legacy` and unknown values select `/api/v1/staff/console`.
Other console paths, downloads, native clients and workspace APIs stay on their
current routes. Give each future screen group its own switch and exact path
mapping after reviewing its methods, query fields and permissions.

This first deployment exercises the URL handoff. Both paths still serve the
Django console through the private web proxy. Keep production on legacy until
the Next.js replacement passes the parity checks below. No data migration or
session change is involved.

## Rehearse and enable

1. Build once with `npm run build`. Run `npm run test:catalog` and
   `npx playwright test -c playwright.identity.config.ts identity-onboarding`
   with the [identity test prerequisites](../README.md). The production test
   runs legacy on port 3210 and next on 3212 against one disposable Django
   database. Development mode skips the second server.
2. In staging, verify an operations user with MFA can filter by review state,
   paginate, open a restaurant and save a draft in both languages. Check that
   signed-out and wrong-workspace requests remain denied. Verify CSRF,
   revision conflicts, invitations, review actions and publication before
   approving a replacement. Check links from the account and other consoles.
3. Change the runtime setting and restart Next.js. Switch traffic atomically
   between pools or pin each session to one setting. Mixed settings on
   consecutive requests can cause a redirect loop. Check both bookmarks for
   at most one temporary redirect and one private, uncached Django read.
   Only a single valid restaurant UUID, state and positive page are carried.
   POSTs from either path go directly to the original handler once.

## Roll back and recover

Roll back on redirect loops, missing or stale drafts, changed access, repeated
writes, broken links or elevated errors. Stop writes and investigate immediately
if authorization or duplicate actions are suspect. Return traffic to the legacy
pool or unset the flag and restart all Next.js instances together. Keep the same
Django origin, cookies and database. Open the restaurant by ID with a fresh GET.
Avoid refreshing a POST result or resubmitting a timed-out form. Compare the
saved revision and audit history with the intended change before deciding
whether a new action is needed. Repeat the access and navigation checks before
resuming traffic. Re-enable only after reproducing and fixing the failure.

## Cutover

After parity sign-off and the rollback window, update inbound links, retire
`DASHBOARD_RESTAURANTS` and the temporary Django forwarding at the dashboard URL.
Keep a safe read redirect for old bookmarks. Drain old forms before retiring
the legacy POST handler. Remove the corresponding entries from
`backend/django_html_legacy_exceptions.yaml` with `accounts/console_queue.html`,
`console_detail.html` and `console_fields.html` when unused. Retain
`console_base.html` and its exception until the last dependent console migrates.
