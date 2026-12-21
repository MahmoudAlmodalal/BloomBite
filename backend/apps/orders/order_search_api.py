"""Browser-only JSON read API for staff order search, timelines, and case reports."""

import math
from collections import defaultdict
from datetime import UTC

from django.db.models import Q
from django.http import JsonResponse
from django.urls import path
from django.utils import timezone

from apps.accounts import core
from apps.accounts.console import console_denial

from .console_views import (
    _CANCELLATION_REQUEST_STATUSES,
    _cash_orders,
    _parse_order_id,
    display_restaurant_title,
)
from .models import (
    ORDER_STATUSES,
    PAYMENT_STATUSES,
    DeliveryCase,
    Order,
    OrderEvent,
)

DEFAULT_PAGE_SIZE = 20
MAX_PAGE_SIZE = 50
MAX_PAGE = 10_000
MAX_QUERY_LENGTH = 120

_ALLOWED_LIST_PARAMS = frozenset(
    {"q", "status", "payment_status", "queue", "has_case", "page", "page_size"}
)
_ORDER_STATUS_MAP = dict(ORDER_STATUSES)
_PAYMENT_STATUS_MAP = dict(PAYMENT_STATUSES)
_ORDER_STATUS_AR = {
    "awaiting_payment": "بانتظار الدفع",
    "awaiting_acceptance": "بانتظار القبول",
    "accepted": "مقبول",
    "preparing": "قيد التحضير",
    "ready": "جاهز",
    "delivery_review": "مراجعة التوصيل",
    "out_for_delivery": "في الطريق للتوصيل",
    "failed": "فشل التوصيل",
    "delivered": "تم التوصيل",
    "rejected": "مرفوض",
    "cancelled": "ملغى",
    "expired": "منتهي الصلاحية",
}
_PAYMENT_STATUS_AR = {
    "uncollected": "نقدي غير محصّل",
    "cash_due": "مطلوب نقدًا",
    "pending_payment": "دفع معلّق",
    "paid": "مدفوع",
    "refunded": "مسترد",
    "failed": "فشل الدفع",
    "partially_refunded": "مسترد جزئيًا",
    "voided": "ملغى ماليًا",
}
_CASE_REASON_AR = {
    DeliveryCase.Reason.UNREACHABLE: "تعذر الوصول للوجهة",
    DeliveryCase.Reason.HANDOFF: "تعذر التسليم",
    DeliveryCase.Reason.CASH: "اختلاف المبلغ النقدي",
}
_CASE_DECISION_AR = {
    DeliveryCase.Decision.RETRY: "إعادة محاولة التوصيل",
    DeliveryCase.Decision.APPROVE: "اعتماد مبلغ نقدي أقل",
    DeliveryCase.Decision.FAIL: "فشل التوصيل",
    DeliveryCase.Decision.CANCEL: "إلغاء الطلب",
}
_CASE_DECISION_EN = dict(DeliveryCase.Decision.choices)
_QUEUES = frozenset(
    {"", "all", "exceptions", "overdue", "cancellation_requests", "cash_exceptions"}
)
_HAS_CASE = frozenset({"", "yes", "no", "open"})


def _iso_utc(dt) -> str | None:
    if dt is None:
        return None
    return dt.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _parse_int(raw: str, *, default: int, minimum: int, maximum: int) -> int | None:
    if raw == "":
        return default
    if not raw.isascii() or not raw.isdigit() or len(raw) > 9:
        return None
    value = int(raw)
    if value < minimum or value > maximum:
        return None
    return value


def _serialize_event(event: OrderEvent, *, restricted=False) -> dict:
    return {
        "id": event.pk,
        "event_type": event.event_type,
        "from_status": event.from_status,
        "to_status": event.to_status,
        "actor_id": event.actor_id,
        "actor_email": event.actor.email if event.actor_id and not restricted else None,
        "actor_role": event.actor_role,
        "reason": "" if restricted else event.reason,
        "created_at": _iso_utc(event.created_at),
    }


def _serialize_case(case: DeliveryCase, *, en: bool) -> dict:
    reason_label = (
        case.get_reason_display() if en else _CASE_REASON_AR.get(case.reason, case.reason)
    )
    decision_label = ""
    if case.decision:
        decision_label = (
            _CASE_DECISION_EN.get(case.decision, case.decision)
            if en
            else _CASE_DECISION_AR.get(case.decision, case.decision)
        )
    return {
        "id": str(case.pk),
        "attempt": case.attempt,
        "reason": case.reason,
        "reason_label": reason_label,
        "details": case.details,
        "reported_by_id": case.reported_by_id,
        "reported_by_email": case.reported_by.email,
        "reported_at": _iso_utc(case.reported_at),
        "cash_due": str(case.cash_due) if case.cash_due is not None else None,
        "cash_offered": str(case.cash_offered) if case.cash_offered is not None else None,
        "can_approve": bool(case.can_approve),
        "resolved_at": _iso_utc(case.resolved_at),
        "decision": case.decision,
        "decision_label": decision_label,
        "resolved_by_id": case.resolved_by_id,
        "resolved_by_email": case.resolved_by.email if case.resolved_by_id else None,
        "resolution_reason": case.resolution_reason,
        "waiver_amount": str(case.waiver.amount) if case.waiver_id else None,
    }


def _status_options(en: bool) -> list[dict[str, str]]:
    return [
        {"value": value, "label": label if en else _ORDER_STATUS_AR.get(value, label)}
        for value, label in ORDER_STATUSES
    ]


def _payment_status_options(en: bool) -> list[dict[str, str]]:
    return [
        {"value": value, "label": label if en else _PAYMENT_STATUS_AR.get(value, label)}
        for value, label in PAYMENT_STATUSES
    ]


@core.endpoint(method="GET", access="platform")
def staff_orders_search(request):
    """Return bounded, filtered, server-paginated orders with embedded case reports."""
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial

    if set(request.GET) - _ALLOWED_LIST_PARAMS:
        return core.error("invalid_query", 400)
    for key in request.GET:
        if len(request.GET.getlist(key)) != 1:
            return core.error("invalid_query", 400)

    raw_q = request.GET.get("q", "")
    if len(raw_q) > MAX_QUERY_LENGTH:
        return core.error("invalid_query", 400)
    query_text = raw_q.strip()

    status_filter = request.GET.get("status", "")
    if status_filter != "" and status_filter not in _ORDER_STATUS_MAP:
        return core.error("invalid_status", 400)

    payment_filter = request.GET.get("payment_status", "")
    if payment_filter != "" and payment_filter not in _PAYMENT_STATUS_MAP:
        return core.error("invalid_payment_status", 400)

    queue = request.GET.get("queue", "")
    if queue not in _QUEUES:
        return core.error("invalid_queue", 400)

    has_case = request.GET.get("has_case", "")
    if has_case not in _HAS_CASE:
        return core.error("invalid_has_case", 400)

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

    now = timezone.now()
    qs = Order.objects.select_related("restaurant", "customer")

    if queue == "exceptions":
        qs = qs.filter(trip__offers__cases__isnull=False, trip__offers__cases__resolved_at__isnull=True).distinct()
    elif queue == "overdue":
        qs = qs.filter(
            order_status="awaiting_acceptance",
            acceptance_deadline_at__isnull=False,
            acceptance_deadline_at__lte=now,
        )
    elif queue == "cancellation_requests":
        qs = qs.filter(
            cancellation_requested_at__isnull=False,
            order_status__in=_CANCELLATION_REQUEST_STATUSES,
        )
    elif queue == "cash_exceptions":
        qs = _cash_orders().select_related("restaurant", "customer")

    if status_filter:
        qs = qs.filter(order_status=status_filter)
    if payment_filter:
        qs = qs.filter(payment_status=payment_filter)

    if has_case == "open":
        qs = qs.filter(trip__offers__cases__isnull=False, trip__offers__cases__resolved_at__isnull=True).distinct()
    elif has_case == "yes":
        qs = qs.filter(trip__offers__cases__isnull=False).distinct()
    elif has_case == "no":
        qs = qs.exclude(pk__in=DeliveryCase.objects.values("offer__trip__order_id"))

    if query_text:
        parsed_uuid = _parse_order_id(query_text)
        search_q = (
            Q(reference__icontains=query_text)
            | Q(customer__email__icontains=query_text)
            | Q(restaurant_slug__icontains=query_text)
            | Q(restaurant__name_en__icontains=query_text)
            | Q(restaurant__name_ar__icontains=query_text)
        )
        if parsed_uuid is not None:
            search_q |= Q(pk=parsed_uuid)
        qs = qs.filter(search_q)

    qs = qs.order_by("-created_at", "-id")
    total_count = qs.count()
    total_pages = math.ceil(total_count / page_size) if total_count > 0 else 0
    offset = (page - 1) * page_size
    rows = list(qs[offset : offset + page_size]) if offset < total_count else []

    order_ids = [order.pk for order in rows]
    cases_by_order: dict = defaultdict(list)
    latest_event_by_order: dict = {}
    if order_ids:
        for case in (
            DeliveryCase.objects.filter(offer__trip__order_id__in=order_ids)
            .select_related(
                "offer__trip",
                "offer__trip__cash_exception",
                "reported_by",
                "resolved_by",
                "waiver",
            )
            .order_by("reported_at", "id")
        ):
            cases_by_order[case.offer.trip.order_id].append(case)

        for event in (
            OrderEvent.objects.filter(order_id__in=order_ids)
            .select_related("actor")
            .order_by("order_id", "-created_at", "-id")
        ):
            if event.order_id not in latest_event_by_order:
                latest_event_by_order[event.order_id] = event

    en = request.identity.language == "en"
    items = []
    for order in rows:
        order_cases = cases_by_order.get(order.pk, [])
        open_cases = sum(1 for c in order_cases if c.resolved_at is None)
        latest = latest_event_by_order.get(order.pk)
        is_overdue = bool(
            order.order_status == "awaiting_acceptance"
            and order.acceptance_deadline_at is not None
            and order.acceptance_deadline_at <= now
        )
        items.append(
            {
                "id": str(order.pk),
                "reference": order.reference,
                "restaurant_title": display_restaurant_title(order, en),
                "restaurant_slug": order.restaurant_slug,
                "customer_email": order.customer.email,
                "order_status": order.order_status,
                "delivery_status": order.delivery_status,
                "payment_status": order.payment_status,
                "payment_method": order.payment_method,
                "total": str(order.total),
                "currency": order.currency,
                "created_at": _iso_utc(order.created_at),
                "updated_at": _iso_utc(order.updated_at),
                "acceptance_deadline_at": _iso_utc(order.acceptance_deadline_at),
                "cancellation_requested_at": _iso_utc(order.cancellation_requested_at),
                "cancellation_request_reason": order.cancellation_request_reason,
                "is_overdue": is_overdue,
                "latest_event": _serialize_event(latest) if latest is not None else None,
                "case_count": len(order_cases),
                "open_case_count": open_cases,
                "cases": [_serialize_case(c, en=en) for c in order_cases],
                "links": {
                    "timeline": f"/admin/orders?order_id={order.pk}",
                    "legacy_timeline": f"/api/v1/staff/console/orders/{order.pk}/timeline",
                },
            }
        )

    summary = {
        "open_cases": DeliveryCase.objects.filter(resolved_at=None).count(),
        "overdue_orders": Order.objects.filter(
            order_status="awaiting_acceptance",
            acceptance_deadline_at__isnull=False,
            acceptance_deadline_at__lte=now,
        ).count(),
        "cancellation_requests": Order.objects.filter(
            cancellation_requested_at__isnull=False,
            order_status__in=_CANCELLATION_REQUEST_STATUSES,
        ).count(),
        "cash_orders": _cash_orders().count(),
    }

    return _private_json(
        {
            "items": items,
            "page": page,
            "page_size": page_size,
            "total_count": total_count,
            "total_pages": total_pages,
            "has_next": page < total_pages,
            "has_previous": page > 1 and total_pages > 0,
            "summary": summary,
            "filters": {
                "q": query_text,
                "status": status_filter,
                "payment_status": payment_filter,
                "queue": queue or "all",
                "has_case": has_case,
            },
            "statuses": _status_options(en),
            "payment_statuses": _payment_status_options(en),
        }
    )


@core.endpoint(method="GET", access="platform")
def staff_order_timeline(request):
    """Return ordered lifecycle timeline and role-gated case reports for one order."""
    ops_denial = console_denial(request, "operations")
    if ops_denial is not None and console_denial(request, "support") is not None:
        return ops_denial
    can_view_cases = ops_denial is None

    if set(request.GET) - {"order_id"} or len(request.GET.getlist("order_id")) > 1:
        return core.error("invalid_query", 400)

    parsed_id = _parse_order_id(request.GET.get("order_id"))
    if parsed_id is None:
        return core.error("order_not_found", 404)

    order = Order.objects.select_related("restaurant", "customer").filter(pk=parsed_id).first()
    if order is None:
        return core.error("order_not_found", 404)

    en = request.identity.language == "en"
    events = list(order.events.select_related("actor").order_by("created_at", "id"))
    cases = (
        list(
            DeliveryCase.objects.filter(offer__trip__order=order)
            .select_related(
                "offer__trip",
                "offer__trip__cash_exception",
                "reported_by",
                "resolved_by",
                "waiver",
            )
            .order_by("reported_at", "id")
        )
        if can_view_cases
        else []
    )

    return _private_json(
        {
            "order": {
                "id": str(order.pk),
                "reference": order.reference,
                "restaurant_title": display_restaurant_title(order, en),
                "restaurant_slug": order.restaurant_slug,
                "customer_email": order.customer.email if can_view_cases else None,
                "order_status": order.order_status,
                "delivery_status": order.delivery_status,
                "payment_status": order.payment_status,
                "payment_method": order.payment_method,
                "total": str(order.total),
                "currency": order.currency,
                "prep_time_minutes": order.prep_time_minutes,
                "acceptance_deadline_at": _iso_utc(order.acceptance_deadline_at),
                "cancellation_requested_at": _iso_utc(order.cancellation_requested_at),
                "cancellation_request_reason": order.cancellation_request_reason,
                "cancellation_reason": order.cancellation_reason,
                "decline_reason": order.decline_reason,
                "created_at": _iso_utc(order.created_at),
                "updated_at": _iso_utc(order.updated_at),
            },
            "can_view_cases": can_view_cases,
            "events": [_serialize_event(ev, restricted=not can_view_cases) for ev in events],
            "cases": [_serialize_case(c, en=en) for c in cases],
            "links": {
                "legacy_timeline": f"/api/v1/staff/console/orders/{order.pk}/timeline",
                "orders_console": "/api/v1/staff/console/orders" if can_view_cases else None,
            },
        }
    )


urlpatterns = [
    path("staff/orders", staff_orders_search),
    path("staff/order-timeline", staff_order_timeline),
]
