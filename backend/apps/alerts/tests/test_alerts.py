from datetime import timedelta
from uuid import uuid4

import pytest
from django.test import Client
from django.urls import include, path
from django.utils import timezone

from apps.accounts.models import User
from apps.catalog.models import Restaurant
from apps.delivery.models import Driver
from apps.notifications.models import InboxEntry, NotificationEvent
from apps.orders.models import Order, OrderEvent, Trip, TripOffer

urlpatterns = [
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/", include("apps.alerts.urls")),
    path("api/v1/", include("apps.orders.urls")),
]

pytestmark = [pytest.mark.django_db, pytest.mark.urls(__name__)]

KITCHEN_ALERTS_URL = "/api/v1/workspace/alerts"
KITCHEN_OPEN_URL = "/api/v1/workspace/alerts/open"
DRIVER_ALERTS_URL = "/api/v1/delivery/alerts"
DRIVER_OPEN_URL = "/api/v1/delivery/alerts/open"


def _make_restaurant(slug, name_en=None, name_ar=None):
    return Restaurant.objects.create(
        slug=slug,
        name_en=name_en or slug.replace("-", " ").title(),
        name_ar=name_ar or "مطعم ألفا",
        description_en="Test restaurant",
        description_ar="وصف تجريبي",
    )


def _make_user(email, *, language="en", password="secret password"):
    return User.objects.create_user(
        email=email, password=password, is_verified=True, language=language
    )


def _native_session(user, grant, *, workspace=None, password="secret password"):
    client = Client()
    payload = {"email": user.email, "password": password}
    if workspace:
        payload["workspace"] = workspace
    resp = client.post("/api/v1/auth/native-login", payload, content_type="application/json")
    assert resp.status_code == 200, resp.content
    headers = {"HTTP_AUTHORIZATION": f"Bearer {resp.json()['token']}"}
    if not workspace:
        sel = client.post(
            "/api/v1/workspace/select",
            {"grant_id": grant.pk},
            content_type="application/json",
            **headers,
        )
        assert sel.status_code == 200, sel.content
    return client, headers


def _make_order(
    customer,
    restaurant,
    *,
    payment_method="cash_on_delivery",
    order_status="awaiting_acceptance",
    delivery_status="pending",
    payment_status="cash_due",
    acceptance_deadline_at=None,
    notes="Secret note",
):
    token = uuid4().hex
    if acceptance_deadline_at is None and order_status == "awaiting_acceptance":
        acceptance_deadline_at = timezone.now() + timedelta(minutes=10)
    return Order.objects.create(
        customer=customer,
        restaurant=restaurant,
        submission_key=f"sub-{token}",
        request_fingerprint=token.ljust(64, "0")[:64],
        quote_digest=uuid4().hex + uuid4().hex,
        payment_method=payment_method,
        order_status=order_status,
        delivery_status=delivery_status,
        payment_status=payment_status,
        notes=notes,
        restaurant_name={"en": restaurant.name_en, "ar": restaurant.name_ar},
        restaurant_slug=restaurant.slug,
        lines=[
            {
                "restaurant_id": str(restaurant.pk),
                "restaurant_slug": restaurant.slug,
                "item_id": str(uuid4()),
                "quantity": 2,
                "name": {"en": "Lentil Soup", "ar": "شوربة عدس"},
                "amount": "40.00",
                "currency": "ILS",
            }
        ],
        destination={
            "name": "Home",
            "address": "12 Secret Market St",
            "instructions": "Gate 7",
            "latitude": 31.5,
            "longitude": 34.5,
        },
        fulfillment_mode="platform",
        subtotal="40.00",
        fee="5.00",
        discount="0.00",
        total="45.00",
        minimum_subtotal="20.00",
        currency="ILS",
        acceptance_deadline_at=acceptance_deadline_at,
    )


def test_kitchen_alerts_scope_localization_dedupe_and_no_inbox_entries():
    customer = _make_user("cust@example.test")
    alpha = _make_restaurant("alpha-kitchen", name_en="Alpha Kitchen", name_ar="مطبخ ألفا")
    beta = _make_restaurant("beta-kitchen", name_en="Beta Kitchen", name_ar="مطبخ بيتا")

    alpha_kitchen_user = _make_user("alpha-k@example.test", language="en")
    alpha_kitchen_grant = alpha_kitchen_user.grants.create(
        role="restaurant", restaurant=alpha, member_role="kitchen"
    )
    alpha_owner_user = _make_user("alpha-o@example.test", language="ar")
    alpha_owner_grant = alpha_owner_user.grants.create(
        role="restaurant", restaurant=alpha, member_role="owner"
    )
    beta_user = _make_user("beta@example.test", language="en")
    beta_grant = beta_user.grants.create(role="restaurant", restaurant=beta, member_role="kitchen")
    customer_grant = customer.grants.create(role="customer")

    committed = _make_order(customer, alpha)
    # Repeated order events for the same committed order must not duplicate alerts.
    for _ in range(2):
        OrderEvent.objects.create(
            order=committed,
            event_type="placed",
            from_status="",
            to_status="awaiting_acceptance",
            actor=customer,
            actor_role="customer",
        )
    # Unreleased, expired, and already-accepted orders must not emit incoming alerts.
    _make_order(
        customer,
        alpha,
        payment_method="electronic",
        order_status="awaiting_payment",
        payment_status="pending_payment",
    )
    _make_order(
        customer,
        alpha,
        acceptance_deadline_at=timezone.now() - timedelta(seconds=1),
    )
    _make_order(customer, alpha, order_status="accepted")
    beta_order = _make_order(customer, beta)

    kitchen_client, kitchen_headers = _native_session(alpha_kitchen_user, alpha_kitchen_grant)
    owner_client, owner_headers = _native_session(alpha_owner_user, alpha_owner_grant)
    beta_client, beta_headers = _native_session(beta_user, beta_grant)
    cust_client, cust_headers = _native_session(customer, customer_grant)

    en_resp = kitchen_client.get(
        KITCHEN_ALERTS_URL, {"grant_id": alpha_kitchen_grant.pk}, **kitchen_headers
    )
    assert en_resp.status_code == 200
    assert "no-store" in en_resp.headers["Cache-Control"]
    en_alerts = en_resp.json()["alerts"]
    assert len(en_alerts) == 1
    assert en_alerts[0]["id"] == f"new-order:{committed.pk}"
    assert en_alerts[0]["order_id"] == str(committed.pk)
    assert en_alerts[0]["kind"] == "new_order"
    assert en_alerts[0]["reference"] == committed.reference
    assert f"New order {committed.reference}" in en_alerts[0]["title"]
    assert "awaiting acceptance" in en_alerts[0]["message"]
    assert "12 Secret Market St" not in str(en_alerts)
    assert "cust@example.test" not in str(en_alerts)

    # Repeated poll yields the exact same single alert key.
    repeat = kitchen_client.get(
        KITCHEN_ALERTS_URL, {"grant_id": alpha_kitchen_grant.pk}, **kitchen_headers
    )
    assert [a["id"] for a in repeat.json()["alerts"]] == [f"new-order:{committed.pk}"]

    # Arabic localization follows user's language (and explicit locale param).
    ar_resp = owner_client.get(
        KITCHEN_ALERTS_URL, {"grant_id": alpha_owner_grant.pk}, **owner_headers
    )
    assert ar_resp.status_code == 200
    ar_alerts = ar_resp.json()["alerts"]
    assert len(ar_alerts) == 1
    assert f"طلب جديد {committed.reference}" in ar_alerts[0]["title"]
    assert "بانتظار القبول" in ar_alerts[0]["message"]

    # Cross-restaurant isolation: Beta only sees Beta's order.
    beta_resp = beta_client.get(KITCHEN_ALERTS_URL, {"grant_id": beta_grant.pk}, **beta_headers)
    assert [a["order_id"] for a in beta_resp.json()["alerts"]] == [str(beta_order.pk)]

    # Wrong grant_id, customer grant, and unauthenticated calls are denied.
    assert (
        kitchen_client.get(
            KITCHEN_ALERTS_URL, {"grant_id": beta_grant.pk}, **kitchen_headers
        ).status_code
        == 403
    )
    assert (
        cust_client.get(
            KITCHEN_ALERTS_URL, {"grant_id": customer_grant.pk}, **cust_headers
        ).status_code
        == 403
    )
    assert Client().get(KITCHEN_ALERTS_URL, {"grant_id": alpha_kitchen_grant.pk}).status_code == 401

    # Query validation rejects unknown params and invalid locale.
    assert (
        kitchen_client.get(
            KITCHEN_ALERTS_URL,
            {"grant_id": alpha_kitchen_grant.pk, "locale": "fr"},
            **kitchen_headers,
        ).status_code
        == 400
    )
    assert (
        kitchen_client.get(
            KITCHEN_ALERTS_URL,
            {"grant_id": alpha_kitchen_grant.pk, "extra": "1"},
            **kitchen_headers,
        ).status_code
        == 400
    )

    # No customer inbox entries or notification events created.
    assert InboxEntry.objects.count() == 0
    assert NotificationEvent.objects.count() == 0


def test_open_kitchen_alert_rechecks_access_status_and_expiry():
    customer = _make_user("cust-open@example.test")
    alpha = _make_restaurant("alpha-open", name_en="Alpha Open", name_ar="مطبخ ألفا")
    beta = _make_restaurant("beta-open", name_en="Beta Open", name_ar="مطبخ بيتا")

    alpha_user = _make_user("alpha-open-k@example.test", language="en")
    alpha_grant = alpha_user.grants.create(
        role="restaurant", restaurant=alpha, member_role="kitchen"
    )
    beta_user = _make_user("beta-open-k@example.test", language="en")
    beta_grant = beta_user.grants.create(role="restaurant", restaurant=beta, member_role="kitchen")

    awaiting = _make_order(customer, alpha)
    accepted = _make_order(customer, alpha, order_status="accepted")
    expired = _make_order(
        customer,
        alpha,
        acceptance_deadline_at=timezone.now() - timedelta(seconds=5),
    )
    unreleased = _make_order(
        customer,
        alpha,
        payment_method="electronic",
        order_status="awaiting_payment",
        payment_status="pending_payment",
    )

    alpha_client, alpha_headers = _native_session(alpha_user, alpha_grant)
    beta_client, beta_headers = _native_session(beta_user, beta_grant)

    ok_resp = alpha_client.get(
        KITCHEN_OPEN_URL,
        {"grant_id": alpha_grant.pk, "order_id": str(awaiting.pk), "locale": "ar"},
        **alpha_headers,
    )
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["actionable"] is True
    assert body["order"]["id"] == str(awaiting.pk)
    assert f"طلب جديد {awaiting.reference}" in body["alert"]["title"]

    # Already updated order opens with current state and actionable=False.
    done_resp = alpha_client.get(
        KITCHEN_OPEN_URL,
        {"grant_id": alpha_grant.pk, "order_id": str(accepted.pk), "locale": "en"},
        **alpha_headers,
    )
    assert done_resp.status_code == 200
    assert done_resp.json()["actionable"] is False
    assert done_resp.json()["order"]["order_status"] == "accepted"
    assert "accepted" in done_resp.json()["alert"]["message"].lower()

    # Expired awaiting order cannot be acted on.
    exp_resp = alpha_client.get(
        KITCHEN_OPEN_URL,
        {"grant_id": alpha_grant.pk, "order_id": str(expired.pk)},
        **alpha_headers,
    )
    assert exp_resp.status_code == 409
    assert exp_resp.json() == {
        "error": "order_expired",
        "order_status": "expired",
        "actionable": False,
    }

    # Unreleased order and cross-restaurant order both return 404.
    assert (
        alpha_client.get(
            KITCHEN_OPEN_URL,
            {"grant_id": alpha_grant.pk, "order_id": str(unreleased.pk)},
            **alpha_headers,
        ).status_code
        == 404
    )
    assert (
        beta_client.get(
            KITCHEN_OPEN_URL,
            {"grant_id": beta_grant.pk, "order_id": str(awaiting.pk)},
            **beta_headers,
        ).status_code
        == 404
    )

    # Invalid UUID and missing order_id return 400.
    assert (
        alpha_client.get(
            KITCHEN_OPEN_URL,
            {"grant_id": alpha_grant.pk, "order_id": "not-a-uuid"},
            **alpha_headers,
        ).status_code
        == 400
    )
    assert (
        alpha_client.get(KITCHEN_OPEN_URL, {"grant_id": alpha_grant.pk}, **alpha_headers).status_code
        == 400
    )

    # Deactivated grant revokes access immediately.
    alpha_grant.active = False
    alpha_grant.save(update_fields=["active"])
    assert (
        alpha_client.get(
            KITCHEN_OPEN_URL,
            {"grant_id": alpha_grant.pk, "order_id": str(awaiting.pk)},
            **alpha_headers,
        ).status_code
        in (401, 403)
    )


def _make_driver(email, restaurant=None, *, language="en", available=True, approved=True):
    user = _make_user(email, language=language)
    user.name = email.split("@")[0]
    user.save(update_fields=["name"])
    grant = user.grants.create(role="driver")
    driver = Driver.objects.create(
        grant=grant, restaurant=restaurant, approved=approved, available=available
    )
    if not approved:
        return driver, None, None
    client, headers = _native_session(user, grant, workspace="driver")
    return driver, client, headers


def _make_offer(
    trip, driver, offered_by, *, status=TripOffer.Status.OFFERED, expires_in=timedelta(minutes=2)
):
    return TripOffer.objects.create(
        trip=trip,
        driver=driver,
        grant_revision=driver.grant.revision,
        offered_by=offered_by,
        status=status,
        expires_at=timezone.now() + expires_in,
    )


def test_driver_alerts_scope_localization_dedupe_and_eligibility(settings):
    settings.PLATFORM_DRIVERS_ENABLED = True
    settings.MERCHANT_DRIVERS_ENABLED = True

    customer = _make_user("cust-drv@example.test")
    alpha = _make_restaurant("alpha-drv", name_en="Alpha Cafe", name_ar="مقهى ألفا")
    beta = _make_restaurant("beta-drv", name_en="Beta Cafe", name_ar="مقهى بيتا")
    dispatcher = _make_user("ops-drv@example.test")

    order = _make_order(customer, alpha, order_status="ready")
    order.fulfillment_mode = "merchant"
    order.save(update_fields=["fulfillment_mode"])
    trip = Trip.objects.create(order=order, pickup_address="Alpha Rear Door")

    driver_a, client_a, headers_a = _make_driver("drv-a@example.test", alpha, language="en")
    driver_b, client_b, headers_b = _make_driver("drv-b@example.test", alpha, language="ar")
    other_drv, other_client, other_headers = _make_driver("drv-o@example.test", beta, language="en")
    plat_drv, plat_client, plat_headers = _make_driver("drv-p@example.test", None, language="en")

    offer = _make_offer(trip, driver_a, dispatcher)

    resp_a = client_a.get(DRIVER_ALERTS_URL, {"grant_id": driver_a.grant_id}, **headers_a)
    assert resp_a.status_code == 200
    assert "no-store" in resp_a.headers["Cache-Control"]
    alerts_a = resp_a.json()["alerts"]
    assert len(alerts_a) == 1
    assert alerts_a[0]["id"] == f"trip-offer:{offer.pk}"
    assert alerts_a[0]["kind"] == "trip_offer"
    assert alerts_a[0]["offer_id"] == str(offer.pk)
    assert alerts_a[0]["reference"] == order.reference
    assert "Alpha Cafe" in alerts_a[0]["message"]
    assert "12 Secret Market St" not in str(alerts_a)
    assert "cust-drv@example.test" not in str(alerts_a)

    # Arabic localization via explicit locale param.
    ar_resp = client_a.get(
        DRIVER_ALERTS_URL, {"grant_id": driver_a.grant_id, "locale": "ar"}, **headers_a
    )
    assert f"عرض رحلة {order.reference}" in ar_resp.json()["alerts"][0]["title"]
    assert "مقهى ألفا" in ar_resp.json()["alerts"][0]["message"]

    # Repeated poll keeps the exact same unique alert id.
    repeat = client_a.get(DRIVER_ALERTS_URL, {"grant_id": driver_a.grant_id}, **headers_a)
    assert [a["id"] for a in repeat.json()["alerts"]] == [f"trip-offer:{offer.pk}"]

    # Other drivers (same restaurant, other restaurant, platform) receive no alert.
    assert (
        client_b.get(DRIVER_ALERTS_URL, {"grant_id": driver_b.grant_id}, **headers_b).json()[
            "alerts"
        ]
        == []
    )
    assert (
        other_client.get(
            DRIVER_ALERTS_URL, {"grant_id": other_drv.grant_id}, **other_headers
        ).json()["alerts"]
        == []
    )
    assert (
        plat_client.get(DRIVER_ALERTS_URL, {"grant_id": plat_drv.grant_id}, **plat_headers).json()[
            "alerts"
        ]
        == []
    )

    # Turning availability off suppresses offer alerts.
    driver_a.available = False
    driver_a.save(update_fields=["available"])
    assert (
        client_a.get(DRIVER_ALERTS_URL, {"grant_id": driver_a.grant_id}, **headers_a).json()[
            "alerts"
        ]
        == []
    )
    driver_a.available = True
    driver_a.save(update_fields=["available"])

    # Disabling fleet suppresses offer alerts.
    settings.MERCHANT_DRIVERS_ENABLED = False
    assert (
        client_a.get(DRIVER_ALERTS_URL, {"grant_id": driver_a.grant_id}, **headers_a).json()[
            "alerts"
        ]
        == []
    )
    settings.MERCHANT_DRIVERS_ENABLED = True

    # Grant revision bump hides old offer alerts.
    driver_a.grant.revision += 1
    driver_a.grant.save(update_fields=["revision"])
    assert (
        client_a.get(DRIVER_ALERTS_URL, {"grant_id": driver_a.grant_id}, **headers_a).json()[
            "alerts"
        ]
        == []
    )

    # No customer inbox entries or notification events created.
    assert InboxEntry.objects.count() == 0
    assert NotificationEvent.objects.count() == 0


def test_open_driver_alert_rejects_expired_reassigned_and_cross_driver(settings):
    settings.PLATFORM_DRIVERS_ENABLED = True
    settings.MERCHANT_DRIVERS_ENABLED = True

    customer = _make_user("cust-drv-open@example.test")
    alpha = _make_restaurant("alpha-drv-open", name_en="Alpha Cafe", name_ar="مقهى ألفا")
    beta = _make_restaurant("beta-drv-open", name_en="Beta Cafe", name_ar="مقهى بيتا")

    manager = _make_user("mgr-drv-open@example.test")
    manager_grant = manager.grants.create(role="restaurant", restaurant=alpha, member_role="manager")
    manager_client, manager_headers = _native_session(manager, manager_grant)

    order = _make_order(customer, alpha, order_status="ready")
    order.fulfillment_mode = "merchant"
    order.save(update_fields=["fulfillment_mode"])
    trip = Trip.objects.create(order=order, pickup_address="Side door")

    driver_a, client_a, headers_a = _make_driver("da@example.test", alpha, language="en")
    driver_b, client_b, headers_b = _make_driver("db@example.test", alpha, language="ar")
    other_drv, other_client, other_headers = _make_driver("do@example.test", beta, language="en")

    # Dispatch offers trip to driver A.
    offer_resp = manager_client.post(
        "/api/v1/workspace/dispatch",
        {
            "grant_id": manager_grant.pk,
            "trip_id": str(trip.pk),
            "action": "offer",
            "driver_id": driver_a.pk,
        },
        content_type="application/json",
        **manager_headers,
    )
    assert offer_resp.status_code == 200
    offer_a = TripOffer.objects.get(trip=trip, driver=driver_a)

    # Driver A can open the alert with safe trip fields and actionable=True.
    open_a = client_a.get(
        DRIVER_OPEN_URL,
        {"grant_id": driver_a.grant_id, "offer_id": str(offer_a.pk)},
        **headers_a,
    )
    assert open_a.status_code == 200
    body_a = open_a.json()
    assert body_a["actionable"] is True
    assert body_a["trip"]["offer_id"] == str(offer_a.pk)
    assert body_a["trip"]["reference"] == order.reference
    assert "12 Secret Market St" not in str(body_a)

    # Cross-driver and cross-restaurant drivers get 404 (no leakage).
    assert (
        client_b.get(
            DRIVER_OPEN_URL,
            {"grant_id": driver_b.grant_id, "offer_id": str(offer_a.pk)},
            **headers_b,
        ).status_code
        == 404
    )
    assert (
        other_client.get(
            DRIVER_OPEN_URL,
            {"grant_id": other_drv.grant_id, "offer_id": str(offer_a.pk)},
            **other_headers,
        ).status_code
        == 404
    )

    # Driver A accepts, then dispatcher reassigns the trip to driver B.
    accept_a = client_a.post(
        "/api/v1/delivery/offers",
        {"grant_id": driver_a.grant_id, "offer_id": str(offer_a.pk), "action": "accept"},
        content_type="application/json",
        **headers_a,
    )
    assert accept_a.status_code == 200
    reassign = manager_client.post(
        "/api/v1/workspace/dispatch",
        {
            "grant_id": manager_grant.pk,
            "trip_id": str(trip.pk),
            "offer_id": str(offer_a.pk),
            "action": "reassign",
            "driver_id": driver_b.pk,
        },
        content_type="application/json",
        **manager_headers,
    )
    assert reassign.status_code == 200

    # Driver A sees no active alerts and cannot open or act on the reassigned offer.
    assert (
        client_a.get(DRIVER_ALERTS_URL, {"grant_id": driver_a.grant_id}, **headers_a).json()[
            "alerts"
        ]
        == []
    )
    stale_a = client_a.get(
        DRIVER_OPEN_URL,
        {"grant_id": driver_a.grant_id, "offer_id": str(offer_a.pk)},
        **headers_a,
    )
    assert stale_a.status_code == 409
    assert stale_a.json() == {
        "error": "offer_unavailable",
        "reason": "released",
        "status": "released",
        "actionable": False,
    }
    assert "driver_b" not in stale_a.content.decode()
    assert (
        client_a.post(
            "/api/v1/delivery/offers",
            {"grant_id": driver_a.grant_id, "offer_id": str(offer_a.pk), "action": "accept"},
            content_type="application/json",
            **headers_a,
        ).status_code
        == 409
    )

    # Driver B sees the new offer alert localized in Arabic and opens it cleanly.
    alerts_b = client_b.get(DRIVER_ALERTS_URL, {"grant_id": driver_b.grant_id}, **headers_b).json()[
        "alerts"
    ]
    assert len(alerts_b) == 1
    offer_b_id = alerts_b[0]["offer_id"]
    assert offer_b_id != str(offer_a.pk)
    assert f"عرض رحلة {order.reference}" in alerts_b[0]["title"]
    open_b = client_b.get(
        DRIVER_OPEN_URL,
        {"grant_id": driver_b.grant_id, "offer_id": offer_b_id},
        **headers_b,
    )
    assert open_b.status_code == 200
    assert open_b.json()["actionable"] is True

    # Availability off / fleet disabled block opening offer B.
    driver_b.available = False
    driver_b.save(update_fields=["available"])
    unavail = client_b.get(
        DRIVER_OPEN_URL,
        {"grant_id": driver_b.grant_id, "offer_id": offer_b_id},
        **headers_b,
    )
    assert unavail.status_code == 409
    assert unavail.json()["reason"] == "driver_unavailable"
    driver_b.available = True
    driver_b.save(update_fields=["available"])

    settings.MERCHANT_DRIVERS_ENABLED = False
    fleet_off = client_b.get(
        DRIVER_OPEN_URL,
        {"grant_id": driver_b.grant_id, "offer_id": offer_b_id},
        **headers_b,
    )
    assert fleet_off.status_code == 409
    assert fleet_off.json()["reason"] == "fleet_disabled"
    settings.MERCHANT_DRIVERS_ENABLED = True

    # Expired offer returns 409 offer_expired.
    TripOffer.objects.filter(pk=offer_b_id).update(
        expires_at=timezone.now() - timedelta(seconds=10)
    )
    expired_b = client_b.get(
        DRIVER_OPEN_URL,
        {"grant_id": driver_b.grant_id, "offer_id": offer_b_id},
        **headers_b,
    )
    assert expired_b.status_code == 409
    assert expired_b.json() == {
        "error": "offer_expired",
        "reason": "expired",
        "status": "expired",
        "actionable": False,
    }

    # Invalid UUID and wrong query params return 400; wrong grant returns 403.
    assert (
        client_b.get(
            DRIVER_OPEN_URL,
            {"grant_id": driver_b.grant_id, "offer_id": "bad"},
            **headers_b,
        ).status_code
        == 400
    )
    assert (
        client_b.get(
            DRIVER_OPEN_URL,
            {"grant_id": driver_a.grant_id, "offer_id": offer_b_id},
            **headers_b,
        ).status_code
        == 403
    )

    # Suspending an existing driver blocks both list and open endpoints.
    driver_b.available = False
    driver_b.approved = False
    driver_b.save(update_fields=["available", "approved"])
    assert (
        client_b.get(DRIVER_ALERTS_URL, {"grant_id": driver_b.grant_id}, **headers_b).status_code
        == 403
    )
    assert (
        client_b.get(
            DRIVER_OPEN_URL,
            {"grant_id": driver_b.grant_id, "offer_id": offer_b_id},
            **headers_b,
        ).status_code
        == 403
    )

    # No customer inbox entries or notification events created.
    assert InboxEntry.objects.count() == 0
    assert NotificationEvent.objects.count() == 0
