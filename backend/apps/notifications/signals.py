"""Django signal hooks connecting domain events to the durable outbox."""

import logging

from django.apps import apps
from django.db.models.signals import post_save

from .services import enqueue_order_event

logger = logging.getLogger("notifications")


def handle_order_event(sender, instance, created, raw=False, **kwargs):
    if raw or not created:
        return
    try:
        enqueue_order_event(instance)
    except Exception:
        logger.exception("Failed to enqueue notification for order event %s", instance.pk)


def register_signals() -> None:
    order_event_model = apps.get_model("orders", "OrderEvent")
    post_save.connect(
        handle_order_event,
        sender=order_event_model,
        dispatch_uid="notifications.handle_order_event",
    )
