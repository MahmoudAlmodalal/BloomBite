"""Restaurant owners and managers may select only operator-approved modes."""

from django.db import transaction
from django.db.models import Prefetch
from django.http import JsonResponse

from apps.accounts.audit import record
from apps.accounts.core import endpoint, error, require_scope

from .models import DeliveryOption, DeliveryZone


def _zones(restaurant_id):
    options = DeliveryOption.objects.available().order_by("mode")
    zones = DeliveryZone.objects.filter(restaurant_id=restaurant_id, enabled=True)
    for zone in zones.prefetch_related(Prefetch("options", queryset=options, to_attr="allowed")):
        if not zone.allowed:
            continue
        modes = {opt.mode for opt in zone.allowed}
        yield {
            "id": zone.pk,
            "name": zone.name,
            "revision": zone.revision,
            "selected_mode": zone.selected_mode if zone.selected_mode in modes else "",
            "options": [
                {
                    "mode": opt.mode,
                    "fee": opt.fee,
                    "minimum_subtotal": opt.minimum_subtotal,
                    "currency": opt.currency,
                }
                for opt in zone.allowed
            ],
        }


def _save(request, restaurant_id):
    data = request.data
    if (
        request.GET
        or set(data) != {"grant_id", "zone_id", "revision", "mode"}
        or type(data["zone_id"]) is not int
        or not 0 < data["zone_id"] < 2**63
        or type(data["revision"]) is not int
        or not isinstance(data["mode"], str)
    ):
        return error("invalid")
    try:
        zone = DeliveryZone.objects.select_for_update().get(
            restaurant_id=restaurant_id, pk=data["zone_id"]
        )
    except DeliveryZone.DoesNotExist:
        return error("not_found", 404)
    modes = set(zone.options.available().values_list("mode", flat=True))
    if not modes or (data["mode"] and data["mode"] not in modes):
        return error("delivery_unavailable", 409)
    if zone.revision != data["revision"]:
        return error("delivery_changed", 409)
    before = {"zone_id": zone.pk, "revision": zone.revision, "selected_mode": zone.selected_mode}
    zone.selected_mode = data["mode"]
    zone.revision += 1
    zone.save(update_fields=["selected_mode", "revision"])
    record(
        request,
        "select_delivery",
        restaurant_id=restaurant_id,
        before=before,
        after={"zone_id": zone.pk, "revision": zone.revision, "selected_mode": zone.selected_mode},
    )


@endpoint(method=("GET", "POST"), access="restaurant")
@transaction.atomic
def delivery_options(request):
    denied = require_scope(request, "manager")
    if denied is not None:
        return denied
    restaurant_id = request.login_session.grant.restaurant_id
    if request.method == "POST":
        failure = _save(request, restaurant_id)
        if failure is not None:
            return failure
    elif set(request.GET) != {"grant_id"}:
        return error("invalid")
    return JsonResponse({"zones": list(_zones(restaurant_id))})
