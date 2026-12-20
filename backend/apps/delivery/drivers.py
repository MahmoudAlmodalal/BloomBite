"""Driver roster administration and the signed-in driver's shift controls."""

from datetime import date
from uuid import UUID

from django.db import transaction
from django.http import JsonResponse
from django.utils import timezone

from apps.accounts import audit, core
from apps.accounts.console import console_denial, render_console
from apps.accounts.models import Grant, LoginSession
from apps.catalog.models import Restaurant
from apps.orders.driver_history import driver_history
from apps.orders.offers import driver_trips

from .models import Driver, fleet_enabled


def _drivers():
    return Grant.objects.filter(
        role="driver",
        active=True,
        user__is_active=True,
        user__is_verified=True,
        user__closed_at=None,
    )


def _snapshot(driver):
    return {
        "state": "approved" if driver.approved else "suspended",
        "selected_mode": driver.mode,
        "fleet_restaurant_id": str(driver.restaurant_id) if driver.restaurant_id else None,
    }


def _update(request):
    data = request.POST
    required = {"grant_id", "driver_id", "revision", "action", "fleet"}
    if set(data) - {"csrfmiddlewaretoken"} != required or any(
        len(data.getlist(key)) != 1 for key in required
    ):
        return 400
    try:
        pk = int(data["driver_id"])
        if not 0 < pk < 2**63:
            return 400
        grant = _drivers().select_for_update().get(pk=pk)
    except (ValueError, Grant.DoesNotExist):
        return 400
    if grant.user_id == request.identity.pk:
        return 403
    if data["revision"] != str(grant.revision):
        return 409

    driver = Driver.objects.select_for_update().filter(grant=grant).first()
    before = _snapshot(driver) if driver else {"state": "pending"}
    if data["action"] == "suspend" and driver and driver.approved:
        driver.approved = False
    elif data["action"] == "approve":
        restaurant = None
        if data["fleet"] != "platform":
            try:
                restaurant = Restaurant.objects.get(pk=UUID(data["fleet"]))
            except (ValueError, Restaurant.DoesNotExist):
                return 400
        driver = driver or Driver(grant=grant)
        if driver.approved and driver.restaurant == restaurant:
            return 400
        driver.restaurant = restaurant
        driver.approved = True
    else:
        return 400

    # Consent to work in one fleet does not transfer to a new assignment.
    driver.available = False
    driver.save()
    grant.revision += 1
    grant.save(update_fields=["revision"])
    LoginSession.objects.filter(grant=grant, revoked_at=None).update(revoked_at=timezone.now())
    audit.record(
        request,
        "driver_" + data["action"],
        restaurant_id=driver.restaurant_id,
        target_user_id=grant.user_id,
        before=before,
        after=_snapshot(driver),
    )
    return 200


@core.endpoint(method=("GET", "POST"), access="platform")
@transaction.atomic
def roster(request):
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    candidates = _drivers().select_related("user", "driver").order_by("user__email")
    fleet = request.GET.get("fleet", "")
    if fleet == "platform":
        candidates = candidates.filter(driver__isnull=False, driver__restaurant=None)
    elif fleet == "pending":
        candidates = candidates.filter(driver__isnull=True)
    elif fleet:
        try:
            candidates = candidates.filter(driver__restaurant_id=UUID(fleet))
        except ValueError:
            return core.error("invalid")
    status = _update(request) if request.method == "POST" else None
    return render_console(
        request,
        "delivery/drivers.html",
        {
            "candidates": candidates,
            "restaurants": Restaurant.objects.order_by("slug"),
            "fleet": fleet,
            "status": status,
            "platform_enabled": fleet_enabled("platform"),
            "merchant_enabled": fleet_enabled("merchant"),
        },
        status=status or 200,
    )


@core.endpoint(method=("GET", "POST"), access="driver")
@transaction.atomic
def availability(request):
    denial = core.require_scope(request, "driver")
    if denial is not None:
        return denial
    driver = (
        Driver.objects.approved()
        .select_for_update(of=("self",))
        .filter(grant=request.login_session.grant)
        .first()
    )
    if not driver:
        return core.error("driver_not_approved", 403)
    day = timezone.now().date()
    if request.method == "POST":
        if (
            request.GET
            or set(request.data) != {"grant_id", "available"}
            or type(request.data["available"]) is not bool
        ):
            return core.error("invalid")
        driver.available = request.data["available"]
        driver.save(update_fields=["available"])
    elif set(request.GET) - {"grant_id", "history_date"}:
        return core.error("invalid")
    elif "history_date" in request.GET:
        try:
            day = date.fromisoformat(request.GET["history_date"])
        except ValueError:
            return core.error("invalid")
        if request.GET.getlist("history_date") != [day.isoformat()]:
            return core.error("invalid")
    restaurant = driver.restaurant
    return JsonResponse(
        {
            "grant_id": driver.grant_id,
            "trips": driver_trips(driver, request.identity.language),
            "history": driver_history(driver, day),
            "mode": driver.mode,
            "restaurant_id": driver.restaurant_id,
            "restaurant_name": (
                (restaurant.name_en if request.identity.language == "en" else restaurant.name_ar)
                or restaurant.slug
            )
            if restaurant
            else None,
            "available": driver.available,
            "enabled": fleet_enabled(driver.mode),
            "eligible": Driver.objects.eligible_for(driver.mode, driver.restaurant_id)
            .filter(pk=driver.pk)
            .exists(),
        }
    )
