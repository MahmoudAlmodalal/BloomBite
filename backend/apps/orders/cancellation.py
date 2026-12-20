"""Customer order cancellation and post-acceptance cancellation request endpoints."""

from uuid import UUID

from django.db import IntegrityError, OperationalError, transaction
from django.http import JsonResponse
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_exempt

from apps.accounts.core import endpoint, error
from apps.cart.services import require_active_customer

from .expiry import mark_order_expired
from .models import Order, OrderEvent
from .refunds import auto_reverse
from .serializers import serialize_order

_CONFLICT_SQLSTATES = ("40001", "40P01")
_POST_ACCEPTANCE_STATUSES = (
    "accepted",
    "preparing",
    "ready",
    "delivery_review",
    "out_for_delivery",
)
_MAX_REASON_LENGTH = 500


def _parse_order_id(raw_id):
    if isinstance(raw_id, UUID):
        return raw_id
    try:
        return UUID(str(raw_id))
    except (ValueError, TypeError, AttributeError):
        return None


def _extract_order_id(request):
    order_id = getattr(request, "_order_id", None)
    if order_id is None and request.resolver_match is not None:
        order_id = request.resolver_match.kwargs.get("order_id")
    return _parse_order_id(order_id)


def _lock_customer_order(parsed_id, customer):
    if parsed_id is None:
        return None
    return Order.objects.select_for_update().filter(pk=parsed_id, customer=customer).first()


def _parse_reason(request, *, required: bool):
    data = request.data
    if not set(data).issubset({"reason"}):
        return None, error("invalid_payload", 400)
    if hasattr(data, "getlist") and len(data.getlist("reason")) > 1:
        return None, error("invalid_payload", 400)

    if required:
        raw = data.get("reason")
        if not isinstance(raw, str):
            return None, error("reason_required", 400)
        reason = raw.strip()
        if not reason or len(reason) > _MAX_REASON_LENGTH:
            return None, error("reason_required", 400)
        return reason, None

    if "reason" not in data:
        return "", None
    raw = data.get("reason")
    if not isinstance(raw, str):
        return None, error("invalid_payload", 400)
    reason = raw.strip()
    if len(reason) > _MAX_REASON_LENGTH:
        return None, error("invalid_payload", 400)
    return reason, None


def _conflict_status(code, order):
    return JsonResponse({"error": code, "order_status": order.order_status}, status=409)


def _run_customer_mutation(request, order_id, mutator):
    @endpoint(("POST",), access="customer")
    def dispatch(req):
        try:
            with transaction.atomic():
                if not require_active_customer(req):
                    return error("unauthorized", 401)
                return mutator(req)
        except IntegrityError:
            return error("conflict", 409)
        except OperationalError as exc:
            if getattr(exc.__cause__, "sqlstate", None) in _CONFLICT_SQLSTATES:
                return error("conflict", 409)
            raise

    request._order_id = order_id
    return dispatch(request)


def _cancel_order(request):
    reason, err = _parse_reason(request, required=False)
    if err is not None:
        return err

    order = _lock_customer_order(_extract_order_id(request), request.identity)
    if order is None:
        return error("order_not_found", 404)
    awaiting_payment = (
        order.order_status == "awaiting_payment"
        and order.payment_status in ("pending_payment", "failed")
        and order.payment_attempts.filter(status__in=("pending", "failed")).exists()
    )
    if order.order_status != "awaiting_acceptance" and not awaiting_payment:
        return _conflict_status("invalid_transition", order)
    if order.acceptance_deadline_at is not None and order.acceptance_deadline_at <= timezone.now():
        mark_order_expired(order)
        return _conflict_status("order_expired", order)

    previous = order.order_status
    order.order_status = "cancelled"
    order.delivery_status = "cancelled"
    order.cancellation_reason = reason
    auto_reverse(order)
    order.save(
        update_fields=["order_status", "delivery_status", "cancellation_reason", "updated_at"]
    )
    OrderEvent.objects.create(
        order=order,
        event_type="cancelled",
        from_status=previous,
        to_status="cancelled",
        actor=request.identity,
        actor_role="customer",
        reason=reason,
    )
    return JsonResponse(
        serialize_order(order, include_timeline=True, native=request.login_session.native)
    )


def _request_cancellation(request):
    reason, err = _parse_reason(request, required=True)
    if err is not None:
        return err

    order = _lock_customer_order(_extract_order_id(request), request.identity)
    if order is None:
        return error("order_not_found", 404)
    if order.order_status not in _POST_ACCEPTANCE_STATUSES:
        return _conflict_status("invalid_transition", order)
    if order.cancellation_requested_at is not None:
        return error("cancellation_already_requested", 409)

    order.cancellation_requested_at = timezone.now()
    order.cancellation_request_reason = reason
    order.save(
        update_fields=[
            "cancellation_requested_at",
            "cancellation_request_reason",
            "updated_at",
        ]
    )
    OrderEvent.objects.create(
        order=order,
        event_type="cancellation_requested",
        from_status=order.order_status,
        to_status=order.order_status,
        actor=request.identity,
        actor_role="customer",
        reason=reason,
    )
    return JsonResponse(
        serialize_order(order, include_timeline=True, native=request.login_session.native)
    )


@csrf_exempt
@never_cache
def cancel_order(request, order_id):
    """Cancel a customer's own order before restaurant acceptance."""
    return _run_customer_mutation(request, order_id, _cancel_order)


@csrf_exempt
@never_cache
def request_cancellation(request, order_id):
    """Record a post-acceptance cancellation request for operations review."""
    return _run_customer_mutation(request, order_id, _request_cancellation)
