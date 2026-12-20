"""Notification adapters for order pickup, delivery, and confirmed refund updates."""

import logging
from decimal import Decimal
from typing import Any

from django.apps import apps
from django.db.models.signals import post_save

from .registry import EventSpec, register_kind, register_order_event_handler
from .services import enqueue_event

logger = logging.getLogger("notifications")


def _restaurant_label(payload: dict[str, Any], locale: str) -> str:
    names = payload.get("restaurant_name")
    if not isinstance(names, dict):
        names = {}
    fallback_locale = "ar" if locale == "en" else "en"
    raw = names.get(locale) or names.get(fallback_locale) or payload.get("restaurant_slug") or ""
    label = str(raw).strip()
    if label:
        return label
    return "المطعم" if locale == "ar" else "the restaurant"


def _render_order_picked_up(payload: dict[str, Any]) -> tuple[str, str]:
    ref = str(payload.get("order_reference") or "").strip()
    en = f"Order {ref} was picked up from {_restaurant_label(payload, 'en')} and is on the way."
    ar = f"تم استلام الطلب {ref} من {_restaurant_label(payload, 'ar')} وهو في طريقه إليك."
    return en, ar


def _render_order_delivered(payload: dict[str, Any]) -> tuple[str, str]:
    ref = str(payload.get("order_reference") or "").strip()
    en = f"Order {ref} from {_restaurant_label(payload, 'en')} was delivered."
    ar = f"تم توصيل الطلب {ref} من {_restaurant_label(payload, 'ar')}."
    return en, ar


def _render_refund_confirmed(payload: dict[str, Any]) -> tuple[str, str]:
    ref = str(payload.get("order_reference") or "").strip()
    amount = str(payload.get("amount") or "").strip()
    currency = str(payload.get("currency") or "").strip()
    method = str(payload.get("method") or "").strip()
    value = f"{amount} {currency}".strip()
    if method == "cash":
        if value:
            return (
                f"A cash refund of {value} for order {ref} was confirmed.",
                f"تم تأكيد استرداد نقدي بقيمة {value} للطلب {ref}.",
            )
        return (
            f"A cash refund for order {ref} was confirmed.",
            f"تم تأكيد استرداد نقدي للطلب {ref}.",
        )
    if value:
        return (
            f"A refund of {value} for order {ref} was confirmed.",
            f"تم تأكيد استرداد مبلغ {value} للطلب {ref}.",
        )
    return (
        f"A refund for order {ref} was confirmed.",
        f"تم تأكيد استرداد للطلب {ref}.",
    )


def _order_update_spec(order_event: Any, *, event_name: str, kind: str) -> EventSpec:
    order = order_event.order
    return EventSpec(
        event_key=f"order:{order.pk}:{event_name}",
        recipient_id=order.customer_id,
        kind=kind,
        order_id=order.pk,
        payload={
            "order_reference": order.reference,
            "restaurant_name": order.restaurant_name,
            "restaurant_slug": order.restaurant_slug,
        },
    )


def _order_picked_up_spec(order_event: Any) -> EventSpec:
    return _order_update_spec(order_event, event_name="picked_up", kind="order_picked_up")


def _order_delivered_spec(order_event: Any) -> EventSpec:
    return _order_update_spec(order_event, event_name="delivered", kind="order_delivered")


def _enqueue_confirmed_refund(order: Any, *, method: str, record_id: Any, amount: Any) -> None:
    enqueue_event(
        event_key=f"order:{order.pk}:refund:{method}:{record_id}",
        recipient_id=order.customer_id,
        kind="refund_confirmed",
        order_id=order.pk,
        payload={
            "order_reference": order.reference,
            "amount": format(Decimal(str(amount)), ".2f"),
            "currency": order.currency,
            "method": method,
        },
    )


def handle_refund_saved(sender, instance, raw=False, **kwargs):
    if raw or instance.status != "completed":
        return
    try:
        order = instance.attempt.order
        _enqueue_confirmed_refund(
            order,
            method="electronic",
            record_id=instance.pk,
            amount=instance.amount,
        )
    except Exception:
        logger.exception("Failed to enqueue refund notification for refund %s", instance.pk)


def handle_cash_reimbursement_saved(sender, instance, raw=False, **kwargs):
    if raw or instance.status != "completed":
        return
    try:
        _enqueue_confirmed_refund(
            instance.order,
            method="cash",
            record_id=instance.pk,
            amount=instance.amount,
        )
    except Exception:
        logger.exception(
            "Failed to enqueue refund notification for cash reimbursement %s", instance.pk
        )


def register() -> None:
    """Register pickup, delivery, and confirmed refund notification adapters idempotently."""
    register_kind("order_picked_up", _render_order_picked_up)
    register_kind("order_delivered", _render_order_delivered)
    register_kind("refund_confirmed", _render_refund_confirmed)
    register_order_event_handler("picked_up", _order_picked_up_spec)
    register_order_event_handler("delivered", _order_delivered_spec)
    refund_model = apps.get_model("orders", "Refund")
    post_save.connect(
        handle_refund_saved,
        sender=refund_model,
        dispatch_uid="notifications.handle_refund_saved",
    )
    cash_model = apps.get_model("orders", "CashReimbursement")
    post_save.connect(
        handle_cash_reimbursement_saved,
        sender=cash_model,
        dispatch_uid="notifications.handle_cash_reimbursement_saved",
    )
