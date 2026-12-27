"""Read-only deployment preflight. Never echo configuration values."""

import os
import stat
import sys
from pathlib import Path
from urllib.parse import urlsplit

import django
from django.core.management import call_command
from django.core.validators import validate_email
from django.db import connection


def require(condition, area):
    if not condition:
        sys.exit(f"Deployment blocked. Check {area}.")


def main():
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    django.setup()
    from config.readiness import configured
    from django.conf import settings

    require(settings.DJANGO_ENV in {"staging", "production"}, "stage")
    require(configured(), "origins, transport, delivery data or payment settings")
    require(
        settings.SECURE_PROXY_SSL_HEADER and settings.SECURE_SSL_REDIRECT, "TLS proxy"
    )
    require(settings.SECURE_HSTS_SECONDS > 0, "HSTS")
    require(
        not settings.PAYMENT_PROVIDER and not settings.PAYMENT_CREDENTIALS,
        "cash-only policy",
    )
    require(
        settings.EMAIL_HOST not in {"", "localhost", "127.0.0.1"}
        and settings.EMAIL_USE_TLS
        and settings.EMAIL_HOST_USER
        and settings.EMAIL_HOST_PASSWORD
        and settings.EMAIL_BACKEND == "django.core.mail.backends.smtp.EmailBackend",
        "SMTP",
    )
    validate_email(settings.DEFAULT_FROM_EMAIL)
    require(not settings.DEFAULT_FROM_EMAIL.endswith("@localhost"), "sender domain")
    receiver = urlsplit(os.environ["BB_MONITOR_RECEIVER"])
    require(
        receiver.scheme == "https"
        and receiver.hostname
        and receiver.username is None
        and not receiver.fragment,
        "monitor receiver",
    )
    sample = Path(os.environ["BB_CHECKOUT_TELEMETRY"])
    require(
        sample.is_file()
        and not sample.is_symlink()
        and stat.S_IMODE(sample.stat().st_mode) == 0o600
        and os.access(sample, os.R_OK | os.W_OK),
        "checkout telemetry permissions",
    )
    require(os.environ.get("PGSSLMODE") == "verify-full", "PostgreSQL TLS")
    call_command("check", deploy=True)
    with connection.cursor() as cursor:
        cursor.execute("SELECT ssl FROM pg_stat_ssl WHERE pid = pg_backend_pid()")
        require(cursor.fetchone() == (True,), "database TLS session")
    print("Preflight passed. Check migrations and verify external delivery separately.")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # noqa: BLE001 - never print driver errors containing credentials
        sys.exit(
            f"Deployment blocked ({type(exc).__name__}). Review private configuration."
        )
