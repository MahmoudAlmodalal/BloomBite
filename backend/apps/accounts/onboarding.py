"""Shared workflow for scoped partner requests and operator forms."""

from django.db import transaction
from django.http import JsonResponse
from django.urls import path

from apps.catalog.services import onboarding as listings

from . import team
from .audit import record
from .core import endpoint, error, require_scope

_ACTION_FIELDS = {
    "create": {"slug"},
    "save": set(listings.PROFILE_FIELDS),
    "submit": set(),
    "approve": {"reason"},
    "return": {"reason"},
    "publish": set(),
    "unpublish": {"reason"},
    "suspend": {"reason"},
    "restore": {"reason"},
    "invite_owner": {"email"},
    "remove_owner": {"member_id", "member_revision"},
}


def _number(value):
    if isinstance(value, str) and value.isascii() and value.isdigit() and len(value) <= 19:
        value = int(value)
    return value if type(value) is int and 0 < value < 2**63 else None


def run_action(request, action, restaurant=None):
    """Call only after checking the active grant and resolving its restaurant."""
    data = request.data
    if not isinstance(action, str) or action not in _ACTION_FIELDS:
        return error("invalid")
    allowed = _ACTION_FIELDS[action] | {"grant_id", "revision"}
    if request.login_session.grant.role == "platform":
        allowed.update(("csrfmiddlewaretoken", "action", "restaurant_id"))
    elif request.GET:
        return error("invalid")
    if set(data) - allowed or (
        hasattr(data, "getlist") and any(len(data.getlist(k)) != 1 for k in data)
    ):
        return error("invalid")
    if action == "invite_owner":
        return team.invite_owner(request, restaurant, data.get("email"))
    if action == "remove_owner":
        return team.remove_owner(request, restaurant, _number(data.get("member_id")))

    reason = data.get("reason", "")
    before = {}
    try:
        if action == "create":
            restaurant = listings.create_restaurant(data.get("slug"))
            after = listings.profile_data(restaurant)
        else:
            before = listings.profile_data(restaurant)
            fields = {k: data[k] for k in listings.PROFILE_FIELDS if k in data}
            after = listings.change_profile(
                restaurant,
                action,
                _number(data.get("revision")),
                fields,
                reason,
                request.identity.pk,
            )
    except listings.OnboardingError as exc:
        return error(exc.code, exc.status)
    record(
        request,
        action,
        restaurant_id=restaurant.pk,
        before=before,
        after=after,
        reason=reason.strip(),
    )
    return JsonResponse(after)


@endpoint(method=("GET", "POST"), access="restaurant")
@transaction.atomic
def profile(request):
    read = request.method == "GET"
    denied = require_scope(request, "manager" if read else "owner")
    if denied is not None:
        return denied
    grant = request.login_session.grant
    if read:
        if set(request.GET) != {"grant_id"}:
            return error("invalid")
        data = listings.profile_data(grant.restaurant)
        if grant.member_role == "manager":
            for key in listings.PROFILE_FIELDS:
                data.pop(key)
        return JsonResponse(data)
    return run_action(request, "save", grant.restaurant)


@endpoint(access="restaurant")
@transaction.atomic
def submit(request):
    denied = require_scope(request, "owner")
    if denied is not None:
        return denied
    return run_action(request, "submit", request.login_session.grant.restaurant)


urlpatterns = [
    path("workspace/profile", profile),
    path("workspace/submit", submit),
]
