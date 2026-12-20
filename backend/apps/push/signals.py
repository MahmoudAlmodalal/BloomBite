"""Signal hooks connecting committed inbox entries and revoked sessions to push."""

import logging

from django.apps import apps
from django.db import transaction
from django.db.models.signals import post_save

from .services import detach_session_devices, enqueue_and_deliver_for_inbox_entry_safe

logger = logging.getLogger("push")


def handle_login_session(sender, instance, raw=False, **kwargs):
    if raw or instance.revoked_at is None:
        return
    try:
        detach_session_devices(instance.pk, reason="session_revoked")
    except Exception:
        logger.exception("Failed to detach push devices for revoked session %s", instance.pk)


def handle_inbox_entry(sender, instance, created, raw=False, **kwargs):
    if raw or not created:
        return
    entry_id = instance.pk
    transaction.on_commit(lambda: enqueue_and_deliver_for_inbox_entry_safe(entry_id))


def register_signals() -> None:
    login_session_model = apps.get_model("accounts", "LoginSession")
    inbox_entry_model = apps.get_model("notifications", "InboxEntry")
    post_save.connect(
        handle_login_session,
        sender=login_session_model,
        dispatch_uid="push.handle_login_session",
    )
    post_save.connect(
        handle_inbox_entry,
        sender=inbox_entry_model,
        dispatch_uid="push.handle_inbox_entry",
    )
