"""Run from backend with python -m scripts.rehearse_identity on local PostgreSQL."""

import os
import secrets
from uuid import uuid4

import django
import psycopg
from django.contrib.auth.hashers import make_password
from django.core.management import call_command
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import Client
from psycopg import sql


def snapshot(client):
    restaurants = "/api/v1/restaurants"
    responses = [client.get(url) for url in (restaurants, restaurants + "/samboro-ramen")]
    assert all(response.status_code == 200 for response in responses)
    return [response.json() for response in responses]


def exercise(client, expected, credentials=None):
    from apps.accounts.models import Grant, User

    legacy = credentials is not None
    if not legacy:
        credentials = {"email": "rehearsal@example.com", "password": secrets.token_urlsafe()}
        user = User.objects.create_user(**credentials, is_verified=True)
        Grant.objects.create(user=user, role="customer")
    assert snapshot(client) == expected
    auth = "/api/v1/auth/"
    for action, payload in (("login", credentials), ("logout", {})):
        token = client.get(auth + "csrf").json()["csrfToken"]
        response = client.post(
            auth + action, payload, content_type="application/json", HTTP_X_CSRFTOKEN=token
        )
        assert response.status_code == 200
        if legacy and action == "login":
            [grant] = response.json()["grants"]
            assert grant["role"] == "restaurant" and grant["member_role"] == "kitchen"
            assert grant["restaurant_name"] == "Hidden Cafe"
            assert not grant["can_manage"]
        assert snapshot(client) == expected
    assert client.get(auth + "session").status_code == 401


def seed_previous_release(baseline):
    from apps.catalog.services.seed import sample_menu

    # Reuse the deterministic menu data but only issue SQL against historical fields.
    targets = [("catalog", "0001_initial")]
    if baseline == "accounts":
        targets.append(("accounts", "0002_emailchallenge_deliver_after_and_more"))
    executor = MigrationExecutor(connection)
    apps = executor.migrate(targets).apps
    for sample in sample_menu():
        model = apps.get_model("catalog", sample._meta.model_name)
        values = {field.attname: getattr(sample, field.attname) for field in model._meta.fields}
        model.objects.create(**(values | {"is_visible": True}))
    hidden = apps.get_model("catalog", "Restaurant").objects.create(
        slug="hidden-cafe",
        name_ar="مقهى",
        name_en="Hidden Cafe",
        description_ar="تجريبي",
        description_en="Private listing",
    )
    if baseline == "accounts":
        credentials = {"email": "legacy@example.com", "password": secrets.token_urlsafe()}
        user = apps.get_model("accounts", "User").objects.create(
            email=credentials["email"],
            password=make_password(credentials["password"]),
            is_verified=True,
            language="en",
        )
        apps.get_model("accounts", "Grant").objects.create(
            user=user, role="restaurant", restaurant=hidden
        )
        return credentials


def rehearse(baseline):
    client = Client(HTTP_HOST="localhost", enforce_csrf_checks=True)
    credentials = seed_previous_release(baseline) if baseline != "fresh" else None
    if baseline == "accounts":
        # Reopen the migration graph after the initial onboarding release. The
        # following migrate must add grant revisions to already assigned staff.
        MigrationExecutor(connection).migrate([("accounts", "0003_onboarding")])
    call_command("migrate", verbosity=0)
    if baseline == "fresh":
        call_command("seed_catalog")
    assert client.get("/api/v1/restaurants/hidden-cafe").status_code == 404
    expected = snapshot(client)
    exercise(client, expected, credentials)
    return expected


def main():
    # Override before Django loads .env. Never run migrations against the configured DB.
    database = "bb_rehearsal_" + uuid4().hex
    os.environ.update(
        DJANGO_SETTINGS_MODULE="config.settings",
        DJANGO_ENV="test",
        POSTGRES_DB=database,
        DJANGO_ALLOWED_HOSTS="localhost",
    )
    django.setup()
    config = connection.settings_dict
    if config["NAME"] != database or config["HOST"] not in ("localhost", "127.0.0.1", "::1"):
        raise RuntimeError("Expected a disposable database on localhost")
    with psycopg.connect(
        host=config["HOST"],
        port=config["PORT"],
        dbname="postgres",
        user=config["USER"],
        password=config["PASSWORD"],
        autocommit=True,
    ) as admin:
        snapshots = []
        for baseline in ("fresh", "catalog", "accounts"):
            identifier = sql.Identifier(database)
            admin.execute(sql.SQL("CREATE DATABASE {}").format(identifier))
            try:
                snapshots.append(rehearse(baseline))
            finally:
                connection.close()
                admin.execute(sql.SQL("DROP DATABASE {}").format(identifier))
    assert snapshots[0] == snapshots[1] == snapshots[2]
    print("Fresh install and both upgrades preserved catalog visibility, menus and scoped access.")


if __name__ == "__main__":
    main()
