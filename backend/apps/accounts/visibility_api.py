"""Browser-only JSON write API for publishing, unpublishing, suspending, and restoring restaurants."""

import json
from uuid import UUID

from django.db import transaction
from django.http import JsonResponse
from django.urls import path

from apps.catalog.models import Restaurant

from . import core
from .console import console_denial
from .drafts_api import _detail_payload, _error_response, _private_headers
from .onboarding import run_action

_VISIBILITY_ACTIONS = frozenset({"publish", "unpublish", "suspend", "restore"})
_BASE_KEYS = frozenset({"grant_id", "restaurant_id", "revision", "action"})


@_private_headers
@core.endpoint(method="POST", access="platform")
@transaction.atomic
def change_visibility(request):
    """Apply a visibility transition via onboarding.run_action."""
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    if request.GET:
        return _error_response(request, "invalid", 400)

    data = request.data
    action = data.get("action")
    if not isinstance(action, str) or action not in _VISIBILITY_ACTIONS:
        return _error_response(request, "invalid", 400)

    allowed = _BASE_KEYS | ({"reason"} if action != "publish" else set())
    if request.content_type != "application/json":
        allowed = allowed | {"csrfmiddlewaretoken"}
    if set(data) - allowed:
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

    result = run_action(request, action, restaurant)
    payload = json.loads(result.content)
    if result.status_code >= 400:
        return _error_response(request, payload.get("error", "invalid"), result.status_code)

    restaurant = Restaurant.objects.select_related("application").get(pk=restaurant.pk)
    return JsonResponse(_detail_payload(restaurant, request), status=200)


urlpatterns = [
    path("staff/restaurants/visibility", change_visibility),
]
