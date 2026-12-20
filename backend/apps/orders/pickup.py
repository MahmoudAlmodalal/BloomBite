"""Restaurant handoff. The accepted offer identifies one assignment and its retries."""

from datetime import timedelta

from django.db import transaction
from django.http import JsonResponse
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac

from apps.accounts import core

from .handoff import lock_assignment
from .models import Trip


def pickup_code(offer_id):
    # Bind the kitchen code to this assignment without storing it in clear text.
    digest = salted_hmac("orders.pickup", str(offer_id), algorithm="sha256").digest()
    return f"{int.from_bytes(digest) % 1_000_000:06d}"


@core.endpoint(access="driver")
@transaction.atomic
def pickup(request):
    offer, denial = lock_assignment(request)
    if denial is not None:
        return denial
    code = request.data["code"]
    trip = offer.trip
    order = trip.order
    state = (trip.status, order.order_status, order.delivery_status)
    collected = (Trip.Status.PICKED_UP, "out_for_delivery", "picked_up")
    if state != collected and (
        state != (Trip.Status.ASSIGNED, "ready", "assigned")
        or (order.payment_status != "cash_due" and not order.is_prepaid)
    ):
        return core.error("pickup_unavailable", 409)

    now = timezone.now()
    if offer.pickup_retry_at and now < offer.pickup_retry_at:
        return core.error("throttled", 429)
    if not constant_time_compare(code, pickup_code(offer.pk)):
        offer.pickup_failures += 1
        if offer.pickup_failures >= 5:
            offer.pickup_failures = 0
            offer.pickup_retry_at = now + timedelta(minutes=1)
        offer.save(update_fields=["pickup_failures", "pickup_retry_at"])
        return core.error("invalid_pickup_code", 400)

    if state != collected:
        trip.status, order.order_status, order.delivery_status = collected
        trip.save(update_fields=["status"])
        order.save(update_fields=["order_status", "delivery_status", "updated_at"])
        order.events.create(
            event_type="picked_up",
            from_status="ready",
            to_status=order.order_status,
            actor=request.identity,
            actor_role="driver",
        )
    return JsonResponse({"status": trip.status, "order_status": order.order_status})
