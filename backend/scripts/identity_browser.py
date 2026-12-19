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
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt


def stop(*_):
    raise SystemExit


def mailbox(request):
    # Only mounted in this loopback test process, outside the browser proxy.
    if request.headers.get("Authorization") == "Bearer " + os.environ["BB02_MAIL_KEY"]:
        for message in reversed(mail.outbox):
            if message.to == [request.GET.get("email")]:
                return HttpResponse(message.body, content_type="text/plain")
    return HttpResponseNotFound()


@csrf_exempt
def change_fixture(request, action):
    """Simulate elapsed invitation time or grant removal by an external operator."""
    from apps.accounts.models import Grant, Invitation

    if request.method != "POST" or request.headers.get("Authorization") != (
        "Bearer " + os.environ["BB02_MAIL_KEY"]
    ):
        return HttpResponseNotFound()
    if action == "expire":
        Invitation.objects.filter(email="driver@example.test").update(expires_at=timezone.now())
    elif action == "remove":
        Grant.objects.filter(user__email="employee@example.test", role="restaurant").update(
            active=False
        )
    elif action == "disable-delivery":
        from apps.delivery.models import DeliveryZone

        zone = DeliveryZone.objects.get(restaurant__slug="other", name="Market")
        zone.options.update(enabled=False)
        zone.selected_mode = ""
        zone.revision += 1
        zone.save()
    else:
        return HttpResponseNotFound()
    return HttpResponse(status=204)


def delivery_fixtures(other):
    from apps.catalog.models import Restaurant
    from apps.delivery.models import DeliveryZone

    harbor = Restaurant.objects.get(slug="samboro-ramen")
    for restaurant, name, mode in ((harbor, "Harbor", "platform"), (other, "Market", "")):
        zone = DeliveryZone.objects.create(
            restaurant=restaurant,
            name=name,
            south="31.0",
            north="32.0",
            west="34.0",
            east="35.0",
            priority=10,
            enabled=True,
            selected_mode=mode,
        )
        zone.options.create(
            mode=mode or "merchant",
            enabled=True,
            fee="8.50",
            minimum_subtotal="35.00",
            currency="ILS",
        )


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
    from apps.catalog.models import Restaurant
    from config.urls import urlpatterns

    urlpatterns.append(path("mailbox", mailbox))
    urlpatterns.append(path("fixtures/<str:action>", change_fixture))
    setup_test_environment()
    connection.creation.create_test_db(verbosity=0, autoclobber=False, serialize=False)
    try:
        signal.signal(signal.SIGTERM, stop)
        call_command("seed_catalog")
        if os.environ.get("BB_LIVE_FLUTTER") == "1":
            from apps.catalog.tests.conftest import _create_cafe

            _create_cafe(currency="ILS")
        samboro = Restaurant.objects.get(slug="samboro-ramen")
        for role in ("owner", "manager", "kitchen"):
            member = User.objects.create_user(
                f"menu-{role}@example.test",
                os.environ["BB02_PASSWORD"],
                is_verified=True,
                language="en",
            )
            member.grants.create(role="customer")
            member.grants.create(role="restaurant", restaurant=samboro, member_role=role)
        other = Restaurant.objects.create(
            slug="other",
            name_ar="آخر",
            name_en="Other",
            description_ar="آخر",
            description_en="Other",
        )
        for email in (
            os.environ["BB02_EMAIL"],
            os.environ["BB02_EMAIL2"],
            "closure@example.test",
            "checkout@example.test",
            "email-change@example.test",
            "operator@example.test",
            "employee@example.test",
        ):
            person = User.objects.create_user(
                email, os.environ["BB02_PASSWORD"], is_verified=True, language="en"
            )
            person.grants.create(role="customer")
            if email == "operator@example.test":
                person.grants.create(role="restaurant", restaurant=other)
        call_command("bootstrap_platform", "operator@example.test", operator="playwright")
        reviewer = User.objects.create_user(
            "onboarding@example.test", os.environ["BB02_PASSWORD"], is_verified=True, language="en"
        )
        reviewer.grants.create(role="platform", can_manage=True)
        reviewer.grants.create(role="customer")
        owner = User.objects.create_user(
            "other-owner@example.test", os.environ["BB02_PASSWORD"], is_verified=True, language="en"
        )
        owner.grants.create(role="restaurant", restaurant=other, member_role="owner")
        delivery_fixtures(other)
        call_command("runserver", "127.0.0.1:3211", use_reloader=False)
    finally:
        connection.creation.destroy_test_db(verbosity=0)


if __name__ == "__main__":
    main()
