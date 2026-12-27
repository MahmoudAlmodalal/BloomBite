"""Private, customer-scoped synchronized favorites for restaurants and dishes."""

import re
import uuid
from decimal import Decimal

from django.db import transaction
from django.http import JsonResponse
from django.urls import path
from django.utils import timezone

from .core import endpoint, error
from .models.core import LoginSession
from .models.favorites import Favorite

_TARGET_TYPES = ("restaurant", "product")
_COORDINATE = re.compile(r"-?[0-9]{1,3}(?:\.[0-9]{1,6})?")


def _active_customer(request):
    session = request.login_session
    active = LoginSession.objects.select_for_update().filter(
        pk=session.pk,
        user=request.identity,
        user__is_active=True,
        user__is_verified=True,
        user__closed_at=None,
        revoked_at=None,
        expires_at__gt=timezone.now(),
        grant_id=session.grant_id,
        grant__user=request.identity,
        grant__active=True,
        grant__role="customer",
    )
    if not active.exists():
        raise ValueError("unauthorized")


def _coordinate(value, limit):
    if not isinstance(value, str) or not _COORDINATE.fullmatch(value):
        raise ValueError("invalid_location")
    number = Decimal(value)
    if abs(number) > limit:
        raise ValueError("invalid_location")
    return number


def _parse_location(params):
    allowed = {"latitude", "longitude"}
    if not params:
        return None, None
    if set(params.keys()) != allowed:
        raise ValueError("invalid")
    if len(params.getlist("latitude")) != 1 or len(params.getlist("longitude")) != 1:
        raise ValueError("invalid_location")
    return _coordinate(params["latitude"], 90), _coordinate(params["longitude"], 180)


def _parse_target(data):
    target_type = data.get("target_type")
    target_id = data.get("target_id")
    if target_type not in _TARGET_TYPES or not isinstance(target_id, str):
        raise ValueError("invalid")
    try:
        parsed = uuid.UUID(target_id)
    except ValueError as exc:
        raise ValueError("invalid") from exc
    return target_type, parsed


def _resolve_targets(keys, *, latitude=None, longitude=None, customer=None):
    from apps.catalog.selectors.listings import resolve_targets

    return resolve_targets(keys, latitude=latitude, longitude=longitude, customer=customer)


def _serialize_favorites(owner, *, latitude=None, longitude=None):
    rows = list(Favorite.objects.filter(owner=owner).order_by("-created_at", "-id"))
    if not rows:
        return []
    keys = [(row.target_type, row.target_id) for row in rows]
    resolved = _resolve_targets(keys, latitude=latitude, longitude=longitude, customer=owner)
    payload = []
    for row in rows:
        target = resolved.get((row.target_type, row.target_id))
        payload.append(
            {
                "target_type": row.target_type,
                "target_id": str(row.target_id),
                "available": target is not None,
                "target": target,
                "created_at": row.created_at.isoformat(),
            }
        )
    return payload


@endpoint(method=("GET", "POST"), access="customer")
@transaction.atomic
def favorites(request):
    try:
        _active_customer(request)
        if request.method == "GET":
            latitude, longitude = _parse_location(request.GET)
            return JsonResponse(
                {
                    "favorites": _serialize_favorites(
                        request.identity, latitude=latitude, longitude=longitude
                    )
                }
            )
        if request.GET:
            return error("invalid")
        data = request.data
        action = data.get("action")
        if action not in ("save", "remove") or set(data) != {"action", "target_type", "target_id"}:
            return error("invalid")
        target_type, target_id = _parse_target(data)
        if action == "save":
            exists = Favorite.objects.filter(
                owner=request.identity, target_type=target_type, target_id=target_id
            ).exists()
            if not exists:
                resolved = _resolve_targets([(target_type, target_id)])
                if (target_type, target_id) not in resolved:
                    return error("not_found", 404)
                Favorite.objects.get_or_create(
                    owner=request.identity, target_type=target_type, target_id=target_id
                )
        else:
            Favorite.objects.filter(
                owner=request.identity, target_type=target_type, target_id=target_id
            ).delete()
        return JsonResponse({"favorites": _serialize_favorites(request.identity)})
    except ValueError as exc:
        code = str(exc)
        status = 401 if code == "unauthorized" else 400
        return error(code, status)


urlpatterns = [path("account/favorites", favorites)]
