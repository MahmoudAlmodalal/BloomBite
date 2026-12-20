"""Serialization helpers for orders and their lifecycle events."""

from decimal import Decimal

CURRENT_STATUSES = {
    "awaiting_payment",
    "awaiting_acceptance",
    "accepted",
    "preparing",
    "ready",
    "delivery_review",
    "out_for_delivery",
}
PAST_STATUSES = {"failed", "delivered", "rejected", "cancelled", "expired"}


def _money(value: Decimal) -> str:
    return format(value, ".2f")


def _iso(value):
    return value.isoformat() if value is not None else None


def serialize_event(event):
    return {
        "id": event.pk,
        "event_type": event.event_type,
        "from_status": event.from_status,
        "to_status": event.to_status,
        "actor_id": event.actor_id,
        "actor_role": event.actor_role,
        "reason": event.reason,
        "metadata": event.metadata,
        "created_at": _iso(event.created_at),
    }


def serialize_order(order, *, include_timeline=False, native=None):
    from .cash import cash_returns
    from .hosted import payment_details
    from .refunds import electronic_returns

    payload = {
        **({"promotion_code": order.promotion["code"]} if order.promotion else {}),
        "id": str(order.id),
        "reference": order.reference,
        "customer_id": order.customer_id,
        "restaurant_id": str(order.restaurant_id),
        "restaurant_name": order.restaurant_name,
        "restaurant_slug": order.restaurant_slug,
        "payment_method": order.payment_method,
        "order_status": order.order_status,
        "delivery_status": order.delivery_status,
        "payment_status": order.payment_status,
        "notes": order.notes,
        "lines": order.lines,
        "destination": order.destination,
        "fulfillment_mode": order.fulfillment_mode,
        "subtotal": _money(order.subtotal),
        "fee": _money(order.fee),
        "discount": _money(order.discount),
        "total": _money(order.total),
        "minimum_subtotal": _money(order.minimum_subtotal),
        "currency": order.currency,
        "prep_time_minutes": order.prep_time_minutes,
        "decline_reason": order.decline_reason,
        "cancellation_reason": order.cancellation_reason,
        "cancellation_requested_at": _iso(order.cancellation_requested_at),
        "cancellation_request_reason": order.cancellation_request_reason,
        "acceptance_deadline_at": _iso(order.acceptance_deadline_at),
        "created_at": _iso(order.created_at),
        "updated_at": _iso(order.updated_at),
    }
    if native is not None:
        payload["returns"] = (
            cash_returns(order)
            if order.payment_method == "cash_on_delivery"
            else electronic_returns(order)
        )
        payload.update(payment_details(order, native=native))
    if include_timeline:
        payload["timeline"] = [serialize_event(event) for event in order.events.all()]
    return payload
