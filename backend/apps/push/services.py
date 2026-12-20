"""Device lifecycle, consent gating, durable push outbox, and fail-safe delivery."""

import hashlib
import logging
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, OperationalError, models, transaction
from django.utils import timezone

from apps.notifications.models import InboxEntry

from .channel import PushChannelError, get_channel, send_push
from .models import PushDelivery, PushDevice, PushPreference

logger = logging.getLogger("push")

_MIN_TOKEN_LEN = 16
_MAX_TOKEN_LEN = 512
_CONFLICT_SQLSTATES = ("40001", "40P01")

_OPERATIONAL_KINDS = {
    "accepted",
    "rejected",
    "declined",
    "picked_up",
    "delivered",
    "cancelled",
    "refunded",
    "partially_refunded",
}
_OPERATIONAL_PREFIXES = (
    "order_",
    "refund_",
    "cash_reimbursement_",
    "cancellation_",
    "case_",
    "support_",
    "payment_",
    "dispatch_",
)
_CUSTOM_KIND_CATEGORIES: dict[str, str] = {}

_GENERIC_COPY = {
    PushDelivery.CATEGORY_OPERATIONAL: {
        "en": ("BloomBite", "You have a new order or account update. Open the app to view it."),
        "ar": ("BloomBite", "لديك تحديث جديد في حسابك. افتح التطبيق لعرض التفاصيل."),
    },
    PushDelivery.CATEGORY_PROMOTIONAL: {
        "en": ("BloomBite", "You have a new offer available. Open the app to view it."),
        "ar": ("BloomBite", "لديك عرض جديد متاح. افتح التطبيق لعرض التفاصيل."),
    },
}


def register_kind_category(kind: str, category: str) -> None:
    """Explicitly classify a notification kind as operational or promotional."""
    if category not in (PushDelivery.CATEGORY_OPERATIONAL, PushDelivery.CATEGORY_PROMOTIONAL):
        raise ValueError(f"invalid_category:{category}")
    _CUSTOM_KIND_CATEGORIES[kind.strip().lower().replace("-", "_")] = category


def classify_kind(kind: str) -> str:
    """Classify an InboxEntry.kind; unknown kinds fail closed to promotional."""
    normalized = kind.strip().lower().replace("-", "_")
    if normalized in _CUSTOM_KIND_CATEGORIES:
        return _CUSTOM_KIND_CATEGORIES[normalized]
    if normalized in _OPERATIONAL_KINDS or normalized.startswith(_OPERATIONAL_PREFIXES):
        return PushDelivery.CATEGORY_OPERATIONAL
    return PushDelivery.CATEGORY_PROMOTIONAL


def generic_lock_screen_copy(category: str, locale: str) -> tuple[str, str]:
    loc = "en" if locale == "en" else "ar"
    cat = (
        PushDelivery.CATEGORY_OPERATIONAL
        if category == PushDelivery.CATEGORY_OPERATIONAL
        else PushDelivery.CATEGORY_PROMOTIONAL
    )
    return _GENERIC_COPY[cat][loc]


def is_category_enabled(user_id: int, category: str) -> bool:
    pref = PushPreference.objects.filter(user_id=user_id).first()
    if category == PushDelivery.CATEGORY_OPERATIONAL:
        return True if pref is None else pref.operational_enabled
    return bool(
        pref is not None and pref.promotional_enabled and pref.promotional_opted_in_at is not None
    )


def _retry_delay_seconds(attempts: int) -> int:
    base = getattr(settings, "PUSH_RETRY_BASE_SECONDS", 30)
    return min(base * (2 ** max(attempts - 1, 0)), 3600)


def _max_attempts() -> int:
    return getattr(settings, "PUSH_MAX_ATTEMPTS", 5)


def hash_device_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def validate_device_token(value) -> str | None:
    if not isinstance(value, str):
        return None
    if not _MIN_TOKEN_LEN <= len(value) <= _MAX_TOKEN_LEN:
        return None
    if not value.isascii() or not value.isprintable() or any(ch.isspace() for ch in value):
        return None
    return value


def _cancel_pending(queryset, reason: str, now=None) -> int:
    return queryset.filter(status=PushDelivery.STATUS_PENDING).update(
        status=PushDelivery.STATUS_CANCELLED,
        last_error=reason[:128],
        updated_at=now or timezone.now(),
    )


def detach_session_devices(session_id, *, reason: str = "session_revoked") -> int:
    """Remove all device bindings for a session and cancel its pending deliveries."""
    now = timezone.now()
    with transaction.atomic():
        devices = list(PushDevice.objects.select_for_update().filter(session_id=session_id))
        device_ids = [device.pk for device in devices]
        if device_ids:
            _cancel_pending(
                PushDelivery.objects.filter(
                    models.Q(session_id=session_id) | models.Q(device_id__in=device_ids)
                ),
                reason,
                now=now,
            )
            PushDevice.objects.filter(pk__in=device_ids).delete()
        else:
            _cancel_pending(PushDelivery.objects.filter(session_id=session_id), reason, now=now)
        return len(device_ids)


def remove_session_devices(
    *, user, session, token_digest: str | None = None, reason: str = "device_removed"
) -> int:
    """Remove matching device binding(s) owned by the caller's session only."""
    now = timezone.now()
    qs = PushDevice.objects.select_for_update().filter(user=user, session=session)
    if token_digest is not None:
        qs = qs.filter(token_digest=token_digest)
    devices = list(qs)
    if not devices:
        return 0
    device_ids = [device.pk for device in devices]
    _cancel_pending(
        PushDelivery.objects.filter(device_id__in=device_ids),
        reason,
        now=now,
    )
    PushDevice.objects.filter(pk__in=device_ids).delete()
    return len(device_ids)


def register_device(
    *,
    user,
    session,
    device_token: str,
    platform: str,
    permission_state: str,
    locale: str,
) -> PushDevice:
    """Bind a device token digest to one active customer session.

    Reassigning a token from another user or session deletes the prior binding
    row and cancels its pending deliveries so old alerts can never cross accounts.
    """
    now = timezone.now()
    digest = hash_device_token(device_token)

    existing = PushDevice.objects.select_for_update().filter(token_digest=digest).first()
    if existing is not None and (existing.user_id != user.pk or existing.session_id != session.pk):
        _cancel_pending(
            PushDelivery.objects.filter(
                models.Q(device_id=existing.pk) | models.Q(token_digest=digest)
            ),
            "device_reassigned",
            now=now,
        )
        existing.delete()
        existing = None

    other_session_devices = list(
        PushDevice.objects.select_for_update()
        .filter(session=session)
        .exclude(token_digest=digest)
    )
    if other_session_devices:
        other_ids = [dev.pk for dev in other_session_devices]
        _cancel_pending(
            PushDelivery.objects.filter(device_id__in=other_ids),
            "device_replaced",
            now=now,
        )
        PushDevice.objects.filter(pk__in=other_ids).delete()

    if existing is None:
        _cancel_pending(
            PushDelivery.objects.filter(token_digest=digest),
            "device_reassigned",
            now=now,
        )
        device = PushDevice.objects.create(
            user=user,
            session=session,
            token_digest=digest,
            platform=platform,
            permission_state=permission_state,
            locale=locale,
        )
    else:
        device = existing
        device.platform = platform
        device.permission_state = permission_state
        device.locale = locale
        device.save(update_fields=["platform", "permission_state", "locale", "updated_at"])

    if device.permission_state != PushDevice.PERMISSION_GRANTED:
        _cancel_pending(
            PushDelivery.objects.filter(device_id=device.pk),
            "permission_revoked",
            now=now,
        )

    return device


def enqueue_push_for_inbox_entry(entry_id) -> list[PushDelivery]:
    """Create deduplicated generic push deliveries for a committed InboxEntry."""
    entry = InboxEntry.objects.filter(pk=entry_id).first()
    if entry is None:
        return []

    category = classify_kind(entry.kind)
    if not is_category_enabled(entry.recipient_id, category):
        return []

    now = timezone.now()
    devices = list(
        PushDevice.objects.select_related("session", "session__grant", "user").filter(
            user_id=entry.recipient_id,
            permission_state=PushDevice.PERMISSION_GRANTED,
            user__is_active=True,
            user__is_verified=True,
            user__closed_at=None,
            session__revoked_at=None,
            session__expires_at__gt=now,
            session__grant__user_id=entry.recipient_id,
            session__grant__active=True,
            session__grant__role="customer",
        )
    )
    if not devices:
        return []

    created_deliveries: list[PushDelivery] = []
    channel_name = get_channel().name
    for device in devices:
        title, body = generic_lock_screen_copy(category, device.locale)
        dedupe_key = f"{entry.pk}:{device.token_digest}"
        try:
            with transaction.atomic():
                delivery, created = PushDelivery.objects.get_or_create(
                    dedupe_key=dedupe_key,
                    defaults={
                        "inbox_entry": entry,
                        "recipient_id": entry.recipient_id,
                        "device": device,
                        "session_id": device.session_id,
                        "token_digest": device.token_digest,
                        "category": category,
                        "channel": channel_name,
                        "locale": device.locale,
                        "title": title,
                        "body": body,
                    },
                )
        except IntegrityError:
            continue
        if created:
            created_deliveries.append(delivery)
    return created_deliveries


def _cancel_delivery(delivery: PushDelivery, reason: str, now) -> str:
    delivery.status = PushDelivery.STATUS_CANCELLED
    delivery.last_error = reason[:128]
    delivery.save(update_fields=["status", "last_error", "updated_at"])
    return "cancelled"


def _eligibility_error(delivery: PushDelivery, now) -> tuple[str | None, PushDevice | None]:
    """Recheck recipient, session, device binding, permission, and consent before send."""
    if not is_category_enabled(delivery.recipient_id, delivery.category):
        return "opted_out", None
    if delivery.device_id is None:
        return "device_removed", None

    device = (
        PushDevice.objects.select_for_update(of=("self",))
        .select_related("user", "session", "session__grant")
        .filter(pk=delivery.device_id)
        .first()
    )
    if device is None:
        return "device_removed", None
    if device.user_id != delivery.recipient_id:
        return "recipient_mismatch", None
    if device.token_digest != delivery.token_digest:
        return "device_reassigned", None
    if delivery.session_id is None or device.session_id != delivery.session_id:
        return "device_reassigned", None

    user = device.user
    if not user.is_active or not user.is_verified or user.closed_at is not None:
        return "account_inactive", device

    session = device.session
    if (
        session.user_id != delivery.recipient_id
        or session.revoked_at is not None
        or session.expires_at <= now
    ):
        return "session_revoked", device

    grant = session.grant
    if grant is None or grant.user_id != delivery.recipient_id or not grant.active:
        return "session_revoked", device
    if grant.role != "customer":
        return "session_revoked", device

    if device.permission_state != PushDevice.PERMISSION_GRANTED:
        return "permission_revoked", None

    return None, None


def deliver_push(
    delivery_id,
    *,
    now=None,
    force: bool = False,
    include_failed: bool = False,
) -> str:
    """Deliver one PushDelivery idempotently after full recipient and session rechecks."""
    now = now or timezone.now()
    try:
        with transaction.atomic():
            delivery = (
                PushDelivery.objects.select_for_update(skip_locked=True)
                .filter(pk=delivery_id)
                .first()
            )
            if delivery is None:
                return (
                    "locked"
                    if PushDelivery.objects.filter(pk=delivery_id).exists()
                    else "not_found"
                )
            if delivery.status == PushDelivery.STATUS_SENT:
                return "already_sent"
            if delivery.status == PushDelivery.STATUS_CANCELLED:
                return "cancelled"
            if delivery.status == PushDelivery.STATUS_FAILED and not include_failed:
                return "failed"
            if not force and delivery.next_attempt_at > now:
                return "deferred"

            reason, stale_device = _eligibility_error(delivery, now)
            if reason is not None:
                if stale_device is not None and reason in ("session_revoked", "account_inactive"):
                    stale_device.delete()
                return _cancel_delivery(delivery, reason, now)

            title, body = generic_lock_screen_copy(delivery.category, delivery.locale)
            payload = {
                "delivery_id": str(delivery.pk),
                "channel": delivery.channel,
                "category": delivery.category,
                "locale": delivery.locale,
                "title": title,
                "body": body,
            }
            try:
                provider_message_id = send_push(payload)
            except PushChannelError as exc:
                delivery.attempts += 1
                delivery.last_error = exc.code[:128]
                exhausted = not exc.retryable or delivery.attempts >= _max_attempts()
                delivery.status = (
                    PushDelivery.STATUS_FAILED if exhausted else PushDelivery.STATUS_PENDING
                )
                delivery.next_attempt_at = now + timedelta(
                    seconds=_retry_delay_seconds(delivery.attempts)
                )
                delivery.save(
                    update_fields=[
                        "attempts",
                        "last_error",
                        "status",
                        "next_attempt_at",
                        "updated_at",
                    ]
                )
                logger.warning("Push delivery %s failed (%s)", delivery.pk, delivery.last_error)
                return "failed"
            except Exception as exc:
                delivery.attempts += 1
                delivery.last_error = type(exc).__name__[:128]
                delivery.status = (
                    PushDelivery.STATUS_FAILED
                    if delivery.attempts >= _max_attempts()
                    else PushDelivery.STATUS_PENDING
                )
                delivery.next_attempt_at = now + timedelta(
                    seconds=_retry_delay_seconds(delivery.attempts)
                )
                delivery.save(
                    update_fields=[
                        "attempts",
                        "last_error",
                        "status",
                        "next_attempt_at",
                        "updated_at",
                    ]
                )
                logger.exception("Unexpected push delivery failure for %s", delivery.pk)
                return "failed"

            delivery.status = PushDelivery.STATUS_SENT
            delivery.sent_at = now
            delivery.last_error = ""
            delivery.provider_message_id = str(provider_message_id)[:128]
            delivery.save(
                update_fields=[
                    "status",
                    "sent_at",
                    "last_error",
                    "provider_message_id",
                    "updated_at",
                ]
            )
            return "sent"
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) in _CONFLICT_SQLSTATES:
            return "locked"
        raise


def enqueue_and_deliver_for_inbox_entry_safe(entry_id) -> None:
    """Post-commit entry hook that never raises back into callers."""
    try:
        deliveries = enqueue_push_for_inbox_entry(entry_id)
        for delivery in deliveries:
            deliver_push(delivery.pk)
    except Exception:
        logger.exception("Unexpected error dispatching push for inbox entry %s", entry_id)


def deliver_due_pushes(
    *,
    limit: int = 100,
    now=None,
    include_failed: bool = False,
    include_deferred: bool = False,
) -> dict[str, int]:
    """Retry a batch of pending (and optionally failed/deferred) push deliveries."""
    now = now or timezone.now()
    statuses = (
        (PushDelivery.STATUS_PENDING, PushDelivery.STATUS_FAILED)
        if include_failed
        else (PushDelivery.STATUS_PENDING,)
    )
    qs = PushDelivery.objects.filter(status__in=statuses)
    if not include_deferred:
        qs = qs.filter(next_attempt_at__lte=now)

    delivery_ids = list(
        qs.order_by("next_attempt_at", "created_at", "id").values_list("pk", flat=True)[:limit]
    )
    counts = {
        "sent": 0,
        "already_sent": 0,
        "cancelled": 0,
        "deferred": 0,
        "locked": 0,
        "failed": 0,
        "not_found": 0,
    }
    for delivery_id in delivery_ids:
        outcome = deliver_push(
            delivery_id,
            now=now,
            force=include_deferred,
            include_failed=include_failed,
        )
        counts[outcome] = counts.get(outcome, 0) + 1
    return counts
