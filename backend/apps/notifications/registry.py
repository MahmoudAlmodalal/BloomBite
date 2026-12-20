"""Extensible registry for notification kinds and order-event adapters."""

from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any
from uuid import UUID


@dataclass(frozen=True)
class EventSpec:
    event_key: str
    recipient_id: int
    kind: str
    order_id: UUID | None = None
    case_reference: str | None = None
    payload: dict[str, Any] = field(default_factory=dict)


Renderer = Callable[[dict[str, Any]], tuple[str, str]]
OrderEventHandler = Callable[[Any], EventSpec | None]

_KIND_RENDERERS: dict[str, Renderer] = {}
_ORDER_EVENT_HANDLERS: dict[str, OrderEventHandler] = {}


def register_kind(kind: str, renderer: Renderer) -> None:
    """Register a localized (en, ar) message renderer for a notification kind."""
    _KIND_RENDERERS[kind] = renderer


def register_order_event_handler(event_type: str, handler: OrderEventHandler) -> None:
    """Register an adapter mapping an orders.OrderEvent.event_type to an EventSpec."""
    _ORDER_EVENT_HANDLERS[event_type] = handler


def get_order_event_handler(event_type: str) -> OrderEventHandler | None:
    return _ORDER_EVENT_HANDLERS.get(event_type)


def render_messages(kind: str, payload: dict[str, Any]) -> tuple[str, str]:
    renderer = _KIND_RENDERERS.get(kind)
    if renderer is None:
        raise ValueError(f"unknown_kind:{kind}")
    return renderer(payload)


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


def _render_order_accepted(payload: dict[str, Any]) -> tuple[str, str]:
    ref = str(payload.get("order_reference") or "").strip()
    en = f"Order {ref} was accepted by {_restaurant_label(payload, 'en')}."
    ar = f"تم قبول الطلب {ref} من {_restaurant_label(payload, 'ar')}."
    prep = payload.get("prep_time_minutes")
    if isinstance(prep, int) and not isinstance(prep, bool) and prep > 0:
        en = f"{en} Estimated prep time: {prep} min."
        ar = f"{ar} وقت التحضير المتوقع: {prep} دقيقة."
    return en, ar


def _render_order_rejected(payload: dict[str, Any]) -> tuple[str, str]:
    ref = str(payload.get("order_reference") or "").strip()
    en = f"Order {ref} was rejected by {_restaurant_label(payload, 'en')}."
    ar = f"تم رفض الطلب {ref} من {_restaurant_label(payload, 'ar')}."
    reason = str(payload.get("reason") or "").strip()
    if reason:
        en = f"{en} Reason: {reason}"
        ar = f"{ar} السبب: {reason}"
    return en, ar


def _order_accepted_spec(order_event: Any) -> EventSpec:
    order = order_event.order
    metadata = order_event.metadata if isinstance(order_event.metadata, dict) else {}
    prep = metadata.get("prep_time_minutes", order.prep_time_minutes)
    return EventSpec(
        event_key=f"order:{order.pk}:accepted",
        recipient_id=order.customer_id,
        kind="order_accepted",
        order_id=order.pk,
        payload={
            "order_reference": order.reference,
            "restaurant_name": order.restaurant_name,
            "restaurant_slug": order.restaurant_slug,
            "prep_time_minutes": prep,
        },
    )


def _order_rejected_spec(order_event: Any) -> EventSpec:
    order = order_event.order
    reason = str(order_event.reason or order.decline_reason or "").strip()
    return EventSpec(
        event_key=f"order:{order.pk}:rejected",
        recipient_id=order.customer_id,
        kind="order_rejected",
        order_id=order.pk,
        payload={
            "order_reference": order.reference,
            "restaurant_name": order.restaurant_name,
            "restaurant_slug": order.restaurant_slug,
            "reason": reason,
        },
    )


register_kind("order_accepted", _render_order_accepted)
register_kind("order_rejected", _render_order_rejected)
register_order_event_handler("accepted", _order_accepted_spec)
register_order_event_handler("rejected", _order_rejected_spec)
