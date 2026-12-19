"""Restaurant handoff. The accepted offer identifies one assignment and its retries."""

import re
from datetime import timedelta
from uuid import UUID

from django.db import transaction
from django.http import JsonResponse
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac

from apps.accounts import core
from apps.delivery.models import Driver, fleet_enabled

from .models import Order, Trip, TripOffer


def pickup_code(offer_id):
    # Bind the kitchen code to this assignment without storing it in clear text.
    digest = salted_hmac("orders.pickup", str(offer_id), algorithm="sha256").digest()
    return f"{int.from_bytes(digest) % 1_000_000:06d}"


@core.endpoint(access="driver")
@transaction.atomic
def pickup(request):
    denial = core.require_scope(request, "driver")
    if denial is not None:
        return denial
    data = request.data
    if (
        request.GET
        or request.content_type != "application/json"
        or set(data) != {"grant_id", "offer_id", "code"}
    ):
        return core.error("invalid")
    try:
        offer_id = UUID(str(data["offer_id"]))
    except ValueError:
        return core.error("invalid")
    code = data["code"]
    if not isinstance(code, str) or not re.fullmatch("[0-9]{6}", code):
        return core.error("invalid_pickup_code")

    grant = request.login_session.grant
    # Dispatch, kitchen changes and operations cancellation all lock this same row.
    order = (
        Order.objects.select_for_update(of=("self",))
        .filter(
            trip__offers__pk=offer_id,
            trip__offers__status=TripOffer.Status.ASSIGNED,
            trip__offers__driver__grant=grant,
            trip__offers__grant_revision=grant.revision,
        )
        .first()
    )
    if not order:
        return core.error("offer_not_found", 404)
    # Availability controls new offers only. Recheck approval and fleet for active work.
    driver = Driver.objects.approved().select_for_update(of=("self",)).filter(grant=grant).first()
    if (
        not driver
        or driver.mode != order.fulfillment_mode
        or not fleet_enabled(driver.mode)
        or (driver.mode == "merchant" and driver.restaurant_id != order.restaurant_id)
    ):
        return core.error("offer_unavailable", 409)

    trip = order.trip
    state = (trip.status, order.order_status, order.delivery_status)
    collected = (Trip.Status.PICKED_UP, "out_for_delivery", "picked_up")
    if state != collected and (
        state != (Trip.Status.ASSIGNED, "ready", "assigned")
        or order.payment_status not in ("cash_due", "paid")
    ):
        return core.error("pickup_unavailable", 409)

    offer = trip.offers.select_for_update().get(pk=offer_id)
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
