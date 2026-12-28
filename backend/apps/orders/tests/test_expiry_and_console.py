from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from io import StringIO
from secrets import token_urlsafe
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

import pyotp
import pytest
from django.core.management import call_command
from django.db import IntegrityError, OperationalError, close_old_connections
from django.test import Client
from django.utils import timezone

from apps.accounts.models import OperatorEvent, User
from apps.catalog.models import Restaurant
from apps.orders.expiry import expire_order_if_overdue, expire_overdue_orders
from apps.orders.models import Order, OrderEvent

ORDERS_CONSOLE_URL = "/api/v1/staff/console/orders"
ORDERS_API_URL = "/api/v1/staff/orders"
ORDER_ACTIONS_URL = "/api/v1/staff/order-actions"
ORDER_TIMELINE_URL = "/api/v1/staff/order-timeline"
CUSTOMER_ORDERS_URL = "/api/v1/account/orders"
KITCHEN_ORDERS_URL = "/api/v1/workspace/orders"


def _make_restaurant(slug="expiry-kitchen", name_en="Expiry Kitchen", name_ar="مطبخ الانتهاء"):
    return Restaurant.objects.create(
        slug=slug,
        name_en=name_en,
        name_ar=name_ar,
        description_en="Test restaurant",
        description_ar="وصف تجريبي",
    )


def _make_user(email, password="secret password", language="en"):
    return User.objects.create_user(
        email=email, password=password, is_verified=True, language=language
    )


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
                "name": {"en": "Shawarma", "ar": "شاورما"},
                "choice_names": [],
                "currency": "ILS",
                "amount": "30.00",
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
        subtotal=Decimal("30.00"),
        fee=Decimal("5.00"),
        discount=Decimal("0.00"),
        total=Decimal("35.00"),
        minimum_subtotal=Decimal("15.00"),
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


def _platform_cookie_client(email, *, mfa=True, language="en", **permissions):
    password = token_urlsafe()
    user = _make_user(email, password=password, language=language)
    grant = user.grants.create(role="platform", **permissions)
    client = Client()

    def post_json(path, **data):
        return client.post(f"/api/v1/{path}", data, content_type="application/json")

    assert post_json("auth/login", email=email, password=password).status_code == 200
    if mfa:
        secret = post_json("auth/mfa/enroll").json()["secret"]
        assert post_json("auth/mfa/verify", code=pyotp.TOTP(secret).now()).status_code == 200
        assert post_json("workspace/select", grant_id=grant.pk).status_code == 200
    return client, user, grant


def _native_client(user, grant, password="secret password"):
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


@pytest.fixture(autouse=True)
def _fast_hasher(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


@pytest.mark.django_db
def test_expire_overdue_orders_is_idempotent_and_scoped():
    now = timezone.now()
    rest = _make_restaurant()
    cust = _make_user("exp-cust@example.test")

    overdue_1 = _make_order(
        cust,
        rest,
        order_status="awaiting_acceptance",
        acceptance_deadline_at=now - timedelta(seconds=5),
    )
    overdue_2 = _make_order(
        cust,
        rest,
        order_status="awaiting_acceptance",
        acceptance_deadline_at=now,
    )
    not_overdue = _make_order(
        cust,
        rest,
        order_status="awaiting_acceptance",
        acceptance_deadline_at=now + timedelta(minutes=5),
    )
    already_accepted = _make_order(
        cust,
        rest,
        order_status="accepted",
        acceptance_deadline_at=now - timedelta(minutes=5),
    )
    already_cancelled = _make_order(
        cust,
        rest,
        order_status="cancelled",
        delivery_status="cancelled",
        acceptance_deadline_at=now - timedelta(minutes=5),
    )

    assert expire_overdue_orders(now=now) == 2
    assert expire_overdue_orders(now=now) == 0

    for expired in (overdue_1, overdue_2):
        expired.refresh_from_db()
        assert expired.order_status == "expired"
        assert expired.delivery_status == "cancelled"
        assert expired.payment_status == "cash_due"
        events = list(expired.events.filter(event_type="expired"))
        assert len(events) == 1
        assert events[0].from_status == "awaiting_acceptance"
        assert events[0].to_status == "expired"
        assert events[0].actor_id is None
        assert events[0].actor_role == "system"
        assert events[0].reason == "acceptance_timeout"

    not_overdue.refresh_from_db()
    assert not_overdue.order_status == "awaiting_acceptance"
    assert not_overdue.delivery_status == "pending"
    assert not not_overdue.events.filter(event_type="expired").exists()

    already_accepted.refresh_from_db()
    assert already_accepted.order_status == "accepted"

    already_cancelled.refresh_from_db()
    assert already_cancelled.order_status == "cancelled"


@pytest.mark.django_db
def test_expire_order_if_overdue_handles_db_conflict_cleanly():
    rest = _make_restaurant("conflict-expiry")
    cust = _make_user("conflict-exp@example.test")
    order = _make_order(
        cust,
        rest,
        order_status="awaiting_acceptance",
        acceptance_deadline_at=timezone.now() - timedelta(seconds=5),
    )

    class _PgCause(Exception):
        def __init__(self, sqlstate):
            super().__init__(sqlstate)
            self.sqlstate = sqlstate

    err_40001 = OperationalError("serialization failure")
    err_40001.__cause__ = _PgCause("40001")
    err_40p01 = OperationalError("deadlock detected")
    err_40p01.__cause__ = _PgCause("40P01")

    for exc in (err_40001, err_40p01, IntegrityError("duplicate")):
        with patch("apps.orders.expiry.Order.objects.select_for_update", side_effect=exc):
            assert expire_order_if_overdue(order.pk) is False


@pytest.mark.django_db
def test_expire_orders_management_command():
    rest = _make_restaurant("cmd-expiry")
    cust = _make_user("cmd-exp@example.test")
    overdue = _make_order(
        cust,
        rest,
        order_status="awaiting_acceptance",
        acceptance_deadline_at=timezone.now() - timedelta(minutes=1),
    )
    out = StringIO()
    call_command("expire_orders", stdout=out)
    assert "1" in out.getvalue()

    overdue.refresh_from_db()
    assert overdue.order_status == "expired"
    assert overdue.delivery_status == "cancelled"
    assert overdue.payment_status == "cash_due"
    assert overdue.events.filter(event_type="expired").count() == 1

    out2 = StringIO()
    call_command("expire_orders", stdout=out2)
    assert "0" in out2.getvalue()


@pytest.mark.django_db
def test_lazy_expiry_on_accept_decline_and_customer_cancel():
    rest = _make_restaurant("lazy-exp")
    cust = _make_user("lazy-cust@example.test")
    cust_grant = cust.grants.create(role="customer")
    owner = _make_user("lazy-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=rest, member_role="owner")

    cust_client, cust_headers = _native_client(cust, cust_grant)
    owner_client, owner_headers = _native_client(owner, owner_grant)

    past = timezone.now() - timedelta(seconds=10)
    o_accept = _make_order(cust, rest, acceptance_deadline_at=past)
    o_decline = _make_order(cust, rest, acceptance_deadline_at=past)
    o_cancel = _make_order(cust, rest, acceptance_deadline_at=past)

    r_accept = _post_json(
        owner_client,
        f"{KITCHEN_ORDERS_URL}/{o_accept.id}/accept",
        {"grant_id": owner_grant.pk, "prep_time_minutes": 20},
        owner_headers,
    )
    assert r_accept.status_code == 409
    assert r_accept.json() == {"error": "order_expired", "order_status": "expired"}

    r_decline = _post_json(
        owner_client,
        f"{KITCHEN_ORDERS_URL}/{o_decline.id}/decline",
        {"grant_id": owner_grant.pk, "reason": "Too busy"},
        owner_headers,
    )
    assert r_decline.status_code == 409
    assert r_decline.json() == {"error": "order_expired", "order_status": "expired"}

    r_cancel = _post_json(
        cust_client,
        f"{CUSTOMER_ORDERS_URL}/{o_cancel.id}/cancel",
        {"reason": "No longer needed"},
        cust_headers,
    )
    assert r_cancel.status_code == 409
    assert r_cancel.json() == {"error": "order_expired", "order_status": "expired"}

    for order in (o_accept, o_decline, o_cancel):
        order.refresh_from_db()
        assert order.order_status == "expired"
        assert order.delivery_status == "cancelled"
        assert order.payment_status == "cash_due"
        ev = order.events.filter(event_type="expired").get()
        assert ev.actor_id is None
        assert ev.actor_role == "system"
        assert ev.reason == "acceptance_timeout"


@pytest.mark.django_db(transaction=True)
def test_concurrent_accept_vs_expiry_has_single_winner():
    rest = _make_restaurant("race-exp")
    cust = _make_user("race-exp-cust@example.test")
    cust.grants.create(role="customer")
    owner = _make_user("race-exp-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=rest, member_role="owner")

    order = _make_order(
        cust,
        rest,
        order_status="awaiting_acceptance",
        acceptance_deadline_at=timezone.now() - timedelta(seconds=1),
    )
    owner_client, owner_headers = _native_client(owner, owner_grant)
    barrier = Barrier(2)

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

    def do_expire():
        close_old_connections()
        try:
            barrier.wait(timeout=5)
            return expire_order_if_overdue(order.pk)
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        f_accept = pool.submit(do_accept)
        f_expire = pool.submit(do_expire)
        r_accept, r_expire = f_accept.result(), f_expire.result()

    # Overdue order can never be accepted; exactly one path commits the expiry event.
    assert r_accept.status_code == 409
    assert r_accept.json()["error"] in ("order_expired", "invalid_transition", "conflict")
    assert r_expire in (True, False)

    order.refresh_from_db()
    assert order.order_status == "expired"
    assert order.delivery_status == "cancelled"
    assert order.payment_status == "cash_due"
    assert order.prep_time_minutes is None
    assert order.events.filter(event_type="expired").count() == 1
    assert order.events.filter(event_type="accepted").count() == 0


@pytest.mark.django_db
def test_operations_console_queues_cancel_audit_and_kitchen_blocks():
    now = timezone.now()
    rest = _make_restaurant("ops-kitchen", "Ops Kitchen", "مطبخ العمليات")
    cust = _make_user("ops-cust@example.test")
    owner = _make_user("ops-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=rest, member_role="owner")

    overdue = _make_order(
        cust,
        rest,
        order_status="awaiting_acceptance",
        acceptance_deadline_at=now - timedelta(minutes=2),
    )
    cancel_req = _make_order(
        cust,
        rest,
        order_status="preparing",
        cancellation_requested_at=now - timedelta(minutes=1),
        cancellation_request_reason="Customer entered wrong address",
    )
    normal = _make_order(
        cust,
        rest,
        order_status="awaiting_acceptance",
        acceptance_deadline_at=now + timedelta(minutes=10),
    )

    ops_client, ops_user, ops_grant = _platform_cookie_client(
        "ops@example.test", operations=True
    )
    page = ops_client.get(ORDERS_API_URL, {"queue": "overdue"})
    assert page.status_code == 200
    assert "no-store" in page["Cache-Control"]
    cancel_page = ops_client.get(ORDERS_API_URL, {"queue": "cancellation_requests"})
    assert cancel_page.status_code == 200
    body = page.content.decode() + cancel_page.content.decode()
    assert overdue.reference in body
    assert cancel_req.reference in body
    assert "Customer entered wrong address" in body
    assert normal.reference not in body

    # Reason is required
    missing_reason = _post_json(
        ops_client,
        ORDER_ACTIONS_URL,
        {
            "grant_id": ops_grant.pk,
            "action": "cancel",
            "order_id": str(cancel_req.id),
            "reason": "   ",
        },
    )
    assert missing_reason.status_code == 400
    cancel_req.refresh_from_db()
    assert cancel_req.order_status == "preparing"

    # Cancel post-acceptance cancellation request
    cancelled = _post_json(
        ops_client,
        ORDER_ACTIONS_URL,
        {
            "grant_id": ops_grant.pk,
            "action": "cancel",
            "order_id": str(cancel_req.id),
            "reason": "Approved address mistake",
        },
    )
    assert cancelled.status_code == 200
    assert "no-store" in cancelled["Cache-Control"]

    cancel_req.refresh_from_db()
    assert cancel_req.order_status == "cancelled"
    assert cancel_req.delivery_status == "cancelled"
    assert cancel_req.payment_status == "cash_due"
    assert cancel_req.cancellation_reason == "Approved address mistake"

    ev = cancel_req.events.filter(event_type="ops_cancelled").get()
    assert ev.from_status == "preparing"
    assert ev.to_status == "cancelled"
    assert ev.actor_id == ops_user.pk
    assert ev.actor_role == "platform_operations"
    assert ev.reason == "Approved address mistake"

    audit_ev = OperatorEvent.objects.filter(action="order_cancel").get()
    assert audit_ev.operator_id == ops_user.pk
    assert audit_ev.restaurant_id == rest.pk
    assert audit_ev.target_user_id == cust.pk
    assert audit_ev.after == {
        "order_id": str(cancel_req.pk),
        "reference": cancel_req.reference,
        "order_status": "cancelled",
    }
    assert audit_ev.reason == "Approved address mistake"

    # Cancel overdue order too
    ops_overdue = _post_json(
        ops_client,
        ORDER_ACTIONS_URL,
        {
            "grant_id": ops_grant.pk,
            "action": "cancel",
            "order_id": str(overdue.id),
            "reason": "Restaurant unreachable",
        },
    )
    assert ops_overdue.status_code == 200
    overdue.refresh_from_db()
    assert overdue.order_status == "cancelled"
    assert overdue.delivery_status == "cancelled"
    assert overdue.payment_status == "cash_due"

    # Repeat cancel on terminal order returns 409
    repeat = _post_json(
        ops_client,
        ORDER_ACTIONS_URL,
        {
            "grant_id": ops_grant.pk,
            "action": "cancel",
            "order_id": str(cancel_req.id),
            "reason": "Duplicate",
        },
    )
    assert repeat.status_code == 409

    # Subsequent kitchen mutations are blocked with 409
    owner_client, owner_headers = _native_client(owner, owner_grant)
    for suffix, payload in (
        ("accept", {"grant_id": owner_grant.pk, "prep_time_minutes": 15}),
        ("decline", {"grant_id": owner_grant.pk, "reason": "Too late"}),
        ("stage", {"grant_id": owner_grant.pk, "status": "ready"}),
    ):
        resp = _post_json(
            owner_client,
            f"{KITCHEN_ORDERS_URL}/{cancel_req.id}/{suffix}",
            payload,
            owner_headers,
        )
        assert resp.status_code == 409


@pytest.mark.django_db
def test_console_permissions_and_timeline_accuracy():
    rest = _make_restaurant("perm-kitchen")
    cust = _make_user("perm-cust@example.test")
    cust_grant = cust.grants.create(role="customer")
    owner = _make_user("perm-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=rest, member_role="owner")

    order = _make_order(cust, rest, order_status="accepted")
    OrderEvent.objects.create(
        order=order,
        event_type="accepted",
        from_status="awaiting_acceptance",
        to_status="accepted",
        actor=owner,
        actor_role="restaurant_owner",
        metadata={"prep_time_minutes": 20},
    )
    OrderEvent.objects.create(
        order=order,
        event_type="cancellation_requested",
        from_status="accepted",
        to_status="accepted",
        actor=cust,
        actor_role="customer",
        reason="Wait time too long",
    )
    timeline_url = f"{ORDERS_CONSOLE_URL}/{order.id}/timeline"

    # Operations: allowed everywhere
    ops_client, _, _ = _platform_cookie_client("perm-ops@example.test", operations=True)
    assert ops_client.get(ORDERS_API_URL).status_code == 200
    ops_tl = ops_client.get(ORDER_TIMELINE_URL, {"order_id": str(order.id)})
    assert ops_tl.status_code == 200
    assert "no-store" in ops_tl["Cache-Control"]
    tl_data = ops_tl.json()
    assert tl_data["order"]["reference"] == order.reference
    events = tl_data["events"]
    assert [ev["event_type"] for ev in events] == [
        "placed",
        "accepted",
        "cancellation_requested",
    ]
    assert events[1]["actor_role"] == "restaurant_owner"
    assert events[2]["reason"] == "Wait time too long"

    # Support-only: allowed on timeline, forbidden on operations queue & cancel
    support_client, _, support_grant = _platform_cookie_client(
        "perm-support@example.test", support=True
    )
    sup_tl = support_client.get(ORDER_TIMELINE_URL, {"order_id": str(order.id)})
    assert sup_tl.status_code == 200
    assert "no-store" in sup_tl["Cache-Control"]
    assert support_client.get(ORDERS_API_URL).status_code == 403
    assert (
        _post_json(
            support_client,
            ORDER_ACTIONS_URL,
            {
                "grant_id": support_grant.pk,
                "action": "cancel",
                "order_id": str(order.id),
                "reason": "Support cannot cancel",
            },
        ).status_code
        == 403
    )

    # Finance-only: denied everywhere
    finance_client, _, finance_grant = _platform_cookie_client(
        "perm-finance@example.test", finance=True
    )
    assert finance_client.get(ORDERS_API_URL).status_code == 403
    assert finance_client.get(ORDER_TIMELINE_URL, {"order_id": str(order.id)}).status_code == 403
    assert (
        _post_json(
            finance_client,
            ORDER_ACTIONS_URL,
            {
                "grant_id": finance_grant.pk,
                "action": "cancel",
                "order_id": str(order.id),
                "reason": "Finance cannot cancel",
            },
        ).status_code
        == 403
    )

    # Platform without MFA: denied
    no_mfa_client, _, no_mfa_grant = _platform_cookie_client(
        "perm-nomfa@example.test", mfa=False, operations=True
    )
    assert no_mfa_client.get(ORDERS_API_URL).status_code == 403
    assert no_mfa_client.get(ORDER_TIMELINE_URL, {"order_id": str(order.id)}).status_code == 403
    assert (
        _post_json(
            no_mfa_client,
            ORDER_ACTIONS_URL,
            {"grant_id": no_mfa_grant.pk, "action": "cancel", "order_id": str(order.id)},
        ).status_code
        == 403
    )

    # Legacy console redirects GET unconditionally after auth/MFA/perm checks
    legacy_ops = ops_client.get(ORDERS_CONSOLE_URL)
    assert legacy_ops.status_code == 302
    assert legacy_ops["Location"] == "/admin/orders"
    legacy_tl = support_client.get(timeline_url)
    assert legacy_tl.status_code == 302
    assert f"/admin/orders?order_id={order.id}" in legacy_tl["Location"]
    assert support_client.get(ORDERS_CONSOLE_URL).status_code == 403
    assert finance_client.get(timeline_url).status_code == 403
    assert no_mfa_client.get(ORDERS_CONSOLE_URL).status_code == 403

    # Native platform token: denied (browser-only console)
    native_ops_pw = token_urlsafe()
    native_ops = _make_user("perm-native-ops@example.test", password=native_ops_pw)
    native_ops_grant = native_ops.grants.create(role="platform", operations=True)
    native_ops_client = Client()
    tok = native_ops_client.post(
        "/api/v1/auth/native-login",
        {"email": native_ops.email, "password": native_ops_pw},
        content_type="application/json",
    ).json()["token"]
    native_headers = {"HTTP_AUTHORIZATION": f"Bearer {tok}"}
    secret = native_ops_client.post(
        "/api/v1/auth/mfa/enroll", {}, content_type="application/json", **native_headers
    ).json()["secret"]
    assert (
        native_ops_client.post(
            "/api/v1/auth/mfa/verify",
            {"code": pyotp.TOTP(secret).now()},
            content_type="application/json",
            **native_headers,
        ).status_code
        == 200
    )
    assert (
        native_ops_client.post(
            "/api/v1/workspace/select",
            {"grant_id": native_ops_grant.pk},
            content_type="application/json",
            **native_headers,
        ).status_code
        == 200
    )
    assert native_ops_client.get(ORDERS_API_URL, **native_headers).status_code == 403
    assert (
        native_ops_client.get(
            ORDER_TIMELINE_URL, {"order_id": str(order.id)}, **native_headers
        ).status_code
        == 403
    )

    # Restaurant owner, customer, and anonymous: denied
    owner_client, owner_headers = _native_client(owner, owner_grant)
    assert owner_client.get(ORDERS_API_URL, **owner_headers).status_code == 403
    assert (
        owner_client.get(
            ORDER_TIMELINE_URL, {"order_id": str(order.id)}, **owner_headers
        ).status_code
        == 403
    )

    cust_client, cust_headers = _native_client(cust, cust_grant)
    assert cust_client.get(ORDERS_API_URL, **cust_headers).status_code == 403
    assert (
        cust_client.get(
            ORDER_TIMELINE_URL, {"order_id": str(order.id)}, **cust_headers
        ).status_code
        == 403
    )

    anon = Client()
    assert anon.get(ORDERS_API_URL).status_code == 401
    assert anon.get(ORDER_TIMELINE_URL, {"order_id": str(order.id)}).status_code == 401
