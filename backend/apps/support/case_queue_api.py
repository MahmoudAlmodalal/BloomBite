"""Browser-only JSON APIs for support case queue, detail inspection, and order association."""

import math
import re

from django.db import IntegrityError, transaction
from django.db.models import Case, Value, When
from django.http import JsonResponse
from django.urls import path

from apps.accounts import audit, core
from apps.accounts.console import console_denial
from apps.orders.models import Order

from .console import _ESCALATION_LABELS, _TOPIC_LABELS
from .models import SupportCase, SupportCaseEvent, SupportMessage
from .notifications import OUTCOME_LABELS, STATUS_LABELS
from .services import (
    MAX_REASON_LENGTH,
    parse_case_reference,
    parse_uuid,
    payload_fingerprint,
    serialize_case,
    validate_submission_key,
)
from .views import _staff_case_qs

DEFAULT_PAGE_SIZE = 25
MAX_PAGE_SIZE = 50
MAX_PAGE = 10_000
MAX_CANDIDATE_ORDERS = 50
MAX_QUERY_LENGTH = 24

_ALLOWED_QUEUE_PARAMS = frozenset(
    {"q", "status", "assignment", "topic", "escalated", "priority", "sort", "page", "page_size"}
)
_ALLOWED_DETAIL_PARAMS = frozenset({"reference"})
_ALLOWED_ASSIGNMENTS = frozenset({"", "all", "mine", "unassigned"})
_ALLOWED_SORT_KEYS = frozenset(
    {"updated_desc", "updated_asc", "created_desc", "created_asc", "priority_desc"}
)
_ALLOWED_LINK_KEYS = frozenset(
    {
        "grant_id",
        "reference",
        "revision",
        "submission_key",
        "order_reference",
        "order_id",
        "reason",
    }
)
_ORDER_REF_RE = re.compile(r"^BB-[A-Z0-9]{1,21}$")
_VALID_STATUSES = frozenset(SupportCase.Status.values)
_VALID_TOPICS = frozenset(SupportCase.Topic.values)
_VALID_PRIORITIES = frozenset(SupportCase.Priority.values)


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _iso_utc(dt) -> str:
    return dt.isoformat().replace("+00:00", "Z")


def _locale_index(request) -> int:
    return 0 if request.identity.language == "en" else 1


def _parse_int(raw: str, *, default: int, minimum: int, maximum: int) -> int | None:
    if raw == "":
        return default
    if not raw.isascii() or not raw.isdigit() or len(raw) > 9:
        return None
    value = int(raw)
    if value < minimum or value > maximum:
        return None
    return value


def _parse_revision(raw) -> int | None:
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int) and 0 < raw < 2**63:
        return raw
    if isinstance(raw, str) and raw.isascii() and raw.isdigit() and 0 < int(raw) < 2**63:
        return int(raw)
    return None


def _parse_order_reference(raw) -> str | None:
    if not isinstance(raw, str):
        return None
    normalized = raw.strip().upper()
    return normalized if _ORDER_REF_RE.fullmatch(normalized) else None


def _label(mapping: dict, key: str, idx: int) -> str:
    if not key:
        return ""
    entry = mapping.get(key)
    return entry[idx] if entry else key


def _actor_dict(user):
    if user is None:
        return None
    return {"id": user.pk, "label": user.email}


def _clean_reason(raw) -> str | None:
    if raw is None:
        return ""
    if not isinstance(raw, str):
        return None
    cleaned = raw.strip()
    if len(cleaned) > MAX_REASON_LENGTH:
        return None
    return cleaned


def _serialize_restaurant_name(raw) -> dict[str, str]:
    if not isinstance(raw, dict):
        return {}
    return {str(k): str(v) for k, v in raw.items()}


def _serialize_detail(case: SupportCase, idx: int) -> dict:
    payload = serialize_case(case, include_internal=True)
    payload["order"]["restaurant_name"] = _serialize_restaurant_name(
        payload["order"].get("restaurant_name")
    )
    order_link_locked = case.refund_requests.exists()
    can_link_order = (
        case.status == SupportCase.Status.OPEN
        and not order_link_locked
    )
    candidate_rows = list(
        Order.objects.filter(customer_id=case.customer_id).order_by("-created_at", "-id")[
            :MAX_CANDIDATE_ORDERS
        ]
    )
    permitted_orders = [
        {
            "id": str(order.pk),
            "reference": order.reference,
            "restaurant_name": _serialize_restaurant_name(order.restaurant_name),
            "restaurant_slug": order.restaurant_slug,
            "order_status": order.order_status,
            "total": format(order.total, ".2f"),
            "currency": order.currency,
            "created_at": _iso_utc(order.created_at),
            "is_linked": order.pk == case.order_id,
        }
        for order in candidate_rows
    ]
    payload.update(
        {
            "status_label": _label(STATUS_LABELS, case.status, idx),
            "topic_label": _label(_TOPIC_LABELS, case.topic, idx),
            "escalated_label": _label(_ESCALATION_LABELS, case.escalated_to, idx),
            "outcome_label": _label(OUTCOME_LABELS, case.resolution_outcome, idx),
            "order_link_locked": order_link_locked,
            "can_link_order": can_link_order,
            "permitted_orders": permitted_orders,
        }
    )
    return payload


def _apply_sort(qs, sort_key: str):
    if sort_key == "updated_asc":
        return qs.order_by("updated_at", "id")
    if sort_key == "created_desc":
        return qs.order_by("-created_at", "-id")
    if sort_key == "created_asc":
        return qs.order_by("created_at", "id")
    if sort_key == "priority_desc":
        return qs.annotate(
            priority_rank=Case(
                When(priority=SupportCase.Priority.URGENT, then=Value(0)),
                When(priority=SupportCase.Priority.HIGH, then=Value(1)),
                default=Value(2),
            )
        ).order_by("priority_rank", "-updated_at", "-id")
    return qs.order_by("-updated_at", "-id")


@core.endpoint(method="GET", access="platform")
def support_cases_queue(request):
    """Return bounded, filtered, sorted support cases without internal message bodies."""
    denial = console_denial(request, "support")
    if denial is not None:
        return denial

    if set(request.GET) - _ALLOWED_QUEUE_PARAMS:
        return core.error("invalid_query", 400)
    for key in request.GET:
        if len(request.GET.getlist(key)) != 1:
            return core.error("invalid_query", 400)

    raw_q = request.GET.get("q", "").strip()
    if len(raw_q) > MAX_QUERY_LENGTH:
        return core.error("invalid_query", 400)

    status_filter = request.GET.get("status", "").strip()
    if status_filter and status_filter not in _VALID_STATUSES:
        return core.error("invalid_status", 400)

    assignment = request.GET.get("assignment", "all").strip()
    if assignment not in _ALLOWED_ASSIGNMENTS:
        return core.error("invalid_assignment", 400)
    if assignment == "":
        assignment = "all"

    topic_filter = request.GET.get("topic", "").strip()
    if topic_filter and topic_filter not in _VALID_TOPICS:
        return core.error("invalid_topic", 400)

    escalated_filter = request.GET.get("escalated", "").strip()
    if escalated_filter not in ("", "1"):
        return core.error("invalid_escalated", 400)

    priority_filter = request.GET.get("priority", "").strip()
    if priority_filter and priority_filter not in _VALID_PRIORITIES:
        return core.error("invalid_priority", 400)

    sort_key = request.GET.get("sort", "updated_desc").strip() or "updated_desc"
    if sort_key not in _ALLOWED_SORT_KEYS:
        return core.error("invalid_sort", 400)

    page = _parse_int(request.GET.get("page", ""), default=1, minimum=1, maximum=MAX_PAGE)
    if page is None:
        return core.error("invalid_page", 400)

    page_size = _parse_int(
        request.GET.get("page_size", ""),
        default=DEFAULT_PAGE_SIZE,
        minimum=1,
        maximum=MAX_PAGE_SIZE,
    )
    if page_size is None:
        return core.error("invalid_page_size", 400)

    qs = SupportCase.objects.select_related("order", "assigned_to")
    if status_filter:
        qs = qs.filter(status=status_filter)
    if assignment == "mine":
        qs = qs.filter(assigned_to=request.identity)
    elif assignment == "unassigned":
        qs = qs.filter(assigned_to__isnull=True)
    if topic_filter:
        qs = qs.filter(topic=topic_filter)
    if escalated_filter == "1":
        qs = qs.exclude(escalated_to="")
    if priority_filter:
        qs = qs.filter(priority=priority_filter)
    if raw_q:
        parsed_ref = parse_case_reference(raw_q)
        qs = qs.filter(reference=parsed_ref) if parsed_ref else qs.none()

    qs = _apply_sort(qs, sort_key)
    total_count = qs.count()
    total_pages = math.ceil(total_count / page_size) if total_count > 0 else 0
    offset = (page - 1) * page_size
    rows = list(qs[offset : offset + page_size]) if offset < total_count else []

    idx = _locale_index(request)
    items = [
        {
            "id": str(case.pk),
            "reference": case.reference,
            "status": case.status,
            "status_label": _label(STATUS_LABELS, case.status, idx),
            "topic": case.topic,
            "topic_label": _label(_TOPIC_LABELS, case.topic, idx),
            "priority": case.priority,
            "subject": case.subject,
            "order_reference": case.order.reference,
            "order_status": case.order.order_status,
            "escalated_to": case.escalated_to,
            "escalated_label": _label(_ESCALATION_LABELS, case.escalated_to, idx),
            "assigned_to": _actor_dict(case.assigned_to),
            "reopen_count": case.reopen_count,
            "revision": case.revision,
            "created_at": _iso_utc(case.created_at),
            "updated_at": _iso_utc(case.updated_at),
        }
        for case in rows
    ]

    return _private_json(
        {
            "items": items,
            "page": page,
            "page_size": page_size,
            "total_count": total_count,
            "total_pages": total_pages,
            "has_next": total_pages > 0 and page < total_pages,
            "has_previous": page > 1 and total_count > 0,
            "filters": {
                "q": raw_q,
                "status": status_filter,
                "assignment": assignment,
                "topic": topic_filter,
                "escalated": escalated_filter,
                "priority": priority_filter,
                "sort": sort_key,
            },
        }
    )


@core.endpoint(method="GET", access="platform")
def support_case_detail(request):
    """Return one support case with internal records and bounded permitted customer orders."""
    denial = console_denial(request, "support")
    if denial is not None:
        return denial

    if set(request.GET) - _ALLOWED_DETAIL_PARAMS:
        return core.error("invalid_query", 400)
    if len(request.GET.getlist("reference")) > 1:
        return core.error("invalid_query", 400)

    parsed_ref = parse_case_reference(request.GET.get("reference", ""))
    if parsed_ref is None:
        return core.error("case_not_found", 404)

    case = _staff_case_qs().filter(reference=parsed_ref).first()
    if case is None:
        return core.error("case_not_found", 404)

    return _private_json(_serialize_detail(case, _locale_index(request)))


@core.endpoint(method="POST", access="platform")
@transaction.atomic
def support_case_link_order(request):
    """Associate a permitted same-customer order with an active support case."""
    denial = console_denial(request, "support")
    if denial is not None:
        return denial

    data = request.data
    if set(data) - _ALLOWED_LINK_KEYS:
        return core.error("invalid_payload", 400)

    parsed_ref = parse_case_reference(data.get("reference"))
    submission_key = validate_submission_key(data.get("submission_key"))
    expected_revision = _parse_revision(data.get("revision"))
    reason = _clean_reason(data.get("reason", ""))
    raw_order_ref = data.get("order_reference")
    raw_order_id = data.get("order_id")

    has_ref = raw_order_ref not in (None, "")
    has_id = raw_order_id not in (None, "")
    if (
        parsed_ref is None
        or submission_key is None
        or expected_revision is None
        or reason is None
        or has_ref == has_id
    ):
        return core.error("invalid_payload", 400)

    order_reference = _parse_order_reference(raw_order_ref) if has_ref else None
    order_id = parse_uuid(raw_order_id) if has_id else None
    if (has_ref and order_reference is None) or (has_id and order_id is None):
        return core.error("invalid_payload", 400)

    selector = order_reference if has_ref else order_id
    fingerprint = payload_fingerprint(
        {
            "action": "link_order",
            "order_selector": selector,
            "reason": reason,
            "reference": parsed_ref,
        }
    )

    case = SupportCase.objects.select_for_update().filter(reference=parsed_ref).first()
    if case is None:
        return core.error("case_not_found", 404)

    existing_event = SupportCaseEvent.objects.filter(
        case=case, submission_key=submission_key
    ).first()
    if existing_event is not None:
        if existing_event.request_fingerprint != fingerprint:
            return core.error("conflict", 409)
        refreshed = _staff_case_qs().get(pk=case.pk)
        return _private_json({**_serialize_detail(refreshed, _locale_index(request)), "replayed": True})

    if case.revision != expected_revision:
        return core.error("conflict", 409)
    if case.status == SupportCase.Status.CLOSED:
        return core.error("case_closed", 409)
    if case.status != SupportCase.Status.OPEN:
        return core.error("invalid_transition", 409)
    if case.refund_requests.exists():
        return core.error("order_link_locked", 409)

    order_qs = Order.objects.select_for_update()
    target_order = (
        order_qs.filter(reference=order_reference).first()
        if has_ref
        else order_qs.filter(pk=order_id).first()
    )
    if target_order is None:
        return core.error("order_not_found", 404)

    if target_order.customer_id != case.customer_id:
        audit.record(
            request,
            "support_case_link_order",
            target_user_id=case.customer_id,
            before={"reference": case.reference, "order_id": str(case.order_id)},
            after={},
            reason="order_not_permitted",
            status=403,
        )
        return core.error("order_not_permitted", 403)

    if target_order.pk == case.order_id:
        return core.error("already_linked", 409)

    previous_order_id = case.order_id
    previous_order_ref = Order.objects.values_list("reference", flat=True).get(pk=previous_order_id)
    previous_revision = case.revision

    try:
        with transaction.atomic():
            case.order = target_order
            case.revision += 1
            case.save(update_fields=["order", "revision", "updated_at"])
            SupportCaseEvent.objects.create(
                case=case,
                actor=request.identity,
                actor_role=SupportMessage.AuthorRole.SUPPORT,
                event_type=SupportCaseEvent.EventType.INTERNAL_NOTE,
                visibility=SupportCaseEvent.Visibility.INTERNAL,
                from_status=case.status,
                to_status=case.status,
                submission_key=submission_key,
                request_fingerprint=fingerprint,
                internal_note=reason,
                metadata={
                    "action": "link_order",
                    "previous_order_id": str(previous_order_id),
                    "previous_order_reference": previous_order_ref,
                    "order_id": str(target_order.pk),
                    "order_reference": target_order.reference,
                },
            )
    except IntegrityError:
        concurrent = SupportCaseEvent.objects.filter(
            case=case, submission_key=submission_key
        ).first()
        if concurrent is None:
            return core.error("conflict", 409)
        if concurrent.request_fingerprint != fingerprint:
            return core.error("conflict", 409)
        refreshed = _staff_case_qs().get(pk=case.pk)
        return _private_json({**_serialize_detail(refreshed, _locale_index(request)), "replayed": True})

    audit.record(
        request,
        "support_case_link_order",
        target_user_id=case.customer_id,
        before={
            "reference": case.reference,
            "order_id": str(previous_order_id),
            "revision": previous_revision,
        },
        after={
            "reference": case.reference,
            "order_id": str(target_order.pk),
            "revision": case.revision,
        },
        reason=f"linked={target_order.reference}",
        status=200,
    )
    refreshed = _staff_case_qs().get(pk=case.pk)
    return _private_json({**_serialize_detail(refreshed, _locale_index(request)), "replayed": False})


urlpatterns = [
    path("staff/support-cases", support_cases_queue),
    path("staff/support-cases/detail", support_case_detail),
    path("staff/support-cases/link-order", support_case_link_order),
]
