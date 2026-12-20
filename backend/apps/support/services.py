"""Validation, persistence, and serialization helpers for customer support cases."""

import json
import re
from hashlib import sha256
from uuid import UUID

from apps.orders.models import Order

from .models import SupportCase, SupportMessage

VALID_LOCALES = ("ar", "en")
MAX_SUBJECT_LENGTH = 160
MAX_MESSAGE_LENGTH = 2000

_REQUIRED_CREATE_KEYS = {"order_id", "topic", "message", "submission_key"}
_ALLOWED_CREATE_KEYS = _REQUIRED_CREATE_KEYS | {"subject", "locale"}
_SUBMISSION_KEY_RE = re.compile(r"^[a-zA-Z0-9_.:-]{1,128}$")
_CASE_REFERENCE_RE = re.compile(r"^SC-[A-F0-9]{8}$")
_VALID_TOPICS = set(SupportCase.Topic.values)


def parse_uuid(raw):
    if not isinstance(raw, str):
        return None
    try:
        parsed = UUID(raw)
    except (ValueError, TypeError, AttributeError):
        return None
    return str(parsed) if str(parsed) == raw.lower() else None


def parse_case_reference(raw):
    if not isinstance(raw, str):
        return None
    normalized = raw.strip().upper()
    return normalized if _CASE_REFERENCE_RE.match(normalized) else None


def validate_create_payload(data):
    """Validate and normalize POST payload for opening a customer support case."""
    keys = set(data)
    if not _REQUIRED_CREATE_KEYS.issubset(keys) or not keys.issubset(_ALLOWED_CREATE_KEYS):
        return None

    order_id = parse_uuid(data.get("order_id"))
    topic = data.get("topic")
    submission_key = data.get("submission_key")
    message = data.get("message")
    subject = data.get("subject", "")
    locale = data.get("locale", SupportCase.Locale.AR)

    if order_id is None:
        return None
    if not isinstance(topic, str) or topic not in _VALID_TOPICS:
        return None
    if not isinstance(submission_key, str) or not _SUBMISSION_KEY_RE.match(submission_key):
        return None
    if not isinstance(message, str):
        return None
    message = message.strip()
    if not message or len(message) > MAX_MESSAGE_LENGTH:
        return None
    if not isinstance(subject, str):
        return None
    subject = subject.strip()
    if len(subject) > MAX_SUBJECT_LENGTH:
        return None
    if not isinstance(locale, str) or locale not in VALID_LOCALES:
        return None

    canonical = {
        "locale": locale,
        "message": message,
        "order_id": order_id,
        "subject": subject,
        "topic": topic,
    }
    fingerprint = sha256(
        json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()
    return {
        **canonical,
        "submission_key": submission_key,
        "request_fingerprint": fingerprint,
    }


def serialize_message(message, *, include_internal=False):
    payload = {
        "id": str(message.pk),
        "author_role": message.author_role,
        "body": message.body,
        "created_at": message.created_at.isoformat(),
    }
    if include_internal:
        payload["visibility"] = message.visibility
    return payload


def serialize_case(case, *, include_internal=False):
    """Serialize a support case; internal messages are excluded unless staff callers opt in."""
    if hasattr(case, "_prefetched_objects_cache") and "messages" in case._prefetched_objects_cache:
        raw_messages = list(case.messages.all())
    else:
        raw_messages = list(case.messages.order_by("created_at", "id"))

    visible = [
        msg
        for msg in raw_messages
        if include_internal or msg.visibility == SupportMessage.Visibility.PUBLIC
    ]
    serialized_messages = [
        serialize_message(msg, include_internal=include_internal) for msg in visible
    ]
    order = case.order
    return {
        "id": str(case.pk),
        "reference": case.reference,
        "status": case.status,
        "topic": case.topic,
        "subject": case.subject,
        "locale": case.locale,
        "order": {
            "id": str(order.pk),
            "reference": order.reference,
            "restaurant_name": order.restaurant_name,
            "restaurant_slug": order.restaurant_slug,
            "order_status": order.order_status,
            "total": format(order.total, ".2f"),
            "currency": order.currency,
            "created_at": order.created_at.isoformat(),
        },
        "initial_message": serialized_messages[0] if serialized_messages else None,
        "messages": serialized_messages,
        "resolved_at": case.resolved_at.isoformat() if case.resolved_at else None,
        "created_at": case.created_at.isoformat(),
        "updated_at": case.updated_at.isoformat(),
    }


def owned_order_for_update(customer, order_id):
    return Order.objects.select_for_update().filter(pk=order_id, customer=customer).first()
