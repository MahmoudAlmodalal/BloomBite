"""Workspace kitchen HTTP boundary checks: roles, MFA, CSRF, grant switching, and isolation."""

from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

import pyotp
import pytest
from django.test import Client
from django.utils import timezone

from apps.accounts.models import User
from apps.catalog.models import Restaurant
from apps.delivery.models import Driver
from apps.orders.models import Order, OrderEvent

pytestmark = pytest.mark.django_db

ORDERS_URL = "/api/v1/workspace/orders"
ALERTS_URL = "/api/v1/workspace/alerts"
OPEN_ALERT_URL = "/api/v1/workspace/alerts/open"
PASSWORD = "secret password"


def _assert_private_no_store(response):
    tokens = {part.strip().lower() for part in response.get("Cache-Control", "").split(",")}
    assert {"private", "no-store"} <= tokens, response.get("Cache-Control")


def _csrf(client):
    resp = client.get("/api/v1/auth/csrf")
    assert resp.status_code == 200, resp.content
    return resp.json()["csrfToken"]


def _cookie_login(user, *, enforce_csrf_checks=True):
    client = Client(enforce_csrf_checks=enforce_csrf_checks)
    resp = client.post(
        "/api/v1/auth/login",
        {"email": user.email, "password": PASSWORD},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=_csrf(client),
        HTTP_X_IDENTITY_ID=str(user.pk),
    )
    assert resp.status_code == 200, resp.content
    return client


def _cookie_select(client, user, grant_id):
    resp = client.post(
        "/api/v1/workspace/select",
        {"grant_id": grant_id},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=_csrf(client),
        HTTP_X_IDENTITY_ID=str(user.pk),
    )
    assert resp.status_code == 200, resp.content
    return resp


def _cookie_post(client, user, url, payload, *, csrf=True):
    headers = {"HTTP_X_IDENTITY_ID": str(user.pk)}
    if csrf:
        headers["HTTP_X_CSRFTOKEN"] = _csrf(client)
    return client.post(url, payload, content_type="application/json", **headers)


def _make_restaurant(slug, name_en, name_ar):
    return Restaurant.objects.create(
        slug=slug,
        name_en=name_en,
        name_ar=name_ar,
        description_en="Test restaurant",
        description_ar="مطعم تجريبي",
    )


def _make_order(customer, restaurant):
    token = uuid4().hex
    order = Order.objects.create(
        customer=customer,
        restaurant=restaurant,
        submission_key=f"wk-{token}",
        request_fingerprint=token.ljust(64, "0")[:64],
        quote_digest=uuid4().hex + uuid4().hex,
        payment_method="cash_on_delivery",
        order_status="awaiting_acceptance",
        delivery_status="pending",
        payment_status="cash_due",
        notes="Workspace kitchen test",
        restaurant_name={"en": restaurant.name_en, "ar": restaurant.name_ar},
        restaurant_slug=restaurant.slug,
        lines=[
            {
                "restaurant_id": str(restaurant.pk),
                "restaurant_slug": restaurant.slug,
                "item_id": str(uuid4()),
                "quantity": 1,
                "selections": [],
                "name": {"en": "Lentil Soup", "ar": "شوربة عدس"},
                "choice_names": [],
                "currency": "ILS",
                "amount": "20.00",
            }
        ],
        destination={
            "address_id": str(uuid4()),
            "name": "Home",
            "address": "10 Olive Street",
            "instructions": "",
            "latitude": "31.500000",
            "longitude": "34.500000",
        },
        fulfillment_mode="platform",
        subtotal=Decimal("20.00"),
        fee=Decimal("5.00"),
        discount=Decimal("0.00"),
        total=Decimal("25.00"),
        minimum_subtotal=Decimal("10.00"),
        currency="ILS",
        acceptance_deadline_at=timezone.now() + timedelta(minutes=10),
    )
    OrderEvent.objects.create(
        order=order,
        event_type="placed",
        from_status="",
        to_status="awaiting_acceptance",
        actor=customer,
        actor_role="customer",
        metadata={"payment_method": "cash_on_delivery"},
    )
    return order


@pytest.fixture(autouse=True)
def _settings_override(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


@pytest.fixture
def env(db):
    rest_a = _make_restaurant("wk-alpha", "Alpha Cafe", "مقهى ألفا")
    rest_b = _make_restaurant("wk-beta", "Beta Cafe", "مقهى بيتا")

    customer = User.objects.create_user(email="wk-customer@example.test", password=PASSWORD, is_verified=True)
    cust_grant = customer.grants.create(role="customer")

    driver = User.objects.create_user(email="wk-driver@example.test", password=PASSWORD, is_verified=True)
    driver_grant = driver.grants.create(role="driver")
    Driver.objects.create(grant=driver_grant, approved=True)

    staff = User.objects.create_user(email="wk-platform@example.test", password=PASSWORD, is_verified=True)
    platform_grant = staff.grants.create(role="platform", operations=True, can_manage=True)

    multi = User.objects.create_user(email="wk-multi@example.test", password=PASSWORD, is_verified=True)
    grant_a = multi.grants.create(role="restaurant", restaurant=rest_a, member_role="kitchen")
    grant_b = multi.grants.create(role="restaurant", restaurant=rest_b, member_role="kitchen")

    order_a = _make_order(customer, rest_a)
    order_b = _make_order(customer, rest_b)

    return {
        "rest_a": rest_a,
        "rest_b": rest_b,
        "customer": customer,
        "cust_grant": cust_grant,
        "driver": driver,
        "driver_grant": driver_grant,
        "staff": staff,
        "platform_grant": platform_grant,
        "multi": multi,
        "grant_a": grant_a,
        "grant_b": grant_b,
        "order_a": order_a,
        "order_b": order_b,
    }


def test_kitchen_endpoints_enforce_role_mfa_and_identity_header(env):
    order = env["order_a"]
    grant_a = env["grant_a"]

    anon = Client()
    assert anon.get(f"{ORDERS_URL}?grant_id={grant_a.pk}").status_code == 401
    assert anon.get(f"{ALERTS_URL}?grant_id={grant_a.pk}").status_code == 401
    assert anon.get(f"{OPEN_ALERT_URL}?grant_id={grant_a.pk}&order_id={order.pk}").status_code == 401

    # Customer and driver roles are forbidden from kitchen endpoints.
    for user, grant in (
        (env["customer"], env["cust_grant"]),
        (env["driver"], env["driver_grant"]),
    ):
        client = _cookie_login(user)
        _cookie_select(client, user, grant.pk)
        assert client.get(f"{ORDERS_URL}?grant_id={grant.pk}", HTTP_X_IDENTITY_ID=str(user.pk)).status_code == 403
        assert client.get(f"{ALERTS_URL}?grant_id={grant.pk}", HTTP_X_IDENTITY_ID=str(user.pk)).status_code == 403
        assert (
            _cookie_post(
                client,
                user,
                f"{ORDERS_URL}/{order.pk}/accept",
                {"grant_id": grant.pk, "prep_time_minutes": 20},
            ).status_code
            == 403
        )

    # Platform sessions cannot enter kitchen endpoints before or after MFA verification.
    staff = env["staff"]
    platform_grant = env["platform_grant"]
    staff_client = _cookie_login(staff)
    assert (
        staff_client.get(f"{ORDERS_URL}?grant_id={platform_grant.pk}", HTTP_X_IDENTITY_ID=str(staff.pk)).status_code
        == 403
    )
    secret = _cookie_post(staff_client, staff, "/api/v1/auth/mfa/enroll", {}).json()["secret"]
    code = pyotp.TOTP(secret).now()
    verify = _cookie_post(staff_client, staff, "/api/v1/auth/mfa/verify", {"code": code})
    assert verify.status_code == 200, verify.content
    _cookie_select(staff_client, staff, platform_grant.pk)
    assert (
        staff_client.get(f"{ORDERS_URL}?grant_id={platform_grant.pk}", HTTP_X_IDENTITY_ID=str(staff.pk)).status_code
        == 403
    )
    assert (
        staff_client.get(f"{ALERTS_URL}?grant_id={platform_grant.pk}", HTTP_X_IDENTITY_ID=str(staff.pk)).status_code
        == 403
    )

    # Mismatched X-Identity-ID is rejected as 401.
    multi = env["multi"]
    multi_client = _cookie_login(multi)
    _cookie_select(multi_client, multi, grant_a.pk)
    assert (
        multi_client.get(f"{ORDERS_URL}?grant_id={grant_a.pk}", HTTP_X_IDENTITY_ID=str(env["customer"].pk)).status_code
        == 401
    )


def test_grant_switch_csrf_cache_headers_and_cross_restaurant_isolation(env):
    multi = env["multi"]
    grant_a = env["grant_a"]
    grant_b = env["grant_b"]
    order_a = env["order_a"]
    order_b = env["order_b"]

    client = _cookie_login(multi)
    _cookie_select(client, multi, grant_a.pk)

    # Responses carry private, no-store and show only Alpha Cafe data.
    orders_resp = client.get(f"{ORDERS_URL}?grant_id={grant_a.pk}&scope=active", HTTP_X_IDENTITY_ID=str(multi.pk))
    alerts_resp = client.get(f"{ALERTS_URL}?grant_id={grant_a.pk}&locale=ar", HTTP_X_IDENTITY_ID=str(multi.pk))
    assert orders_resp.status_code == 200
    assert alerts_resp.status_code == 200
    _assert_private_no_store(orders_resp)
    _assert_private_no_store(alerts_resp)
    assert [row["id"] for row in orders_resp.json()["orders"]] == [str(order_a.pk)]
    assert [row["order_id"] for row in alerts_resp.json()["alerts"]] == [str(order_a.pk)]

    # Cross-restaurant alert open and mutations return 404.
    assert (
        client.get(
            f"{OPEN_ALERT_URL}?grant_id={grant_a.pk}&order_id={order_b.pk}",
            HTTP_X_IDENTITY_ID=str(multi.pk),
        ).status_code
        == 404
    )
    assert (
        _cookie_post(
            client,
            multi,
            f"{ORDERS_URL}/{order_b.pk}/accept",
            {"grant_id": grant_a.pk, "prep_time_minutes": 20},
        ).status_code
        == 404
    )

    # Invalid query and wrong HTTP methods return 400 / 405.
    assert (
        client.get(f"{ALERTS_URL}?grant_id={grant_a.pk}&locale=fr", HTTP_X_IDENTITY_ID=str(multi.pk)).status_code
        == 400
    )
    assert (
        _cookie_post(client, multi, f"{ORDERS_URL}?grant_id={grant_a.pk}", {}).status_code
        == 405
    )

    # Missing CSRF token on cookie mutation is rejected with 403.
    no_csrf = _cookie_post(
        client,
        multi,
        f"{ORDERS_URL}/{order_a.pk}/accept",
        {"grant_id": grant_a.pk, "prep_time_minutes": 20},
        csrf=False,
    )
    assert no_csrf.status_code == 403

    # Switching active workspace grant immediately revokes access using the old grant_id.
    _cookie_select(client, multi, grant_b.pk)
    assert (
        client.get(f"{ORDERS_URL}?grant_id={grant_a.pk}&scope=active", HTTP_X_IDENTITY_ID=str(multi.pk)).status_code
        == 403
    )
    assert (
        _cookie_post(
            client,
            multi,
            f"{ORDERS_URL}/{order_a.pk}/accept",
            {"grant_id": grant_a.pk, "prep_time_minutes": 20},
        ).status_code
        == 403
    )

    beta_alerts = client.get(f"{ALERTS_URL}?grant_id={grant_b.pk}&locale=en", HTTP_X_IDENTITY_ID=str(multi.pk))
    assert beta_alerts.status_code == 200
    _assert_private_no_store(beta_alerts)
    assert [row["order_id"] for row in beta_alerts.json()["alerts"]] == [str(order_b.pk)]
