# BloomBite API

## Funded promotions

Keep `PROMOTIONS_ENABLED=false` until finance signs off on the funding rules,
delivery settlements and refund reconciliation. Apply the orders, finance
and promotions migrations before deploying the clients. Disabling the flag
removes discovery results and stops new redemptions. Existing order receipts
and settlement records retain their frozen funding.

Owners use `/api/v1/workspace/promotions/dashboard` in their selected restaurant
workspace. Staff with operations access and MFA review submissions at
`/api/v1/staff/console/promotions`. The console links to scheduling and usage
reports. Use the selected workspace's `grant_id` on scoped links and forms.
Run `expire_orders` regularly to close unanswered orders.

The public `/api/v1/promotions/coupons` and `/api/v1/promotions/banners`
endpoints accept `locale=ar` or `locale=en`. Recheck the banner by ID before
navigating. Supply one optional `coupon_code` to `POST /api/v1/account/quote`
and omit it to remove the offer. Requote when the address or cart changes.
On a stale quote, display the replacement total and review it again before
placing an order. Percentage discounts round half up to the cent and use
largest remainders to distribute cents across eligible lines in cart order.

Support and finance can look up a receipt at
`/api/v1/staff/console/promotions/orders?reference=BB-…`. For a partial refund
of a promoted order, enter the affected net amounts in the cash or electronic
refund form. For example, `[{"index":0,"amount":"3.50"},{"index":"fee","amount":"1.00"}]`
returns 4.50 across the first line and delivery. Retry a failed claim with
the same ID and allocations. A failed payout holds its balance until retried.
Refunds after acceptance do not reopen campaign availability.

Cash on delivery defaults to enabled only in development and test. Leave
`CASH_ON_DELIVERY_ENABLED` off elsewhere until cash collection and reconciliation
have been verified. Disabling it preserves receipt replay for existing orders.

The acceptance window defaults to 600 seconds. Set
`ORDER_ACCEPTANCE_TIMEOUT_SECONDS` to change it for new orders. Schedule
`uv run --locked python manage.py expire_orders` periodically from `backend/`
to expire unanswered orders even when nobody opens the queue. Repeating
the command is safe.

## Checkout payment methods

Apply the orders migration with `uv run --locked python manage.py migrate` and
deploy Django before updating the clients. A successful
`POST /api/v1/account/quote/review` returns `payment_methods` in the signed
review. Clients disable **Place order** if this list is empty or missing.
Cash uses `cash_on_delivery` and follows `CASH_ON_DELIVERY_ENABLED`.

Clients that pass the local Apple Pay capability check may include
`apple_pay_route` with the quote ID. The server accepts `web` for browser
sessions and `ios` for native sessions. It returns the route only when
`apple_pay` is offered. A capability check does not authorize a payment.

Order placement rechecks the reviewed method against the current currency,
session and configuration. HTTP 409 with `cash_unavailable` or
`payment_unavailable` leaves the cart intact. Review again for updated methods.
An identical retry of a committed order still returns the original receipt.

There is no live provider. Only isolated tests with `DJANGO_ENV=test` can use
`PAYMENT_PROVIDER=simulator`. They must set `PAYMENT_CURRENCY` to the quote
currency, supply dummy `PAYMENT_CREDENTIALS` and set
`PAYMENT_SANDBOX_APPROVED=true` to offer `electronic`. Apple Pay additionally
requires the matching route in the comma-separated `APPLE_PAY_ROUTES` list
(empty by default). The simulator moves no real money.

### Hosted checkout and recovery

Open the receipt's temporary `payment_url` for hosted authorization. Keep that
URL private. On return or after interruption, POST `{}` to
`/api/v1/account/orders/<id>/payment` and read the returned `order`. Only
server confirmation releases an eligible order. The simulator's **Delay**
records a capture without a callback. **Timeout** leaves the result unknown.
**Approve** and **Decline** publish a definitive result. After failure, send
an offered `payment_method` and a new `submission_key` to that same endpoint.
Reuse the key on network retries. The order reference stays the same.

When GET `/api/v1/account/payment-methods` reports support, electronic checkout
can include `save_method: true` or an existing `saved_method_id`. The simulator
has one test instrument per customer. DELETE the method by appending its ID
to that endpoint. Receipts and history expose customer-safe `returns`.

### Staff payment review

Use an MFA-verified platform session. In **Payments**, support can search by
order reference. Operations can recheck unresolved outcomes with evidence
and a resolution. In **Refunds**, finance staff enter a unique claim,
order reference, amount, reason and evidence. Retry the exact claim after
a lost response. Pending and failed claims reserve their amounts. The
simulator captures immediately, so automatic reversals refund the remaining
balance. **Cash reimbursements** records physical payouts separately. Verify
the actual collection and payout evidence before marking a claim complete.

### External sandbox acceptance

No external provider has been validated. Leave production electronic methods
off. Before enabling a future integration, record the approved provider and
currency, sandbox environment, client versions and reviewer. Use test accounts
on both web and Flutter to check approval, decline, abandoned return, delayed
confirmation, retries and supported wallet routes. Compare redacted provider
ledger entries with the customer receipt and kitchen queue. Verify one
charge and one release, late reversal with zero net charge, timeout recovery,
and concurrent refunds capped at collection. Retain masked references,
timestamps and totals only. Simulator results cannot grant sandbox approval.

## Dispatch queues

Acceptance records one unassigned trip in the order transaction. The migration
also creates trips for existing accepted, preparing and ready orders awaiting
delivery. Coverage changes leave each order’s checkout mode intact.

Each queue uses its fleet’s rollout switch. Both default to off. Enable the
required fleets in the backend environment and restart Django.

- `PLATFORM_DRIVERS_ENABLED` lets MFA-verified operations staff and admins open
  **Staff console → Dispatch** at `/api/v1/staff/console/dispatch`.
- `MERCHANT_DRIVERS_ENABLED` lets owners and managers see **Merchant dispatch**
  in their selected restaurant workspace. The workspace reads
  `GET /api/v1/workspace/dispatch?grant_id=<active grant>`.

Turning a queue off blocks reads and preserves trips for later rollout.
Both queues refresh every 15 seconds and list ready orders first. A trip remains
visible during a cancellation request until operations cancels the order.

### Offering and reassigning trips

Run migrations before enabling dispatch. In either queue, select an available
driver and choose **Offer trip**. Offers last two minutes. You can offer the
same trip to multiple drivers. Acceptance locks the order, checks the roster,
availability, fleet switch and deadline again, assigns the trip and withdraws
competing offers. A declined or expired offer leaves the trip open for dispatch.
The queue and driver app check expiry on refresh. The existing `expire_orders`
command also records expired offers when nobody is online.

Before pickup, **Withdraw** ends a pending offer and **Release** returns an
assignment to dispatch. **Release and offer** releases the current assignment
and sends a new offer in one transaction. The replacement must accept.
Operations cancellation ends any pending offers and active assignment.

Both dispatch URLs accept POST with `grant_id`, `trip_id` and `action`. Use
`driver_id` from the queue for `offer`, the current `offer_id` for `withdraw`
or `release`, and both IDs for `reassign`. The staff console uses a CSRF-protected
form and the restaurant workspace sends JSON.

The driver availability response includes `trips` with current offers and
assignments for this driver. POST JSON to `/api/v1/delivery/offers` with
`grant_id`, `offer_id` and `action` (`accept` or `decline`). Refresh the driver
view after a conflict. No customer address or contact details are included.

### Restaurant pickup

Run `uv run --locked python manage.py migrate` before rolling out pickup.
At acceptance, the kitchen can include a `pickup_address` of up to 240
characters. Only the assigned driver receives it in the trip list. When
the order is ready and assigned, the kitchen queue shows a six-digit
`pickup_code` for that assignment. Check the order reference and give the code
to the assigned driver at handoff. Reassignment invalidates the old offer.
The kitchen refreshes every 15 seconds while a ready order is visible.

POST JSON to `/api/v1/delivery/pickup` with the driver's `grant_id`, the
accepted `offer_id` and the six digits as a string in `code`. Five wrong codes
pause attempts for one minute. A successful response returns `picked_up` in
`status` and `out_for_delivery` in `order_status`. After a disconnect, refresh
the driver's trips or retry the same request. A retry on the collected
assignment returns the same result without another timeline entry.
Availability affects new offers only. The driver must still be approved
and in the order's enabled fleet.

After pickup, dispatch cannot release or reassign the trip. To cancel an
order already with a driver, operations must review the updated order,
acknowledge pickup and supply a reason in the cancellation form.

### Delivery and cash collection

Apply the orders migration with `uv run --locked python manage.py migrate`
before updating the clients. After pickup the driver sees either
`prepaid: true` or a two-decimal `cash_due` string and `currency`. Only the
customer's order detail endpoint returns the six-digit `delivery_code` while
the order is out for delivery. Ask the customer for it at handoff.

POST JSON to `/api/v1/delivery/complete` with `grant_id`, the accepted
`offer_id` and the customer's `code` as a string. For cash orders include
`cash_collected` as a decimal string such as `"35.00"`. Omit that field
entirely for prepaid orders. Five incorrect codes pause attempts for one minute.

For a short payment, MFA-verified operations staff can open **Staff console →
Orders → Cash exceptions after pickup**, select the order reference and
authorize a lower amount with a reason. This waives the difference once,
preserves the original order total and records the operator. Have the driver
refresh before collecting the approved amount. Drivers cannot set exceptions.

Completion stores the proof digest, assignment and collection evidence in
one transaction with the delivered event, marks payment settled and removes
the trip from active work. An identical retry returns the original delivered
status. A concurrent conflict can return HTTP 409. Refresh before retrying
and never collect cash twice.

### Active delivery tracking

Run `uv run --locked python manage.py migrate` before rolling out the driver
and customer clients. The assigned driver gets the destination and attempt
number from `GET /api/v1/delivery/driver` after pickup. With permission,
POST JSON to `/api/v1/delivery/location` with `grant_id`, `offer_id`, `attempt`,
numeric `latitude` and `longitude`, and the device fix time in `recorded_at`
(ISO 8601 with a time zone). Keep device clocks synchronized. Discard stale
readings and refresh the assignment on conflict. Never queue offline fixes.

The customer's order detail includes `driver_location` only while the
assignment is active and the latest confirmed fix is under 60 seconds old.
Only one fix is stored per assignment. A report, cancellation or completion
removes it. During review, both clients can still follow confirmed order
events. A retry requires a fresh reading for the new attempt.

### Delivery exceptions

After pickup the assigned driver can POST JSON to `/api/v1/delivery/cases`
with `grant_id`, `offer_id`, the integer `attempt` from the driver trip,
`reason` and `details` (1–500 characters). Choose `unreachable`,
`failed_handoff` or `cash_discrepancy`. For the last option include
`cash_offered` as a decimal string, including `"0.00"` if no cash was
offered. This records evidence only. Replaying the same report on the
assignment returns the original `case_id`. Refresh after a 409 conflict.

The order moves to `delivery_review` while the trip remains picked up.
The driver cannot complete it and the customer no longer sees a handoff code.
MFA-verified operations staff review reports in **Staff console → Orders →
Delivery exceptions**. Check the evidence and any cancellation request,
choose a decision, give a reason and acknowledge pickup. Decisions and
evidence remain in the operations timeline. Customers and restaurants see
the status changes only. A repeated identical decision has no further effect.

- Retry permits another attempt with a fresh customer code. Refresh both
  devices. A shortfall can be approved once at the reported amount. Both
  parties see the approved amount, and the original receipt total is preserved.
  Collection still requires the exact amount and a verified handoff.
- Failure and cancellation end the assignment and revoke driver access.
  Outstanding cash becomes `uncollected`. Cancellation starts a reversal on
  a captured electronic order. Failure alone leaves the charge for review.

## API

Django 5.2 and Django REST Framework serve the [v1 catalog contract](../docs/backend/API.md).
Both clients use the anonymous catalog GETs. The preview cart stays separate.
See [Menu publishing and kitchen controls](../docs/backend/Menus.md) for draft publication, product details, media hosting and availability.
See [accounts and scoped access](../docs/backend/Identity.md) for registration, email delivery, client configuration and staff setup.

## Driver rosters and availability

Run migrations, then invite a driver from the managing platform account.
Existing driver grants and newly accepted invitations start pending. In
**Staff console → Drivers** (`/api/v1/staff/console/drivers`), an MFA-verified
platform operator with operations or management access can approve another
driver for the platform or one restaurant. Filter by roster or open the
restaurant's **Restaurant drivers** link. Suspension and reassignment revoke
driver sessions and reset availability. Other workspaces keep their sessions.
The audit log records roster changes.

Both rollout switches default to false. Enable `PLATFORM_DRIVERS_ENABLED` and
`MERCHANT_DRIVERS_ENABLED` independently in the backend environment and
restart Django. A paused fleet still allows approved drivers to save their
availability. For dispatch, use `Driver.objects.eligible_for(mode, restaurant_id)`
with the order's frozen delivery mode and restaurant. A platform driver can
serve platform orders across restaurants. Merchant drivers can serve only
merchant orders for their assigned restaurant.

The [driver app](../mobile/README.md#driver-app) sends `"workspace": "driver"`
with the usual browser or native login credentials. Only an approved grant
can start that workspace. GET `/api/v1/delivery/driver?grant_id=<id>` reads
the current fleet, availability, rollout state and eligibility. POST JSON
`{"grant_id": 42, "available": true}` to `/api/v1/delivery/driver` with the
selected grant ID to change availability. Both calls recheck the session and
approval and return the same fields.

## Local setup

Use Python 3.12, uv and Docker Compose v2 or later. Run these commands from the repository root on first setup.

```sh
cd backend
cp -n .env.example .env
uv sync --locked
docker compose up -d --wait db
uv run --locked python manage.py migrate
uv run --locked python manage.py runserver 127.0.0.1:8000
```

The example credentials are only for a private local environment. Keep the backend environment file separate from Next.js. PostgreSQL listens on loopback port 55432. Set `POSTGRES_PORT` or `BLOOMBITE_SUBNET` in the local environment file if the port or Docker subnet conflicts. The default subnet is `10.237.16.0/28`. Changing the password after database initialization also requires updating the PostgreSQL role.

On later starts, start the database, apply pending migrations and run the server. Stop the server with Ctrl+C and use `docker compose down` to stop PostgreSQL while keeping its volume.

For Flutter Web, set `CATALOG_CORS_ALLOWED_ORIGINS` in `backend/.env` to the browser's exact origins, comma separated, then restart Django. For example, use `http://localhost:7357,http://127.0.0.1:7357` for a fixed local port. Leave it empty to disable cross-origin reads. Only simple anonymous catalog GETs receive CORS headers, including error responses. Keep custom request headers and credentials off. `DJANGO_ALLOWED_HOSTS` separately names the API server hosts.

## Verify the catalog before and after seeding

Leave the server running. Open a second terminal at the repository root.

```sh
cd backend
curl -i http://127.0.0.1:8000/health/ready
curl -i http://127.0.0.1:8000/api/v1/restaurants
```

On a fresh database, both requests return HTTP 200. Readiness reports `{"ready": true}` and the list returns `{"items":[]}`. If PostgreSQL is unavailable, readiness returns HTTP 503 with `{"ready": false}`. An existing database may already contain restaurants.

To load the optional sample, run these commands in the second terminal with the server still running.

```sh
uv run --locked python manage.py seed_catalog
curl -i http://127.0.0.1:8000/api/v1/restaurants
curl -i http://127.0.0.1:8000/api/v1/restaurants/samboro-ramen
```

The fresh catalog now lists Samboro Ramen with a stable UUID and Arabic and English names and descriptions. Its menu contains Ramen and Sides with four dishes. Prices are decimal strings in ILS for this sample.

Both catalog routes are anonymous and read-only. Use the exact URLs without trailing slashes. Responses include `Cache-Control: no-store`. Documented GET errors include an `error.request_id` UUID that matches the catalog log. Write attempts return HTTP 405 with a `detail` message. The request UUID for a 405 appears only in the catalog log.

The seed command accepts only `DJANGO_ENV=development` or `test`. A fresh run creates seven records. Run it again and expect `Created 0 catalog records.` It inserts only missing records and preserves edits to names, prices, ordering and visibility.

The whole run rolls back if the Samboro slug and restaurant UUID disagree, a sample section UUID belongs to another restaurant, or a sample dish UUID belongs to another section. Moving a dish between Ramen and Sides also triggers this check. Resolve the conflict in your development data or use a fresh isolated database.

## Verify menu edits and visibility

From `backend/`, run these tests with PostgreSQL running. They use an isolated test database and Django's HTTP test client, so your development menu stays intact.

```sh
uv run --locked pytest -q apps/catalog/tests/services/test_seed.py \
  apps/catalog/tests/api/test_catalog.py::test_list_and_bilingual_menu \
  apps/catalog/tests/api/test_catalog.py::test_committed_edits_and_visibility
```

### Exercise both clients with isolated live data

From `backend/`, run the same test interactively. It starts a temporary server at `http://127.0.0.1:8001` and uses a disposable PostgreSQL database named `test_bloombite_walkthrough`. Reserve that database name for this test. Set both client API origins to the temporary server and run Flutter Web at `http://localhost:7357`.

```sh
CATALOG_CORS_ALLOWED_ORIGINS=http://localhost:7357 \
  CATALOG_WALKTHROUGH=1 POSTGRES_DB=bloombite_walkthrough \
  uv run --locked pytest -qs --liveserver=127.0.0.1:8001 \
  apps/catalog/tests/api/test_catalog.py::test_committed_edits_and_visibility
```

Press Enter at each prompt after checking both clients. Refresh the web page and reopen the Flutter screen to see each committed change.

1. Only Samboro Ramen appears.
2. The list shows Samboro followed by Olive Cafe. Open `samboro-ramen` for Chicken Ramen at `49.00` ILS and `olive-cafe` for Mint Tea at `2.50` ILS. Olive Cafe exists only in tests.
3. The same dish UUID now has the English name New Chicken Ramen and price `51.25` ILS. Its Arabic name stays the same.
4. Chicken Ramen disappears while Spicy Miso Ramen stays visible.
5. Only Olive Cafe remains. The old Samboro link returns `404 restaurant_not_found`.
6. Samboro and the original dish return at `49.00` ILS. Press Enter again to stop the server and remove the test database.

## Checks

Run these from the backend directory with PostgreSQL running. The local database role can create the isolated test database. Tests recreate and remove it automatically.

```sh
uv run --locked python manage.py check
uv run --locked python manage.py makemigrations --check --dry-run
uv run --locked pytest -q
uv run --locked ruff check
uv run --locked ruff format --check
```

The suite validates OpenAPI 3.1 and the Markdown examples, checks HTTP responses against the schemas, and exercises price edits, visibility and concurrent publication. To change the database schema, run `uv run --locked python manage.py makemigrations catalog`, review the migration, then run `uv run --locked python manage.py migrate`.

## Settlement operations

Apply migrations before starting the API. In the MFA-protected staff console, assign
finance, cashier, provider reconciliation, settlement preparation, settlement review,
payout recording and payout reconciliation separately. New permissions default to off.

1. Finance approves dated terms and signs off on payout evidence before checkout.
   Checkouts without an applicable agreement still work. Their deliveries remain
   visible as exceptions and cannot enter a payout. No production rate is seeded.
2. Delivery posts the frozen allocation once. A cashier verifies cash against each
   order. A provider reviewer imports the payment and refund records and resolves
   discrepancies with evidence. An unresolved refund or payment review blocks payout.
3. Prepare a batch for one restaurant or driver, one currency and a UTC period.
   The start is inclusive and the end exclusive. A second person approves or returns
   it. If a new hold or refund invalidates an unpaid approval, return that batch
   for correction. Negative balances carry forward until covered by earnings.
4. Record a completed external transfer with its unique reference and evidence.
   Another person checks the amount against the external statement. The application
   never sends funds. Late refunds appear as linked corrections in a subsequent batch.

Owners and managers can download CSV from Restaurant statements. The driver workspace
groups deliveries by UTC calendar day and shows earnings and unremitted cash separately.
Platform administrators can compare restaurant balances under Financial performance.

## Django product HTML

Build new pages under `src/app` in Next.js. Use the dashboard or payment route
group for those screens and keep permissions, validation and JSON endpoints in
Django. See [the migration plan](https://github.com/MahmoudAlmodalal/BloomBite/issues/121).

From `backend/`, run `uv run --locked python scripts/check_django_html.py`.
The guard checks template files and Python rendering calls against
`django_html_legacy_exceptions.yaml`. CI also compares the list with the base
revision. When retiring a screen, delete its entry along with its HTML. Keep
shared fragments until their last consumer migrates. A changed template or
rendering call fails the check even if its file name stays the same.
