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
from apps.orders import kitchen_views
from apps.orders.models import Order, OrderEvent, Trip
from apps.orders.serializers import serialize_order

ORDERS_URL = "/api/v1/workspace/orders"

urlpatterns = [
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/workspace/orders", kitchen_views.list_kitchen_orders),
    path("api/v1/workspace/orders/<uuid:order_id>/accept", kitchen_views.accept_order),
    path("api/v1/workspace/orders/<uuid:order_id>/decline", kitchen_views.decline_order),
    path("api/v1/workspace/orders/<uuid:order_id>/stage", kitchen_views.advance_stage),
]


def _make_restaurant(slug, name_en=None, name_ar=None):
    return Restaurant.objects.create(
        slug=slug,
        name_en=name_en or slug.replace("-", " ").title(),
        name_ar=name_ar or "مطعم تجريبي",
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
    notes="No onions",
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
        notes=notes,
        restaurant_name={"en": restaurant.name_en, "ar": restaurant.name_ar},
        restaurant_slug=restaurant.slug,
        lines=[
            {
                "restaurant_id": str(restaurant.pk),
                "restaurant_slug": restaurant.slug,
                "item_id": str(uuid4()),
                "quantity": 2,
                "selections": [{"group_id": "g1", "choice_id": "c1"}],
                "name": {"en": "Spicy Ramen", "ar": "رامن حار"},
                "choice_names": [{"en": "Extra egg", "ar": "بيضة إضافية"}],
                "currency": "ILS",
                "amount": "50.00",
            }
        ],
        destination={
            "address_id": str(uuid4()),
            "name": "Home",
            "address": "12 Market St",
            "instructions": "Ring bell",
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
def _kitchen_urlconf(settings):
    settings.ROOT_URLCONF = __name__
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


@pytest.fixture
def env(db):
    rest_a = _make_restaurant("alpha-kitchen", "Alpha Kitchen", "مطبخ ألفا")
    rest_b = _make_restaurant("beta-kitchen", "Beta Kitchen", "مطبخ بيتا")

    customer = _make_user("customer@example.test")
    cust_grant = customer.grants.create(role="customer")

    owner_a = _make_user("owner-a@example.test")
    owner_a_grant = owner_a.grants.create(role="restaurant", restaurant=rest_a, member_role="owner")

    manager_a = _make_user("manager-a@example.test")
    manager_a_grant = manager_a.grants.create(
        role="restaurant", restaurant=rest_a, member_role="manager"
    )

    kitchen_a = _make_user("kitchen-a@example.test")
    kitchen_a_grant = kitchen_a.grants.create(
        role="restaurant", restaurant=rest_a, member_role="kitchen"
    )

    owner_b = _make_user("owner-b@example.test")
    owner_b_grant = owner_b.grants.create(role="restaurant", restaurant=rest_b, member_role="owner")

    kitchen_b = _make_user("kitchen-b@example.test")
    kitchen_b_grant = kitchen_b.grants.create(
        role="restaurant", restaurant=rest_b, member_role="kitchen"
    )

    return {
        "rest_a": rest_a,
        "rest_b": rest_b,
        "customer": customer,
        "cust_grant": cust_grant,
        "owner_a": (owner_a, owner_a_grant),
        "manager_a": (manager_a, manager_a_grant),
        "kitchen_a": (kitchen_a, kitchen_a_grant),
        "owner_b": (owner_b, owner_b_grant),
        "kitchen_b": (kitchen_b, kitchen_b_grant),
    }


def test_scoped_listing_for_owner_manager_and_kitchen_roles(env):
    customer, rest_a = env["customer"], env["rest_a"]
    accepted = _make_order(customer, rest_a, order_status="accepted")
    awaiting = _make_order(customer, rest_a, order_status="awaiting_acceptance")
    preparing = _make_order(customer, rest_a, order_status="preparing")
    ready = _make_order(customer, rest_a, order_status="ready")
    rejected = _make_order(customer, rest_a, order_status="rejected", delivery_status="cancelled")

    for key in ("owner_a", "manager_a", "kitchen_a"):
        user, grant = env[key]
        client, headers = _native_session(user, grant)
        resp = client.get(f"{ORDERS_URL}?grant_id={grant.pk}", **headers)
        assert resp.status_code == 200
        assert "no-store" in resp["Cache-Control"]
        ids = [o["id"] for o in resp.json()["orders"]]
        # awaiting_acceptance first, then created_at asc for active orders
        assert ids == [str(awaiting.id), str(accepted.id), str(preparing.id), str(ready.id)]

    # Check scope filters
    user, grant = env["kitchen_a"]
    client, headers = _native_session(user, grant)

    all_resp = client.get(f"{ORDERS_URL}?grant_id={grant.pk}&scope=all", **headers)
    assert all_resp.status_code == 200
    assert {o["id"] for o in all_resp.json()["orders"]} == {
        str(awaiting.id),
        str(accepted.id),
        str(preparing.id),
        str(ready.id),
        str(rejected.id),
    }

    past_resp = client.get(f"{ORDERS_URL}?grant_id={grant.pk}&scope=past", **headers)
    assert [o["id"] for o in past_resp.json()["orders"]] == [str(rejected.id)]

    awaiting_resp = client.get(
        f"{ORDERS_URL}?grant_id={grant.pk}&scope=awaiting_acceptance", **headers
    )
    assert [o["id"] for o in awaiting_resp.json()["orders"]] == [str(awaiting.id)]

    # Unexpected query params / invalid scope rejected
    assert client.get(f"{ORDERS_URL}?grant_id={grant.pk}&foo=bar", **headers).status_code == 400
    assert (
        client.get(f"{ORDERS_URL}?grant_id={grant.pk}&scope=unknown", **headers).status_code == 400
    )


def test_strict_restaurant_privacy_blocks_other_restaurant(env):
    order_a = _make_order(env["customer"], env["rest_a"], order_status="awaiting_acceptance")
    order_b = _make_order(env["customer"], env["rest_b"], order_status="awaiting_acceptance")

    for key in ("owner_b", "kitchen_b"):
        user, grant_b = env[key]
        client, headers = _native_session(user, grant_b)

        resp = client.get(f"{ORDERS_URL}?grant_id={grant_b.pk}&scope=all", **headers)
        assert resp.status_code == 200
        assert [o["id"] for o in resp.json()["orders"]] == [str(order_b.id)]

        assert (
            _post_json(
                client,
                f"{ORDERS_URL}/{order_a.id}/accept",
                {"grant_id": grant_b.pk, "prep_time_minutes": 20},
                headers,
            ).status_code
            == 404
        )
        assert (
            _post_json(
                client,
                f"{ORDERS_URL}/{order_a.id}/decline",
                {"grant_id": grant_b.pk, "reason": "No stock"},
                headers,
            ).status_code
            == 404
        )
        assert (
            _post_json(
                client,
                f"{ORDERS_URL}/{order_a.id}/stage",
                {"grant_id": grant_b.pk, "status": "preparing"},
                headers,
            ).status_code
            == 404
        )

    order_a.refresh_from_db()
    assert order_a.order_status == "awaiting_acceptance"
    assert order_a.events.count() == 1


def test_payment_gated_orders_excluded_and_mutations_rejected(env):
    awaiting_pay = _make_order(
        env["customer"],
        env["rest_a"],
        payment_method="electronic",
        order_status="awaiting_payment",
        payment_status="pending_payment",
    )
    pending_pay_edge = _make_order(
        env["customer"],
        env["rest_a"],
        payment_method="electronic",
        order_status="awaiting_acceptance",
        payment_status="pending_payment",
    )
    visible = _make_order(env["customer"], env["rest_a"], order_status="awaiting_acceptance")

    owner, grant = env["owner_a"]
    client, headers = _native_session(owner, grant)

    for scope in ("active", "all", "awaiting_acceptance", "past"):
        resp = client.get(f"{ORDERS_URL}?grant_id={grant.pk}&scope={scope}", **headers)
        assert resp.status_code == 200
        ids = {o["id"] for o in resp.json()["orders"]}
        assert str(awaiting_pay.id) not in ids
        assert str(pending_pay_edge.id) not in ids
        if scope != "past":
            assert str(visible.id) in ids

    for gated in (awaiting_pay, pending_pay_edge):
        assert (
            _post_json(
                client,
                f"{ORDERS_URL}/{gated.id}/accept",
                {"grant_id": grant.pk, "prep_time_minutes": 15},
                headers,
            ).status_code
            == 404
        )
        assert (
            _post_json(
                client,
                f"{ORDERS_URL}/{gated.id}/decline",
                {"grant_id": grant.pk, "reason": "Closed"},
                headers,
            ).status_code
            == 404
        )
        assert (
            _post_json(
                client,
                f"{ORDERS_URL}/{gated.id}/stage",
                {"grant_id": grant.pk, "status": "preparing"},
                headers,
            ).status_code
            == 404
        )
    assert not Trip.objects.exists()


def test_trip_creation_failure_rolls_back_acceptance(env):
    order = _make_order(env["customer"], env["rest_a"])
    kitchen, grant = env["kitchen_a"]
    client, headers = _native_session(kitchen, grant)
    with patch.object(Trip.objects, "create", side_effect=IntegrityError):
        result = _post_json(
            client,
            f"{ORDERS_URL}/{order.id}/accept",
            {"grant_id": grant.pk, "prep_time_minutes": 25},
            headers,
        )
    assert result.status_code == 409
    order.refresh_from_db()
    assert order.order_status == "awaiting_acceptance"
    assert order.prep_time_minutes is None
    assert not order.events.filter(event_type="accepted").exists()
    assert not Trip.objects.exists()


def test_accept_order_sets_prep_time_and_keeps_cash_due(env):
    order = _make_order(env["customer"], env["rest_a"], order_status="awaiting_acceptance")
    kitchen, grant = env["kitchen_a"]
    client, headers = _native_session(kitchen, grant)

    for bad_prep in (0, 241, -5, "25", True, 25.5, None):
        resp = _post_json(
            client,
            f"{ORDERS_URL}/{order.id}/accept",
            {"grant_id": grant.pk, "prep_time_minutes": bad_prep},
            headers,
        )
        assert resp.status_code == 400
        assert resp.json() == {"error": "invalid_prep_time"}

    # Extra key rejected
    assert (
        _post_json(
            client,
            f"{ORDERS_URL}/{order.id}/accept",
            {"grant_id": grant.pk, "prep_time_minutes": 25, "extra": 1},
            headers,
        ).status_code
        == 400
    )

    resp = _post_json(
        client,
        f"{ORDERS_URL}/{order.id}/accept",
        {"grant_id": grant.pk, "prep_time_minutes": 25},
        headers,
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["order_status"] == "accepted"
    assert body["prep_time_minutes"] == 25
    assert body["payment_status"] == "cash_due"
    assert body["timeline"][-1]["event_type"] == "accepted"
    assert body["timeline"][-1]["from_status"] == "awaiting_acceptance"
    assert body["timeline"][-1]["to_status"] == "accepted"
    assert body["timeline"][-1]["actor_id"] == kitchen.pk
    assert body["timeline"][-1]["actor_role"] == "restaurant_kitchen"
    assert body["timeline"][-1]["metadata"] == {"prep_time_minutes": 25}

    order.refresh_from_db()
    assert order.order_status == "accepted"
    assert order.prep_time_minutes == 25
    assert order.payment_status == "cash_due"

    # Serialized customer view reflects updates
    serialized = serialize_order(order, include_timeline=True)
    assert serialized["prep_time_minutes"] == 25
    assert serialized["order_status"] == "accepted"


def test_accept_overdue_order_returns_order_expired(env):
    order = _make_order(
        env["customer"],
        env["rest_a"],
        order_status="awaiting_acceptance",
        acceptance_deadline_at=timezone.now() - timedelta(seconds=1),
    )
    owner, grant = env["owner_a"]
    client, headers = _native_session(owner, grant)

    resp = _post_json(
        client,
        f"{ORDERS_URL}/{order.id}/accept",
        {"grant_id": grant.pk, "prep_time_minutes": 20},
        headers,
    )
    assert resp.status_code == 409
    assert resp.json() == {"error": "order_expired", "order_status": "expired"}
    order.refresh_from_db()
    assert not Trip.objects.exists()
    assert order.order_status == "expired"
    assert order.delivery_status == "cancelled"
    assert order.payment_status == "cash_due"
    assert order.prep_time_minutes is None
    assert order.events.filter(event_type="expired", actor_role="system").count() == 1


def test_decline_order_requires_reason_and_cancels_delivery(env):
    order = _make_order(env["customer"], env["rest_a"], order_status="awaiting_acceptance")
    owner, grant = env["owner_a"]
    client, headers = _native_session(owner, grant)

    for payload in (
        {"grant_id": grant.pk},
        {"grant_id": grant.pk, "reason": ""},
        {"grant_id": grant.pk, "reason": "   "},
        {"grant_id": grant.pk, "reason": 123},
        {"grant_id": grant.pk, "reason": "x" * 501},
    ):
        resp = _post_json(client, f"{ORDERS_URL}/{order.id}/decline", payload, headers)
        assert resp.status_code == 400
        assert resp.json() == {"error": "reason_required"}

    resp = _post_json(
        client,
        f"{ORDERS_URL}/{order.id}/decline",
        {"grant_id": grant.pk, "reason": "  Kitchen out of broth  "},
        headers,
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["order_status"] == "rejected"
    assert body["delivery_status"] == "cancelled"
    assert body["decline_reason"] == "Kitchen out of broth"
    assert body["payment_status"] == "cash_due"
    assert body["timeline"][-1]["event_type"] == "rejected"
    assert body["timeline"][-1]["from_status"] == "awaiting_acceptance"
    assert body["timeline"][-1]["to_status"] == "rejected"
    assert body["timeline"][-1]["actor_id"] == owner.pk
    assert body["timeline"][-1]["actor_role"] == "restaurant_owner"
    assert body["timeline"][-1]["reason"] == "Kitchen out of broth"

    order.refresh_from_db()
    assert not Trip.objects.exists()
    assert order.order_status == "rejected"
    assert order.delivery_status == "cancelled"
    assert order.decline_reason == "Kitchen out of broth"
    assert order.payment_status == "cash_due"


def test_valid_stage_transitions_and_invalid_jumps(env):
    order = _make_order(env["customer"], env["rest_a"], order_status="awaiting_acceptance")
    kitchen, grant = env["kitchen_a"]
    client, headers = _native_session(kitchen, grant)

    # Cannot jump directly from awaiting_acceptance to preparing
    bad = _post_json(
        client,
        f"{ORDERS_URL}/{order.id}/stage",
        {"grant_id": grant.pk, "status": "preparing"},
        headers,
    )
    assert bad.status_code == 409
    assert bad.json() == {"error": "invalid_transition", "order_status": "awaiting_acceptance"}

    # Accept first
    assert (
        _post_json(
            client,
            f"{ORDERS_URL}/{order.id}/accept",
            {"grant_id": grant.pk, "prep_time_minutes": 30},
            headers,
        ).status_code
        == 200
    )

    # Cannot jump accepted -> ready
    bad_jump = _post_json(
        client,
        f"{ORDERS_URL}/{order.id}/stage",
        {"grant_id": grant.pk, "status": "ready"},
        headers,
    )
    assert bad_jump.status_code == 409
    assert bad_jump.json() == {"error": "invalid_transition", "order_status": "accepted"}

    # Invalid stages rejected with 400
    for forbidden_stage in ("out_for_delivery", "delivered", "accepted", "rejected", "", 42):
        resp = _post_json(
            client,
            f"{ORDERS_URL}/{order.id}/stage",
            {"grant_id": grant.pk, "status": forbidden_stage},
            headers,
        )
        assert resp.status_code == 400
        assert resp.json() == {"error": "invalid_stage"}

    # Valid accepted -> preparing
    prep_resp = _post_json(
        client,
        f"{ORDERS_URL}/{order.id}/stage",
        {"grant_id": grant.pk, "status": "preparing"},
        headers,
    )
    assert prep_resp.status_code == 200
    assert prep_resp.json()["order_status"] == "preparing"
    assert prep_resp.json()["payment_status"] == "cash_due"
    assert prep_resp.json()["timeline"][-1]["event_type"] == "stage_preparing"

    # Valid preparing -> ready
    ready_resp = _post_json(
        client,
        f"{ORDERS_URL}/{order.id}/stage",
        {"grant_id": grant.pk, "status": "ready"},
        headers,
    )
    assert ready_resp.status_code == 200
    assert ready_resp.json()["order_status"] == "ready"
    assert ready_resp.json()["payment_status"] == "cash_due"
    assert ready_resp.json()["timeline"][-1]["event_type"] == "stage_ready"

    # Cannot revert ready -> preparing or mutate terminal orders
    revert = _post_json(
        client,
        f"{ORDERS_URL}/{order.id}/stage",
        {"grant_id": grant.pk, "status": "preparing"},
        headers,
    )
    assert revert.status_code == 409
    assert revert.json() == {"error": "invalid_transition", "order_status": "ready"}

    for terminal in ("rejected", "cancelled", "delivered", "expired"):
        t_order = _make_order(env["customer"], env["rest_a"], order_status=terminal)
        assert (
            _post_json(
                client,
                f"{ORDERS_URL}/{t_order.id}/accept",
                {"grant_id": grant.pk, "prep_time_minutes": 15},
                headers,
            ).status_code
            == 409
        )
        assert (
            _post_json(
                client,
                f"{ORDERS_URL}/{t_order.id}/decline",
                {"grant_id": grant.pk, "reason": "Too late"},
                headers,
            ).status_code
            == 409
        )
        assert (
            _post_json(
                client,
                f"{ORDERS_URL}/{t_order.id}/stage",
                {"grant_id": grant.pk, "status": "preparing"},
                headers,
            ).status_code
            == 409
        )


def test_cancellation_request_visible_in_kitchen_queue(env):
    requested_at = timezone.now()
    order = _make_order(
        env["customer"],
        env["rest_a"],
        order_status="accepted",
        cancellation_requested_at=requested_at,
        cancellation_request_reason="Ordered wrong dish",
    )
    kitchen, grant = env["kitchen_a"]
    client, headers = _native_session(kitchen, grant)
    resp = client.get(f"{ORDERS_URL}?grant_id={grant.pk}", **headers)
    assert resp.status_code == 200
    found = next(o for o in resp.json()["orders"] if o["id"] == str(order.id))
    assert found["cancellation_requested_at"] is not None
    assert found["cancellation_request_reason"] == "Ordered wrong dish"


def test_auth_csrf_and_grant_scope_enforcement(env):
    order = _make_order(env["customer"], env["rest_a"], order_status="awaiting_acceptance")
    anon = Client()
    assert anon.get(f"{ORDERS_URL}?grant_id={env['owner_a'][1].pk}").status_code == 401
    assert (
        _post_json(
            anon,
            f"{ORDERS_URL}/{order.id}/accept",
            {"grant_id": env["owner_a"][1].pk, "prep_time_minutes": 20},
        ).status_code
        == 401
    )

    # Customer session forbidden
    cust_client, cust_headers = _native_session(env["customer"], env["cust_grant"])
    assert (
        cust_client.get(f"{ORDERS_URL}?grant_id={env['cust_grant'].pk}", **cust_headers).status_code
        == 403
    )

    # Missing or mismatched grant_id rejected
    owner_a, grant_a = env["owner_a"]
    _, grant_b = env["owner_b"]
    client_a, headers_a = _native_session(owner_a, grant_a)
    assert client_a.get(ORDERS_URL, **headers_a).status_code == 403
    assert client_a.get(f"{ORDERS_URL}?grant_id={grant_b.pk}", **headers_a).status_code == 403
    assert (
        _post_json(
            client_a,
            f"{ORDERS_URL}/{order.id}/accept",
            {"grant_id": grant_b.pk, "prep_time_minutes": 20},
            headers_a,
        ).status_code
        == 403
    )

    # Method enforcement
    assert (
        _post_json(client_a, f"{ORDERS_URL}?grant_id={grant_a.pk}", {}, headers_a).status_code
        == 405
    )
    assert client_a.get(f"{ORDERS_URL}/{order.id}/accept", **headers_a).status_code == 405

    # CSRF enforced for cookie session
    csrf_client = Client(enforce_csrf_checks=True)
    csrf_tok = csrf_client.get("/api/v1/auth/csrf").json()["csrfToken"]
    login_resp = csrf_client.post(
        "/api/v1/auth/login",
        {"email": owner_a.email, "password": "secret password"},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=csrf_tok,
    )
    assert login_resp.status_code == 200
    csrf_tok = csrf_client.get("/api/v1/auth/csrf").json()["csrfToken"]
    sel = csrf_client.post(
        "/api/v1/workspace/select",
        {"grant_id": grant_a.pk},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=csrf_tok,
    )
    assert sel.status_code == 200
    no_csrf = _post_json(
        csrf_client,
        f"{ORDERS_URL}/{order.id}/accept",
        {"grant_id": grant_a.pk, "prep_time_minutes": 20},
    )
    assert no_csrf.status_code == 403


def test_db_serialization_and_integrity_errors_return_409_conflict(env):
    order = _make_order(env["customer"], env["rest_a"], order_status="awaiting_acceptance")
    owner, grant = env["owner_a"]
    client, headers = _native_session(owner, grant)

    class _PgCause(Exception):
        def __init__(self, sqlstate):
            super().__init__(sqlstate)
            self.sqlstate = sqlstate

    err_40001 = OperationalError("serialization failure")
    err_40001.__cause__ = _PgCause("40001")

    err_40p01 = OperationalError("deadlock detected")
    err_40p01.__cause__ = _PgCause("40P01")

    for url, payload in (
        (f"{ORDERS_URL}/{order.id}/accept", {"grant_id": grant.pk, "prep_time_minutes": 20}),
        (f"{ORDERS_URL}/{order.id}/decline", {"grant_id": grant.pk, "reason": "Closed"}),
        (f"{ORDERS_URL}/{order.id}/stage", {"grant_id": grant.pk, "status": "preparing"}),
    ):
        for exc in (err_40001, err_40p01, IntegrityError("duplicate")):
            with patch(
                "apps.orders.kitchen_views.Order.objects.select_for_update", side_effect=exc
            ):
                resp = _post_json(client, url, payload, headers)
            assert resp.status_code == 409
            assert resp.json() == {"error": "conflict"}


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("other_action", ["accept", "decline"])
def test_concurrent_kitchen_decisions_have_single_winner(settings, other_action):
    settings.ROOT_URLCONF = __name__
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]

    rest = _make_restaurant("race-kitchen")
    customer = _make_user("race-cust@example.test")
    customer.grants.create(role="customer")
    owner = _make_user("race-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=rest, member_role="owner")
    kitchen = _make_user("race-cook@example.test")
    kitchen_grant = kitchen.grants.create(role="restaurant", restaurant=rest, member_role="kitchen")
    order = _make_order(customer, rest, order_status="awaiting_acceptance")

    owner_client, owner_headers = _native_session(owner, owner_grant)
    kitchen_client, kitchen_headers = _native_session(kitchen, kitchen_grant)

    barrier = Barrier(2)

    def do_accept():
        close_old_connections()
        try:
            barrier.wait(timeout=5)
            return _post_json(
                owner_client,
                f"{ORDERS_URL}/{order.id}/accept",
                {"grant_id": owner_grant.pk, "prep_time_minutes": 25},
                owner_headers,
            )
        finally:
            close_old_connections()

    def other_decision():
        close_old_connections()
        try:
            barrier.wait(timeout=5)
            return _post_json(
                kitchen_client,
                f"{ORDERS_URL}/{order.id}/{other_action}",
                {"grant_id": kitchen_grant.pk, "reason": "Sold out"}
                if other_action == "decline"
                else {"grant_id": kitchen_grant.pk, "prep_time_minutes": 25},
                kitchen_headers,
            )
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(do_accept)
        f2 = pool.submit(other_decision)
        r1, r2 = f1.result(), f2.result()

    statuses = sorted([r1.status_code, r2.status_code])
    assert statuses == [200, 409], [(r1.status_code, r1.content), (r2.status_code, r2.content)]
    loser = r2 if r1.status_code == 200 else r1
    assert loser.json()["error"] in ("conflict", "invalid_transition")

    order.refresh_from_db()
    if other_action == "accept":
        assert order.order_status == "accepted"
    assert order.order_status in ("accepted", "rejected")
    retry = _post_json(
        owner_client,
        f"{ORDERS_URL}/{order.id}/accept",
        {"grant_id": owner_grant.pk, "prep_time_minutes": 25},
        owner_headers,
    )
    assert retry.status_code == 409
    assert Trip.objects.filter(order=order).count() == int(order.order_status == "accepted")
    events = list(order.events.all())
    assert len(events) == 2
    assert events[1].to_status == order.order_status
    if order.order_status == "accepted":
        assert order.prep_time_minutes == 25
        assert order.decline_reason == ""
        assert order.delivery_status == "pending"
    else:
        assert order.prep_time_minutes is None
        assert order.decline_reason == "Sold out"
        assert order.delivery_status == "cancelled"
    assert order.payment_status == "cash_due"
    assert LoginSession.objects.filter(user=owner).exists()
