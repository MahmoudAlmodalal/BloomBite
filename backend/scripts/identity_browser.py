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

    if action == "seed-settlements":
        from django.http import JsonResponse

        from apps.finance.tests.test_settlements_contract import seed_settlements

        return JsonResponse(seed_settlements())
    if action == "seed-cash-reimbursements":
        from django.http import JsonResponse

        from apps.catalog.models import Restaurant
        from apps.finance.tests.fixtures import approve_terms_via_http, finance_staff_client
        from apps.finance.tests.journeys import deliver_order_via_http
        from apps.orders.models import Order
        from apps.orders.tests.test_expiry_and_console import _make_order

        active_settings = type("TestSettings", (), {})()
        paid = Order.objects.filter(restaurant__slug="cash-fixture", payment_status="paid").first()
        if paid is None:
            # The cross-client catalog fixture must keep its original menu prices.
            restaurant = Restaurant.objects.create(
                slug="cash-fixture", name_ar="مطعم النقد", name_en="Cash fixture",
                description_ar="طلبات نقدية", description_en="Cash orders", is_visible=True,
            )
            section = restaurant.sections.create(name_ar="وجبات", name_en="Meals", is_visible=True)
            section.items.create(
                name_ar="وجبة", name_en="Meal", description_ar="وجبة", description_en="Meal",
                price_amount="30.00", currency="ILS", is_visible=True,
            )
            client, _, grant = finance_staff_client("cash-fixture@example.test")
            approve_terms_via_http(
                client, grant, restaurant, currency="ILS", commission_basis="merchandise_subtotal",
                commission_rate_percent="10.00", delivery_responsibility="merchant",
                fee_allocation="delivery_owner", discount_funding="restaurant",
                rounding_policy="HALF_EVEN", effective_immediately=True,
                payout_evidence_ref="EVD-CASH-147",
            )
            result = deliver_order_via_http(active_settings, restaurant, price="30.00", fee="5.00")
            paid = Order.objects.get(pk=result["order"]["id"])
        unpaid = _make_order(paid.customer, paid.restaurant)
        return JsonResponse({
            "eligible_reference": paid.reference, "ineligible_reference": unpaid.reference,
        })
    if action == "seed-case-queue":
        from apps.support.tests.test_case_queue_contract import (
            _make_case,
            _make_customer,
            _make_order,
            _make_restaurant,
        )

        customer, _ = _make_customer("support-orders@example.test")
        other, _ = _make_customer("unrelated@example.test")
        restaurant = _make_restaurant()
        _make_case(customer, _make_order(customer, restaurant))
        _make_order(customer, restaurant)
        _make_order(other, restaurant)
        return HttpResponse(status=204)
    if action == "seed-order-actions":
        from django.http import JsonResponse

        from apps.orders.models import Trip
        from apps.orders.tests.test_expiry_and_console import (
            _make_order, _make_restaurant, _make_user,
        )
        from apps.orders.tests.test_order_search_contract import _attach_case

        tag = secrets.token_hex(5)
        restaurant = _make_restaurant(f"orders-{tag}", name_en="Cafe", name_ar="مقهى")
        customer = _make_user(f"customer-{tag}@example.test")
        preparing = _make_order(customer, restaurant, order_status="preparing")
        cash = _make_order(
            customer, restaurant, order_status="out_for_delivery", delivery_status="picked_up"
        )
        Trip.objects.create(order=cash, status=Trip.Status.PICKED_UP)
        reported = _make_order(
            customer, restaurant, order_status="delivery_review", delivery_status="picked_up"
        )
        case = _attach_case(reported, restaurant=restaurant, driver_user=_make_user(
            f"driver-{tag}@example.test"
        ))
        return JsonResponse({
            "cancellable_order_id": preparing.pk, "cash_order_id": cash.pk,
            "case_order_id": reported.pk, "case_id": case.pk,
        })
    if action == "seed-order-search":
        from decimal import Decimal

        from apps.orders.models import DeliveryCase
        from apps.orders.tests.test_expiry_and_console import (
            _make_order,
            _make_restaurant,
            _make_user,
        )
        from apps.orders.tests.test_order_search_contract import _attach_case

        if not DeliveryCase.objects.filter(details="Private delivery instructions").exists():
            restaurant = _make_restaurant("orders-bistro", name_en="Bistro", name_ar="بيسترو")
            customer = _make_user("orders-customer@example.test")
            order = _make_order(
                customer, restaurant, order_status="delivery_review", delivery_status="picked_up"
            )
            _attach_case(
                order, driver_user=_make_user("orders-driver@example.test"),
                restaurant=restaurant, reason=DeliveryCase.Reason.CASH,
                details="Private delivery instructions", cash_due=Decimal("35.00"),
                cash_offered=Decimal("20.00"),
            )
            _make_order(customer, restaurant, order_status="accepted")
        return HttpResponse(status=204)
    if action == "seed-visibility":
        from apps.catalog.models import Restaurant, RestaurantApplication

        restaurant, created = Restaurant.objects.get_or_create(
            slug="visibility-kitchen",
            defaults={"name_en": "Visibility Kitchen", "name_ar": "مطبخ الظهور",
                      "description_en": "Fresh meals", "description_ar": "وجبات طازجة"},
        )
        if created:
            RestaurantApplication.objects.create(
                restaurant=restaurant, state="approved", pending_publication=True,
                name_en=restaurant.name_en, name_ar=restaurant.name_ar,
                description_en="Fresh meals", description_ar="وجبات طازجة",
                email="visibility@example.test", phone="+970591234567",
            )
            section = restaurant.sections.create(name_en="Mains", name_ar="أطباق", is_visible=True)
            section.items.create(
                name_en="Soup", name_ar="حساء", price_amount="15.00", currency="ILS",
                description_en="Hot soup", description_ar="حساء ساخن", is_visible=True
            )
        return HttpResponse(status=204)
    if action == "seed-audit-history":
        from apps.accounts.models import OperatorEvent, User

        actor = User.objects.get(email="audit-admin@example.test")
        OperatorEvent.objects.bulk_create([
            OperatorEvent(
                operator_id=actor.pk, action="customer_lookup", status=404 if i % 2 else 200,
                reason="private@example.test +970599123456",
                before={"email": "leak-before@example.test", "password": "TopSecretPassword!"},
            )
            for i in range(40)
        ])
        return HttpResponse(status=204)
    if action == "seed-staff-admin":
        # The overview revocation exercise leaves this test grant suspended.
        # Start the staff filter exercise with its original empty suspended list.
        Grant.objects.filter(user__email="admin-revoked@example.test", role="platform").update(
            active=True
        )
        Grant.objects.filter(user__email="a-staff-target-fin@example.test").update(
            finance=True, support=False
        )
        return HttpResponse(status=204)
    if action in {"rollout-on", "rollout-off"}:
        settings.DASHBOARD_ROLLOUT_GROUPS = "onboarding" if action == "rollout-on" else ""
        return HttpResponse(status=204)
    if action in {"simulator-on", "simulator-off"}:
        settings.DASHBOARD_ROLLOUT_GROUPS = "payment_simulator" if action == "simulator-on" else ""
        return HttpResponse(status=204)
    if action in {"promotions-on", "promotions-off"}:
        settings.DASHBOARD_ROLLOUT_GROUPS = "promotions" if action == "promotions-on" else ""
        return HttpResponse(status=204)
    if action in {"pilot-on", "pilot-off"}:
        from django.http import JsonResponse

        from apps.delivery.models import DeliveryOption
        from apps.rollout.policy import area_for

        settings.PILOT_APPROVED = action == "pilot-on"
        option = DeliveryOption.objects.get(zone__restaurant__slug="quote-cafe")
        return JsonResponse(area_for(option))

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
            ("budget-reviewer", "operations"), ("budget-stale", "operations"),
            ("promo-agent", "operations"), ("pilot-admin", "can_manage"),
            ("budget-ar", "operations"), ("drafts-reviewer", "operations"),
            ("drafts-ar", "operations"), ("drafts-locked", "operations"),
            ("drafts-support", "support"), ("audit-admin", "can_manage"),
            ("audit-ar", "can_manage"), ("audit-ops", "operations"),
            ("lookup-support", "support"), ("lookup-support-ar", "support"),
            ("lookup-admin-only", "can_manage"), ("a-staff-admin-en", "can_manage"),
            ("staff-admin-ar", "can_manage"), ("staff-ops-only", "operations"),
            ("a-staff-target-fin", "finance"), ("a-staff-target-ops", "operations"),
            ("staff-revoke", "can_manage"),
            ("owners-reviewer", "can_manage"), ("owners-second", "can_manage"),
            ("owners-denied", "support"), ("visibility-reviewer", "can_manage"),
            ("visibility-denied", "support"),
            ("review-admin", "can_manage"), ("review-denied", "support"),
            ("case_queue-agent", "support"), ("case_queue-second", "support"),
            ("case_queue-ar", "support"), ("case_queue-restricted", "operations"),
            ("order_search-agent", "operations"), ("order_search-second", "operations"),
            ("order_actions-ops", "operations"), ("order_actions-support", "support"),
            ("order_search-restricted", "support"), ("review_reports-agent", "support"),
            ("review_reports-restricted", "finance"),
            ("dispatch-agent", "operations"), ("dispatch-restricted", "support"),
            ("roster-agent", "operations"), ("roster-restricted", "support"),
            ("reconciliation-agent", "operations"), ("reconciliation-restricted", "support"),
            ("refunds-agent", "finance"), ("refunds-restricted", "support"),
            ("refunds-second", "finance"),
            ("cash_reimbursements-agent", "finance"), ("cash_reimbursements-ar", "finance"),
            ("cash_reimbursements-restricted", "operations"),
            ("ledger_history-agent", "finance"), ("ledger_history-restricted", "operations"),
            ("terms-agent", "finance"), ("terms-restricted", "operations"),
            ("adjustments-agent", "finance"), ("adjustments-restricted", "operations"),
            ("settlement-accountant", "finance"),
            ("adjustments-second", "finance"),
            ("handovers-agent", "cashier"), ("handovers-restricted", "operations"),
            ("provider-agent", "provider_reconcile"), ("provider-restricted", "operations"),
            ("batches-agent", "settlement_prepare"), ("batches-restricted", "operations"),
            ("batches-reviewer", "settlement_review"), ("payouts-reviewer", "payout_reconcile"),
            ("payouts-agent", "payout_record"), ("payouts-restricted", "operations"),
            ("performance-agent", "can_manage"), ("performance-restricted", "operations"),
            ("investigation-agent", "support"), ("investigation-restricted", "operations"),
            ("escalations-agent", "support"), ("escalations-restricted", "operations"),
            ("finance_review-agent", "finance"), ("finance_review-restricted", "support"),
        ):
            arabic = name.endswith("-ar")
            person = User.objects.create(
                email=f"{name}@example.test", password=reviewer.password, is_verified=True,
                language="ar" if arabic else "en", theme="dark" if arabic else "light",
            )
            person.grants.create(role="platform", **{capability: True})
            if name == "pilot-admin":
                person.grants.create(role="customer")
        from apps.catalog.models import RestaurantApplication

        review_restaurant = Restaurant.objects.create(
            slug="review-kitchen", name_en="Review Kitchen", name_ar="مطبخ المراجعة",
            description_en="Fresh meals", description_ar="وجبات طازجة",
        )
        RestaurantApplication.objects.create(
            restaurant=review_restaurant, name_en="Review Kitchen", name_ar="مطبخ المراجعة",
            description_en="Fresh meals", description_ar="وجبات طازجة",
            email="review-listing-owner@example.test", phone="+970591234567",
        )
        review_restaurant.sections.create(
            name_en="Mains", name_ar="أطباق", is_visible=True
        ).items.create(
            name_en="Soup", name_ar="حساء", price_amount="15.00", currency="ILS",
            description_en="Hot soup", description_ar="حساء ساخن", is_visible=True
        )
        review_owner = User.objects.create(
            email="review-listing-owner@example.test", password=reviewer.password, is_verified=True,
            language="en",
        )
        review_owner.grants.create(role="restaurant", restaurant=review_restaurant, member_role="owner")
        for name, active in (("pat", True), ("suspended", False)):
            person = User.objects.create(
                email=f"{name}-lookup@example.test", is_verified=True, is_active=active,
                phone="+970599123490" if active else "", name="Pat Lookup",
            )
            person.grants.create(role="customer")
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
