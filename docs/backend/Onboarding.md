# Restaurant onboarding and operations

## Upgrade and verification

Back up PostgreSQL and pause management writes during the upgrade. In the backend directory, run `uv sync --locked`, then `uv run python manage.py migrate`. Deploy the matching web build and Django release together. Keep the [identity service and mail configuration](Identity.md) in place. Point the Next.js identity and catalog origins at the same installation.

Catalog migration 0002 copies the last visible data into approved applications and makes hidden records private drafts. UUIDs, slugs, sort order and menus remain unchanged. Existing listings may show missing contact details until their next review. Accounts migration 0003 restricts older restaurant grants and invitations to kitchen access. Managing platform grants retain operations access. Other staff need explicit permissions.

Apply through accounts 0004 and catalog 0003 for stale permission checks and protected application records. From the backend directory, run `uv run python -m scripts.rehearse_identity` against local PostgreSQL to compare a fresh installation with a catalog-only upgrade and an accounts upgrade. The script creates disposable databases. Check anonymous list and menu responses after upgrading. Restore the backup with the previous release for rollback. Incomplete new drafts cannot meet the old nonblank database constraints.

## Operator guide

1. Follow the [first administrator procedure](Platform.md). Sign in through Account, select Platform and complete authenticator verification. Open **Staff console**. The browser uses the same session and CSRF cookies. A restaurant assignment alone cannot access staff pages.
2. Create a draft with a unique permanent slug. Open its detail page to invite an owner by email. The recipient has 24 hours to register with the invitation or accept it in Account. An operator can complete setup before an owner joins.
3. The owner selects the restaurant in Account. Save Arabic and English names and descriptions, contact phone and email, then submit for review. An operator can also save and submit the profile. Contact fields stay private.
4. In the queue, review the submitted version. Enter a reason when returning or approving it. The owner can correct returned fields and resubmit. Publication is a separate action. Editing an approved profile starts another review while the last published menu and listing remain visible.
5. Supply a reason to unpublish, suspend or restore. Suspension immediately hides the listing and direct link. Operators retain the record and can inspect setup and ownership. Restoration restores prior visibility unless the listing was unpublished during suspension. Check the next list and menu GET after a change.
6. To transfer ownership, invite the replacement and wait for acceptance before removing the former owner. Operations can invite an existing kitchen worker or manager to accept ownership. Promotion signs that person out for fresh authentication. Removing, suspending or closing the last active owner is blocked for each restaurant.
7. To switch a team member between kitchen and manager roles, remove their assignment and send a new invitation. If they have no other active assignments, they can use **Join with invitation** with their current password and the new code. This preserves their verified account.

The setup panel reports missing owners, incomplete profiles, hidden or missing dishes and unavailable services. The listing check in `ordering_eligible` rejects hidden or suspended restaurants. No live ordering or fulfillment service exists yet. Future order placement must recheck eligibility when accepting a new order. The demo checkout creates no orders.

## Platform permissions

| Permission | Access |
| --- | --- |
| Administrator | Operations, platform staff permissions and suspension, audit history, invitations and existing session controls |
| Operations | Restaurant queue, profile, owner assignment, review and visibility |
| Support | Exact customer ID or email lookup with masked contact details |
| Finance | Reserved for future finance features |

Invite platform staff from Account. After acceptance, assign permissions under **Staff** and record a reason. Permission changes and platform suspension revoke current sessions. Restoring a platform grant requires fresh sign-in and MFA. Platform suspension preserves unrelated grants. Account suspension from Account disables the entire identity. Keep another active administrator available before deactivating an administrator.

The audit page shows timestamps, actor and target IDs, actions, status, reasons and redacted changes. Keep credentials and personal information out of reasons. Customer queries are submitted by POST and their raw values are excluded from the history.

## Private HTTP interfaces

Use the [session and CSRF contract](Identity.md). Paths are relative to `/api/v1/`. Send the selected `grant_id` in the query for workspace reads and in the JSON body for writes. Use `X-Identity-ID` for browser identity checks. The server derives the restaurant from the active membership. Discard private state on session or scope rejection. Reload after a 409 conflict and check the latest state before retrying.

| Route | Behavior |
| --- | --- |
| GET `workspace/profile` | Owner profile and progress, or manager progress only. Includes the current revision, review state, feedback, publication intent, pending publication, suspension and warnings. |
| POST `workspace/profile` | Owner saves the expected `revision` and changes to `name_ar`, `name_en`, `description_ar`, `description_en`, `phone` and `email`. |
| POST `workspace/submit` | Owner submits a complete saved revision using `revision`. |
| GET `workspace/team` | Owner reads active member grant IDs, revisions, emails and member roles. |
| POST `workspace/team/invite` | Owner sends `email` and `member_role` of manager or kitchen. |
| POST `workspace/team/remove` | Owner supplies `member_id` and the selected member's `revision` as `member_revision`. A stale removal cannot revoke a replacement assignment. |

Kitchen members can see their assignment and member count. Session grants add `member_role`, `operations`, `support` and `finance` alongside the existing role and `can_manage` fields. The Django console serves HTML under `staff/console` with `/admin`, `/support` and `/audit` subpages. Public catalog responses remain unchanged.
