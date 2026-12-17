# BloomBite catalog API

Django 5.2 and Django REST Framework serve the [v1 catalog contract](../docs/backend/API.md).
The Next.js and Flutter previews still use their own sample data.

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

The detail request first shows Chicken Ramen at `49.00` ILS. After a committed edit, the next request shows `51.25` ILS with the same dish UUID. Hiding the dish leaves Spicy Miso Ramen visible. Restoring the dish brings back the edited price. Hiding Samboro removes it from the list and returns `404 restaurant_not_found` on the detail route. Restoring it brings back the listing and the edited menu.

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
