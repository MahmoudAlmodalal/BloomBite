from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

import pytest
from django.core.management import CommandError, call_command
from django.db import IntegrityError, close_old_connections, transaction
from django.db.models.signals import post_save
from django.test import Client
from django.utils import timezone

from apps.accounts.models import User
from apps.catalog.models import Restaurant
from apps.orders.models import Order, OrderEvent, Trip

from ..models import InboxEntry, NotificationEvent
from ..registry import (
    _KIND_RENDERERS,
    _ORDER_EVENT_HANDLERS,
    EventSpec,
    register_kind,
    register_order_event_handler,
)
from ..services import deliver_event, enqueue_event

INBOX_URL = "/api/v1/account/inbox"
ORDERS_URL = "/api/v1/workspace/orders"


def _make_restaurant(slug="alpha-kitchen", name_en="Alpha Kitchen", name_ar="مطبخ ألفا"):
    return Restaurant.objects.create(
        slug=slug,
        name_en=name_en,
        name_ar=name_ar,
        description_en="Test restaurant",
        description_ar="مطعم تجريبي",
    )


def _make_user(email, password="secret password", language="en"):
    return User.objects.create_user(
        email=email, password=password, is_verified=True, language=language
    )


def _native_session(user, grant=None, password="secret password"):
    resp = Client().post(
        "/api/v1/auth/native-login",
        {"email": user.email, "password": password},
        content_type="application/json",
    )
    assert resp.status_code == 200, resp.content
    client = Client(HTTP_AUTHORIZATION="Bearer " + resp.json()["token"])
    if grant is not None and grant.role != "customer":
        sel = client.post(
            "/api/v1/workspace/select",
            {"grant_id": grant.pk},
            content_type="application/json",
        )
        assert sel.status_code == 200, sel.content
    return client


def _make_order(customer, restaurant, *, order_status="awaiting_acceptance"):
    token = uuid4().hex
    order = Order.objects.create(
        customer=customer,
        restaurant=restaurant,
        submission_key=f"sub-{token}",
        request_fingerprint=token.ljust(64, "0")[:64],
        quote_digest=uuid4().hex + uuid4().hex,
        payment_method="cash_on_delivery",
        order_status=order_status,
        delivery_status="pending",
        payment_status="cash_due",
        restaurant_name={"en": restaurant.name_en, "ar": restaurant.name_ar},
        restaurant_slug=restaurant.slug,
        lines=[],
        destination={"address": "12 Private St", "phone": "0590000000"},
        fulfillment_mode="merchant",
        subtotal=Decimal("50.00"),
        fee=Decimal("5.00"),
        discount=Decimal("0.00"),
        total=Decimal("55.00"),
        minimum_subtotal=Decimal("20.00"),
        currency="ILS",
        acceptance_deadline_at=timezone.now() + timedelta(minutes=10),
    )
    OrderEvent.objects.create(
        order=order,
        event_type="placed",
        from_status="",
        to_status=order_status,
        actor=customer,
        actor_role="customer",
    )
    return order


@pytest.fixture
def env(transactional_db, settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    restaurant = _make_restaurant()
    customer = _make_user("nadia@example.test", language="en")
    customer.grants.create(role="customer")
    other = _make_user("omar@example.test", language="ar")
    other.grants.create(role="customer")
    kitchen = _make_user("kitchen@example.test")
    kitchen_grant = kitchen.grants.create(
        role="restaurant", restaurant=restaurant, member_role="kitchen"
    )
    return {
        "restaurant": restaurant,
        "customer": customer,
        "customer_client": _native_session(customer),
        "other": other,
        "other_client": _native_session(other),
        "kitchen": kitchen,
        "kitchen_grant": kitchen_grant,
        "kitchen_client": _native_session(kitchen, kitchen_grant),
    }


def test_committed_accept_and_reject_deliver_localized_entries_and_ignore_other_events(env):
    accepted = _make_order(env["customer"], env["restaurant"])
    rejected = _make_order(env["customer"], env["restaurant"])

    assert NotificationEvent.objects.count() == 0
    assert InboxEntry.objects.count() == 0

    acc_resp = env["kitchen_client"].post(
        f"{ORDERS_URL}/{accepted.id}/accept",
        {"grant_id": env["kitchen_grant"].pk, "prep_time_minutes": 25},
        content_type="application/json",
    )
    assert acc_resp.status_code == 200

    # Advancing stage is not yet registered for #102 and emits no event.
    stage_resp = env["kitchen_client"].post(
        f"{ORDERS_URL}/{accepted.id}/stage",
        {"grant_id": env["kitchen_grant"].pk, "status": "preparing"},
        content_type="application/json",
    )
    assert stage_resp.status_code == 200

    rej_resp = env["kitchen_client"].post(
        f"{ORDERS_URL}/{rejected.id}/decline",
        {"grant_id": env["kitchen_grant"].pk, "reason": "Call 0591234567 with code 987654"},
        content_type="application/json",
    )
    assert rej_resp.status_code == 200

    en_entries = env["customer_client"].get(INBOX_URL + "?locale=en").json()["entries"]
    ar_entries = env["customer_client"].get(INBOX_URL + "?locale=ar").json()["entries"]
    assert env["other_client"].get(INBOX_URL).json() == {"entries": []}

    assert len(en_entries) == 2
    by_order_en = {e["order_id"]: e for e in en_entries}
    by_order_ar = {e["order_id"]: e for e in ar_entries}

    acc_en = by_order_en[str(accepted.id)]
    assert acc_en["kind"] == "order_accepted"
    assert acc_en["case_reference"] is None
    assert acc_en["read"] is False
    assert accepted.reference in acc_en["message"]
    assert "Alpha Kitchen" in acc_en["message"]
    assert "25" in acc_en["message"]
    assert "Private St" not in acc_en["message"]
    assert "0590000000" not in acc_en["message"]

    acc_ar = by_order_ar[str(accepted.id)]
    assert "تم قبول الطلب" in acc_ar["message"]
    assert "مطبخ ألفا" in acc_ar["message"]
    assert "25" in acc_ar["message"]

    rej_en = by_order_en[str(rejected.id)]
    assert rej_en["kind"] == "order_rejected"
    assert rej_en["case_reference"] is None
    assert rejected.reference in rej_en["message"]
    assert "Alpha Kitchen" in rej_en["message"]
    assert "Call 0591234567 with code 987654" not in rej_en["message"]

    rej_ar = by_order_ar[str(rejected.id)]
    assert "تم رفض الطلب" in rej_ar["message"]
    assert "مطبخ ألفا" in rej_ar["message"]
    assert "Call 0591234567 with code 987654" not in rej_ar["message"]


def test_rollback_produces_no_notification_and_replay_creates_no_duplicate(env):
    order = _make_order(env["customer"], env["restaurant"])

    # Failure before OrderEvent creation.
    with patch.object(Trip.objects, "create", side_effect=IntegrityError("trip failed")):
        failed = env["kitchen_client"].post(
            f"{ORDERS_URL}/{order.id}/accept",
            {"grant_id": env["kitchen_grant"].pk, "prep_time_minutes": 20},
            content_type="application/json",
        )
    assert failed.status_code == 409
    assert NotificationEvent.objects.count() == 0
    assert InboxEntry.objects.count() == 0

    # Failure after OrderEvent creation inside the same transaction.
    with pytest.raises(RuntimeError, match="rollback"), transaction.atomic():
        OrderEvent.objects.create(
            order=order,
            event_type="accepted",
            from_status="awaiting_acceptance",
            to_status="accepted",
            actor=env["kitchen"],
            actor_role="restaurant_kitchen",
            metadata={"prep_time_minutes": 20},
        )
        raise RuntimeError("rollback")
    assert NotificationEvent.objects.count() == 0
    assert InboxEntry.objects.count() == 0

    # Now commit acceptance, then replay post_save and create a duplicate OrderEvent.
    ok = env["kitchen_client"].post(
        f"{ORDERS_URL}/{order.id}/accept",
        {"grant_id": env["kitchen_grant"].pk, "prep_time_minutes": 20},
        content_type="application/json",
    )
    assert ok.status_code == 200
    ev = order.events.get(event_type="accepted")
    post_save.send(sender=OrderEvent, instance=ev, created=True)
    post_save.send(sender=OrderEvent, instance=ev, created=False)
    OrderEvent.objects.create(
        order=order,
        event_type="accepted",
        from_status="awaiting_acceptance",
        to_status="accepted",
        actor=env["kitchen"],
        actor_role="restaurant_kitchen",
        metadata={"prep_time_minutes": 20},
    )
    assert NotificationEvent.objects.count() == 1
    assert InboxEntry.objects.count() == 1


def test_enqueue_failure_never_reverses_order_change(env):
    order = _make_order(env["customer"], env["restaurant"])
    with patch(
        "apps.notifications.services.NotificationEvent.objects.get_or_create",
        side_effect=RuntimeError("outbox down"),
    ):
        resp = env["kitchen_client"].post(
            f"{ORDERS_URL}/{order.id}/accept",
            {"grant_id": env["kitchen_grant"].pk, "prep_time_minutes": 15},
            content_type="application/json",
        )
    assert resp.status_code == 200
    order.refresh_from_db()
    assert order.order_status == "accepted"
    assert NotificationEvent.objects.count() == 0
    assert InboxEntry.objects.count() == 0


def test_failed_delivery_backs_off_and_recovers_on_refresh(env):
    order = _make_order(env["customer"], env["restaurant"])
    with patch(
        "apps.notifications.services._write_inbox_entry",
        side_effect=RuntimeError("secret-token outage"),
    ):
        resp = env["kitchen_client"].post(
            f"{ORDERS_URL}/{order.id}/accept",
            {"grant_id": env["kitchen_grant"].pk, "prep_time_minutes": 30},
            content_type="application/json",
        )
    assert resp.status_code == 200
    order.refresh_from_db()
    assert order.order_status == "accepted"

    event = NotificationEvent.objects.get(order_id=order.id)
    assert event.status == NotificationEvent.STATUS_PENDING
    assert event.attempts == 1
    assert event.last_error == "RuntimeError"
    assert "secret-token" not in event.last_error
    assert event.delivered_at is None
    assert event.next_attempt_at > timezone.now()
    assert InboxEntry.objects.count() == 0

    # Refresh while deferred does not release early.
    assert env["customer_client"].get(INBOX_URL).json() == {"entries": []}
    assert InboxEntry.objects.count() == 0

    # Once retry window arrives, refresh after reconnect delivers and preserves event chronology.
    NotificationEvent.objects.filter(pk=event.pk).update(
        next_attempt_at=timezone.now() - timedelta(seconds=1)
    )
    entries = env["customer_client"].get(INBOX_URL + "?locale=en").json()["entries"]
    assert len(entries) == 1
    assert entries[0]["order_id"] == str(order.id)
    assert entries[0]["created_at"] == event.created_at.isoformat()
    event.refresh_from_db()
    assert event.status == NotificationEvent.STATUS_DELIVERED
    assert event.last_error == ""
    assert event.delivered_at is not None


def test_delayed_event_and_deliver_notifications_command(env, settings):
    settings.NOTIFICATIONS_MAX_ATTEMPTS = 2
    settings.NOTIFICATIONS_RETRY_BASE_SECONDS = 30

    queued = enqueue_event(
        event_key=f"custom:{uuid4()}",
        recipient_id=env["customer"].pk,
        kind="order_accepted",
        payload={"order_reference": "BB-QUEUED", "restaurant_name": {"en": "Cafe", "ar": "مقهى"}},
        immediate=False,
    )
    deferred = enqueue_event(
        event_key=f"custom:{uuid4()}",
        recipient_id=env["customer"].pk,
        kind="order_accepted",
        payload={"order_reference": "BB-DEFER", "restaurant_name": {"en": "Cafe", "ar": "مقهى"}},
        deliver_after=timezone.now() + timedelta(minutes=10),
    )

    # Neither unattempted nor future-scheduled events are delivered by GET.
    assert env["customer_client"].get(INBOX_URL).json() == {"entries": []}

    # Command delivers due unattempted event, leaves deferred event pending.
    call_command("deliver_notifications")
    queued.refresh_from_db()
    deferred.refresh_from_db()
    assert queued.status == NotificationEvent.STATUS_DELIVERED
    assert deferred.status == NotificationEvent.STATUS_PENDING

    # Exhaust retries on deferred event using --include-deferred.
    with patch("apps.notifications.services._write_inbox_entry", side_effect=RuntimeError("boom")):
        with pytest.raises(CommandError):
            call_command("deliver_notifications", "--include-deferred")
        deferred.refresh_from_db()
        assert deferred.status == NotificationEvent.STATUS_PENDING
        assert deferred.attempts == 1
        with pytest.raises(CommandError):
            call_command("deliver_notifications", "--include-deferred")
        deferred.refresh_from_db()
        assert deferred.status == NotificationEvent.STATUS_FAILED
        assert deferred.attempts == 2

    # Normal run skips exhausted failed event; --include-failed + --include-deferred recovers it.
    NotificationEvent.objects.filter(pk=deferred.pk).update(
        next_attempt_at=timezone.now() - timedelta(seconds=1)
    )
    call_command("deliver_notifications")
    deferred.refresh_from_db()
    assert deferred.status == NotificationEvent.STATUS_FAILED

    call_command("deliver_notifications", "--include-failed")
    deferred.refresh_from_db()
    assert deferred.status == NotificationEvent.STATUS_DELIVERED
    assert InboxEntry.objects.filter(event=deferred).count() == 1


def test_concurrent_delivery_produces_single_entry(env):
    event = enqueue_event(
        event_key=f"race:{uuid4()}",
        recipient_id=env["customer"].pk,
        kind="order_accepted",
        payload={"order_reference": "BB-RACE", "restaurant_name": {"en": "Cafe", "ar": "مقهى"}},
        immediate=False,
    )
    barrier = Barrier(2)

    def run():
        close_old_connections()
        try:
            barrier.wait(timeout=5)
            return deliver_event(event.pk)
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(run)
        f2 = pool.submit(run)
        outcomes = sorted([f1.result(), f2.result()])

    assert "delivered" in outcomes
    assert outcomes[0] in ("already_delivered", "delivered", "locked")
    assert InboxEntry.objects.filter(event=event).count() == 1


def test_registry_supports_case_and_custom_order_events(env):
    order = _make_order(env["customer"], env["restaurant"])
    try:
        register_kind(
            "case_updated",
            lambda p: (f"Case {p['case_reference']} updated.", f"تم تحديث الحالة {p['case_reference']}."),
        )
        register_kind(
            "order_ready_custom",
            lambda p: (f"Order {p['ref']} ready.", f"الطلب {p['ref']} جاهز."),
        )
        register_order_event_handler(
            "custom_ready",
            lambda ev: EventSpec(
                event_key=f"order:{ev.order_id}:custom_ready",
                recipient_id=ev.order.customer_id,
                kind="order_ready_custom",
                order_id=ev.order_id,
                payload={"ref": ev.order.reference},
            ),
        )

        enqueue_event(
            event_key="support_case:c1:reply:1",
            recipient_id=env["customer"].pk,
            kind="case_updated",
            case_reference="CASE-105",
            payload={"case_reference": "CASE-105"},
        )
        OrderEvent.objects.create(
            order=order,
            event_type="custom_ready",
            from_status="preparing",
            to_status="ready",
            actor=env["kitchen"],
            actor_role="restaurant_kitchen",
        )

        en = env["customer_client"].get(INBOX_URL + "?locale=en").json()["entries"]
        ar = env["customer_client"].get(INBOX_URL + "?locale=ar").json()["entries"]
        by_kind_en = {e["kind"]: e for e in en}
        by_kind_ar = {e["kind"]: e for e in ar}

        assert by_kind_en["case_updated"]["order_id"] is None
        assert by_kind_en["case_updated"]["case_reference"] == "CASE-105"
        assert by_kind_en["case_updated"]["message"] == "Case CASE-105 updated."
        assert by_kind_ar["case_updated"]["message"] == "تم تحديث الحالة CASE-105."

        assert by_kind_en["order_ready_custom"]["order_id"] == str(order.id)
        assert by_kind_en["order_ready_custom"]["case_reference"] is None
        assert by_kind_en["order_ready_custom"]["message"] == f"Order {order.reference} ready."
        assert by_kind_ar["order_ready_custom"]["message"] == f"الطلب {order.reference} جاهز."
    finally:
        _KIND_RENDERERS.pop("case_updated", None)
        _KIND_RENDERERS.pop("order_ready_custom", None)
        _ORDER_EVENT_HANDLERS.pop("custom_ready", None)
