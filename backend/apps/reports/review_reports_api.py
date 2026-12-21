"""Browser-only, MFA-verified JSON API for moderating reported restaurant reviews."""

import math
from datetime import UTC, datetime

from django.db import transaction
from django.http import JsonResponse
from django.urls import path

from apps.accounts import core
from apps.accounts.console import console_denial

from .models import ModerationDecision, ReviewReport
from .services import record_decision

DEFAULT_PAGE_SIZE = 30
MAX_PAGE_SIZE = 50
MAX_PAGE = 10_000
MAX_AUDIT_DECISIONS = 50

_ALLOWED_QUERY_PARAMS = frozenset({"status", "page", "page_size"})
_VALID_STATUSES = frozenset({"open", "resolved", "all"})
_ALLOWED_POST_KEYS = frozenset({"grant_id", "report_id", "decision", "rationale"})


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _private_error(code: str, status: int = 400) -> JsonResponse:
    return _private_json({"error": code}, status=status)


def _parse_int(raw: str, *, default: int, minimum: int, maximum: int) -> int | None:
    if raw == "":
        return default
    if not raw.isascii() or not raw.isdigit() or len(raw) > 9:
        return None
    value = int(raw)
    if value < minimum or value > maximum:
        return None
    return value


def _iso_utc(dt: datetime) -> str:
    return dt.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _serialize_report(report: ReviewReport) -> dict:
    restaurant = report.review.restaurant
    return {
        "id": str(report.id),
        "review_id": str(report.review_id),
        "restaurant_slug": restaurant.slug,
        "restaurant_name_en": restaurant.name_en,
        "restaurant_name_ar": restaurant.name_ar,
        "review_rating": report.review.rating,
        "review_text": report.review.text,
        "review_status": report.review.status,
        "reason": report.reason,
        "details": report.details,
        # Never expose reporter_id, email, name, or phone; reveal only registered vs anonymous.
        "reporter_type": "registered" if report.reporter_id is not None else "anonymous",
        "status": report.status,
        "resolution": report.resolution or None,
        "resolved_by_id": report.resolved_by_id,
        "resolved_at": _iso_utc(report.resolved_at) if report.resolved_at else None,
        "rationale": report.rationale,
        "created_at": _iso_utc(report.created_at),
    }


def _serialize_decision(row: ModerationDecision) -> dict:
    return {
        "id": str(row.id),
        "review_id": str(row.review_id),
        "report_id": str(row.report_id),
        "actor_id": row.actor_id,
        "decision": row.decision,
        "previous_status": row.previous_status,
        "resulting_status": row.resulting_status,
        "rationale": row.rationale,
        "created_at": _iso_utc(row.created_at),
    }


def _list_reports(request) -> JsonResponse:
    if set(request.GET) - _ALLOWED_QUERY_PARAMS:
        return _private_error("invalid_query", 400)
    for key in request.GET:
        if len(request.GET.getlist(key)) != 1:
            return _private_error("invalid_query", 400)

    status_filter = request.GET.get("status", "open")
    if status_filter == "":
        status_filter = "open"
    if status_filter not in _VALID_STATUSES:
        return _private_error("invalid_status", 400)

    page = _parse_int(request.GET.get("page", ""), default=1, minimum=1, maximum=MAX_PAGE)
    if page is None:
        return _private_error("invalid_page", 400)

    page_size = _parse_int(
        request.GET.get("page_size", ""),
        default=DEFAULT_PAGE_SIZE,
        minimum=1,
        maximum=MAX_PAGE_SIZE,
    )
    if page_size is None:
        return _private_error("invalid_page_size", 400)

    queryset = (
        ReviewReport.objects.select_related("review", "review__restaurant")
        .only(
            "id",
            "review_id",
            "reporter_id",
            "reason",
            "details",
            "status",
            "resolution",
            "resolved_by_id",
            "resolved_at",
            "rationale",
            "created_at",
            "review__id",
            "review__rating",
            "review__text",
            "review__status",
            "review__restaurant__slug",
            "review__restaurant__name_en",
            "review__restaurant__name_ar",
        )
        .order_by("-created_at", "-id")
    )
    if status_filter != "all":
        queryset = queryset.filter(status=status_filter)

    total_count = queryset.count()
    total_pages = math.ceil(total_count / page_size) if total_count > 0 else 0
    offset = (page - 1) * page_size
    rows = list(queryset[offset : offset + page_size]) if offset < total_count else []

    decisions = list(
        ModerationDecision.objects.only(
            "id",
            "review_id",
            "report_id",
            "actor_id",
            "decision",
            "previous_status",
            "resulting_status",
            "rationale",
            "created_at",
        ).order_by("-created_at", "-id")[:MAX_AUDIT_DECISIONS]
    )

    return _private_json(
        {
            "status": status_filter,
            "page": page,
            "page_size": page_size,
            "total_count": total_count,
            "total_pages": total_pages,
            "has_next": total_pages > 0 and page < total_pages,
            "has_previous": page > 1 and total_count > 0,
            "items": [_serialize_report(item) for item in rows],
            "decisions": [_serialize_decision(row) for row in decisions],
        }
    )


def _decide_report(request) -> JsonResponse:
    if request.content_type != "application/json":
        return _private_error("invalid_payload", 400)
    data = request.data
    if not isinstance(data, dict) or set(data) != _ALLOWED_POST_KEYS:
        return _private_error("invalid_payload", 400)

    record, err = record_decision(
        request,
        data.get("report_id"),
        data.get("decision"),
        data.get("rationale"),
    )
    if err is not None:
        code, status_code = err
        return _private_error(code, status_code)

    return _private_json({"decision": _serialize_decision(record)}, status=200)


@core.endpoint(("GET", "POST"), access="platform")
@transaction.atomic
def review_reports(request):
    """List reported restaurant reviews or apply an audited retain/hide decision."""
    denial = console_denial(request, "support")
    if denial is not None:
        denial["Cache-Control"] = "private, no-store"
        return denial
    if request.method == "GET":
        return _list_reports(request)
    return _decide_report(request)


urlpatterns = [
    path("staff/review-reports", review_reports),
]
