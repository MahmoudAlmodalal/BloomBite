"""Customer-scoped inbox endpoints."""

import logging
from uuid import UUID

from django.db import transaction
from django.http import JsonResponse
from django.utils import timezone

from apps.accounts.core import endpoint, error
from apps.cart.services import require_active_customer

from .models import InboxEntry
from .services import deliver_due_events

logger = logging.getLogger("notifications")

_LOCALES = ("en", "ar")
_FILTERS = ("all", "unread")


def _parse_inbox_query(params, user):
    if not set(params.keys()).issubset({"locale", "filter"}):
        return None, None, error("invalid", 400)
    for key in params:
        if len(params.getlist(key)) != 1:
            return None, None, error("invalid", 400)

    if "locale" in params:
        locale = params["locale"]
        if locale not in _LOCALES:
            return None, None, error("invalid_locale", 400)
    else:
        locale = user.language if user.language in _LOCALES else "ar"

    entry_filter = params.get("filter", "all")
    if entry_filter not in _FILTERS:
        return None, None, error("invalid_filter", 400)

    return locale, entry_filter, None


def _serialize_entry(entry, locale):
    return {
        "id": str(entry.pk),
        "kind": entry.kind,
        "message": entry.message_ar if locale == "ar" else entry.message_en,
        "order_id": str(entry.order_id) if entry.order_id is not None else None,
        "case_reference": entry.case_reference or None,
        "read": entry.read_at is not None,
        "created_at": entry.created_at.isoformat(),
    }


@endpoint(method=("GET",), access="customer")
def inbox(request):
    locale, entry_filter, err = _parse_inbox_query(request.GET, request.identity)
    if err is not None:
        return err

    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)

    try:
        deliver_due_events(recipient_id=request.identity.pk, min_attempts=1)
    except Exception:
        logger.exception("Failed to retry due inbox events for user %s", request.identity.pk)

    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)

        qs = InboxEntry.objects.filter(recipient=request.identity)
        if entry_filter == "unread":
            qs = qs.filter(read_at__isnull=True)
        entries = [_serialize_entry(entry, locale) for entry in qs.order_by("-created_at", "-id")]

    return JsonResponse({"entries": entries})


def _parse_entry_id(data):
    if set(data) != {"id"}:
        return None
    if hasattr(data, "getlist") and len(data.getlist("id")) != 1:
        return None
    raw_id = data.get("id")
    if not isinstance(raw_id, str):
        return None
    try:
        return UUID(raw_id)
    except ValueError:
        return None


@endpoint(method=("POST",), access="customer")
@transaction.atomic
def mark_read(request):
    if not require_active_customer(request):
        return error("unauthorized", 401)
    if request.GET:
        return error("invalid", 400)
    entry_id = _parse_entry_id(request.data)
    if entry_id is None:
        return error("invalid", 400)

    entry = (
        InboxEntry.objects.select_for_update().filter(pk=entry_id, recipient=request.identity).first()
    )
    if entry is None:
        return error("not_found", 404)
    if entry.read_at is None:
        entry.read_at = timezone.now()
        entry.save(update_fields=["read_at"])
    return JsonResponse({"id": str(entry.pk), "read": True})
