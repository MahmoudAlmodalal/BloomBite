"""Browser-only JSON API for inviting and removing restaurant owners."""

import json
from uuid import UUID

from django.db import transaction
from django.http import JsonResponse
from django.urls import path

from apps.catalog.models import Restaurant

from . import core
from .console import ERRORS, console_denial
from .drafts_api import _error_response, _locale_index, _private_headers
from .onboarding import run_action
from .restaurants_api import restaurant_detail_payload as _detail_payload

_ACTION_KEYS = {
    "invite_owner": frozenset({"grant_id", "restaurant_id", "action", "email"}),
    "remove_owner": frozenset(
        {"grant_id", "restaurant_id", "action", "member_id", "member_revision"}
    ),
}


def _positive_int(value) -> bool:
    return type(value) is int and 0 < value < 2**63


@_private_headers
@core.endpoint(method="POST", access="platform")
@transaction.atomic
def manage_owners(request):
    """Invite or remove a restaurant owner via onboarding.run_action."""
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    if request.GET or request.content_type != "application/json":
        return _error_response(request, "invalid", 400)

    data = request.data
    action = data.get("action")
    allowed = _ACTION_KEYS.get(action) if isinstance(action, str) else None
    if allowed is None or set(data) != allowed:
        return _error_response(request, "invalid", 400)

    raw_id = data.get("restaurant_id")
    if not isinstance(raw_id, str):
        return core.error("not_found", 404)
    try:
        restaurant_uuid = UUID(raw_id)
    except ValueError:
        return core.error("not_found", 404)

    restaurant = Restaurant.objects.filter(pk=restaurant_uuid).first()
    if restaurant is None:
        return core.error("not_found", 404)

    locale = _locale_index(request)
    if action == "invite_owner" and not isinstance(data.get("email"), str):
        msg = ERRORS["invalid_email"][locale]
        return _error_response(
            request,
            "invalid",
            400,
            message_key="invalid_email",
            field_errors={"email": msg},
        )
    if action == "remove_owner" and not (
        _positive_int(data.get("member_id")) and _positive_int(data.get("member_revision"))
    ):
        return _error_response(request, "invalid", 400)

    result = run_action(request, action, restaurant)
    payload = json.loads(result.content)
    if result.status_code == 403:
        return core.error("forbidden", 403)
    if result.status_code >= 400:
        code = payload.get("error", "invalid")
        if action == "invite_owner" and code == "invalid":
            msg = ERRORS["invalid_email"][locale]
            return _error_response(
                request,
                code,
                result.status_code,
                message_key="invalid_email",
                field_errors={"email": msg},
            )
        return _error_response(request, code, result.status_code)

    restaurant = Restaurant.objects.select_related("application").get(pk=restaurant.pk)
    return JsonResponse(_detail_payload(restaurant, request), status=200)


urlpatterns = [
    path("staff/restaurants/owners", manage_owners),
]
