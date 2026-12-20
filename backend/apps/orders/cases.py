"""Reports pause delivery until operations reviews the specific attempt."""

from uuid import UUID

from django.db import transaction
from django.http import JsonResponse
from django.utils import timezone

from apps.accounts import audit, core
from apps.delivery.models import DriverLocation

from .delivery import parse_cash
from .handoff import lock_driver_offer
from .models import CashException, DeliveryCase, Order, Trip, TripOffer
from .offers import end_trip
from .refunds import auto_reverse


@core.endpoint(access="driver")
@transaction.atomic
def report_case(request):
    denial = core.require_scope(request, "driver")
    if denial is not None:
        return denial
    data = request.data
    reason = data.get("reason")
    details = data.get("details")
    attempt = data.get("attempt")
    fields = {"grant_id", "offer_id", "attempt", "reason", "details"}
    cash = None
    if reason == DeliveryCase.Reason.CASH:
        fields.add("cash_offered")
        cash = parse_cash(data.get("cash_offered"))
        if cash is None:
            return core.error("invalid_cash")
    if (
        request.GET
        or request.content_type != "application/json"
        or set(data) != fields
        or reason not in DeliveryCase.Reason.values
        or not isinstance(details, str)
        or not 1 <= len(details.strip()) <= 500
        or type(attempt) is not int
        or not 1 <= attempt <= 2**31 - 1
    ):
        return core.error("invalid")

    offer, denial = lock_driver_offer(request, [TripOffer.Status.ASSIGNED])
    if denial is not None:
        return denial
    trip = offer.trip
    order = trip.order
    details = details.strip()
    previous = offer.cases.filter(attempt=attempt).first()
    if previous:
        if (previous.reason, previous.details, previous.cash_offered) != (reason, details, cash):
            return core.error("report_conflict", 409)
        return JsonResponse({"case_id": previous.pk})
    if (
        attempt != offer.delivery_attempt
        or trip.status != Trip.Status.PICKED_UP
        or order.order_status != "out_for_delivery"
        or order.delivery_status != "picked_up"
    ):
        return core.error("delivery_unavailable", 409)
    due = trip.cash_due
    if cash is not None and (due is None or cash == due):
        return core.error("invalid_cash")

    case = offer.cases.create(
        attempt=attempt,
        reported_by=request.identity,
        reason=reason,
        details=details,
        cash_due=due,
        cash_offered=cash,
    )
    # The order lock and status change also serialize against completion and cancellation.
    order.order_status = "delivery_review"
    DriverLocation.objects.filter(offer=offer).delete()
    order.save(update_fields=["order_status", "updated_at"])
    order.events.create(
        event_type="delivery_reported",
        from_status="out_for_delivery",
        to_status=order.order_status,
        actor=request.identity,
        actor_role="driver",
    )
    return JsonResponse({"case_id": case.pk})


def resolve_case(request):
    """Called within the console's operations permission check and transaction."""
    data = request.data
    fields = {"grant_id", "action", "case_id", "decision", "reason", "after_pickup"}
    decision = data.get("decision")
    reason = data.get("reason")
    if (
        set(data) - {"csrfmiddlewaretoken"} != fields
        or (hasattr(data, "getlist") and any(len(data.getlist(key)) != 1 for key in fields))
        or decision not in DeliveryCase.Decision.values
        or data.get("after_pickup") != "yes"
        or not isinstance(reason, str)
        or not 1 <= len(reason.strip()) <= 500
    ):
        return 400, "invalid"
    try:
        case_id = UUID(str(data["case_id"]))
    except ValueError:
        return 400, "invalid"
    reason = reason.strip()
    order = (
        Order.objects.select_for_update(of=("self",))
        .filter(trip__offers__cases__pk=case_id)
        .first()
    )
    if not order:
        return 404, "order_not_found"
    case = DeliveryCase.objects.select_related("offer__trip").get(pk=case_id)
    if case.resolved_at:
        if (case.decision, case.resolution_reason, case.resolved_by_id) == (
            decision,
            reason,
            request.identity.pk,
        ):
            return 200, None
        return 409, "conflict"

    offer = case.offer
    if (
        order.order_status != "delivery_review"
        or order.delivery_status != "picked_up"
        or offer.status != TripOffer.Status.ASSIGNED
        or offer.trip.status != Trip.Status.PICKED_UP
        or offer.delivery_attempt != case.attempt
    ):
        return 409, "conflict"

    if decision == DeliveryCase.Decision.APPROVE:
        if not case.can_approve or offer.trip.cash_due != case.cash_due:
            return 409, "conflict"
        case.waiver = CashException.objects.create(
            trip=offer.trip, authorized_by=request.identity, amount=case.cash_offered, reason=reason
        )

    if decision in (DeliveryCase.Decision.FAIL, DeliveryCase.Decision.CANCEL):
        status = "failed" if decision == DeliveryCase.Decision.FAIL else "cancelled"
        order.order_status = order.delivery_status = status
        if order.payment_status == "cash_due":
            order.payment_status = "uncollected"
        end_trip(order)
        if decision == DeliveryCase.Decision.CANCEL:
            auto_reverse(order)
    else:
        # Approval changes the amount due. Only a separate verified handoff can collect it.
        offer.delivery_attempt += 1
        offer.save(update_fields=["delivery_attempt"])
        order.order_status = "out_for_delivery"

    case.decision = decision
    case.resolution_reason = reason
    case.resolved_by = request.identity
    case.resolved_at = timezone.now()
    case.save(
        update_fields=["decision", "resolution_reason", "resolved_by", "resolved_at", "waiver"]
    )
    order.save(update_fields=["order_status", "delivery_status", "payment_status", "updated_at"])
    order.events.create(
        event_type={
            "cancel": "ops_cancelled",
            "fail": "delivery_failed",
            "retry": "delivery_retry",
            "approve_cash": "delivery_retry",
        }[decision],
        from_status="delivery_review",
        to_status=order.order_status,
        actor=request.identity,
        actor_role="platform_operations",
    )
    audit.record(
        request,
        {"approve_cash": "order_cash_exception", "cancel": "order_cancel"}.get(
            decision, f"delivery_{decision}"
        ),
        restaurant_id=order.restaurant_id,
        target_user_id=order.customer_id,
        before={"order_status": "delivery_review"},
        after={
            "order_id": str(order.pk),
            "reference": order.reference,
            "order_status": order.order_status,
        },
        reason=reason,
    )
    return 200, None
