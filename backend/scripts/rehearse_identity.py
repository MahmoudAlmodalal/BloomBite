"""Run from backend with python -m scripts.rehearse_identity on local PostgreSQL."""

import os
import secrets
from uuid import uuid4

import django
import psycopg
from django.core.management import call_command
from django.db import connection
from django.test import Client
from psycopg import sql


def snapshot(client):
    restaurants = "/api/v1/restaurants"
    responses = [client.get(url) for url in (restaurants, restaurants + "/samboro-ramen")]
    assert all(response.status_code == 200 for response in responses)
    return [response.json() for response in responses]


def exercise(client, expected):
    from apps.accounts.models import Grant, User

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
        assert snapshot(client) == expected
    assert client.get(auth + "session").status_code == 401


def rehearse(upgrade):
    client = Client(HTTP_HOST="localhost", enforce_csrf_checks=True)
    if upgrade:
        call_command("migrate", "catalog", "0001_initial", verbosity=0)
    else:
        call_command("migrate", verbosity=0)
    call_command("seed_catalog")
    expected = snapshot(client)
    if upgrade:
        call_command("migrate", verbosity=0)
    exercise(client, expected)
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
        for upgrade in (False, True):
            identifier = sql.Identifier(database)
            admin.execute(sql.SQL("CREATE DATABASE {}").format(identifier))
            try:
                snapshots.append(rehearse(upgrade))
            finally:
                connection.close()
                admin.execute(sql.SQL("DROP DATABASE {}").format(identifier))
    assert snapshots[0] == snapshots[1]
    print("Fresh install and seeded upgrade preserved catalog list and menu across login/logout.")


if __name__ == "__main__":
    main()
