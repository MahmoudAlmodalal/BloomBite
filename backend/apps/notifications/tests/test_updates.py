from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

import pytest
from django.apps import apps
from django.db import transaction
from django.db.models.signals import post_save
from django.test import Client
from django.utils import timezone

from apps.accounts.models import User
from apps.accounts.tests.test_addresses import post
from apps.orders.models import CashReimbursement, OrderEvent, Refund
from apps.orders.tests import test_cash_reimbursements, test_delivery, test_hosted, test_refunds
from apps.orders.tests.test_cash_reimbursements import approval
from apps.orders.tests.test_delivery import deliver
from apps.orders.tests.test_expiry_and_console import _platform_cookie_client
from apps.orders.tests.test_pickup import collect
from apps.orders.tests.test_placement import ORDERS
from apps.orders.tests.test_refunds import FINANCE_URL, finance_request

CASH_URL = "/api/v1/staff/cash-reimbursements/actions"
RECONCILE_URL = "/api/v1/staff/payments/reconcile"


def _post_json(client, url, data):
    payload = dict(data)
    if "revision" in payload:
        payload["revision"] = int(payload["revision"])
    return client.post(url, payload, content_type="application/json")

INBOX_URL = "/api/v1/account/inbox"
CUSTOMER_ORDERS_URL = "/api/v1/account/orders"

pytestmark = pytest.mark.django_db(transaction=True)

dispatch = test_delivery.dispatch
assigned = test_delivery.assigned
ready = test_delivery.ready
receipt = test_delivery.receipt
picked_up = test_delivery.picked_up
finance = test_cash_reimbursements.finance
devices = test_hosted.devices
checkout = test_hosted.checkout
seeded = test_hosted.seeded
simulator = test_hosted.simulator
payment = test_hosted.payment
placed = test_refunds.placed
captured = test_refunds.captured


def _customer_client(user, password="secret password"):
    client = Client()
    resp = post(client, "/api/v1/auth/login", email=user.email, password=password)
    assert resp.status_code == 200, resp.content
    return client


def _ensure_customer_grant(user):
    if not user.grants.filter(role="customer", active=True).exists():
        user.grants.create(role="customer")


@pytest.fixture
def updates_registered():
    from apps.notifications import order_updates
    from apps.notifications.registry import _KIND_RENDERERS, _ORDER_EVENT_HANDLERS

    kinds = ("order_picked_up", "order_delivered", "refund_confirmed")
    event_types = ("picked_up", "delivered")
    saved_kinds = {k: _KIND_RENDERERS.get(k) for k in kinds}
    saved_handlers = {e: _ORDER_EVENT_HANDLERS.get(e) for e in event_types}
    refund_model = apps.get_model("orders", "Refund")
    cash_model = apps.get_model("orders", "CashReimbursement")
    had_refund = any(
        uid == "notifications.handle_refund_saved"
        for (uid, _), _ in ((r[0], r[1]) for r in post_save.receivers if isinstance(r[0], tuple))
    )
    had_cash = any(
        uid == "notifications.handle_cash_reimbursement_saved"
        for (uid, _), _ in ((r[0], r[1]) for r in post_save.receivers if isinstance(r[0], tuple))
    )

    order_updates.register()
    try:
        yield order_updates
    finally:
        for k, prev in saved_kinds.items():
            if prev is None:
                _KIND_RENDERERS.pop(k, None)
            else:
                _KIND_RENDERERS[k] = prev
        for e, prev in saved_handlers.items():
            if prev is None:
                _ORDER_EVENT_HANDLERS.pop(e, None)
            else:
                _ORDER_EVENT_HANDLERS[e] = prev
        if not had_refund:
            post_save.disconnect(
                sender=refund_model,
                dispatch_uid="notifications.handle_refund_saved",
            )
        if not had_cash:
            post_save.disconnect(
                sender=cash_model,
                dispatch_uid="notifications.handle_cash_reimbursement_saved",
            )


def test_pickup_and_delivery_produce_localized_entries_once(
    updates_registered, dispatch, assigned, ready
):
    from apps.notifications.models import InboxEntry, NotificationEvent

    trip, _, _ = dispatch
    order = trip.order
    _ensure_customer_grant(order.customer)
    customer = _customer_client(order.customer)
    pickup_code = ready[2]

    # Preparing and ready transitions (already run by `ready`) emit no alerts.
    assert customer.get(INBOX_URL).json() == {"entries": []}
    assert NotificationEvent.objects.count() == 0

    assert collect(*assigned, pickup_code).status_code == 200
    # Replaying pickup request and duplicating OrderEvent create no second alert.
    assert collect(*assigned, pickup_code).status_code == 200
    pickup_ev = order.events.get(event_type="picked_up")
    post_save.send(sender=OrderEvent, instance=pickup_ev, created=True)
    post_save.send(sender=OrderEvent, instance=pickup_ev, created=False)
    OrderEvent.objects.create(
        order=order,
        event_type="picked_up",
        from_status="ready",
        to_status="out_for_delivery",
        actor=pickup_ev.actor,
        actor_role="driver",
    )

    delivery_code = customer.get(f"{CUSTOMER_ORDERS_URL}/{order.pk}").json()["delivery_code"]
    en_after_pickup = customer.get(INBOX_URL + "?locale=en").json()["entries"]
    ar_after_pickup = customer.get(INBOX_URL + "?locale=ar").json()["entries"]
    assert len(en_after_pickup) == 1
    assert en_after_pickup[0]["kind"] == "order_picked_up"
    assert en_after_pickup[0]["order_id"] == str(order.pk)
    assert en_after_pickup[0]["case_reference"] is None
    assert order.reference in en_after_pickup[0]["message"]
    assert "picked up" in en_after_pickup[0]["message"].lower()
    assert pickup_code not in en_after_pickup[0]["message"]
    assert delivery_code not in en_after_pickup[0]["message"]
    assert "42 Olive Street" not in en_after_pickup[0]["message"]
    assert "استلام" in ar_after_pickup[0]["message"]
    assert order.reference in ar_after_pickup[0]["message"]

    assert deliver(*assigned, delivery_code, cash_collected="35.00").status_code == 200
    # Replaying delivery confirmation and duplicating OrderEvent create no second alert.
    assert deliver(*assigned, delivery_code, cash_collected="35.00").status_code == 200
    delivered_ev = order.events.get(event_type="delivered")
    post_save.send(sender=OrderEvent, instance=delivered_ev, created=True)
    OrderEvent.objects.create(
        order=order,
        event_type="delivered",
        from_status="out_for_delivery",
        to_status="delivered",
        actor=delivered_ev.actor,
        actor_role="driver",
    )

    assert NotificationEvent.objects.count() == 2
    assert InboxEntry.objects.count() == 2
    en_entries = customer.get(INBOX_URL + "?locale=en").json()["entries"]
    ar_entries = customer.get(INBOX_URL + "?locale=ar").json()["entries"]
    by_kind_en = {e["kind"]: e for e in en_entries}
    by_kind_ar = {e["kind"]: e for e in ar_entries}

    assert set(by_kind_en) == {"order_picked_up", "order_delivered"}
    deliv_en = by_kind_en["order_delivered"]
    assert deliv_en["order_id"] == str(order.pk)
    assert deliv_en["case_reference"] is None
    assert order.reference in deliv_en["message"]
    assert "delivered" in deliv_en["message"].lower()
    assert delivery_code not in deliv_en["message"]
    assert pickup_code not in deliv_en["message"]
    assert "42 Olive Street" not in deliv_en["message"]
    assert "توصيل" in by_kind_ar["order_delivered"]["message"]
    assert order.reference in by_kind_ar["order_delivered"]["message"]


def test_electronic_refund_only_notifies_when_confirmed_and_deduplicates(
    updates_registered, devices, placed, settings
):
    from apps.notifications.models import InboxEntry, NotificationEvent

    web, phone = devices
    order_url = f"{ORDERS}/{placed['id']}"
    assert Client().post(placed["payment_url"] + "/session", {"action": "approve"}, content_type="application/json").status_code == 200

    # Timeout leaves refund pending even though provider_status is completed -> no alert.
    settings.SIMULATOR_REFUND_OUTCOME = "timeout"
    assert post(web, order_url + "/cancel").status_code == 200
    refund = Refund.objects.get(attempt__order_id=placed["id"])
    assert refund.status == "pending"
    assert refund.provider_status == "completed"
    assert NotificationEvent.objects.filter(kind="refund_confirmed").count() == 0
    assert web.get(INBOX_URL).json() == {"entries": []}

    # Reconciling resolves pending -> completed and emits one localized refund_confirmed alert.
    ops, _, grant = _platform_cookie_client("ops@example.test", operations=True)
    assert (
        _post_json(
            ops,
            RECONCILE_URL,
            {
                "grant_id": grant.pk,
                "reference": placed["reference"],
                "evidence": "Secret processor log 99",
                "resolution": "Confirmed reversal",
            },
        ).status_code
        == 200
    )
    refund.refresh_from_db()
    assert refund.status == "completed"

    # Replays and redundant saves create no duplicate entry.
    refund.save()
    post_save.send(sender=Refund, instance=refund, created=True)
    post_save.send(sender=Refund, instance=refund, created=False)

    assert NotificationEvent.objects.filter(kind="refund_confirmed").count() == 1
    assert InboxEntry.objects.filter(kind="refund_confirmed").count() == 1
    en = phone.get(INBOX_URL + "?locale=en").json()["entries"]
    ar = phone.get(INBOX_URL + "?locale=ar").json()["entries"]
    assert len(en) == 1
    assert en[0]["kind"] == "refund_confirmed"
    assert en[0]["order_id"] == placed["id"]
    assert en[0]["case_reference"] is None
    assert placed["reference"] in en[0]["message"]
    assert "107.50 ILS" in en[0]["message"]
    assert "confirmed" in en[0]["message"].lower()
    assert "auto:" not in en[0]["message"]
    assert "Secret processor log" not in en[0]["message"]
    assert "تم تأكيد استرداد" in ar[0]["message"]
    assert "107.50 ILS" in ar[0]["message"]
    assert placed["reference"] in ar[0]["message"]


def test_failed_and_multiple_partial_electronic_refunds(
    updates_registered, devices, captured, settings
):
    from apps.notifications.models import InboxEntry, NotificationEvent

    web, _ = devices
    staff, data = finance_request(captured, claim="CASE-42", amount="50.00")

    # Failed electronic refund emits nothing.
    settings.SIMULATOR_REFUND_OUTCOME = "failed"
    assert _post_json(staff, FINANCE_URL, data).status_code == 200
    assert NotificationEvent.objects.filter(kind="refund_confirmed").count() == 0
    assert web.get(INBOX_URL).json() == {"entries": []}

    # Retrying the same claim to completion emits once; duplicate submit emits nothing extra.
    settings.SIMULATOR_REFUND_OUTCOME = "completed"
    assert _post_json(staff, FINANCE_URL, data).status_code == 200
    assert _post_json(staff, FINANCE_URL, data).status_code == 200
    assert NotificationEvent.objects.filter(kind="refund_confirmed").count() == 1

    # A second distinct confirmed refund produces a second entry; no internal claim/evidence leaks.
    second = dict(data, claim="CASE-43", amount="57.50")
    assert _post_json(staff, FINANCE_URL, second).status_code == 200
    assert NotificationEvent.objects.filter(kind="refund_confirmed").count() == 2
    assert InboxEntry.objects.filter(kind="refund_confirmed").count() == 2
    en = web.get(INBOX_URL + "?locale=en").json()["entries"]
    messages = " | ".join(e["message"] for e in en)
    assert "50.00 ILS" in messages
    assert "57.50 ILS" in messages
    for secret in ("CASE-42", "CASE-43", "Signed adjustment", "Missing side", "finance@example.test"):
        assert secret not in messages


def test_cash_refund_only_notifies_when_completed_and_deduplicates(
    updates_registered, finance, dispatch, assigned, picked_up
):
    from apps.notifications.models import InboxEntry, NotificationEvent

    staff, _, grant = finance
    order = dispatch[0].order
    _ensure_customer_grant(order.customer)
    customer = _customer_client(order.customer)
    assert deliver(*assigned, picked_up, cash_collected="35.00").status_code == 200

    # Approve (pending), fail, and retry (pending) never emit refund_confirmed.
    data = dict(approval(grant, order), amount="10.00")
    assert _post_json(staff, CASH_URL, data).status_code == 200
    assert NotificationEvent.objects.filter(kind="refund_confirmed").count() == 0

    payout = {"grant_id": grant.pk, "claim": "CASE-542", "revision": "1"}
    assert _post_json(staff, CASH_URL, dict(payout, action="fail", evidence="No recipient")).status_code == 200
    assert NotificationEvent.objects.filter(kind="refund_confirmed").count() == 0

    assert (
        _post_json(
            staff, CASH_URL, dict(payout, action="retry", revision="2", evidence="Recipient available")
        ).status_code
        == 200
    )
    assert NotificationEvent.objects.filter(kind="refund_confirmed").count() == 0

    # Complete emits one localized cash refund_confirmed entry.
    assert (
        _post_json(
            staff, CASH_URL, dict(payout, action="complete", revision="3", evidence="Payout slip 114")
        ).status_code
        == 200
    )
    item = CashReimbursement.objects.get(claim="CASE-542")
    item.save()
    post_save.send(sender=CashReimbursement, instance=item, created=True)
    post_save.send(sender=CashReimbursement, instance=item, created=False)

    assert NotificationEvent.objects.filter(kind="refund_confirmed").count() == 1
    assert InboxEntry.objects.filter(kind="refund_confirmed").count() == 1
    en = [
        e for e in customer.get(INBOX_URL + "?locale=en").json()["entries"]
        if e["kind"] == "refund_confirmed"
    ]
    ar = [
        e for e in customer.get(INBOX_URL + "?locale=ar").json()["entries"]
        if e["kind"] == "refund_confirmed"
    ]
    assert len(en) == 1
    assert en[0]["order_id"] == str(order.pk)
    assert en[0]["case_reference"] is None
    assert order.reference in en[0]["message"]
    assert "cash refund" in en[0]["message"].lower()
    assert "10.00 ILS" in en[0]["message"]
    assert "استرداد نقدي" in ar[0]["message"]
    assert "10.00 ILS" in ar[0]["message"]
    assert order.reference in ar[0]["message"]
    for secret in ("CASE-542", "Missing dish", "Signed complaint", "Payout slip 114", "finance@example.test"):
        assert secret not in en[0]["message"]
        assert secret not in ar[0]["message"]

    # Second distinct completed cash reimbursement produces a second entry.
    second = dict(approval(grant, order), claim="CASE-543", amount="25.00")
    assert _post_json(staff, CASH_URL, second).status_code == 200
    assert (
        _post_json(
            staff,
            CASH_URL,
            {
                "grant_id": grant.pk,
                "claim": "CASE-543",
                "revision": "1",
                "action": "complete",
                "evidence": "Payout slip 115",
            },
        ).status_code
        == 200
    )
    assert NotificationEvent.objects.filter(kind="refund_confirmed").count() == 2
    assert InboxEntry.objects.filter(kind="refund_confirmed").count() == 2


def test_rollback_and_enqueue_failure_never_corrupt_order_or_refund_state(
    updates_registered, devices, placed, dispatch, assigned, ready
):
    from apps.notifications.models import InboxEntry, NotificationEvent

    # Rollback after OrderEvent(picked_up) leaves no notification.
    trip, _, _ = dispatch
    order = trip.order
    with pytest.raises(RuntimeError, match="rollback"), transaction.atomic():
        OrderEvent.objects.create(
            order=order,
            event_type="picked_up",
            from_status="ready",
            to_status="out_for_delivery",
            actor=assigned[0][0].grant.user,
            actor_role="driver",
        )
        raise RuntimeError("rollback")
    assert NotificationEvent.objects.count() == 0
    assert InboxEntry.objects.count() == 0

    # Rollback after Refund(completed) leaves no notification.
    web, _ = devices
    assert Client().post(placed["payment_url"] + "/session", {"action": "approve"}, content_type="application/json").status_code == 200
    attempt = apps.get_model("orders", "PaymentAttempt").objects.get(order_id=placed["id"])
    with pytest.raises(RuntimeError, match="refund rollback"), transaction.atomic():
        Refund.objects.create(
            attempt=attempt,
            claim="rollback-claim",
            amount=Decimal("10.00"),
            reason="test",
            evidence="ev",
            status="completed",
            provider_status="completed",
        )
        raise RuntimeError("refund rollback")
    assert NotificationEvent.objects.count() == 0

    # Enqueue failure on pickup never reverses order transition.
    with patch(
        "apps.notifications.services.NotificationEvent.objects.get_or_create",
        side_effect=RuntimeError("outbox down"),
    ):
        assert collect(*assigned, ready[2]).status_code == 200
    order.refresh_from_db()
    assert order.order_status == "out_for_delivery"
    assert NotificationEvent.objects.count() == 0

    # Enqueue failure on confirmed electronic refund never reverses cancellation/refund.
    with patch(
        "apps.notifications.order_updates.enqueue_event",
        side_effect=RuntimeError("outbox down"),
    ):
        assert post(web, f"{ORDERS}/{placed['id']}/cancel").status_code == 200
    assert Refund.objects.get(attempt__order_id=placed["id"]).status == "completed"
    assert NotificationEvent.objects.count() == 0

    # Enqueue failure on confirmed cash reimbursement never reverses completion.
    staff, _, grant = _platform_cookie_client("finance@example.test", finance=True)
    _ensure_customer_grant(order.customer)
    customer = _customer_client(order.customer)
    delivery_code = customer.get(f"{CUSTOMER_ORDERS_URL}/{order.pk}").json()["delivery_code"]
    assert deliver(*assigned, delivery_code, cash_collected="35.00").status_code == 200
    assert _post_json(staff, CASH_URL, dict(approval(grant, order), amount="10.00")).status_code == 200
    with patch(
        "apps.notifications.order_updates.enqueue_event",
        side_effect=RuntimeError("outbox down"),
    ):
        assert (
            _post_json(
                staff,
                CASH_URL,
                {
                    "grant_id": grant.pk,
                    "claim": "CASE-542",
                    "revision": "1",
                    "action": "complete",
                    "evidence": "Payout slip 99",
                },
            ).status_code
            == 200
        )
    assert CashReimbursement.objects.get(claim="CASE-542").status == "completed"
    assert NotificationEvent.objects.filter(kind="refund_confirmed").count() == 0


def test_delayed_update_event_recovers_on_refresh_preserving_chronology(
    updates_registered, devices, placed
):
    from apps.notifications.models import InboxEntry, NotificationEvent

    web, _ = devices
    assert Client().post(placed["payment_url"] + "/session", {"action": "approve"}, content_type="application/json").status_code == 200
    with patch(
        "apps.notifications.services._write_inbox_entry",
        side_effect=RuntimeError("secret-outage"),
    ):
        assert post(web, f"{ORDERS}/{placed['id']}/cancel").status_code == 200

    event = NotificationEvent.objects.get(order_id=placed["id"], kind="refund_confirmed")
    assert event.status == NotificationEvent.STATUS_PENDING
    assert event.attempts == 1
    assert event.last_error == "RuntimeError"
    assert event.next_attempt_at > timezone.now()
    assert InboxEntry.objects.filter(event=event).count() == 0

    # Refresh while deferred does not release early.
    assert web.get(INBOX_URL).json() == {"entries": []}

    # Once retry window arrives, inbox refresh delivers and keeps event created_at.
    NotificationEvent.objects.filter(pk=event.pk).update(
        next_attempt_at=timezone.now() - timedelta(seconds=1)
    )
    entries = web.get(INBOX_URL + "?locale=en").json()["entries"]
    assert len(entries) == 1
    assert entries[0]["kind"] == "refund_confirmed"
    assert entries[0]["created_at"] == event.created_at.isoformat()
    event.refresh_from_db()
    assert event.status == NotificationEvent.STATUS_DELIVERED
    assert event.last_error == ""


def test_register_is_idempotent_and_raw_signals_are_ignored(
    updates_registered, devices, placed, dispatch, assigned, picked_up
):
    from apps.notifications.models import NotificationEvent

    updates_registered.register()
    updates_registered.register()

    assert Client().post(placed["payment_url"] + "/session", {"action": "approve"}, content_type="application/json").status_code == 200
    assert post(devices[0], f"{ORDERS}/{placed['id']}/cancel").status_code == 200
    refund = Refund.objects.get(attempt__order_id=placed["id"])
    assert NotificationEvent.objects.filter(kind="refund_confirmed").count() == 1

    # Raw fixture-style post_save signals are ignored.
    other_refund = Refund(
        id=uuid4(),
        attempt=refund.attempt,
        claim="raw-refund",
        amount=Decimal("1.00"),
        reason="raw",
        evidence="ev",
        status="completed",
        provider_status="completed",
    )
    post_save.send(sender=Refund, instance=other_refund, created=True, raw=True)

    order = dispatch[0].order
    raw_cash = CashReimbursement(
        pk=999999,
        order=order,
        claim="RAW-CASH",
        amount=Decimal("1.00"),
        reason="raw",
        status="completed",
    )
    post_save.send(sender=CashReimbursement, instance=raw_cash, created=True, raw=True)
    assert NotificationEvent.objects.filter(kind="refund_confirmed").count() == 1


def test_alert_order_link_rechecks_auth_fetches_latest_status_and_blocks_foreign_or_stale(
    updates_registered, finance, dispatch, assigned, ready
):
    trip, _, _ = dispatch
    order = trip.order
    _ensure_customer_grant(order.customer)
    owner = _customer_client(order.customer)
    other = User.objects.create_user(
        email="stranger@example.test", password="other password", is_verified=True
    )
    other.grants.create(role="customer")
    other_client = _customer_client(other, password="other password")

    assert collect(*assigned, ready[2]).status_code == 200
    [alert] = owner.get(INBOX_URL + "?locale=en").json()["entries"]
    link = f"{CUSTOMER_ORDERS_URL}/{alert['order_id']}"

    # Unauthenticated access is denied.
    anon = Client().get(link)
    assert anon.status_code == 401
    assert anon.json() == {"error": "unauthorized"}

    # Owner follows alert and sees current out_for_delivery state.
    live_pickup = owner.get(link)
    assert live_pickup.status_code == 200
    assert "no-store" in live_pickup["Cache-Control"]
    assert live_pickup.json()["order_status"] == "out_for_delivery"
    delivery_code = live_pickup.json()["delivery_code"]

    # After delivery and completed cash refund, the same alert link fetches the latest state.
    assert deliver(*assigned, delivery_code, cash_collected="35.00").status_code == 200
    staff, _, grant = finance
    assert _post_json(staff, CASH_URL, dict(approval(grant, order), amount="10.00")).status_code == 200
    assert (
        _post_json(
            staff,
            CASH_URL,
            {
                "grant_id": grant.pk,
                "claim": "CASE-542",
                "revision": "1",
                "action": "complete",
                "evidence": "Payout slip 200",
            },
        ).status_code
        == 200
    )
    latest = owner.get(link).json()
    assert latest["order_status"] == "delivered"
    assert latest["returns"][0]["status"] == "completed"
    assert latest["returns"][0]["amount"] == "10.00"

    # Account switch discloses no foreign order details.
    foreign = other_client.get(link)
    assert foreign.status_code == 404
    assert foreign.json() == {"error": "order_not_found"}
    assert order.reference not in foreign.content.decode()
    assert other_client.get(INBOX_URL).json() == {"entries": []}

    # Stale / nonexistent order link returns 404 with no details.
    stale = owner.get(f"{CUSTOMER_ORDERS_URL}/{uuid4()}")
    assert stale.status_code == 404
    assert stale.json() == {"error": "order_not_found"}
