"""Delivery location is available only during the active customer handoff."""

from datetime import datetime, timedelta

from django.db import transaction
from django.db.models import F
from django.http import JsonResponse
from django.utils import timezone

from apps.accounts import core
from apps.delivery.models import Driver, DriverLocation, fleet_enabled

from .handoff import lock_driver_offer
from .models import Trip, TripOffer

FRESH_FOR = timedelta(seconds=60)


@core.endpoint(access="driver")
@transaction.atomic
def share_location(request):
    denial = core.require_scope(request, "driver")
    if denial is not None:
        return denial
    data = request.data
    fields = {"grant_id", "offer_id", "attempt", "latitude", "longitude", "recorded_at"}
    if (
        request.GET
        or request.content_type != "application/json"
        or set(data) != fields
        or type(data["attempt"]) is not int
        or type(data["latitude"]) not in (float, int)
        or not -90 <= data["latitude"] <= 90
        or type(data["longitude"]) not in (float, int)
        or not -180 <= data["longitude"] <= 180
    ):
        return core.error("invalid")
    try:
        recorded_at = datetime.fromisoformat(data["recorded_at"])
    except (TypeError, ValueError):
        return core.error("invalid")
    if timezone.is_naive(recorded_at):
        return core.error("invalid")
    offer, denial = lock_driver_offer(request, [TripOffer.Status.ASSIGNED])
    if denial is not None:
        return denial
    trip = offer.trip
    if (
        offer.status != TripOffer.Status.ASSIGNED
        or data["attempt"] != offer.delivery_attempt
        or trip.status != Trip.Status.PICKED_UP
        or trip.order.order_status != "out_for_delivery"
        or trip.order.delivery_status != "picked_up"
    ):
        return core.error("delivery_unavailable", 409)
    now = timezone.now()
    # The order lock serializes updates from multiple devices and the final handoff.
    if (
        not now - FRESH_FOR < recorded_at <= now
        or recorded_at < trip.order.updated_at
        or DriverLocation.objects.filter(offer=offer, recorded_at__gte=recorded_at).exists()
    ):
        return core.error("stale_location", 409)
    DriverLocation.objects.update_or_create(
        offer=offer,
        defaults={
            "latitude": data["latitude"],
            "longitude": data["longitude"],
            "recorded_at": recorded_at,
        },
    )
    return JsonResponse({"recorded_at": recorded_at.isoformat()})


def latest_location(order, assignment):
    if not fleet_enabled(order.fulfillment_mode):
        return None
    restaurant = order.restaurant_id if order.fulfillment_mode == "merchant" else None
    now = timezone.now()
    fix = DriverLocation.objects.filter(
        offer=assignment,
        offer__driver__in=Driver.objects.approved().filter(restaurant_id=restaurant),
        offer__grant_revision=F("offer__driver__grant__revision"),
        offer__status=TripOffer.Status.ASSIGNED,
        offer__delivery_attempt=assignment.delivery_attempt,
        offer__trip__status=Trip.Status.PICKED_UP,
        recorded_at__gt=now - FRESH_FOR,
        recorded_at__lte=now,
    ).first()
    if fix:
        return {
            "latitude": fix.latitude,
            "longitude": fix.longitude,
            "recorded_at": fix.recorded_at.isoformat(),
        }
