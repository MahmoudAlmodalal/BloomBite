"""Browser-only JSON facade for staff order console actions (#142)."""

from datetime import UTC
from uuid import UUID

from django.db import IntegrityError, OperationalError, transaction
from django.http import JsonResponse
from django.urls import path

from apps.accounts import core
from apps.accounts.console import console_denial

from .cases import resolve_case
from .console_views import (
    _CONFLICT_SQLSTATES,
    _NON_CANCELLABLE_STATUSES,
    _authorize_cash,
    _cash_orders,
    _parse_order_id,
    _perform_cancel,
)
from .models import CashException, DeliveryCase, Order, Trip, TripOffer

_CASE_REASON_AR = {
    DeliveryCase.Reason.UNREACHABLE: "تعذر الوصول للوجهة",
    DeliveryCase.Reason.HANDOFF: "تعذر التسليم",
    DeliveryCase.Reason.CASH: "اختلاف المبلغ النقدي",
}

_CANCEL_BASE_KEYS = frozenset({"grant_id", "action", "order_id", "reason"})
_CANCEL_ALLOWED_KEYS = frozenset({*_CANCEL_BASE_KEYS, "after_pickup"})
_CASH_KEYS = frozenset({"grant_id", "action", "order_id", "amount", "reason"})
_RESOLVE_KEYS = frozenset({"grant_id", "action", "case_id", "decision", "reason", "after_pickup"})

_MESSAGE_CODES = {
    "cancel": "order_cancelled",
    "authorize_cash": "cash_authorized",
    "resolve_case": "case_resolved",
}


def _iso_utc(dt) -> str:
    return dt.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _private_error(code: str, status: int) -> JsonResponse:
    return _private_json({"error": code}, status=status)


def _actionable_open_case(order: Order, *, en: bool) -> dict | None:
    if order.order_status != "delivery_review" or order.delivery_status != "picked_up":
        return None
    case = (
        DeliveryCase.objects.filter(
            offer__trip__order=order,
            resolved_at=None,
            offer__status=TripOffer.Status.ASSIGNED,
            offer__trip__status=Trip.Status.PICKED_UP,
        )
        .select_related("offer__trip", "offer__trip__cash_exception", "reported_by")
        .order_by("reported_at", "id")
        .first()
    )
    if case is None or case.offer.delivery_attempt != case.attempt:
        return None
    can_approve = bool(case.can_approve and case.offer.trip.cash_due == case.cash_due)
    decisions = ["retry"]
    if can_approve:
        decisions.append("approve_cash")
    decisions.extend(["fail", "cancel"])
    reason_label = (
        case.get_reason_display() if en else _CASE_REASON_AR.get(case.reason, case.reason)
    )
    return {
        "id": str(case.pk),
        "attempt": case.attempt,
        "reason": case.reason,
        "reason_label": reason_label,
        "details": case.details,
        "reported_by_email": case.reported_by.email,
        "reported_at": _iso_utc(case.reported_at),
        "cash_due": str(case.cash_due) if case.cash_due is not None else None,
        "cash_offered": str(case.cash_offered) if case.cash_offered is not None else None,
        "can_approve": can_approve,
        "decisions": decisions,
    }


def _validate_cancel_shape(data: dict) -> str | None:
    keys = set(data)
    if not (_CANCEL_BASE_KEYS <= keys <= _CANCEL_ALLOWED_KEYS):
        return "invalid"
    if "after_pickup" in data and not isinstance(data["after_pickup"], str):
        return "invalid"
    return None


def _validate_cash_shape(data: dict) -> str | None:
    if set(data) != _CASH_KEYS:
        return "invalid"
    return None


def _validate_resolve_shape(data: dict) -> str | None:
    if set(data) != _RESOLVE_KEYS:
        return "invalid"
    for field in ("case_id", "decision", "reason", "after_pickup"):
        if not isinstance(data.get(field), str):
            return "invalid"
    return None


def _handle_order_actions_state(request):
    """Return operations-only action eligibility for a single order."""
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial

    if set(request.GET) - {"order_id"} or len(request.GET.getlist("order_id")) > 1:
        return _private_error("invalid_query", 400)

    parsed_id = _parse_order_id(request.GET.get("order_id"))
    if parsed_id is None:
        return _private_error("order_not_found", 404)

    order = Order.objects.filter(pk=parsed_id).first()
    if order is None:
        return _private_error("order_not_found", 404)

    cancel_allowed = order.order_status not in _NON_CANCELLABLE_STATUSES
    has_cash_exception = CashException.objects.filter(trip__order_id=order.pk).exists()
    cash_allowed = _cash_orders().filter(pk=order.pk).exists()
    if cash_allowed:
        cash_reason_code = None
    elif has_cash_exception:
        cash_reason_code = "already_authorized"
    else:
        cash_reason_code = "not_eligible"

    en = request.identity.language == "en"
    return _private_json(
        {
            "order_id": str(order.pk),
            "reference": order.reference,
            "order_status": order.order_status,
            "delivery_status": order.delivery_status,
            "payment_status": order.payment_status,
            "payment_method": order.payment_method,
            "total": str(order.total),
            "currency": order.currency,
            "updated_at": _iso_utc(order.updated_at),
            "actions": {
                "cancel": {
                    "allowed": cancel_allowed,
                    "requires_after_pickup": order.delivery_status == "picked_up",
                    "reason_code": None if cancel_allowed else "invalid_transition",
                },
                "authorize_cash": {
                    "allowed": cash_allowed,
                    "max_exclusive_amount": (
                        str(order.total) if order.payment_method == "cash_on_delivery" else None
                    ),
                    "has_cash_exception": has_cash_exception,
                    "reason_code": cash_reason_code,
                },
                "open_case": _actionable_open_case(order, en=en),
            },
        }
    )


def _handle_order_actions_post(request):
    """Execute cancel, authorize_cash, or resolve_case by reusing legacy command functions."""
    status = 200
    error_key = None
    action = None
    payload = None

    try:
        with transaction.atomic():
            denial = console_denial(request, "operations")
            if denial is not None:
                return denial

            if request.content_type != "application/json":
                return _private_error("invalid", 400)

            data = request.data
            action = data.get("action")
            if action == "resolve_case":
                shape_error = _validate_resolve_shape(data)
                if shape_error is not None:
                    status, error_key = 400, shape_error
                else:
                    status, error_key = resolve_case(request)
            elif action == "authorize_cash":
                shape_error = _validate_cash_shape(data)
                if shape_error is not None:
                    status, error_key = 400, shape_error
                else:
                    status, error_key = _authorize_cash(request)
            elif action == "cancel":
                shape_error = _validate_cancel_shape(data)
                if shape_error is not None:
                    status, error_key = 400, shape_error
                else:
                    status, error_key = _perform_cancel(request)
            else:
                status, error_key = 400, "invalid"

            if status != 200:
                transaction.set_rollback(True)
            elif action == "resolve_case":
                case = DeliveryCase.objects.select_related("offer__trip__order", "waiver").get(
                    pk=UUID(data["case_id"])
                )
                order = case.offer.trip.order
                payload = {
                    "action": action,
                    "message_code": _MESSAGE_CODES[action],
                    "order_id": str(order.pk),
                    "reference": order.reference,
                    "order_status": order.order_status,
                    "delivery_status": order.delivery_status,
                    "payment_status": order.payment_status,
                    "updated_at": _iso_utc(order.updated_at),
                    "case_id": str(case.pk),
                    "decision": case.decision,
                    "waiver_amount": str(case.waiver.amount) if case.waiver_id else None,
                }
            else:
                order = Order.objects.select_related("trip__cash_exception").get(
                    pk=_parse_order_id(data["order_id"])
                )
                waiver_amount = None
                if action == "authorize_cash":
                    waiver_amount = str(order.trip.cash_exception.amount)
                payload = {
                    "action": action,
                    "message_code": _MESSAGE_CODES[action],
                    "order_id": str(order.pk),
                    "reference": order.reference,
                    "order_status": order.order_status,
                    "delivery_status": order.delivery_status,
                    "payment_status": order.payment_status,
                    "updated_at": _iso_utc(order.updated_at),
                    "case_id": None,
                    "decision": None,
                    "waiver_amount": waiver_amount,
                }
    except IntegrityError:
        status, error_key = 409, "conflict"
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) in _CONFLICT_SQLSTATES:
            status, error_key = 409, "conflict"
        else:
            raise

    if status != 200:
        return _private_error(error_key or "invalid", status)
    return _private_json(payload, status=200)


@core.endpoint(method=("GET", "POST"), access="platform")
def staff_order_actions_dispatch(request):
    """Route GET eligibility reads and POST commands through one path."""
    if request.method == "GET":
        return _handle_order_actions_state(request)
    return _handle_order_actions_post(request)


urlpatterns = [
    path("staff/order-actions", staff_order_actions_dispatch),
]
