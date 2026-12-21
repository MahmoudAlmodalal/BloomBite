"""JSON write API for creating private restaurant listings and saving profile drafts."""

import json
from functools import wraps
from uuid import UUID

from django.db import transaction
from django.http import JsonResponse
from django.urls import path

from apps.catalog.models import Restaurant
from apps.catalog.services.onboarding import PROFILE_FIELDS, PUBLIC_FIELDS

from . import core
from .console import ERRORS, console_denial
from .onboarding import run_action
from .restaurants_api import restaurant_detail_payload as _detail_payload

_CREATE_KEYS = frozenset({"grant_id", "slug"})
_SAVE_KEYS = frozenset({"grant_id", "restaurant_id", "revision", *PROFILE_FIELDS})


def _private_headers(view):
    @wraps(view)
    def wrapped(request, *args, **kwargs):
        response = view(request, *args, **kwargs)
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response

    return wrapped


def _locale_index(request) -> int:
    return 0 if request.identity.language == "en" else 1


def _error_response(request, code: str, status: int, field_errors: dict[str, str] | None = None, *, message_key=None):
    locale = _locale_index(request)
    message = ERRORS.get(message_key or code, ERRORS["invalid"])[locale]
    body: dict[str, object] = {"error": code, "message": message}
    if field_errors:
        body["field_errors"] = field_errors
    return JsonResponse(body, status=status)


def _field_errors_for(request, code: str, data) -> dict[str, str]:
    locale = _locale_index(request)
    message = ERRORS.get(code, ERRORS["invalid"])[locale]
    if code in ("invalid_slug", "slug_taken"):
        return {"slug": message}
    if code == "invalid_email":
        return {"email": message}
    if code == "invalid_phone":
        return {"phone": message}
    if code == "invalid_profile":
        errors: dict[str, str] = {}
        for key in PROFILE_FIELDS:
            if key not in data:
                continue
            value = data[key]
            if not isinstance(value, str) or "\x00" in value:
                errors[key] = message
                continue
            stripped = value.strip()
            if key in PUBLIC_FIELDS:
                limit = 150 if key.startswith("name") else 4000
                if len(stripped) > limit:
                    errors[key] = (
                        f"Maximum {limit} characters."
                        if locale == 0
                        else f"الحد الأقصى {limit} حرفًا."
                    )
        return errors
    return {}


def _allowed_keys(request, base: frozenset[str]) -> frozenset[str]:
    if request.content_type == "application/json":
        return base
    return base | {"csrfmiddlewaretoken"}


@_private_headers
@core.endpoint(method="POST", access="platform")
@transaction.atomic
def create_draft(request):
    """Create a private restaurant draft via onboarding.run_action."""
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    if request.GET:
        return _error_response(request, "invalid", 400)
    data = request.data
    if set(data) - _allowed_keys(request, _CREATE_KEYS):
        return _error_response(request, "invalid", 400)

    result = run_action(request, "create")
    payload = json.loads(result.content)
    if result.status_code >= 400:
        code = payload.get("error", "invalid")
        return _error_response(
            request,
            code,
            result.status_code,
            _field_errors_for(request, code, data),
        )

    restaurant = Restaurant.objects.select_related("application").get(pk=payload["id"])
    return JsonResponse(_detail_payload(restaurant, request), status=201)


@_private_headers
@core.endpoint(method="POST", access="platform")
@transaction.atomic
def save_draft(request):
    """Save profile fields on an existing restaurant draft via onboarding.run_action."""
    denial = console_denial(request, "operations")
    if denial is not None:
        return denial
    if request.GET:
        return _error_response(request, "invalid", 400)
    data = request.data
    if set(data) - _allowed_keys(request, _SAVE_KEYS):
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

    result = run_action(request, "save", restaurant)
    payload = json.loads(result.content)
    if result.status_code >= 400:
        code = payload.get("error", "invalid")
        return _error_response(
            request,
            code,
            result.status_code,
            _field_errors_for(request, code, data),
        )

    restaurant = Restaurant.objects.select_related("application").get(pk=restaurant.pk)
    return JsonResponse(_detail_payload(restaurant, request), status=200)


urlpatterns = [
    path("staff/restaurants/drafts", create_draft),
    path("staff/restaurants/drafts/save", save_draft),
]
