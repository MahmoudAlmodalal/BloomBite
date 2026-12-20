"""Customer payment attempts. Mutations serialize on the owning order row."""

from datetime import timedelta
from functools import wraps

from django.conf import settings
from django.db import OperationalError, transaction
from django.utils import timezone

from apps.accounts.core import error
from apps.accounts.destinations import check_access
from apps.cart.services import reprice
from apps.catalog.selectors.restaurants import visible_restaurants
from apps.delivery.models import DeliveryOption

from .models import OrderEvent
from .payments import available_payment_methods
from .saved import save_method, validate_saved


def collection_options(user, data):
    """Validate consent and resolve only customer-owned simulator references."""
    save = data.get("save_method", False)
    reference = data.get("saved_method_id")
    if not isinstance(save, bool) or (save and reference is not None):
        return None
    if not save and reference is None:
        return {}
    if data["payment_method"] != "electronic":
        return None
    if save:
        return {"save_method": True}
    mask = validate_saved(user, reference)
    if not mask:
        return None
    return {"saved_method_id": reference, "masked_reference": mask}


def start_attempt(order, expires_at, route, options):
    attempt = order.payment_attempts.create(
        amount=order.total,
        currency=order.currency,
        method=order.payment_method,
        expires_at=expires_at,
        apple_pay_route=route or "",
        **options,
    )
    attempt.events.create(kind="created", outcome="pending", needs_review=True)
    return attempt


def current_attempt(order):
    # Replacement marks the old attempt with a retry key, even when both
    # attempts share a timestamp. History may already have prefetched them.
    return max(
        order.payment_attempts.all(),
        key=lambda row: (not row.retry_key, row.created_at, row.pk),
        default=None,
    )


def payment_details(order, *, native=False):
    if order.order_status != "awaiting_payment":
        return {}
    attempt = current_attempt(order)
    if not attempt or attempt.expires_at <= timezone.now():
        return {}
    methods = available_payment_methods(
        order.currency, native=native, apple_pay_route=attempt.apple_pay_route
    )
    if attempt.status == "pending" and attempt.method in methods:
        return {"payment_url": f"/api/v1/payments/simulator/{attempt.pk}"}
    if attempt.status == "failed":
        return {"payment_methods": methods}
    return {}


def eligible(order, attempt):
    if order.order_status != "awaiting_payment" or attempt.expires_at <= timezone.now():
        return False
    try:
        lines = reprice(order.lines)
    except ValueError:
        return False
    if not lines or lines[0]["currency"] != order.currency or check_access(order.destination):
        return False
    option = DeliveryOption.objects.filter(zone__restaurant__in=visible_restaurants()).for_point(
        order.restaurant_id, order.destination["latitude"], order.destination["longitude"]
    )
    return (
        option is not None
        and option.mode == order.fulfillment_mode
        and option.currency == order.currency
        and option.minimum_subtotal <= order.subtotal
    )


def release(order):
    order.order_status = "awaiting_acceptance"
    order.acceptance_deadline_at = timezone.now() + timedelta(
        seconds=settings.ORDER_ACCEPTANCE_TIMEOUT_SECONDS
    )
    order.save()
    OrderEvent.objects.create(
        order=order,
        event_type="payment_confirmed" if order.payment_status == "paid" else "cash_selected",
        from_status="awaiting_payment",
        to_status=order.order_status,
        actor_role="system",
        metadata={"payment_method": order.payment_method},
    )


def _expire(order, reason):
    if order.order_status != "awaiting_payment":
        return
    order.order_status = "expired"
    order.delivery_status = "cancelled"
    order.save(update_fields=["order_status", "delivery_status", "updated_at"])
    OrderEvent.objects.create(
        order=order,
        event_type="expired",
        from_status="awaiting_payment",
        to_status="expired",
        actor_role="system",
        reason=reason,
    )


def recheck(order):
    """Read the provider ledger under the order lock, regardless of redirect data."""
    attempt = current_attempt(order)
    if not attempt:
        return True
    if attempt.expires_at <= timezone.now():
        _expire(order, "payment_timeout")
    if attempt.status != "pending":
        return True
    # The simulator can invalidate an unused session after deletion. A timeout
    # could already represent a charge, so it must await a provider outcome.
    if (
        attempt.provider_status == "pending"
        and attempt.saved_method_id
        and not validate_saved(order.customer, attempt.saved_method_id)
    ):
        attempt.provider_status = "failed"
        attempt.save(update_fields=["provider_status"])
    outcome = attempt.provider_status
    if attempt.amount != order.total or attempt.currency != order.currency:
        outcome = "mismatch"
    final = outcome in ("paid", "failed")
    attempt.events.create(kind="lookup", outcome=outcome, needs_review=outcome != "paid")
    if not final:
        return False
    attempt.events.filter(needs_review=True, outcome__in=["pending", "timeout"]).update(
        needs_review=False
    )
    attempt.status = outcome
    attempt.save(update_fields=["status"])
    order.payment_status = outcome
    if outcome == "paid" and attempt.save_method:
        save_method(order.customer, attempt.masked_reference)
    if outcome == "failed":
        order.save(update_fields=["payment_status", "updated_at"])
    elif eligible(order, attempt):
        release(order)
    else:
        from .refunds import auto_reverse

        _expire(order, "fulfillment_unavailable")
        order.save(update_fields=["payment_status", "updated_at"])
        auto_reverse(order)
    return True


def payment_transaction(view):
    """Refresh the repeatable-read snapshot after a concurrent order update."""

    @wraps(view)
    def handle(*args, **kwargs):
        for _ in range(3):
            try:
                with transaction.atomic():
                    return view(*args, **kwargs)
            except OperationalError as exc:
                if getattr(exc.__cause__, "sqlstate", None) not in ("40001", "40P01"):
                    raise
        return error("retry", 409)

    return handle
