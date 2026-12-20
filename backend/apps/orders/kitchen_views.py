"""Restaurant-scoped kitchen order queue and preparation transitions."""

from uuid import UUID

from django.db import IntegrityError, OperationalError, transaction
from django.db.models import Case, IntegerField, Q, Value, When
from django.http import JsonResponse
from django.utils import timezone

from apps.accounts.core import endpoint, error, require_scope

from .expiry import mark_order_expired
from .models import Order, OrderEvent, Trip, TripOffer
from .pickup import pickup_code
from .refunds import auto_reverse
from .serializers import PAST_STATUSES, serialize_order

# A late capture can be fully refunded without ever entering the kitchen.
_UNRELEASED = (
    Q(order_status="awaiting_payment")
    | Q(payment_status="pending_payment")
    | Q(
        payment_method__in=("electronic", "apple_pay"),
        acceptance_deadline_at=None,
        order_status__in=("cancelled", "expired"),
    )
)
_ACTIVE_STATUSES = (
    "awaiting_acceptance",
    "accepted",
    "preparing",
    "ready",
    "delivery_review",
    "out_for_delivery",
)
_QUEUE_SCOPES = {
    "active": _ACTIVE_STATUSES,
    "all": None,
    "awaiting_acceptance": ("awaiting_acceptance",),
    "accepted": ("accepted",),
    "preparing": ("preparing",),
    "ready": ("ready",),
    "past": tuple(PAST_STATUSES),
}
_STAGE_TRANSITIONS = {
    "preparing": "accepted",
    "ready": "preparing",
}
_CONFLICT_SQLSTATES = ("40001", "40P01")


def _parse_order_id(order_id):
    if isinstance(order_id, UUID):
        return order_id
    try:
        return UUID(str(order_id))
    except (ValueError, TypeError, AttributeError):
        return None


def _visible_restaurant_orders(restaurant):
    return Order.objects.filter(restaurant=restaurant).exclude(_UNRELEASED)


def _lock_kitchen_order(order_id, restaurant):
    parsed_id = _parse_order_id(order_id)
    if parsed_id is None:
        return None
    return (
        Order.objects.select_for_update()
        .filter(pk=parsed_id, restaurant=restaurant)
        .exclude(_UNRELEASED)
        .first()
    )


def _invalid_transition(order):
    return JsonResponse(
        {"error": "invalid_transition", "order_status": order.order_status},
        status=409,
    )


def _expired_order(order):
    mark_order_expired(order)
    return JsonResponse(
        {"error": "order_expired", "order_status": "expired"},
        status=409,
    )


def _run_mutation(request, order_id, mutator):
    @endpoint(method=("POST",), access="restaurant")
    def dispatch(req):
        try:
            with transaction.atomic():
                denied = require_scope(req, "kitchen")
                if denied is not None:
                    return denied
                return mutator(req, order_id)
        except IntegrityError:
            return error("conflict", 409)
        except OperationalError as exc:
            if getattr(exc.__cause__, "sqlstate", None) in _CONFLICT_SQLSTATES:
                return error("conflict", 409)
            raise

    return dispatch(request)


def _kitchen_orders(orders):
    # Keep the handoff secret out of shared customer receipts and event metadata.
    rows = [serialize_order(order, include_timeline=True) for order in orders]
    ready = {
        row["id"]: row
        for row in rows
        if row["order_status"] == "ready" and row["delivery_status"] == "assigned"
    }
    assignments = TripOffer.objects.filter(
        trip__order_id__in=ready.keys(),
        trip__status=Trip.Status.ASSIGNED,
        status=TripOffer.Status.ASSIGNED,
    ).values_list("trip__order_id", "pk")
    for order_id, offer_id in assignments:
        ready[str(order_id)]["pickup_code"] = pickup_code(offer_id)
    return rows


@endpoint(method=("GET",), access="restaurant")
@transaction.atomic
def list_kitchen_orders(request):
    denied = require_scope(request, "kitchen")
    if denied is not None:
        return denied

    keys = set(request.GET)
    if not keys.issubset({"grant_id", "scope"}) or "grant_id" not in keys:
        return error("invalid", 400)

    if "scope" in keys:
        if len(request.GET.getlist("scope")) != 1:
            return error("invalid", 400)
        scope = request.GET.get("scope")
        if scope not in _QUEUE_SCOPES:
            return error("invalid", 400)
    else:
        scope = "active"

    restaurant = request.login_session.grant.restaurant
    qs = _visible_restaurant_orders(restaurant).prefetch_related("events")
    statuses = _QUEUE_SCOPES[scope]
    if statuses is not None:
        qs = qs.filter(order_status__in=statuses)
    qs = qs.order_by(
        Case(
            When(order_status="awaiting_acceptance", then=Value(0)),
            default=Value(1),
            output_field=IntegerField(),
        ),
        "created_at",
        "id",
    )
    return JsonResponse({"orders": _kitchen_orders(qs)})


def _accept_order(request, order_id):
    data = request.data
    if (
        request.GET
        or "grant_id" not in data
        or not set(data).issubset({"grant_id", "prep_time_minutes", "pickup_address"})
    ):
        return error("invalid", 400)

    address = data.get("pickup_address", "")
    if not isinstance(address, str) or len(address) > 240:
        return error("invalid", 400)
    prep_time_minutes = data.get("prep_time_minutes")
    if type(prep_time_minutes) is not int or not (1 <= prep_time_minutes <= 240):
        return error("invalid_prep_time", 400)

    grant = request.login_session.grant
    order = _lock_kitchen_order(order_id, grant.restaurant)
    if order is None:
        return error("order_not_found", 404)
    if order.order_status != "awaiting_acceptance":
        return _invalid_transition(order)
    if order.acceptance_deadline_at is not None and order.acceptance_deadline_at <= timezone.now():
        return _expired_order(order)

    order.order_status = "accepted"
    order.prep_time_minutes = prep_time_minutes
    order.save(update_fields=["order_status", "prep_time_minutes", "updated_at"])
    Trip.objects.create(order=order, pickup_address=address.strip())
    OrderEvent.objects.create(
        order=order,
        event_type="accepted",
        from_status="awaiting_acceptance",
        to_status="accepted",
        actor=request.identity,
        actor_role=f"restaurant_{grant.member_role}",
        metadata={"prep_time_minutes": prep_time_minutes},
    )
    return JsonResponse(serialize_order(order, include_timeline=True))


def accept_order(request, order_id):
    return _run_mutation(request, order_id, _accept_order)


def _decline_order(request, order_id):
    data = request.data
    if request.GET or "grant_id" not in data or not set(data).issubset({"grant_id", "reason"}):
        return error("invalid", 400)

    raw_reason = data.get("reason")
    if not isinstance(raw_reason, str):
        return error("reason_required", 400)
    reason = raw_reason.strip()
    if not reason or len(reason) > 500:
        return error("reason_required", 400)

    grant = request.login_session.grant
    order = _lock_kitchen_order(order_id, grant.restaurant)
    if order is None:
        return error("order_not_found", 404)
    if order.order_status != "awaiting_acceptance":
        return _invalid_transition(order)
    if order.acceptance_deadline_at is not None and order.acceptance_deadline_at <= timezone.now():
        return _expired_order(order)

    order.order_status = "rejected"
    order.delivery_status = "cancelled"
    order.decline_reason = reason
    auto_reverse(order)
    order.save(update_fields=["order_status", "delivery_status", "decline_reason", "updated_at"])
    OrderEvent.objects.create(
        order=order,
        event_type="rejected",
        from_status="awaiting_acceptance",
        to_status="rejected",
        actor=request.identity,
        actor_role=f"restaurant_{grant.member_role}",
        reason=reason,
    )
    return JsonResponse(serialize_order(order, include_timeline=True))


def decline_order(request, order_id):
    return _run_mutation(request, order_id, _decline_order)


def _advance_stage(request, order_id):
    data = request.data
    if request.GET or "grant_id" not in data or not set(data).issubset({"grant_id", "status"}):
        return error("invalid", 400)

    target = data.get("status")
    if target not in _STAGE_TRANSITIONS:
        return error("invalid_stage", 400)

    grant = request.login_session.grant
    order = _lock_kitchen_order(order_id, grant.restaurant)
    if order is None:
        return error("order_not_found", 404)
    if order.order_status != _STAGE_TRANSITIONS[target]:
        return _invalid_transition(order)

    old_status = order.order_status
    order.order_status = target
    order.save(update_fields=["order_status", "updated_at"])
    OrderEvent.objects.create(
        order=order,
        event_type=f"stage_{target}",
        from_status=old_status,
        to_status=target,
        actor=request.identity,
        actor_role=f"restaurant_{grant.member_role}",
    )
    return JsonResponse(_kitchen_orders([order])[0])


def advance_stage(request, order_id):
    return _run_mutation(request, order_id, _advance_stage)
