"""Pre-pickup transitions serialize on the order, just like kitchen and cancellation."""

from datetime import timedelta
from uuid import UUID

from django.db import transaction
from django.db.models import Q
from django.http import JsonResponse
from django.utils import timezone

from apps.accounts import core
from apps.delivery.models import Driver, DriverLocation, fleet_enabled
from apps.rollout.policy import enabled

from .models import Order, Trip, TripOffer

OFFER_WINDOW = timedelta(minutes=2)
Status = TripOffer.Status
PRE_PICKUP = Q(
    order_status__in=("accepted", "preparing", "ready"),
    delivery_status__in=("pending", "assigned"),
    payment_status__in=("cash_due", "paid", "partially_refunded", "refunded"),
)


def fleet_orders(mode, restaurant_id, *, include_collected=False):
    states = PRE_PICKUP
    if include_collected:
        states |= Q(
            order_status__in=("out_for_delivery", "delivery_review"), delivery_status="picked_up"
        )
    orders = Order.objects.filter(states, fulfillment_mode=mode)
    if mode == "merchant":
        orders = orders.filter(restaurant_id=restaurant_id)
    return orders


def expire_offers(offers, now):
    return offers.filter(status=Status.OFFERED, expires_at__lte=now).update(
        status=Status.EXPIRED, ended_at=now
    )


def end_trip(order):
    trip = Trip.objects.filter(order=order).first()
    if trip:
        now = timezone.now()
        DriverLocation.objects.filter(offer__trip=trip).delete()
        expire_offers(trip.offers, now)
        trip.offers.filter(status__in=(Status.OFFERED, Status.ASSIGNED)).update(
            status=Status.RELEASED if order.order_status == "failed" else Status.CANCELLED,
            ended_at=now,
        )
        trip.status = order.delivery_status
        trip.save(update_fields=["status"])


def _set_assignment(trip, assigned):
    trip.status = Trip.Status.ASSIGNED if assigned else Trip.Status.UNASSIGNED
    trip.save(update_fields=["status"])
    trip.order.delivery_status = "assigned" if assigned else "pending"
    trip.order.save(update_fields=["delivery_status", "updated_at"])


def dispatch_action(request, mode, restaurant_id=None):
    data = request.data
    action = data.get("action")
    required = {"grant_id", "trip_id", "action"}
    if action in ("offer", "reassign"):
        required.add("driver_id")
    if action in ("release", "reassign", "withdraw"):
        required.add("offer_id")
    if (
        action not in ("offer", "reassign", "release", "withdraw")
        or set(data) - {"csrfmiddlewaretoken"} != required
        or (hasattr(data, "getlist") and any(len(data.getlist(k)) != 1 for k in required))
    ):
        return 400
    try:
        trip_id = UUID(str(data["trip_id"]))
        previous = UUID(str(data["offer_id"])) if "offer_id" in required else None
        driver_id = int(str(data["driver_id"])) if "driver_id" in required else None
        if driver_id is not None and not 0 < driver_id < 2**63:
            return 400
    except ValueError:
        return 400

    order = (
        fleet_orders(mode, restaurant_id)
        .select_for_update(of=("self",))
        .filter(trip__pk=trip_id)
        .first()
    )
    if not order:
        return 404
    trip = order.trip
    assigned = action in ("release", "reassign")
    if trip.status != (Trip.Status.ASSIGNED if assigned else Trip.Status.UNASSIGNED):
        return 409
    if order.delivery_status != ("assigned" if assigned else "pending"):
        return 409

    driver = None
    if driver_id:
        if not enabled("dispatch"):
            return 409
        driver = (
            Driver.objects.eligible_for(mode, order.restaurant_id)
            .select_related("grant")
            .select_for_update()
            .filter(pk=driver_id)
            .first()
        )
        if not driver:
            return 409

    now = timezone.now()
    expire_offers(trip.offers, now)
    if (
        driver
        and trip.offers.filter(driver=driver, status__in=(Status.OFFERED, Status.ASSIGNED)).exists()
    ):
        return 409
    if previous:
        changed = trip.offers.filter(
            pk=previous, status=Status.ASSIGNED if assigned else Status.OFFERED
        ).update(status=Status.RELEASED if assigned else Status.WITHDRAWN, ended_at=now)
        if not changed:
            return 409
        if assigned:
            _set_assignment(trip, False)
    if driver:
        trip.offers.create(
            driver=driver,
            grant_revision=driver.grant.revision,
            offered_by=request.identity,
            expires_at=now + OFFER_WINDOW,
        )
    return 200


def driver_trips(driver, language):
    if not fleet_enabled(driver.mode):
        return []
    orders = fleet_orders(driver.mode, driver.restaurant_id, include_collected=True)
    offers = TripOffer.objects.filter(
        driver=driver, grant_revision=driver.grant.revision, trip__order__in=orders
    )
    now = timezone.now()
    expire_offers(offers, now)
    visible = Q(
        status=Status.ASSIGNED,
        trip__status=Trip.Status.ASSIGNED,
        trip__order__delivery_status="assigned",
    ) | Q(
        status=Status.ASSIGNED,
        trip__status=Trip.Status.PICKED_UP,
        trip__order__delivery_status="picked_up",
    )
    if driver.available and enabled("dispatch"):
        visible |= Q(
            status=Status.OFFERED,
            expires_at__gt=now,
            trip__status=Trip.Status.UNASSIGNED,
            trip__order__delivery_status="pending",
        )
    results = []
    current = (
        offers.filter(visible)
        .select_related("trip__order", "trip__cash_exception")
        .only(
            "status",
            "expires_at",
            "delivery_attempt",
            "trip__status",
            "trip__pickup_address",
            "trip__cash_exception__amount",
            "trip__order__payment_method",
            "trip__order__payment_status",
            "trip__order__currency",
            "trip__order__total",
            "trip__order__reference",
            "trip__order__destination",
            "trip__order__restaurant_name",
            "trip__order__restaurant_slug",
            "trip__order__order_status",
        )
        .order_by("created_at")
    )
    for offer in current:
        order = offer.trip.order
        row = {
            "offer_id": offer.pk,
            "reference": order.reference,
            "restaurant": order.restaurant_name.get(language) or order.restaurant_slug,
            "order_status": order.order_status,
            "status": offer.status if offer.status == Status.OFFERED else offer.trip.status,
            "expires_at": offer.expires_at if offer.status == Status.OFFERED else None,
        }
        if offer.trip.status == Trip.Status.ASSIGNED:
            row["pickup_address"] = offer.trip.pickup_address
        elif (
            offer.trip.status == Trip.Status.PICKED_UP and order.order_status == "out_for_delivery"
        ):
            row["attempt"] = offer.delivery_attempt
            row["destination"] = {
                key: order.destination.get(key)
                for key in ("address", "instructions", "latitude", "longitude")
            }
            due = offer.trip.cash_due
            if due is not None:
                row.update(cash_due=format(due, ".2f"), currency=order.currency)
            elif order.is_prepaid:
                row["prepaid"] = True
        results.append(row)
    return results


@core.endpoint(access="driver")
@transaction.atomic
def respond(request):
    denial = core.require_scope(request, "driver")
    if denial is not None:
        return denial
    action = request.data.get("action")
    if (
        request.GET
        or set(request.data) != {"grant_id", "action", "offer_id"}
        or action not in ("accept", "decline")
    ):
        return core.error("invalid")
    try:
        offer_id = UUID(str(request.data["offer_id"]))
    except ValueError:
        return core.error("invalid")
    grant = request.login_session.grant
    order = (
        Order.objects.select_for_update(of=("self",))
        .filter(
            PRE_PICKUP,
            trip__offers__pk=offer_id,
            trip__offers__driver__grant=grant,
            trip__offers__grant_revision=grant.revision,
        )
        .first()
    )
    if not order:
        return core.error("offer_not_found", 404)
    trip = order.trip
    driver = (
        Driver.objects.eligible_for(order.fulfillment_mode, order.restaurant_id)
        .select_for_update()
        .filter(grant=grant)
        .first()
    )
    offer = trip.offers.select_for_update().get(pk=offer_id)
    now = timezone.now()
    expire_offers(trip.offers, now)
    if (
        not driver
        or (action == "accept" and not enabled("dispatch"))
        or offer.status != Status.OFFERED
        or offer.expires_at <= now
        or trip.status != Trip.Status.UNASSIGNED
        or order.delivery_status != "pending"
    ):
        return core.error("offer_unavailable", 409)
    if action == "decline":
        offer.status = Status.DECLINED
        offer.ended_at = now
    else:
        offer.status = Status.ASSIGNED
        offer.accepted_at = now
        _set_assignment(trip, True)
        trip.offers.filter(status=Status.OFFERED).exclude(pk=offer.pk).update(
            status=Status.WITHDRAWN, ended_at=now
        )
    offer.save(update_fields=["status", "accepted_at", "ended_at"])
    return JsonResponse({"status": offer.status})
