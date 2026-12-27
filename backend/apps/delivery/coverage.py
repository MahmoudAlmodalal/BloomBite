"""Delivery terms at the current database snapshot, independent of cart pricing."""

from functools import wraps
from uuid import UUID

from django.db import InterfaceError, OperationalError, transaction
from django.http import JsonResponse
from django.urls import path
from django.utils.cache import add_never_cache_headers

from apps.accounts.addresses import address_error, saved_destination
from apps.accounts.core import endpoint, error
from apps.accounts.destinations import check_access, validate_destination
from apps.catalog.selectors.restaurants import visible_restaurants
from apps.rollout.policy import serves_area

from .models import DeliveryOption


def coverage(restaurant_id, destination, *, customer=None):
    options = DeliveryOption.objects.filter(zone__restaurant__in=visible_restaurants())
    option = options.for_point(restaurant_id, destination["latitude"], destination["longitude"])
    if not serves_area(option, customer):
        return {"eligible": False}
    return {
        "eligible": True,
        "mode": option.mode,
        "fee": format(option.fee, ".2f"),
        "minimum_subtotal": format(option.minimum_subtotal, ".2f"),
        "currency": option.currency,
    }


def _decision(request, destination):
    try:
        restaurant_id = UUID(str(request.data.get("restaurant_id")))
    except ValueError:
        return error("invalid_restaurant")
    denied = check_access(destination)
    if denied is not None:
        return denied
    return JsonResponse(
        coverage(restaurant_id, destination, customer=getattr(request, "identity", None))
    )


def _handle_outage(view):
    # Authentication can also fail before the address resolver starts its transaction.
    @wraps(view)
    def checked(request):
        try:
            return view(request)
        except (InterfaceError, OperationalError):
            response = error("coverage_unavailable", 503)
            add_never_cache_headers(response)
            return response

    return checked


@_handle_outage
@endpoint()
def temporary_coverage(request):
    if request.GET or set(request.data) - {"destination", "restaurant_id"}:
        return error("invalid")
    try:
        destination = validate_destination(request.data.get("destination"))
    except ValueError as exc:
        return error(str(exc))
    return _decision(request, destination)


@_handle_outage
@endpoint(access="customer")
@transaction.atomic
def saved_coverage(request):
    data = request.data
    if request.GET or set(data) != {"restaurant_id", "address_id", "revision"}:
        return error("invalid")
    try:
        destination = saved_destination(request, data["address_id"], data["revision"])
    except ValueError as exc:
        return address_error(str(exc))
    return _decision(request, destination)


urlpatterns = [
    path("delivery/coverage", temporary_coverage),
    path("account/coverage", saved_coverage),
]
