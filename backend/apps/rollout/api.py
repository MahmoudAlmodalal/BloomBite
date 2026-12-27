"""Platform administrator controls for limited service."""

from django.conf import settings
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.urls import path

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.accounts.models import User
from apps.delivery.models import MODES, DeliveryOption

from .models import PilotRevision
from .policy import area_for, current

SWITCHES = ("orders", "payments", "promotions", "dispatch")
FIELDS = (*SWITCHES, "customers", "areas", "reason")


def _state(row):
    return JsonResponse(
        {
            "revision": row.pk,
            "approved": settings.PILOT_APPROVED,
            "actor_id": row.actor_id,
            "changed_at": row.changed_at,
            **{key: getattr(row, key) for key in FIELDS},
        }
    )


def _positive(value):
    return type(value) is int and 0 < value <= 2**31 - 1


def _valid_scope(data, previous):
    customers, areas = data["customers"], data["areas"]
    if not isinstance(customers, list) or not isinstance(areas, list):
        return False
    if len(customers) > 1000 or len(areas) > 100 or not all(map(_positive, customers)):
        return False
    if len(set(customers)) != len(customers):
        return False
    # Existing grants can always be paused, even if a customer or zone changed.
    added = set(customers) - set(previous.customers)
    if added and User.objects.filter(
        id__in=added,
        is_active=True,
        is_verified=True,
        closed_at=None,
        grants__role="customer",
        grants__active=True,
    ).distinct().count() != len(added):
        return False
    zones = set()
    for area in areas:
        if (
            not isinstance(area, dict)
            or set(area) != {"restaurant_id", "zone_id", "revision", "mode"}
            or not _positive(area["zone_id"])
            or area["zone_id"] in zones
            or not _positive(area["revision"])
            or area["mode"] not in MODES
            or not isinstance(area["restaurant_id"], str)
        ):
            return False
        zones.add(area["zone_id"])
    options = DeliveryOption.objects.available().select_related("zone").filter(zone_id__in=zones)
    valid = [area_for(option) for option in options if option.mode == option.zone.selected_mode]
    return all(area in previous.areas or area in valid for area in areas)


@core.endpoint(method=("GET", "POST"), access="platform", json_csrf=True)
@transaction.atomic
def control(request):
    denial = console_denial(request, "admin")
    if denial is not None:
        return denial
    if request.GET:
        return core.error("invalid")
    row = current()
    if request.method == "GET":
        return _state(row)
    if not settings.PILOT_APPROVED:
        return core.error("pilot_not_approved", 403)
    data = request.data
    if (
        set(data) != {"grant_id", "revision", *FIELDS}
        or type(data["revision"]) is not int
        or any(type(data[key]) is not bool for key in SWITCHES)
        or not isinstance(data["reason"], str)
        or not data["reason"].strip()
        or len(data["reason"]) > 200
    ):
        return core.error("invalid")
    if data["revision"] != row.pk:
        return core.error("conflict", 409)
    if not _valid_scope(data, row):
        return core.error("invalid_scope")
    try:
        with transaction.atomic():
            saved = PilotRevision.objects.create(
                revision=row.pk + 1,
                actor_id=request.identity.pk,
                grant_id=request.login_session.grant_id,
                **{key: data[key] for key in FIELDS},
            )
    except IntegrityError as exc:
        if getattr(exc.__cause__, "sqlstate", None) != "23505":
            raise
        return core.error("conflict", 409)
    return _state(saved)


urlpatterns = [path("staff/rollout", control)]
