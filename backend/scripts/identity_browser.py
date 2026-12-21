"""Serve a disposable PostgreSQL-backed Django API for Playwright only."""

import os
import secrets
import signal

import django
from django.conf import settings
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
    """Simulate external changes on the disposable server."""
    from apps.accounts.models import Grant, Invitation

    if request.method != "POST" or request.headers.get("Authorization") != (
        "Bearer " + os.environ["BB02_MAIL_KEY"]
    ):
        return HttpResponseNotFound()

    if action in {"rollout-on", "rollout-off"}:
        settings.DASHBOARD_ROLLOUT_GROUPS = "onboarding" if action == "rollout-on" else ""
        return HttpResponse(status=204)

    if action in {"payments-mixed", "payments-off", "quote-reset"}:
        settings.CASH_ON_DELIVERY_ENABLED = action != "payments-off"
        settings.PAYMENT_PROVIDER = "simulator" if action == "payments-mixed" else ""
        settings.PAYMENT_CURRENCY = "ILS"
        settings.PAYMENT_CREDENTIALS = "test-only"
        settings.PAYMENT_SANDBOX_APPROVED = True
        settings.APPLE_PAY_ROUTES = ["web"]
        if action != "quote-reset":
            return HttpResponse(status=204)

    if action == "expire":
        Invitation.objects.filter(email="driver@example.test").update(expires_at=timezone.now())
    elif action == "remove":
        Grant.objects.filter(user__email="employee@example.test", role="restaurant").update(
            active=False
        )
    elif action == "revoke-admin":
        Grant.objects.filter(user__email="admin-revoked@example.test", role="platform").update(
            active=False
        )
    elif action == "seed-onboarding-queue":
        from apps.catalog.models import Restaurant, RestaurantApplication

        for idx in range(30):
            slug = f"queue-draft-{idx:02d}"
            rest, created = Restaurant.objects.get_or_create(
                slug=slug,
                defaults={
                    "name_en": f"Queue Draft {idx:02d}",
                    "name_ar": f"مسودة قائمة {idx:02d}",
                    "description_en": f"Draft listing {idx:02d}",
                    "description_ar": f"وصف مسودة {idx:02d}",
                    "is_visible": False,
                },
            )
            if created:
                RestaurantApplication.objects.create(
                    restaurant=rest,
                    state="draft",
                    name_en=f"Queue Draft {idx:02d}",
                    name_ar=f"مسودة قائمة {idx:02d}",
                    description_en=f"Draft listing {idx:02d}",
                    description_ar=f"وصف مسودة {idx:02d}",
                    email=f"draft-{idx:02d}@example.test",
                    phone="+970599100001",
                )
        for idx in range(2):
            slug = f"queue-submitted-{idx:02d}"
            rest, created = Restaurant.objects.get_or_create(
                slug=slug,
                defaults={
                    "name_en": f"Queue Submitted {idx:02d}",
                    "name_ar": f"طلب مرسل {idx:02d}",
                    "description_en": f"Submitted listing {idx:02d}",
                    "description_ar": f"وصف طلب {idx:02d}",
                    "is_visible": False,
                },
            )
            if created:
                RestaurantApplication.objects.create(
                    restaurant=rest,
                    state="submitted",
                    name_en=f"Queue Submitted {idx:02d}",
                    name_ar=f"طلب مرسل {idx:02d}",
                    description_en=f"Submitted listing {idx:02d}",
                    description_ar=f"وصف طلب {idx:02d}",
                    email=f"submitted-{idx:02d}@example.test",
                    phone="+970599200002",
                )
    elif action == "disable-delivery":
        from apps.delivery.models import DeliveryZone

        zone = DeliveryZone.objects.get(restaurant__slug="other", name="Market")
        zone.options.update(enabled=False)
        zone.selected_mode = ""
        zone.revision += 1
        zone.save()
    elif action in {
        "quote-price",
        "quote-sold-out",
        "quote-coverage",
        "quote-reset",
        "quote-merchant",
    }:
        from apps.catalog.models import MenuItem, SoldOut
        from apps.delivery.models import DeliveryZone

        soup = MenuItem.objects.get(section__restaurant__slug="quote-cafe")
        zones = DeliveryZone.objects.filter(restaurant__slug="quote-cafe")
        if action == "quote-sold-out":
            SoldOut.objects.get_or_create(item=soup)
        elif action == "quote-coverage":
            zones.update(enabled=False)
        elif action == "quote-merchant":
            zones.get().options.update(mode="merchant")
            zones.update(selected_mode="merchant")
        else:
            soup.price_amount = "55.00" if action == "quote-price" else "51.25"
            soup.save()
            if action == "quote-reset":
                SoldOut.objects.filter(item=soup).delete()
                zones.get().options.update(mode="platform")
                zones.update(enabled=True, selected_mode="platform")
    else:
        return HttpResponseNotFound()
    return HttpResponse(status=204)


def delivery_fixtures(other):
    from apps.catalog.models import Restaurant
    from apps.delivery.models import DeliveryZone

    harbor = Restaurant.objects.get(slug="samboro-ramen")
    cafe = Restaurant.objects.create(
        slug="quote-cafe",
        sort_order=100,
        name_en="Quote Cafe",
        name_ar="مقهى",
        description_en="Lunch",
        description_ar="غداء",
        is_visible=True,
    )
    soups = cafe.sections.create(name_en="Soups", name_ar="شوربات", is_visible=True)
    soups.items.create(
        name_en="Lentil Soup",
        name_ar="شوربة عدس",
        description_en="Red lentils",
        description_ar="عدس أحمر",
        price_amount="51.25",
        currency="ILS",
        is_visible=True,
    )
    for restaurant, name, mode, fee, minimum in (
        (harbor, "Harbor", "platform", "8.50", "35.00"),
        (other, "Market", "", "8.50", "35.00"),
        (cafe, "Cafe", "platform", "5.00", "60.00"),
    ):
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
            fee=fee,
            minimum_subtotal=minimum,
            currency="ILS",
        )


def main():
    os.environ.update(
        DJANGO_SETTINGS_MODULE="config.settings",
        DJANGO_ENV="test",
        MERCHANT_DRIVERS_ENABLED="true",
        PLATFORM_DRIVERS_ENABLED="true",
        POSTGRES_DB="browser_" + secrets.token_hex(8),
        WEB_ORIGINS="http://127.0.0.1:3210",
        EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    )
    django.setup()
    from apps.accounts.models import User
    from apps.catalog.models import Restaurant
    from apps.delivery.models import Driver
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
            "quote@example.test",
            "cart@example.test",
            "cart2@example.test",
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
        operations = User.objects.create_user(
            "order-ops@example.test", os.environ["BB02_PASSWORD"], is_verified=True, language="en"
        )
        operations.grants.create(role="platform", operations=True)
        operations.grants.create(role="customer")
        owner = User.objects.create_user(
            "other-owner@example.test", os.environ["BB02_PASSWORD"], is_verified=True, language="en"
        )
        owner.grants.create(role="restaurant", restaurant=other, member_role="owner")
        delivery_fixtures(other)
        cafe = Restaurant.objects.get(slug="quote-cafe")
        for name, capability in (
            ("case-agent", "support"),
            ("case-peer", "support"),
            ("case-finance", "finance"),
            ("review-moderator", "support"),
            ("photo-moderator", "support"),
            ("review-finance", "finance"),
            ("investigation-finance", "finance"),
            ("refund-agent", "support"),
        ):
            staff = User.objects.create_user(
                f"{name}@example.test", os.environ["BB02_PASSWORD"], is_verified=True, language="en"
            )
            staff.grants.create(role="platform", **{capability: True})
        cafe_owner = User.objects.create_user(
            "review-owner@example.test", os.environ["BB02_PASSWORD"], is_verified=True, language="en"
        )
        cafe_owner.grants.create(role="restaurant", restaurant=cafe, member_role="owner")
        kitchen = User.objects.create_user(
            "quote-kitchen@example.test",
            os.environ["BB02_PASSWORD"],
            is_verified=True,
            language="en",
        )
        kitchen.grants.create(role="customer")
        kitchen.grants.create(
            role="restaurant",
            restaurant=cafe,
            member_role="kitchen",
        )
        manager = User.objects.create_user(
            "quote-manager@example.test",
            os.environ["BB02_PASSWORD"],
            is_verified=True,
            language="en",
        )
        manager.grants.create(
            role="restaurant",
            restaurant=cafe,
            member_role="manager",
        )
        for name, restaurant in (("Cafe rider", cafe), ("Platform rider", None)):
            rider = User.objects.create_user(
                name.split()[0].lower() + "-rider@example.test",
                os.environ["BB02_PASSWORD"],
                name=name,
                is_verified=True,
            )
            Driver.objects.create(
                grant=rider.grants.create(role="driver"),
                restaurant=restaurant,
                approved=True,
                available=True,
            )
        for email in ("dispatch@example.test", "cases@example.test"):
            dispatcher = User.objects.create_user(
                email, os.environ["BB02_PASSWORD"], is_verified=True, language="en"
            )
            dispatcher.grants.create(role="platform", operations=True)
        for name, capability in (
            ("budget-reviewer", "operations"),
            ("budget-stale", "operations"),
            ("budget-ar", "operations"),
        ):
            arabic = name.endswith("-ar")
            person = User.objects.create(
                email=f"{name}@example.test", password=reviewer.password, is_verified=True,
                language="ar" if arabic else "en", theme="dark" if arabic else "light",
            )
            person.grants.create(role="platform", **{capability: True})
        admin_overview = User.objects.create_user(
            "admin-overview@example.test",
            os.environ["BB02_PASSWORD"],
            is_verified=True,
            language="en",
            theme="light",
        )
        admin_overview.grants.create(role="platform", can_manage=True)
        admin_overview.grants.create(role="customer")
        admin_support = User.objects.create_user(
            "admin-support@example.test",
            os.environ["BB02_PASSWORD"],
            is_verified=True,
            language="ar",
            theme="dark",
        )
        admin_support.grants.create(role="platform", support=True)
        admin_support.grants.create(role="customer")
        admin_revoked = User.objects.create_user(
            "admin-revoked@example.test",
            os.environ["BB02_PASSWORD"],
            is_verified=True,
            language="en",
            theme="light",
        )
        admin_revoked.grants.create(role="platform", can_manage=True)
        admin_revoked.grants.create(role="customer")
        queue_reviewer = User.objects.create_user(
            "queue-reviewer@example.test",
            os.environ["BB02_PASSWORD"],
            is_verified=True,
            language="en",
            theme="light",
        )
        queue_reviewer.grants.create(role="platform", operations=True)
        queue_reviewer.grants.create(role="customer")
        queue_ar = User.objects.create_user(
            "queue-ar@example.test",
            os.environ["BB02_PASSWORD"],
            is_verified=True,
            language="ar",
            theme="dark",
        )
        queue_ar.grants.create(role="platform", operations=True)
        queue_ar.grants.create(role="customer")
        queue_support = User.objects.create_user(
            "queue-support@example.test",
            os.environ["BB02_PASSWORD"],
            is_verified=True,
            language="en",
            theme="light",
        )
        queue_support.grants.create(role="platform", support=True)
        queue_support.grants.create(role="customer")
        call_command("runserver", "127.0.0.1:3211", use_reloader=False)
    finally:
        connection.creation.destroy_test_db(verbosity=0)


if __name__ == "__main__":
    main()
