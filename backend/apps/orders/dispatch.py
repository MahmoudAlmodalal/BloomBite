"""Unassigned trips use the order's checkout snapshot and live kitchen stage."""

from django.conf import settings
from django.db import transaction
from django.db.models import Case, When
from django.http import JsonResponse

from apps.accounts import core
from apps.accounts.console import console_denial, render_console

from .models import Trip


def _unassigned_trips():
    return (
        Trip.objects.filter(
            status=Trip.Status.UNASSIGNED,
            order__delivery_status="pending",
            order__payment_status__in=("cash_due", "paid"),
            order__order_status__in=("accepted", "preparing", "ready"),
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
        .order_by(Case(When(order__order_status="ready", then=0), default=1), "created_at", "id")
    )


@core.endpoint(method="GET", access="platform")
def platform_dispatch(request):
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    if not settings.PLATFORM_DISPATCH_ENABLED:
        return core.error("dispatch_disabled", 403)
    if request.GET:
        return core.error("invalid")

    trips = _unassigned_trips().filter(order__fulfillment_mode="platform")
    return render_console(request, "orders/dispatch.html", {"trips": trips})


@core.endpoint(method="GET", access="restaurant")
@transaction.atomic
def merchant_dispatch(request):
    denial = core.require_scope(request, "manager")
    if denial is not None:
        return denial
    if not settings.MERCHANT_DISPATCH_ENABLED:
        return core.error("dispatch_disabled", 403)
    if set(request.GET) != {"grant_id"}:
        return core.error("invalid")

    trips = _unassigned_trips().filter(
        order__fulfillment_mode="merchant",
        order__restaurant_id=request.login_session.grant.restaurant_id,
    )
    return JsonResponse(
        {
            "trips": [
                {
                    "id": trip.pk,
                    "reference": trip.order.reference,
                    "order_status": trip.order.order_status,
                    "prep_time_minutes": trip.order.prep_time_minutes,
                }
                for trip in trips
            ]
        }
    )
