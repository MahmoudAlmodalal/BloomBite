from datetime import timedelta
from decimal import Decimal
from io import StringIO
from unittest.mock import patch
from uuid import uuid4

import pytest
from django.core.management import CommandError, call_command
from django.db import transaction
from django.db.models.signals import post_save
from django.test import Client
from django.utils import timezone

from apps.accounts.models import LoginSession, User
from apps.catalog.models import Restaurant
from apps.notifications.models import InboxEntry, NotificationEvent
from apps.orders.models import Order, OrderEvent

from ..channel import PushChannelError
from ..models import PushDelivery, PushDevice, PushPreference
from ..services import deliver_push

PREFS_URL = "/api/v1/account/push/preferences"
DEVICE_URL = "/api/v1/account/push/device"
OPEN_URL = "/api/v1/account/push/open"
TEST_URL = "/api/v1/account/push/test"
INBOX_URL = "/api/v1/account/inbox"
ORDERS_URL = "/api/v1/workspace/orders"
NATIVE_LOGIN_URL = "/api/v1/auth/native-login"


def _native_client(email, password="secret password", grant=None):
    resp = Client().post(
        NATIVE_LOGIN_URL,
        {"email": email, "password": password},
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


def _register(client, token, *, platform="web", permission="granted", locale="en"):
    resp = client.post(
        DEVICE_URL,
        {
            "device_token": token,
            "platform": platform,
            "permission_state": permission,
            "locale": locale,
        },
        content_type="application/json",
    )
    assert resp.status_code == 200, resp.content


def _create_inbox_entry(
    recipient,
    *,
    kind="order_accepted",
    order_id=None,
    message_en="Order BB-SECRET99 from Alpha Kitchen to 12 Private St (0591234567).",
    message_ar="الطلب BB-SECRET99 من مطبخ ألفا إلى شارع خاص.",
):
    event = NotificationEvent.objects.create(
        event_key=f"push-del:{uuid4()}",
        recipient=recipient,
        kind=kind,
        order_id=order_id,
        status=NotificationEvent.STATUS_DELIVERED,
        delivered_at=timezone.now(),
    )
    return InboxEntry.objects.create(
        event=event,
        recipient=recipient,
        kind=kind,
        order_id=order_id,
        message_en=message_en,
        message_ar=message_ar,
    )


def _make_order(customer, restaurant):
    token = uuid4().hex
    order = Order.objects.create(
        customer=customer,
        restaurant=restaurant,
        submission_key=f"sub-{token}",
        request_fingerprint=token.ljust(64, "0")[:64],
        quote_digest=uuid4().hex + uuid4().hex,
        payment_method="cash_on_delivery",
        order_status="awaiting_acceptance",
        delivery_status="pending",
        payment_status="cash_due",
        restaurant_name={"en": restaurant.name_en, "ar": restaurant.name_ar},
        restaurant_slug=restaurant.slug,
        lines=[],
        destination={"address": "12 Private St", "phone": "0591234567"},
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
        to_status="awaiting_acceptance",
        actor=customer,
        actor_role="customer",
    )
    return order


@pytest.fixture
def env(transactional_db, settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    customer = User.objects.create_user(
        email="nadia@example.test", password="secret password", is_verified=True, language="en"
    )
    customer.grants.create(role="customer")
    other = User.objects.create_user(
        email="omar@example.test", password="secret password", is_verified=True, language="ar"
    )
    other.grants.create(role="customer")
    restaurant = Restaurant.objects.create(
        slug="alpha-kitchen",
        name_en="Alpha Kitchen",
        name_ar="مطبخ ألفا",
        description_en="Test",
        description_ar="تجربة",
    )
    kitchen = User.objects.create_user(
        email="kitchen@example.test", password="secret password", is_verified=True, language="en"
    )
    kitchen_grant = kitchen.grants.create(
        role="restaurant", restaurant=restaurant, member_role="kitchen"
    )
    return {
        "customer": customer,
        "customer_client": _native_client(customer.email),
        "other": other,
        "other_client": _native_client(other.email),
        "restaurant": restaurant,
        "kitchen_grant": kitchen_grant,
        "kitchen_client": _native_client(kitchen.email, grant=kitchen_grant),
    }


def test_committed_order_inbox_sends_generic_test_push_and_rollback_sends_none(env):
    _register(env["customer_client"], "cust-web-token-12345678", locale="ar")
    sent = []

    with patch("apps.push.services.send_push", side_effect=lambda p: sent.append(p) or "test:ok"):
        # Rolled-back InboxEntry transaction must enqueue and send nothing.
        with pytest.raises(RuntimeError, match="abort"), transaction.atomic():
            _create_inbox_entry(env["customer"])
            raise RuntimeError("abort")
        assert PushDelivery.objects.count() == 0
        assert sent == []

        # Committed order accept -> InboxEntry -> PushDelivery on test channel.
        order = _make_order(env["customer"], env["restaurant"])
        resp = env["kitchen_client"].post(
            f"{ORDERS_URL}/{order.id}/accept",
            {"grant_id": env["kitchen_grant"].pk, "prep_time_minutes": 25},
            content_type="application/json",
        )
        assert resp.status_code == 200

    assert PushDelivery.objects.count() == 1
    assert len(sent) == 1
    delivery = PushDelivery.objects.get()
    assert delivery.status == PushDelivery.STATUS_SENT
    assert delivery.channel == "test"
    assert delivery.category == "operational"
    assert delivery.provider_message_id == "test:ok"
    assert delivery.sent_at is not None

    # Lock-screen copy must stay strictly generic in Arabic.
    payload = sent[0]
    assert payload["channel"] == "test"
    assert payload["title"] == "BloomBite"
    serialized = f"{payload['title']} {payload['body']} {delivery.title} {delivery.body}"
    for secret in (order.reference, "Alpha Kitchen", "مطبخ ألفا", "Private St", "0591234567", "25"):
        assert secret not in serialized


def test_promotional_and_unknown_kinds_require_explicit_opt_in_and_stay_independent(env):
    _register(env["customer_client"], "cust-promo-token-123456", locale="en")
    sent = []

    with patch("apps.push.services.send_push", side_effect=lambda p: sent.append(p) or "test:ok"):
        # Default: operational=True, promotional=False -> promo & unknown skipped.
        _create_inbox_entry(env["customer"], kind="promo_offer", message_en="50% OFF CODE")
        _create_inbox_entry(env["customer"], kind="brand_new_unclassified")
        _create_inbox_entry(env["customer"], kind="order_discount")
        assert PushDelivery.objects.count() == 0
        assert sent == []

        # Disable operational, explicitly opt in to promotional.
        env["customer_client"].post(
            PREFS_URL,
            {"operational_enabled": False, "promotional_enabled": True},
            content_type="application/json",
        )
        _create_inbox_entry(env["customer"], kind="order_accepted")
        promo_entry = _create_inbox_entry(
            env["customer"], kind="promo_offer", message_en="SECRET50 discount at Alpha Kitchen"
        )

    assert len(sent) == 1
    delivery = PushDelivery.objects.get()
    assert delivery.inbox_entry_id == promo_entry.pk
    assert delivery.category == "promotional"
    assert "SECRET50" not in delivery.body
    assert "Alpha Kitchen" not in delivery.body
    assert "offer" in delivery.body.lower()


def test_duplicate_signals_and_retries_do_not_duplicate_and_inbox_survives_failures(env, settings):
    settings.PUSH_MAX_ATTEMPTS = 3
    settings.PUSH_RETRY_BASE_SECONDS = 30
    _register(env["customer_client"], "cust-retry-token-123456", locale="en")

    # Simulate transient failure during initial post-commit dispatch.
    with patch(
        "apps.push.services.send_push", side_effect=PushChannelError("timeout", retryable=True)
    ):
        entry = _create_inbox_entry(env["customer"], kind="order_accepted")

    # Originating InboxEntry remains committed and readable.
    entries = env["customer_client"].get(INBOX_URL + "?locale=en").json()["entries"]
    assert [e["id"] for e in entries] == [str(entry.pk)]

    delivery = PushDelivery.objects.get()
    assert delivery.status == PushDelivery.STATUS_PENDING
    assert delivery.attempts == 1
    assert delivery.last_error == "timeout"
    assert delivery.next_attempt_at > timezone.now()

    # Duplicate post_save signal creates no second delivery row.
    post_save.send(sender=InboxEntry, instance=entry, created=True)
    post_save.send(sender=InboxEntry, instance=entry, created=False)
    assert PushDelivery.objects.count() == 1

    # Opt-in retry once due via management command succeeds and never duplicates.
    PushDelivery.objects.filter(pk=delivery.pk).update(next_attempt_at=timezone.now() - timedelta(seconds=1))
    sent = []
    with patch("apps.push.services.send_push", side_effect=lambda p: sent.append(p) or "test:retry"):
        call_command("deliver_pushes", stdout=StringIO())
        # Calling again or calling deliver_push directly must not resend.
        call_command("deliver_pushes", stdout=StringIO())
        assert deliver_push(delivery.pk) == "already_sent"

    assert len(sent) == 1
    delivery.refresh_from_db()
    assert delivery.status == PushDelivery.STATUS_SENT
    assert delivery.provider_message_id == "test:retry"


def test_permanent_failure_marks_failed_and_command_exits_nonzero(env, settings):
    settings.PUSH_MAX_ATTEMPTS = 2
    _register(env["customer_client"], "cust-fail-token-1234567", locale="en")

    with patch(
        "apps.push.services.send_push",
        side_effect=PushChannelError("provider_down", retryable=False),
    ):
        entry = _create_inbox_entry(env["customer"], kind="order_accepted")

    assert InboxEntry.objects.filter(pk=entry.pk).exists()
    delivery = PushDelivery.objects.get()
    assert delivery.status == PushDelivery.STATUS_FAILED
    assert delivery.last_error == "provider_down"

    with (
        patch(
            "apps.push.services.send_push",
            side_effect=PushChannelError("still_down", retryable=True),
        ),
        pytest.raises(CommandError),
    ):
        call_command(
            "deliver_pushes",
            "--include-failed",
            "--include-deferred",
            stdout=StringIO(),
        )


def test_retry_blocks_opt_out_bulk_revocation_and_reassigned_device(env):
    shared_token = "shared-retry-token-1234567"
    _register(env["customer_client"], shared_token, locale="en")

    # 1. Opt-out cancels queued retry before channel call.
    with patch("apps.push.services.send_push", side_effect=PushChannelError("temp")):
        _create_inbox_entry(env["customer"], kind="order_accepted")
    d1 = PushDelivery.objects.get()
    PushPreference.objects.update_or_create(
        user=env["customer"],
        defaults={"operational_enabled": False},
    )
    with patch("apps.push.services.send_push") as mock_send:
        assert deliver_push(d1.pk, force=True) == "cancelled"
        mock_send.assert_not_called()
    d1.refresh_from_db()
    assert d1.status == PushDelivery.STATUS_CANCELLED
    assert d1.last_error == "opted_out"

    # 2. Bulk session revocation (bypasses post_save) deletes stale device & cancels delivery.
    PushPreference.objects.filter(user=env["customer"]).update(operational_enabled=True)
    with patch("apps.push.services.send_push", side_effect=PushChannelError("temp")):
        _create_inbox_entry(env["customer"], kind="order_accepted")
    d2 = PushDelivery.objects.exclude(pk=d1.pk).get()
    LoginSession.objects.filter(pk=d2.session_id).update(revoked_at=timezone.now())
    with patch("apps.push.services.send_push") as mock_send:
        assert deliver_push(d2.pk, force=True) == "cancelled"
        mock_send.assert_not_called()
    d2.refresh_from_db()
    assert d2.status == PushDelivery.STATUS_CANCELLED
    assert d2.last_error == "session_revoked"
    assert not PushDevice.objects.filter(user=env["customer"]).exists()

    # 3. Even if a delivery FK is pointed at another user's reassigned device, never deliver.
    _register(env["other_client"], shared_token, locale="ar")
    device_b = PushDevice.objects.get(user=env["other"])
    other_entry = _create_inbox_entry(env["customer"], kind="order_accepted")
    forged = PushDelivery.objects.create(
        inbox_entry=other_entry,
        recipient=env["customer"],
        device=device_b,
        session=device_b.session,
        token_digest=device_b.token_digest,
        dedupe_key=f"forged:{other_entry.pk}",
        category="operational",
        channel="test",
        locale="ar",
        title="BloomBite",
        body="generic",
        status=PushDelivery.STATUS_PENDING,
    )
    with patch("apps.push.services.send_push") as mock_send:
        assert deliver_push(forged.pk, force=True) == "cancelled"
        mock_send.assert_not_called()
    forged.refresh_from_db()
    assert forged.status == PushDelivery.STATUS_CANCELLED
    assert forged.last_error == "recipient_mismatch"


def test_open_rechecks_recipient_access_and_test_endpoint_honors_permission_and_opt_in(env):
    _register(env["customer_client"], "cust-open-token-1234567", locale="en")
    order_id = uuid4()

    with patch("apps.push.services.send_push", return_value="test:1"):
        entry = _create_inbox_entry(env["customer"], kind="order_accepted", order_id=order_id)
    delivery = PushDelivery.objects.get(inbox_entry=entry)

    # Unauthenticated and non-customer denied.
    assert Client().post(
        OPEN_URL, {"id": str(delivery.pk)}, content_type="application/json"
    ).status_code == 401
    assert env["kitchen_client"].post(
        OPEN_URL, {"id": str(delivery.pk)}, content_type="application/json"
    ).status_code == 403

    # Another customer cannot probe or open User A's delivery.
    wrong = env["other_client"].post(
        OPEN_URL, {"id": str(delivery.pk)}, content_type="application/json"
    )
    assert wrong.status_code == 404
    assert wrong.json() == {"error": "not_found"}

    # Bad input rejected.
    assert env["customer_client"].post(
        OPEN_URL + "?id=1", {"id": str(delivery.pk)}, content_type="application/json"
    ).status_code == 400
    assert env["customer_client"].post(
        OPEN_URL, {"id": "not-a-uuid"}, content_type="application/json"
    ).status_code == 400

    # Owner succeeds with safe deep link and idempotent opened_at.
    ok1 = env["customer_client"].post(
        OPEN_URL, {"id": str(delivery.pk)}, content_type="application/json"
    )
    assert ok1.status_code == 200
    assert "no-store" in ok1["Cache-Control"]
    assert ok1.json() == {
        "id": str(delivery.pk),
        "inbox_entry_id": str(entry.pk),
        "category": "operational",
        "destination": f"/orders/{order_id}",
        "order_id": str(order_id),
    }
    delivery.refresh_from_db()
    first_opened = delivery.opened_at
    assert first_opened is not None
    assert env["customer_client"].post(
        OPEN_URL, {"id": str(delivery.pk)}, content_type="application/json"
    ).status_code == 200
    delivery.refresh_from_db()
    assert delivery.opened_at == first_opened

    # Test endpoint requires granted device and category opt-in without creating InboxEntry.
    before_count = InboxEntry.objects.count()
    assert env["other_client"].post(
        TEST_URL, {"category": "operational"}, content_type="application/json"
    ).status_code == 409
    assert env["customer_client"].post(
        TEST_URL, {"category": "promotional"}, content_type="application/json"
    ).status_code == 409
    test_ok = env["customer_client"].post(
        TEST_URL, {"category": "operational"}, content_type="application/json"
    )
    assert test_ok.status_code == 200
    assert test_ok.json()["channel"] == "test"
    assert test_ok.json()["title"] == "BloomBite"
    assert test_ok.json()["destination"] == "/inbox"
    assert InboxEntry.objects.count() == before_count


def test_push_survives_missed_commit_callback_and_opens_owned_case(env):
    from apps.support.models import SupportCase

    _register(env["customer_client"], "cust-committed-12345678", locale="en")
    order = _make_order(env["customer"], env["restaurant"])
    case = SupportCase.objects.create(
        customer=env["customer"], order=order, submission_key="case", request_fingerprint="a" * 64
    )
    with patch("django.db.transaction.on_commit"), transaction.atomic():
        entry = _create_inbox_entry(env["customer"], kind="support_case_reply")
        entry.case_reference = case.reference
        entry.save(update_fields=["case_reference"])
    with patch("apps.push.services.send_push", return_value="test:sent") as send:
        call_command("deliver_pushes")
        send.assert_called_once()
    delivery = PushDelivery.objects.get(inbox_entry=entry)
    response = env["customer_client"].post(
        OPEN_URL, {"id": str(delivery.pk)}, content_type="application/json"
    )
    assert response.json()["destination"] == f"/help?case={case.reference}"
    case.customer = env["other"]
    case.save(update_fields=["customer"])
    assert env["customer_client"].post(
        OPEN_URL, {"id": str(delivery.pk)}, content_type="application/json"
    ).status_code == 404


@pytest.mark.parametrize("deployment", ["staging", "production", "unknown"])
def test_deployed_inbox_preserves_preferences_without_simulating_push(env, settings, deployment):
    settings.DJANGO_ENV = deployment
    customer = env["customer_client"]
    _register(customer, "deployed-device-token-12345")
    state = customer.get(PREFS_URL).json()
    assert state["channel"] == "test"
    assert not state["credentials_approved"] and not state["consent_approved"]
    assert state["delivery_enabled"] is False
    assert state["device"]["permission_state"] == "granted"
    assert state["device"]["active"] is False
    preference = customer.post(
        PREFS_URL, {"promotional_enabled": True}, content_type="application/json"
    ).json()
    assert preference["promotional_enabled"] and not preference["delivery_enabled"]
    with patch("apps.push.channel.TestPushChannel.send") as send:
        for category in ("operational", "promotional"):
            response = customer.post(
                TEST_URL, {"category": category}, content_type="application/json"
            )
            assert response.status_code == 404
            assert response.json() == {"error": "not_found"}
        first = _create_inbox_entry(env["customer"])
        second = _create_inbox_entry(env["customer"], kind="offer")
        assert not PushDelivery.objects.exists()
        entries = customer.get(INBOX_URL + "?locale=en").json()["entries"]
        assert {row["id"] for row in entries} == {str(first.pk), str(second.pk)}
        send.assert_not_called()


@pytest.mark.parametrize("deployment", ["staging", "production"])
def test_test_channel_and_retries_cannot_claim_delivery_after_deployment(env, settings, deployment):
    from ..channel import send_push

    customer = env["customer_client"]
    _register(customer, "old-test-device-token-12345")
    with patch("django.db.transaction.on_commit"), transaction.atomic():
        _create_inbox_entry(env["customer"])
    delivery = PushDelivery.objects.get()
    assert delivery.status == PushDelivery.STATUS_PENDING
    settings.DJANGO_ENV = deployment
    with pytest.raises(PushChannelError) as disabled:
        send_push({"delivery_id": str(delivery.pk)})
    assert not disabled.value.retryable
    with patch("apps.push.services.send_push") as send:
        output = StringIO()
        call_command("deliver_pushes", "--include-deferred", "--include-failed", stdout=output)
        assert "cancelled=1" in output.getvalue()
        assert deliver_push(delivery.pk, force=True, include_failed=True) == "cancelled"
        send.assert_not_called()
    response = customer.post(OPEN_URL, {"id": str(delivery.pk)}, content_type="application/json")
    assert response.status_code == 404
    delivery.refresh_from_db()
    assert delivery.status == PushDelivery.STATUS_CANCELLED
    assert delivery.last_error == "channel_disabled"
    assert not delivery.provider_message_id and not delivery.attempts
    assert delivery.sent_at is None and delivery.opened_at is None
