from uuid import UUID

from django import forms
from django.db import IntegrityError, transaction

from apps.accounts import audit, core
from apps.accounts.console import console_denial, render_console
from apps.catalog.models import Restaurant

from .models import MODES, DeliveryOption, DeliveryZone


class ZoneForm(forms.ModelForm):
    class Meta:
        model = DeliveryZone
        fields = ("name", "priority", "enabled", "south", "north", "west", "east")


class OptionForm(forms.ModelForm):
    # The browser cannot know which modes the operator will approve. Require
    # complete terms on the server for exactly the checked modes.
    use_required_attribute = False

    class Meta:
        model = DeliveryOption
        fields = ("fee", "minimum_subtotal", "currency")


def _editor(zone, data=None):
    saved = {option.mode: option for option in zone.options.all()} if zone.pk else {}
    options = []
    for mode in MODES:
        option = saved.get(mode) or DeliveryOption(zone=zone, mode=mode)
        if data is not None:
            option.enabled = data.get(f"{mode}-enabled") == "on"
        options.append(OptionForm(data, instance=option, prefix=mode, auto_id=False))
    return ZoneForm(data, instance=zone, auto_id=False), options


def zone_snapshot(zone):
    if not zone.pk:
        return {}
    return {
        "zone_id": zone.pk,
        "active": zone.enabled,
        "priority": zone.priority,
        "revision": zone.revision,
        "selected_mode": zone.selected_mode,
        "delivery_terms": {
            option.mode: [str(option.fee), str(option.minimum_subtotal), option.currency]
            for option in zone.options.filter(enabled=True)
        },
    }




def save_zone(request, zone, data):
    """Persist a delivery zone and its approved mode options using the legacy validation rules."""
    if zone.pk and str(zone.revision) != data.get("revision"):
        return 409, False
    if any(
        data.get(key, "on") != "on" for key in ("enabled", "platform-enabled", "merchant-enabled")
    ):
        return 400, False
    before = zone_snapshot(zone)
    form, options = _editor(zone, data)
    approved = [opt for opt in options if opt.instance.enabled]
    if not form.is_valid() or not all(opt.is_valid() for opt in approved):
        return 400, False
    if zone.pk:
        zone.revision += 1
    if not zone.enabled or zone.selected_mode not in {opt.prefix for opt in approved}:
        zone.selected_mode = ""
    try:
        with transaction.atomic():
            form.save()
            for opt in options:
                if opt.instance.enabled:
                    opt.save()
                elif opt.instance.pk:
                    opt.instance.save(update_fields=["enabled"])
            audit.record(
                request,
                "delivery_zone",
                restaurant_id=zone.restaurant_id,
                before=before,
                after=zone_snapshot(zone),
            )
    except IntegrityError as exc:
        if getattr(getattr(exc.__cause__, "diag", None), "constraint_name", None) != (
            "delivery_priority_per_restaurant"
        ):
            raise
        return 409, True
    return 200, False



@core.endpoint(method=("GET", "POST"), access="platform")
@transaction.atomic
def delivery_console(request):
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    data = request.data if request.method == "POST" else request.GET
    if request.method == "POST" and not request.POST:
        return core.error("invalid")
    try:
        restaurant = Restaurant.objects.get(pk=UUID(str(data.get("restaurant_id"))))
    except (ValueError, Restaurant.DoesNotExist):
        return core.error("not_found", 404)
    status = None
    duplicate = False
    if request.method == "POST":
        zone = DeliveryZone(restaurant=restaurant)
        if "zone_id" in data:
            try:
                zone = DeliveryZone.objects.select_for_update().get(
                    restaurant=restaurant, pk=int(data["zone_id"])
                )
            except (ValueError, DeliveryZone.DoesNotExist):
                return core.error("not_found", 404)
        status, duplicate = save_zone(request, zone, data)

    zones = DeliveryZone.objects.filter(restaurant=restaurant).prefetch_related("options")
    editors = [_editor(zone) for zone in zones]
    editors.append(_editor(DeliveryZone(restaurant=restaurant)))
    return render_console(
        request,
        "delivery/console.html",
        {"restaurant": restaurant, "editors": editors, "status": status, "duplicate": duplicate},
        status=status or 200,
    )
