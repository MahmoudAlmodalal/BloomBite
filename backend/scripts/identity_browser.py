"""Serve a disposable PostgreSQL-backed Django API for Playwright only."""

import os
import secrets
import signal

import django
from django.core import mail
from django.core.management import call_command
from django.db import connection
from django.http import HttpResponse, HttpResponseNotFound
from django.test.utils import setup_test_environment
from django.urls import path


def stop(*_):
    raise SystemExit


def mailbox(request):
    # Only mounted in this loopback test process, outside the browser proxy.
    if request.headers.get("Authorization") == "Bearer " + os.environ["BB02_MAIL_KEY"]:
        for message in reversed(mail.outbox):
            if message.to == [request.GET.get("email")]:
                return HttpResponse(message.body, content_type="text/plain")
    return HttpResponseNotFound()


def main():
    os.environ.update(
        DJANGO_SETTINGS_MODULE="config.settings",
        DJANGO_ENV="test",
        POSTGRES_DB="browser_" + secrets.token_hex(8),
        WEB_ORIGINS="http://127.0.0.1:3210",
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    )
    django.setup()
    from apps.accounts.models import User
    from config.urls import urlpatterns

    urlpatterns.append(path("mailbox", mailbox))
    setup_test_environment()
    connection.creation.create_test_db(verbosity=0, autoclobber=False, serialize=False)
    try:
        signal.signal(signal.SIGTERM, stop)
        call_command("seed_catalog")
        for email in (
            os.environ["BB02_EMAIL"],
            os.environ["BB02_EMAIL2"],
            "closure@example.test",
            "email-change@example.test",
            "operator@example.test",
            "employee@example.test",
        ):
            person = User.objects.create_user(
                email, os.environ["BB02_PASSWORD"], is_verified=True, language="en"
            )
            person.grants.create(role="customer")
        call_command("bootstrap_platform", "operator@example.test", operator="playwright")
        call_command("runserver", "127.0.0.1:3211", use_reloader=False)
    finally:
        connection.creation.destroy_test_db(verbosity=0)


if __name__ == "__main__":
    main()
