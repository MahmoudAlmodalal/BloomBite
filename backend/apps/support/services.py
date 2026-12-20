"""Validation, persistence, and serialization helpers for customer support cases."""

import json
import re
from hashlib import sha256
from uuid import UUID

from apps.orders.models import Order

from .models import SupportCase, SupportCaseEvent, SupportMessage

VALID_LOCALES = ("ar", "en")
MAX_SUBJECT_LENGTH = 160
MAX_MESSAGE_LENGTH = 2000
MAX_SUMMARY_LENGTH = 1000
MAX_REASON_LENGTH = 500

ACTIVE_CUSTOMER_REPLY_STATUSES = (
    SupportCase.Status.OPEN,
    SupportCase.Status.INVESTIGATING,
    SupportCase.Status.WAITING_CUSTOMER,
    SupportCase.Status.WAITING_SUPPORT,
    SupportCase.Status.ESCALATED,
)

_REQUIRED_CREATE_KEYS = {"order_id", "topic", "message", "submission_key"}
_ALLOWED_CREATE_KEYS = _REQUIRED_CREATE_KEYS | {"subject", "locale"}
_REQUIRED_CASE_MSG_KEYS = {"reference", "body", "submission_key"}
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


def validate_submission_key(raw):
    if not isinstance(raw, str) or not _SUBMISSION_KEY_RE.match(raw):
        return None
    return raw


def payload_fingerprint(canonical: dict) -> str:
    return sha256(
        json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode()
    ).hexdigest()


def validate_case_message_payload(data, *, action: str):
    """Validate strict JSON body for customer reply or reopen requests."""
    if set(data) != _REQUIRED_CASE_MSG_KEYS:
        return None
    reference = parse_case_reference(data.get("reference"))
    submission_key = validate_submission_key(data.get("submission_key"))
    body = data.get("body")
    if reference is None or submission_key is None or not isinstance(body, str):
        return None
    body = body.strip()
    if not body or len(body) > MAX_MESSAGE_LENGTH:
        return None
    canonical = {"action": action, "body": body, "reference": reference}
    return {
        **canonical,
        "submission_key": submission_key,
        "request_fingerprint": payload_fingerprint(canonical),
    }


def _staff_actor_dict(user):
    if user is None:
        return None
    return {"id": user.pk, "label": user.email}


def serialize_message(message, *, include_internal=False):
    payload = {
        "id": str(message.pk),
        "author_role": message.author_role,
        "body": message.body,
        "created_at": message.created_at.isoformat(),
    }
    if include_internal:
        payload["visibility"] = message.visibility
        if message.author_role == SupportMessage.AuthorRole.SUPPORT and message.author_id:
            payload["author_label"] = message.author.email if message.author else f"#{message.author_id}"
        elif message.author_role == SupportMessage.AuthorRole.CUSTOMER and message.author_id:
            payload["author_label"] = f"Customer #{message.author_id}"
        else:
            payload["author_label"] = message.author_role
    return payload


def serialize_event(event, *, include_internal=False):
    payload = {
        "id": str(event.pk),
        "event_type": event.event_type,
        "actor_role": event.actor_role,
        "from_status": event.from_status,
        "to_status": event.to_status,
        "resolution_outcome": event.resolution_outcome,
        "created_at": event.created_at.isoformat(),
    }
    if include_internal:
        payload["visibility"] = event.visibility
        payload["actor"] = (
            _staff_actor_dict(event.actor)
            if event.actor_role == SupportMessage.AuthorRole.SUPPORT
            else ({"id": event.actor_id, "label": f"Customer #{event.actor_id}"} if event.actor_id else None)
        )
        payload["assignee"] = _staff_actor_dict(event.assignee)
        payload["previous_assignee"] = _staff_actor_dict(event.previous_assignee)
        payload["escalated_to"] = event.escalated_to
        payload["internal_note"] = event.internal_note
        payload["metadata"] = event.metadata
    return payload


def serialize_case(case, *, include_internal=False):
    """Serialize a support case; internal messages, events and reasons stay staff-only."""
    if hasattr(case, "_prefetched_objects_cache") and "messages" in case._prefetched_objects_cache:
        raw_messages = list(case.messages.all())
    else:
        raw_messages = list(case.messages.select_related("author").order_by("created_at", "id"))

    if hasattr(case, "_prefetched_objects_cache") and "events" in case._prefetched_objects_cache:
        raw_events = list(case.events.all())
    else:
        raw_events = list(
            case.events.select_related("actor", "assignee", "previous_assignee").order_by(
                "created_at", "id"
            )
        )

    visible_messages = [
        msg
        for msg in raw_messages
        if include_internal or msg.visibility == SupportMessage.Visibility.PUBLIC
    ]
    visible_events = [
        ev
        for ev in raw_events
        if include_internal or ev.visibility == SupportCaseEvent.Visibility.PUBLIC
    ]
    serialized_messages = [
        serialize_message(msg, include_internal=include_internal) for msg in visible_messages
    ]
    serialized_events = [
        serialize_event(ev, include_internal=include_internal) for ev in visible_events
    ]
    order = case.order
    data = {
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
        "events": serialized_events,
        "resolution_outcome": case.resolution_outcome,
        "resolution_summary": case.resolution_summary,
        "resolved_at": case.resolved_at.isoformat() if case.resolved_at else None,
        "reopened_at": case.reopened_at.isoformat() if case.reopened_at else None,
        "reopen_count": case.reopen_count,
        "can_reply": case.status in ACTIVE_CUSTOMER_REPLY_STATUSES,
        "can_reopen": case.status == SupportCase.Status.RESOLVED,
        "created_at": case.created_at.isoformat(),
        "updated_at": case.updated_at.isoformat(),
    }
    if include_internal:
        data.update(
            {
                "customer_id": case.customer_id,
                "priority": case.priority,
                "revision": case.revision,
                "assigned_to": _staff_actor_dict(case.assigned_to),
                "assigned_at": case.assigned_at.isoformat() if case.assigned_at else None,
                "escalated_to": case.escalated_to,
                "escalated_at": case.escalated_at.isoformat() if case.escalated_at else None,
                "escalation_reason": case.escalation_reason,
                "resolved_by": _staff_actor_dict(case.resolved_by),
                "last_customer_reply_at": (
                    case.last_customer_reply_at.isoformat() if case.last_customer_reply_at else None
                ),
                "last_support_reply_at": (
                    case.last_support_reply_at.isoformat() if case.last_support_reply_at else None
                ),
            }
        )
    return data


def owned_order_for_update(customer, order_id):
    return Order.objects.select_for_update().filter(pk=order_id, customer=customer).first()
