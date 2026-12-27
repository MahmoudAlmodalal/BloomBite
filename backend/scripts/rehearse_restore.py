"""Run a PostgreSQL recovery exercise using only disposable loopback data."""

import argparse
import os
import re
import secrets
import subprocess
import sys
from contextlib import contextmanager
from pathlib import Path


def local_endpoint(published):
    match = re.fullmatch(r"127\.0\.0\.1:(\d{1,5})\n?", published)
    if not match or not 0 < int(match[1]) <= 65535:
        raise ValueError("Expected a PostgreSQL container published only on IPv4 loopback")
    return int(match[1])


def snapshot():
    from django.apps import apps

    return {
        model._meta.label: list(model.objects.order_by("pk").values())
        for model in apps.get_models()
        if model._meta.app_label in {"orders", "finance", "notifications", "push"}
    }


@contextmanager
def restored_copy():
    from django.conf import settings
    from django.db import connection

    config = connection.settings_dict
    source = config["NAME"]
    if (
        settings.DJANGO_ENV != "test"
        or not re.fullmatch(r"test_restore_[0-9a-f]{24}", source)
        or config["HOST"] != "127.0.0.1"
        or connection.in_atomic_block
    ):
        raise RuntimeError("Only an isolated, committed recovery fixture may be dumped")
    target = "recovered_" + secrets.token_hex(12)
    container = os.environ["BB_RECOVERY_CONTAINER"]

    def run(command, *args, data=None):
        return subprocess.check_output(
            ["docker", "exec", "-i", container, command, "-U", "postgres", *args],
            input=data,
            timeout=90,
        )

    original = snapshot()
    archive = run("pg_dump", "-Fc", source)
    run("createdb", target)
    try:
        run("pg_restore", "--exit-on-error", "--single-transaction", "-d", target, data=archive)
        connection.close()
        config["NAME"] = target
        with connection.cursor() as cursor:
            cursor.execute("SELECT current_database()")
            assert cursor.fetchone()[0] == target
        restored = snapshot()
        for table, rows in original.items():
            if restored[table] != rows:
                raise AssertionError(f"Restored {table} does not match original")
        yield {
            "backup_bytes": len(archive),
            "tables_verified": len(original),
            "rows": {key: len(value) for key, value in original.items() if value},
        }
    finally:
        connection.close()
        config["NAME"] = source
        run("dropdb", target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--container", required=True, help="Disposable PostgreSQL 16 container")
    args = parser.parse_args()
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", args.container):
        parser.error("Expected a simple Docker container name")
    port = local_endpoint(
        subprocess.check_output(
            ["docker", "port", args.container, "5432/tcp"], text=True, timeout=10
        )
    )
    case = Path(__file__).with_name("rehearse_restore_cases.py")
    env = dict(
        os.environ,
        DJANGO_ENV="test",
        DJANGO_SECRET_KEY=secrets.token_urlsafe(48),
        POSTGRES_HOST="127.0.0.1",
        POSTGRES_PORT=str(port),
        POSTGRES_DB="restore_" + secrets.token_hex(12),
        POSTGRES_USER="postgres",
        POSTGRES_PASSWORD=os.environ["POSTGRES_PASSWORD"],
        BB_RECOVERY_CONTAINER=args.container,
        PILOT_APPROVED="false",
        CASH_ON_DELIVERY_ENABLED="true",
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    )
    subprocess.run([sys.executable, "-m", "pytest", "-qs", str(case)], env=env, check=True)


if __name__ == "__main__":
    main()
