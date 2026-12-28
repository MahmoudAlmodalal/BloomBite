"""Dispatch queues use the order's checkout snapshot and live kitchen stage."""

from django.db import transaction
from django.db.models import Case, Prefetch, When
from django.http import JsonResponse
from django.utils import timezone

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.accounts.rollout import maybe_redirect_console
from apps.delivery.models import Driver, fleet_enabled
from apps.rollout.policy import enabled

from .models import Trip, TripOffer
from .offers import Status, dispatch_action, expire_offers, fleet_orders


def _driver_label(driver):
    return f"{driver.grant.user.name} #{driver.pk}".strip()


def _queue(mode, restaurant_id=None):
    orders = fleet_orders(mode, restaurant_id)
    expire_offers(TripOffer.objects.filter(trip__order__in=orders), timezone.now())
    active = (
        TripOffer.objects.filter(status__in=(Status.OFFERED, Status.ASSIGNED))
        .select_related("driver__grant__user")
        .only("trip_id", "status", "expires_at", "driver__grant__user__name")
        .order_by("created_at")
    )
    trips = (
        Trip.objects.filter(
            order__in=orders, status__in=(Trip.Status.UNASSIGNED, Trip.Status.ASSIGNED)
        )
        .select_related("order")
        .only(
            "id",
            "order__reference",
            "order__order_status",
            "order__prep_time_minutes",
            "order__restaurant_name",
            "order__restaurant_slug",
        )
        .prefetch_related(Prefetch("offers", queryset=active, to_attr="current"))
        .order_by(Case(When(order__order_status="ready", then=0), default=1), "created_at", "id")
    )
    drivers = [
        {"id": driver.pk, "label": _driver_label(driver)}
        for driver in Driver.objects.eligible_for(mode, restaurant_id)
        .select_related("grant__user")
        .only("grant__user__name")
        .order_by("pk")
    ]
    rows = []
    for trip in trips:
        order = trip.order
        row = {
            "id": trip.pk,
            "reference": order.reference,
            "order_status": order.order_status,
            "prep_time_minutes": order.prep_time_minutes,
        }
        if mode == "platform":
            row.update(restaurant_name=order.restaurant_name, restaurant_slug=order.restaurant_slug)
        if trip.current:
            row["offers"] = [
                {
                    "id": offer.pk,
                    "driver_id": offer.driver_id,
                    "label": _driver_label(offer.driver),
                    "status": offer.status,
                    "expires_at": offer.expires_at,
                }
                for offer in trip.current
            ]
            if trip.current[0].status == Status.ASSIGNED:
                row["assignment"] = trip.current[0].pk
        rows.append(row)
    return {"trips": rows, "drivers": drivers if enabled("dispatch") else []}


def _legacy_html_retired():
    response = JsonResponse({"error": "legacy_html_retired"}, status=410)
    response["Cache-Control"] = "no-store"
    return response


@core.endpoint(method=("GET", "POST"), access="platform")
def platform_dispatch(request):
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    if not fleet_enabled("platform"):
        return core.error("dispatch_disabled", 403)
    if request.GET and not (request.method == "GET" and request.GET.urlencode() == "legacy=1"):
        return core.error("invalid")
    if request.method == "POST":
        return _legacy_html_retired()
    redirect = maybe_redirect_console(request, "delivery", "/admin/delivery")
    if redirect is not None:
        return redirect
    return _legacy_html_retired()


@core.endpoint(method=("GET", "POST"), access="restaurant")
@transaction.atomic
def merchant_dispatch(request):
    denial = core.require_scope(request, "manager")
    if denial is not None:
        return denial
    if not fleet_enabled("merchant"):
        return core.error("dispatch_disabled", 403)
    restaurant_id = request.login_session.grant.restaurant_id
    if request.method == "POST":
        if request.GET:
            return core.error("invalid")
        status = dispatch_action(request, "merchant", restaurant_id)
        if status != 200:
            return core.error("dispatch_failed", status)
        return JsonResponse({"ok": True})
    if set(request.GET) != {"grant_id"}:
        return core.error("invalid")
    queue = _queue("merchant", restaurant_id)
    return JsonResponse(queue if queue["trips"] else {"trips": []})
