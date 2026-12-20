"""Customer-facing order history and receipt detail endpoints."""

from uuid import UUID

from django.db import transaction
from django.http import JsonResponse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_exempt

from apps.accounts.core import endpoint, error
from apps.cart.services import require_active_customer

from .delivery import delivery_code
from .location import latest_location
from .models import CashException, Order, TripOffer
from .serializers import CURRENT_STATUSES, PAST_STATUSES, serialize_order

_VALID_SCOPES = ("all", "current", "past")


def _parse_scope(request):
    values = request.GET.getlist("scope")
    if len(values) > 1:
        return None
    scope = values[0] if values else "all"
    return scope if scope in _VALID_SCOPES else None


def handle_list_orders(request):
    """List the authenticated customer's orders filtered by scope."""
    scope = _parse_scope(request)
    if scope is None:
        return error("invalid_scope", 400)

    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)

        qs = Order.objects.filter(customer=request.identity).order_by("-created_at", "-id")
        if scope == "current":
            qs = qs.filter(order_status__in=CURRENT_STATUSES)
        elif scope == "past":
            qs = qs.filter(order_status__in=PAST_STATUSES)

        qs = qs.prefetch_related("cash_reimbursements", "payment_attempts__refunds")
        orders = [serialize_order(order, native=request.login_session.native) for order in qs]

    return JsonResponse({"orders": orders, "scope": scope})


@endpoint(("GET",), access="customer")
def list_orders(request):
    return handle_list_orders(request)


def _parse_order_id(raw_id):
    try:
        return raw_id if isinstance(raw_id, UUID) else UUID(str(raw_id))
    except (ValueError, TypeError, AttributeError):
        return None


@endpoint(("GET",), access="customer")
def _order_detail_endpoint(request):
    order_id = getattr(request, "_order_id", None)
    if order_id is None and request.resolver_match is not None:
        order_id = request.resolver_match.kwargs.get("order_id")

    parsed_id = _parse_order_id(order_id)
    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)

        if parsed_id is None:
            return error("order_not_found", 404)

        order = (
            Order.objects.prefetch_related("events")
            .filter(pk=parsed_id, customer=request.identity)
            .first()
        )
        if order is None:
            return error("order_not_found", 404)

        payload = serialize_order(order, include_timeline=True, native=request.login_session.native)
        if order.order_status == "out_for_delivery" and order.delivery_status == "picked_up":
            assignment = TripOffer.objects.filter(
                trip__order=order, status=TripOffer.Status.ASSIGNED
            ).first()
            if assignment:
                payload["delivery_code"] = delivery_code(order.pk, assignment.delivery_attempt)
                location = latest_location(order, assignment)
                if location:
                    payload["driver_location"] = location
        if (
            order.order_status in ("out_for_delivery", "delivered")
            and order.payment_method == "cash_on_delivery"
        ):
            waiver = CashException.objects.filter(trip__order=order).first()
            if waiver:
                payload["approved_cash"] = format(waiver.amount, ".2f")

    return JsonResponse(payload)


@csrf_exempt
@never_cache
def order_detail(request, order_id):
    """Return a single order receipt and timeline strictly scoped to its customer."""
    request._order_id = order_id
    return _order_detail_endpoint(request)
