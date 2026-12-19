"""Shared authorization and locking for driver handoffs."""

import re
from uuid import UUID

from apps.accounts import core
from apps.delivery.models import Driver, fleet_enabled

from .models import Order, TripOffer


def lock_assignment(request, *, delivery=False):
    denial = core.require_scope(request, "driver")
    if denial is not None:
        return None, denial
    data = request.data
    fields = set(data)
    if delivery:
        fields.discard("cash_collected")
    if (
        request.GET
        or request.content_type != "application/json"
        or fields != {"grant_id", "offer_id", "code"}
    ):
        return None, core.error("invalid")
    code = data["code"]
    if not isinstance(code, str) or not re.fullmatch("[0-9]{6}", code):
        return None, core.error("invalid_delivery_code" if delivery else "invalid_pickup_code")

    statuses = [TripOffer.Status.ASSIGNED]
    if delivery:
        statuses.append(TripOffer.Status.COMPLETED)
    return lock_driver_offer(request, statuses)


def lock_driver_offer(request, statuses):
    try:
        offer_id = UUID(str(request.data["offer_id"]))
    except ValueError:
        return None, core.error("invalid")
    grant = request.login_session.grant
    # Dispatch, kitchen changes and operations cancellation all lock this same row.
    order = (
        Order.objects.select_for_update(of=("self",))
        .filter(
            trip__offers__pk=offer_id,
            trip__offers__status__in=statuses,
            trip__offers__driver__grant=grant,
            trip__offers__grant_revision=grant.revision,
        )
        .first()
    )
    if not order:
        return None, core.error("offer_not_found", 404)
    # Availability controls new offers only. Recheck approval and fleet for active work.
    driver = Driver.objects.approved().select_for_update(of=("self",)).filter(grant=grant).first()
    if (
        not driver
        or driver.mode != order.fulfillment_mode
        or not fleet_enabled(driver.mode)
        or (driver.mode == "merchant" and driver.restaurant_id != order.restaurant_id)
    ):
        return None, core.error("offer_unavailable", 409)

    return order.trip.offers.select_for_update().get(pk=offer_id), None
