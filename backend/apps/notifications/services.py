"""Durable notification outbox enqueueing and fail-safe delivery."""

import logging
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, OperationalError, transaction
from django.utils import timezone

from .models import InboxEntry, NotificationEvent
from .registry import get_order_event_handler, render_messages

logger = logging.getLogger("notifications")
_CONFLICT_SQLSTATES = ("40001", "40P01")


def _retry_delay_seconds(attempts: int) -> int:
    base = getattr(settings, "NOTIFICATIONS_RETRY_BASE_SECONDS", 30)
    return min(base * (2 ** max(attempts - 1, 0)), 3600)


def _max_attempts() -> int:
    return getattr(settings, "NOTIFICATIONS_MAX_ATTEMPTS", 5)


def enqueue_event(
    *,
    event_key: str,
    recipient_id: int,
    kind: str,
    order_id=None,
    case_reference: str | None = None,
    payload: dict | None = None,
    deliver_after=None,
    immediate: bool = True,
) -> NotificationEvent | None:
    """Persist a unique durable notification event inside a savepoint.

    Schedules fail-safe post-commit delivery when created with immediate=True
    and a due deliver_after timestamp.
    """
    now = timezone.now()
    effective_due = deliver_after if deliver_after is not None else now
    try:
        with transaction.atomic():
            event, created = NotificationEvent.objects.get_or_create(
                event_key=event_key,
                defaults={
                    "recipient_id": recipient_id,
                    "kind": kind,
                    "order_id": order_id,
                    "case_reference": case_reference or "",
                    "payload": dict(payload or {}),
                    "next_attempt_at": effective_due,
                },
            )
    except IntegrityError:
        return NotificationEvent.objects.filter(event_key=event_key).first()

    if created and immediate and effective_due <= now:
        event_id = event.pk
        transaction.on_commit(lambda: deliver_event_safe(event_id))
    return event


def enqueue_order_event(order_event) -> NotificationEvent | None:
    """Enqueue a notification for a registered orders.OrderEvent, if any."""
    handler = get_order_event_handler(order_event.event_type)
    if handler is None:
        return None
    spec = handler(order_event)
    if spec is None:
        return None
    return enqueue_event(
        event_key=spec.event_key,
        recipient_id=spec.recipient_id,
        kind=spec.kind,
        order_id=spec.order_id,
        case_reference=spec.case_reference,
        payload=spec.payload,
    )


def _write_inbox_entry(event: NotificationEvent) -> InboxEntry:
    message_en, message_ar = render_messages(event.kind, event.payload)
    entry, _ = InboxEntry.objects.get_or_create(
        event=event,
        defaults={
            "recipient_id": event.recipient_id,
            "kind": event.kind,
            "order_id": event.order_id,
            "case_reference": event.case_reference,
            "message_en": message_en,
            "message_ar": message_ar,
            "created_at": event.created_at,
        },
    )
    return entry


def deliver_event(
    event_id,
    *,
    now=None,
    force: bool = False,
    include_failed: bool = False,
) -> str:
    """Deliver one NotificationEvent idempotently with durable retry scheduling."""
    now = now or timezone.now()
    try:
        with transaction.atomic():
            event = (
                NotificationEvent.objects.select_for_update(skip_locked=True)
                .filter(pk=event_id)
                .first()
            )
            if event is None:
                return (
                    "locked"
                    if NotificationEvent.objects.filter(pk=event_id).exists()
                    else "not_found"
                )
            if event.status == NotificationEvent.STATUS_DELIVERED:
                return "already_delivered"
            if event.status == NotificationEvent.STATUS_FAILED and not include_failed:
                return "failed"
            if not force and event.next_attempt_at > now:
                return "deferred"

            try:
                with transaction.atomic():
                    _write_inbox_entry(event)
            except Exception as exc:
                event.attempts += 1
                event.last_error = type(exc).__name__[:256]
                event.status = (
                    NotificationEvent.STATUS_FAILED
                    if event.attempts >= _max_attempts()
                    else NotificationEvent.STATUS_PENDING
                )
                event.next_attempt_at = now + timedelta(seconds=_retry_delay_seconds(event.attempts))
                event.save(
                    update_fields=[
                        "attempts",
                        "last_error",
                        "status",
                        "next_attempt_at",
                        "updated_at",
                    ]
                )
                logger.exception("Notification delivery failed for event %s", event.pk)
                return "failed"

            event.status = NotificationEvent.STATUS_DELIVERED
            event.delivered_at = now
            event.last_error = ""
            event.save(update_fields=["status", "delivered_at", "last_error", "updated_at"])
            return "delivered"
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) in _CONFLICT_SQLSTATES:
            return "locked"
        raise


def deliver_event_safe(event_id) -> str:
    """Best-effort delivery wrapper for transaction.on_commit callbacks."""
    try:
        return deliver_event(event_id)
    except Exception:
        logger.exception("Unexpected error delivering notification event %s", event_id)
        return "failed"


def deliver_due_events(
    *,
    recipient_id=None,
    limit: int = 100,
    now=None,
    include_failed: bool = False,
    include_deferred: bool = False,
    min_attempts: int = 0,
) -> dict[str, int]:
    """Retry a batch of pending (and optionally failed/deferred) events."""
    now = now or timezone.now()
    statuses = (
        (NotificationEvent.STATUS_PENDING, NotificationEvent.STATUS_FAILED)
        if include_failed
        else (NotificationEvent.STATUS_PENDING,)
    )
    qs = NotificationEvent.objects.filter(status__in=statuses)
    if recipient_id is not None:
        qs = qs.filter(recipient_id=recipient_id)
    if min_attempts > 0:
        qs = qs.filter(attempts__gte=min_attempts)
    if not include_deferred:
        qs = qs.filter(next_attempt_at__lte=now)

    event_ids = list(
        qs.order_by("next_attempt_at", "created_at", "id").values_list("pk", flat=True)[:limit]
    )
    counts = {
        "delivered": 0,
        "already_delivered": 0,
        "deferred": 0,
        "locked": 0,
        "failed": 0,
        "not_found": 0,
    }
    for event_id in event_ids:
        outcome = deliver_event(
            event_id,
            now=now,
            force=include_deferred,
            include_failed=include_failed,
        )
        counts[outcome] = counts.get(outcome, 0) + 1
    return counts
