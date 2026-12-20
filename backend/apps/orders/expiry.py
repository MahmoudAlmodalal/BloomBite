"""Idempotent order acceptance expiry helpers."""

from django.db import IntegrityError, OperationalError, transaction
from django.utils import timezone

from .models import Order, OrderEvent
from .refunds import auto_reverse

_CONFLICT_SQLSTATES = ("40001", "40P01")


def mark_order_expired(order) -> OrderEvent:
    """Transition a locked overdue awaiting_acceptance order to expired.

    Caller must hold a row lock inside an active transaction. Leaves
    cash due untouched and reverses collected electronic payments.
    """
    order.order_status = "expired"
    order.delivery_status = "cancelled"
    auto_reverse(order)
    order.save(update_fields=["order_status", "delivery_status", "updated_at"])
    return OrderEvent.objects.create(
        order=order,
        event_type="expired",
        from_status="awaiting_acceptance",
        to_status="expired",
        actor=None,
        actor_role="system",
        reason="acceptance_timeout",
    )


def expire_order_if_overdue(order_id, now=None) -> bool:
    """Atomically expire a single overdue order if it is still awaiting acceptance."""
    now = now or timezone.now()
    try:
        with transaction.atomic():
            order = (
                Order.objects.select_for_update()
                .filter(
                    pk=order_id,
                    order_status="awaiting_acceptance",
                    acceptance_deadline_at__isnull=False,
                    acceptance_deadline_at__lte=now,
                )
                .first()
            )
            if order is None:
                return False
            mark_order_expired(order)
            return True
    except IntegrityError:
        return False
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) in _CONFLICT_SQLSTATES:
            return False
        raise


def expire_overdue_orders(now=None) -> int:
    """Expire all overdue awaiting_acceptance orders. Retry-safe and idempotent."""
    now = now or timezone.now()
    order_ids = list(
        Order.objects.filter(
            order_status="awaiting_acceptance",
            acceptance_deadline_at__isnull=False,
            acceptance_deadline_at__lte=now,
        )
        .order_by("acceptance_deadline_at", "id")
        .values_list("pk", flat=True)
    )
    expired = 0
    for order_id in order_ids:
        if expire_order_if_overdue(order_id, now=now):
            expired += 1
    return expired
