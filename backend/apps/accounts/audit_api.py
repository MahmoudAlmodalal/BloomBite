"""Bounded, filtered, read-only JSON API for platform audit history."""

import math
import re
from datetime import UTC, date, datetime, timedelta
from uuid import UUID

from django.http import JsonResponse
from django.urls import path

from apps.catalog.services.onboarding import PROFILE_FIELDS

from . import audit, core
from .console import console_denial
from .models import OperatorEvent

DEFAULT_PAGE_SIZE = 30
MAX_PAGE_SIZE = 50
MAX_PAGE = 10_000
MAX_BIGINT = 2**63 - 1
MAX_ACTION_OPTIONS = 100

_ACTION_RE = re.compile(r"^[a-z0-9_]{1,32}$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_PROFILE_KEYS = frozenset(PROFILE_FIELDS)
_ALLOWED_DIFF_KEYS = frozenset(audit._PUBLIC_KEYS) | _PROFILE_KEYS
_ALLOWED_OUTCOMES = frozenset({"", "success", "failed"})
_ALLOWED_PARAMS = frozenset(
    {
        "action",
        "outcome",
        "status",
        "operator_id",
        "target_user_id",
        "target_session_id",
        "restaurant_id",
        "date_from",
        "date_to",
        "page",
        "page_size",
    }
)


def _parse_int(raw: str, *, default: int | None, minimum: int, maximum: int) -> int | None:
    if raw == "":
        return default
    if not raw.isascii() or not raw.isdigit():
        return None
    if len(raw) > 19:
        return None
    value = int(raw)
    if value < minimum or value > maximum:
        return None
    return value


def _parse_date(raw: str) -> date | None:
    if not _DATE_RE.fullmatch(raw):
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError:
        return None


def _parse_uuid(raw: str) -> UUID | None:
    if len(raw) > 36:
        return None
    try:
        return UUID(raw)
    except ValueError:
        return None


def _iso_utc(dt: datetime) -> str:
    return dt.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _scrub_text(value: str, limit: int) -> str:
    return audit._PRIVATE_TEXT.sub("[redacted]", value)[:limit]


def _format_diff_value(key: str, value) -> str:
    if key in _PROFILE_KEYS:
        return "[redacted]" if value else ""
    if value is None:
        return "null"
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(value)
    if isinstance(value, str):
        return _scrub_text(value, 200)
    return "[redacted]"


def _sanitize_entries(raw) -> list[dict[str, str]]:
    if not isinstance(raw, dict):
        return []
    entries: list[dict[str, str]] = []
    for key in sorted(raw):
        if key not in _ALLOWED_DIFF_KEYS:
            continue
        entries.append({"key": key, "value": _format_diff_value(key, raw[key])})
    return entries


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


@core.endpoint(method="GET", access="platform")
def audit_history(request):
    """Return bounded, filtered, server-paginated platform audit events."""
    denial = console_denial(request, "admin")
    if denial is not None:
        return denial

    if set(request.GET) - _ALLOWED_PARAMS:
        return core.error("invalid_query", 400)
    for key in request.GET:
        if len(request.GET.getlist(key)) != 1:
            return core.error("invalid_query", 400)

    action = request.GET.get("action", "")
    if action != "" and not _ACTION_RE.fullmatch(action):
        return core.error("invalid_action", 400)

    outcome = request.GET.get("outcome", "")
    if outcome not in _ALLOWED_OUTCOMES:
        return core.error("invalid_outcome", 400)

    status_raw = request.GET.get("status", "")
    status_filter = None
    if status_raw != "":
        status_filter = _parse_int(status_raw, default=None, minimum=100, maximum=599)
        if status_filter is None:
            return core.error("invalid_status", 400)

    operator_raw = request.GET.get("operator_id", "")
    operator_id = None
    if operator_raw != "":
        operator_id = _parse_int(operator_raw, default=None, minimum=1, maximum=MAX_BIGINT)
        if operator_id is None:
            return core.error("invalid_operator_id", 400)

    target_user_raw = request.GET.get("target_user_id", "")
    target_user_id = None
    if target_user_raw != "":
        target_user_id = _parse_int(
            target_user_raw, default=None, minimum=1, maximum=MAX_BIGINT
        )
        if target_user_id is None:
            return core.error("invalid_target_user_id", 400)

    target_session_raw = request.GET.get("target_session_id", "")
    target_session_id = None
    if target_session_raw != "":
        target_session_id = _parse_int(
            target_session_raw, default=None, minimum=1, maximum=MAX_BIGINT
        )
        if target_session_id is None:
            return core.error("invalid_target_session_id", 400)

    restaurant_raw = request.GET.get("restaurant_id", "")
    restaurant_id = None
    if restaurant_raw != "":
        restaurant_id = _parse_uuid(restaurant_raw)
        if restaurant_id is None:
            return core.error("invalid_restaurant_id", 400)

    date_from_raw = request.GET.get("date_from", "")
    date_from = None
    if date_from_raw != "":
        date_from = _parse_date(date_from_raw)
        if date_from is None:
            return core.error("invalid_date", 400)

    date_to_raw = request.GET.get("date_to", "")
    date_to = None
    if date_to_raw != "":
        date_to = _parse_date(date_to_raw)
        if date_to is None:
            return core.error("invalid_date", 400)

    if date_from and date_to and date_from > date_to:
        return core.error("invalid_date_range", 400)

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

    queryset = OperatorEvent.objects.order_by("-created_at", "-id")
    if action:
        queryset = queryset.filter(action=action)
    if outcome == "success":
        queryset = queryset.filter(status__lt=400)
    elif outcome == "failed":
        queryset = queryset.filter(status__gte=400)
    if status_filter is not None:
        queryset = queryset.filter(status=status_filter)
    if operator_id is not None:
        queryset = queryset.filter(operator_id=operator_id)
    if target_user_id is not None:
        queryset = queryset.filter(target_user_id=target_user_id)
    if target_session_id is not None:
        queryset = queryset.filter(target_session_id=target_session_id)
    if restaurant_id is not None:
        queryset = queryset.filter(restaurant_id=restaurant_id)
    if date_from is not None:
        start_dt = datetime(
            date_from.year, date_from.month, date_from.day, tzinfo=UTC
        )
        queryset = queryset.filter(created_at__gte=start_dt)
    if date_to is not None:
        end_dt = datetime(
            date_to.year, date_to.month, date_to.day, tzinfo=UTC
        ) + timedelta(days=1)
        queryset = queryset.filter(created_at__lt=end_dt)

    total_count = queryset.count()
    total_pages = math.ceil(total_count / page_size) if total_count > 0 else 0
    offset = (page - 1) * page_size
    rows = list(queryset[offset : offset + page_size]) if offset < total_count else []

    raw_actions = (
        OperatorEvent.objects.values_list("action", flat=True)
        .distinct()
        .order_by("action")[:MAX_ACTION_OPTIONS]
    )
    actions = [name for name in raw_actions if isinstance(name, str) and _ACTION_RE.fullmatch(name)]

    items = [
        {
            "id": event.pk,
            "action": event.action,
            "status": event.status,
            "outcome": "failed" if event.status >= 400 else "success",
            "created_at": _iso_utc(event.created_at),
            "operator_id": event.operator_id,
            "restaurant_id": str(event.restaurant_id) if event.restaurant_id else None,
            "target_user_id": event.target_user_id,
            "target_session_id": event.target_session_id,
            "before": _sanitize_entries(event.before),
            "after": _sanitize_entries(event.after),
            "reason": _scrub_text(event.reason or "", 500),
        }
        for event in rows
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
                "action": action,
                "outcome": outcome,
                "status": status_filter,
                "operator_id": operator_id,
                "target_user_id": target_user_id,
                "target_session_id": target_session_id,
                "restaurant_id": str(restaurant_id) if restaurant_id else None,
                "date_from": date_from.isoformat() if date_from else None,
                "date_to": date_to.isoformat() if date_to else None,
            },
            "actions": actions,
        }
    )


urlpatterns = [
    path("staff/audit", audit_history),
]
