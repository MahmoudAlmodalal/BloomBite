from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

import pytest
from django.db import IntegrityError, OperationalError, close_old_connections
from django.test import Client
from django.urls import include, path
from django.utils import timezone

from apps.accounts.models import LoginSession, User
from apps.catalog.models import Restaurant
from apps.orders import cancellation, kitchen_views
from apps.orders.models import Order, OrderEvent

CUSTOMER_ORDERS_URL = "/api/v1/account/orders"
KITCHEN_ORDERS_URL = "/api/v1/workspace/orders"

urlpatterns = [
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/account/orders/<uuid:order_id>/cancel", cancellation.cancel_order),
    path("api/v1/account/orders/<uuid:order_id>/cancel-request", cancellation.request_cancellation),
    path("api/v1/workspace/orders/<uuid:order_id>/accept", kitchen_views.accept_order),
    path("api/v1/workspace/orders/<uuid:order_id>/decline", kitchen_views.decline_order),
    path("api/v1/workspace/orders/<uuid:order_id>/stage", kitchen_views.advance_stage),
]

pytestmark = pytest.mark.urls(__name__)


def _make_restaurant(slug="cancel-kitchen", name_en="Cancel Kitchen", name_ar="مطبخ الإلغاء"):
    return Restaurant.objects.create(
        slug=slug,
        name_en=name_en,
        name_ar=name_ar,
        description_en="Test restaurant",
        description_ar="وصف تجريبي",
    )


def _make_user(email, password="secret password"):
    return User.objects.create_user(email=email, password=password, is_verified=True)


def _native_session(user, grant, password="secret password"):
    client = Client()
    resp = client.post(
        "/api/v1/auth/native-login",
        {"email": user.email, "password": password},
        content_type="application/json",
    )
    assert resp.status_code == 200, resp.content
    headers = {"HTTP_AUTHORIZATION": f"Bearer {resp.json()['token']}"}
    sel = client.post(
        "/api/v1/workspace/select",
        {"grant_id": grant.pk},
        content_type="application/json",
        **headers,
    )
    assert sel.status_code == 200, sel.content
    return client, headers


def _post_json(client, url, payload, headers=None):
    return client.post(url, payload, content_type="application/json", **(headers or {}))


def _make_order(
    customer,
    restaurant,
    *,
    payment_method="cash_on_delivery",
    order_status="awaiting_acceptance",
    delivery_status="pending",
    payment_status="cash_due",
    acceptance_deadline_at=None,
    cancellation_requested_at=None,
    cancellation_request_reason="",
):
    token = uuid4().hex
    if acceptance_deadline_at is None and order_status == "awaiting_acceptance":
        acceptance_deadline_at = timezone.now() + timedelta(minutes=10)
    order = Order.objects.create(
        customer=customer,
        restaurant=restaurant,
        submission_key=f"sub-{token}",
        request_fingerprint=token.ljust(64, "0")[:64],
        quote_digest=uuid4().hex + uuid4().hex,
        payment_method=payment_method,
        order_status=order_status,
        delivery_status=delivery_status,
        payment_status=payment_status,
        notes="",
        restaurant_name={"en": restaurant.name_en, "ar": restaurant.name_ar},
        restaurant_slug=restaurant.slug,
        lines=[
            {
                "restaurant_id": str(restaurant.pk),
                "restaurant_slug": restaurant.slug,
                "item_id": str(uuid4()),
                "quantity": 1,
                "selections": [],
                "name": {"en": "Spicy Ramen", "ar": "رامن حار"},
                "choice_names": [],
                "currency": "ILS",
                "amount": "50.00",
            }
        ],
        destination={
            "address_id": 1,
            "name": "Home",
            "address": "12 Market St",
            "instructions": "",
            "latitude": "31.520000",
            "longitude": "34.450000",
        },
        fulfillment_mode="merchant",
        subtotal=Decimal("50.00"),
        fee=Decimal("5.00"),
        discount=Decimal("0.00"),
        total=Decimal("55.00"),
        minimum_subtotal=Decimal("20.00"),
        currency="ILS",
        acceptance_deadline_at=acceptance_deadline_at,
        cancellation_requested_at=cancellation_requested_at,
        cancellation_request_reason=cancellation_request_reason,
    )
    OrderEvent.objects.create(
        order=order,
        event_type="placed",
        from_status="",
        to_status=order_status,
        actor=customer,
        actor_role="customer",
        metadata={"payment_method": payment_method},
    )
    return order


@pytest.fixture(autouse=True)
def _fast_hasher(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


@pytest.fixture
def env(db):
    rest = _make_restaurant()
    customer = _make_user("alice@example.test")
    cust_grant = customer.grants.create(role="customer")
    other_customer = _make_user("bob@example.test")
    other_grant = other_customer.grants.create(role="customer")
    owner = _make_user("owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=rest, member_role="owner")
    return {
        "rest": rest,
        "customer": customer,
        "cust_grant": cust_grant,
        "other_customer": other_customer,
        "other_grant": other_grant,
        "owner": owner,
        "owner_grant": owner_grant,
    }


def test_cancel_before_acceptance_persists_reason_preserves_uncollected_and_records_event(env):
    order = _make_order(env["customer"], env["rest"], order_status="awaiting_acceptance")
    client, headers = _native_session(env["customer"], env["cust_grant"])

    resp = _post_json(
        client,
        f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel",
        {"reason": "  Changed my mind  "},
        headers,
    )
    assert resp.status_code == 200, resp.content
    assert "no-store" in resp["Cache-Control"]
    data = resp.json()
    assert data["order_status"] == "cancelled"
    assert data["delivery_status"] == "cancelled"
    assert data["payment_status"] == "cash_due"
    assert data["cancellation_reason"] == "Changed my mind"
    assert len(data["timeline"]) == 2
    ev = data["timeline"][1]
    assert ev["event_type"] == "cancelled"
    assert ev["from_status"] == "awaiting_acceptance"
    assert ev["to_status"] == "cancelled"
    assert ev["actor_id"] == env["customer"].pk
    assert ev["actor_role"] == "customer"
    assert ev["reason"] == "Changed my mind"

    order.refresh_from_db()
    assert order.order_status == "cancelled"
    assert order.delivery_status == "cancelled"
    assert order.payment_status == "cash_due"
    assert order.cancellation_reason == "Changed my mind"


def test_cancel_without_reason_and_payload_validation(env):
    order = _make_order(env["customer"], env["rest"], order_status="awaiting_acceptance")
    client, headers = _native_session(env["customer"], env["cust_grant"])

    for bad_payload in (
        {"unknown": 1},
        {"reason": 123},
        {"reason": None},
        {"reason": "x" * 501},
        {"reason": "ok", "extra": "nope"},
    ):
        resp = _post_json(
            client, f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel", bad_payload, headers
        )
        assert resp.status_code == 400, (bad_payload, resp.content)
        assert resp.json() == {"error": "invalid_payload"}

    # Empty object succeeds with blank reason
    ok = _post_json(client, f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel", {}, headers)
    assert ok.status_code == 200, ok.content
    assert ok.json()["order_status"] == "cancelled"
    assert ok.json()["cancellation_reason"] == ""


def test_cancel_expired_order_returns_409_order_expired(env):
    order = _make_order(
        env["customer"],
        env["rest"],
        order_status="awaiting_acceptance",
        acceptance_deadline_at=timezone.now() - timedelta(seconds=1),
    )
    client, headers = _native_session(env["customer"], env["cust_grant"])

    resp = _post_json(client, f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel", {}, headers)
    assert resp.status_code == 409, resp.content
    assert resp.json() == {"error": "order_expired", "order_status": "expired"}

    order.refresh_from_db()
    assert order.order_status == "expired"
    assert order.delivery_status == "cancelled"
    assert order.payment_status == "cash_due"
    assert order.events.filter(event_type="expired", actor_role="system").count() == 1


def test_kitchen_actions_rejected_after_customer_cancel(env):
    order = _make_order(env["customer"], env["rest"], order_status="awaiting_acceptance")
    cust_client, cust_headers = _native_session(env["customer"], env["cust_grant"])
    owner_client, owner_headers = _native_session(env["owner"], env["owner_grant"])

    cancelled = _post_json(
        cust_client,
        f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel",
        {"reason": "Ordered by mistake"},
        cust_headers,
    )
    assert cancelled.status_code == 200

    for suffix, payload in (
        ("accept", {"grant_id": env["owner_grant"].pk, "prep_time_minutes": 20}),
        ("decline", {"grant_id": env["owner_grant"].pk, "reason": "Closed"}),
        ("stage", {"grant_id": env["owner_grant"].pk, "status": "preparing"}),
    ):
        resp = _post_json(
            owner_client, f"{KITCHEN_ORDERS_URL}/{order.id}/{suffix}", payload, owner_headers
        )
        assert resp.status_code == 409, (suffix, resp.content)
        assert resp.json() == {"error": "invalid_transition", "order_status": "cancelled"}


@pytest.mark.django_db(transaction=True)
def test_concurrent_customer_cancel_vs_kitchen_accept_has_single_winner(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]

    rest = _make_restaurant("race-cancel-kitchen")
    customer = _make_user("race-cancel-cust@example.test")
    cust_grant = customer.grants.create(role="customer")
    owner = _make_user("race-cancel-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=rest, member_role="owner")
    order = _make_order(customer, rest, order_status="awaiting_acceptance")

    cust_client, cust_headers = _native_session(customer, cust_grant)
    owner_client, owner_headers = _native_session(owner, owner_grant)

    barrier = Barrier(2)

    def do_cancel():
        close_old_connections()
        try:
            barrier.wait(timeout=5)
            return _post_json(
                cust_client,
                f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel",
                {"reason": "Changed plans"},
                cust_headers,
            )
        finally:
            close_old_connections()

    def do_accept():
        close_old_connections()
        try:
            barrier.wait(timeout=5)
            return _post_json(
                owner_client,
                f"{KITCHEN_ORDERS_URL}/{order.id}/accept",
                {"grant_id": owner_grant.pk, "prep_time_minutes": 25},
                owner_headers,
            )
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(do_cancel)
        f2 = pool.submit(do_accept)
        r1, r2 = f1.result(), f2.result()

    statuses = sorted([r1.status_code, r2.status_code])
    assert statuses == [200, 409], [(r1.status_code, r1.content), (r2.status_code, r2.content)]
    loser = r2 if r1.status_code == 200 else r1
    assert loser.json()["error"] in ("conflict", "invalid_transition")

    order.refresh_from_db()
    assert order.order_status in ("cancelled", "accepted")
    events = list(order.events.all())
    assert len(events) == 2
    assert events[1].to_status == order.order_status
    if order.order_status == "cancelled":
        assert order.delivery_status == "cancelled"
        assert order.prep_time_minutes is None
        assert order.cancellation_reason == "Changed plans"
    else:
        assert order.delivery_status == "pending"
        assert order.prep_time_minutes == 25
        assert order.cancellation_reason == ""
    assert order.payment_status == "cash_due"


def test_post_acceptance_direct_cancel_rejected_and_cancel_request_preserves_state(env):
    client, headers = _native_session(env["customer"], env["cust_grant"])

    for status in ("accepted", "preparing", "ready", "out_for_delivery"):
        order = _make_order(
            env["customer"],
            env["rest"],
            order_status=status,
            delivery_status="assigned" if status == "out_for_delivery" else "pending",
        )
        direct = _post_json(
            client, f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel", {"reason": "Too late"}, headers
        )
        assert direct.status_code == 409, (status, direct.content)
        assert direct.json() == {"error": "invalid_transition", "order_status": status}

        # Reason required
        for bad_payload in ({}, {"reason": "   "}, {"reason": 42}, {"reason": "x" * 501}):
            bad = _post_json(
                client, f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel-request", bad_payload, headers
            )
            assert bad.status_code == 400, (status, bad_payload, bad.content)
            assert bad.json() == {"error": "reason_required"}

        # Unknown key rejected
        unknown = _post_json(
            client,
            f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel-request",
            {"reason": "Need help", "extra": True},
            headers,
        )
        assert unknown.status_code == 400
        assert unknown.json() == {"error": "invalid_payload"}

        # Valid request preserves statuses and records event
        expected_delivery = order.delivery_status
        req = _post_json(
            client,
            f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel-request",
            {"reason": "  Wrong address  "},
            headers,
        )
        assert req.status_code == 200, req.content
        assert "no-store" in req["Cache-Control"]
        body = req.json()
        assert body["order_status"] == status
        assert body["delivery_status"] == expected_delivery
        assert body["payment_status"] == "cash_due"
        assert body["cancellation_requested_at"] is not None
        assert body["cancellation_request_reason"] == "Wrong address"
        ev = body["timeline"][-1]
        assert ev["event_type"] == "cancellation_requested"
        assert ev["from_status"] == status
        assert ev["to_status"] == status
        assert ev["actor_id"] == env["customer"].pk
        assert ev["actor_role"] == "customer"
        assert ev["reason"] == "Wrong address"

        # Duplicate request rejected
        dup = _post_json(
            client,
            f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel-request",
            {"reason": "Again"},
            headers,
        )
        assert dup.status_code == 409
        assert dup.json() == {"error": "cancellation_already_requested"}


def test_awaiting_acceptance_and_terminal_statuses_reject_cancel_request(env):
    client, headers = _native_session(env["customer"], env["cust_grant"])

    for status in ("awaiting_payment", "awaiting_acceptance", "delivered", "rejected", "cancelled", "expired"):
        order = _make_order(env["customer"], env["rest"], order_status=status)
        req = _post_json(
            client,
            f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel-request",
            {"reason": "Please cancel"},
            headers,
        )
        assert req.status_code == 409, (status, req.content)
        assert req.json() == {"error": "invalid_transition", "order_status": status}

        if status != "awaiting_acceptance":
            direct = _post_json(client, f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel", {}, headers)
            assert direct.status_code == 409, (status, direct.content)
            assert direct.json() == {"error": "invalid_transition", "order_status": status}


def test_cross_customer_404_and_unauthenticated_401(env):
    order = _make_order(env["customer"], env["rest"], order_status="awaiting_acceptance")
    accepted = _make_order(env["customer"], env["rest"], order_status="accepted")
    other_client, other_headers = _native_session(env["other_customer"], env["other_grant"])
    anon = Client()

    assert anon.post(f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel", {}, content_type="application/json").status_code == 401
    assert anon.post(f"{CUSTOMER_ORDERS_URL}/{accepted.id}/cancel-request", {"reason": "hi"}, content_type="application/json").status_code == 401

    resp1 = _post_json(other_client, f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel", {}, other_headers)
    assert resp1.status_code == 404
    assert resp1.json() == {"error": "order_not_found"}

    resp2 = _post_json(
        other_client,
        f"{CUSTOMER_ORDERS_URL}/{accepted.id}/cancel-request",
        {"reason": "not mine"},
        other_headers,
    )
    assert resp2.status_code == 404
    assert resp2.json() == {"error": "order_not_found"}

    # Revoked / expired session rejected
    LoginSession.objects.filter(user=env["customer"]).update(
        expires_at=timezone.now() - timedelta(seconds=1)
    )
    cust_client, cust_headers = _native_session(env["customer"], env["cust_grant"])
    LoginSession.objects.filter(user=env["customer"]).update(revoked_at=timezone.now())
    assert _post_json(cust_client, f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel", {}, cust_headers).status_code == 401

    # Restaurant session rejected on customer endpoint
    owner_client, owner_headers = _native_session(env["owner"], env["owner_grant"])
    assert _post_json(owner_client, f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel", {}, owner_headers).status_code == 403


def test_db_serialization_and_integrity_errors_return_409_conflict(env):
    order = _make_order(env["customer"], env["rest"], order_status="awaiting_acceptance")
    accepted = _make_order(env["customer"], env["rest"], order_status="accepted")
    client, headers = _native_session(env["customer"], env["cust_grant"])

    class _PgCause(Exception):
        def __init__(self, sqlstate):
            super().__init__(sqlstate)
            self.sqlstate = sqlstate

    err_40001 = OperationalError("serialization failure")
    err_40001.__cause__ = _PgCause("40001")

    err_40p01 = OperationalError("deadlock detected")
    err_40p01.__cause__ = _PgCause("40P01")

    for url, payload in (
        (f"{CUSTOMER_ORDERS_URL}/{order.id}/cancel", {"reason": "oops"}),
        (f"{CUSTOMER_ORDERS_URL}/{accepted.id}/cancel-request", {"reason": "oops"}),
    ):
        for exc in (err_40001, err_40p01, IntegrityError("duplicate")):
            with patch("apps.orders.cancellation.Order.objects.select_for_update", side_effect=exc):
                resp = _post_json(client, url, payload, headers)
            assert resp.status_code == 409
            assert resp.json() == {"error": "conflict"}
