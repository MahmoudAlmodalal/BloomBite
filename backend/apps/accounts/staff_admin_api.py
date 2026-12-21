"""Browser-only JSON API for managing platform staff permissions and access."""

import math
from types import SimpleNamespace

from django.db import transaction
from django.http import JsonResponse
from django.urls import path

from . import core, platform
from .console import console_denial
from .models import Grant

DEFAULT_PAGE_SIZE = 30
MAX_PAGE_SIZE = 50
MAX_PAGE = 10_000
_ALLOWED_QUERY_PARAMS = frozenset({"status", "page", "page_size"})
_VALID_STATUSES = frozenset({"", "active", "suspended"})
_PERMISSIONS = platform._PERMISSIONS
_PERMISSION_SET = frozenset(_PERMISSIONS)
_ACTIONS = frozenset({"permissions", "suspend", "restore"})
_BASE_POST_KEYS = frozenset({"grant_id", "target", "revision", "action", "reason"})
_PERMISSION_POST_KEYS = _BASE_POST_KEYS | {"permissions"}


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _parse_positive_int(raw: str, *, default: int, minimum: int, maximum: int) -> int | None:
    if raw == "":
        return default
    if not raw.isascii() or not raw.isdigit() or len(raw) > 9:
        return None
    value = int(raw)
    if value < minimum or value > maximum:
        return None
    return value


def _serialize_member(grant: Grant, current_grant_id: int) -> dict:
    return {
        "id": grant.pk,
        "email": grant.user.email,
        "active": bool(grant.active),
        "revision": grant.revision,
        "is_self": grant.pk == current_grant_id,
        "permissions": {key: bool(getattr(grant, key)) for key in _PERMISSIONS},
    }


def _list_staff(request) -> JsonResponse:
    if set(request.GET) - _ALLOWED_QUERY_PARAMS:
        return _private_json({"error": "invalid_query"}, 400)
    for key in request.GET:
        if len(request.GET.getlist(key)) != 1:
            return _private_json({"error": "invalid_query"}, 400)

    status_filter = request.GET.get("status", "")
    if status_filter not in _VALID_STATUSES:
        return _private_json({"error": "invalid_status"}, 400)

    page = _parse_positive_int(
        request.GET.get("page", ""), default=1, minimum=1, maximum=MAX_PAGE
    )
    if page is None:
        return _private_json({"error": "invalid_page"}, 400)

    page_size = _parse_positive_int(
        request.GET.get("page_size", ""),
        default=DEFAULT_PAGE_SIZE,
        minimum=1,
        maximum=MAX_PAGE_SIZE,
    )
    if page_size is None:
        return _private_json({"error": "invalid_page_size"}, 400)

    queryset = (
        Grant.objects.filter(role="platform", user__is_active=True, user__closed_at=None)
        .select_related("user")
        .only("id", "user__email", "active", "revision", *_PERMISSIONS)
        .order_by("user__email", "id")
    )
    if status_filter == "active":
        queryset = queryset.filter(active=True)
    elif status_filter == "suspended":
        queryset = queryset.filter(active=False)

    total_count = queryset.count()
    total_pages = math.ceil(total_count / page_size) if total_count > 0 else 0
    offset = (page - 1) * page_size
    rows = list(queryset[offset : offset + page_size]) if offset < total_count else []
    current_grant_id = request.login_session.grant_id

    return _private_json(
        {
            "current_grant_id": current_grant_id,
            "items": [_serialize_member(row, current_grant_id) for row in rows],
            "page": page,
            "page_size": page_size,
            "total_count": total_count,
            "total_pages": total_pages,
            "has_next": total_pages > 0 and page < total_pages,
            "has_previous": page > 1 and total_count > 0,
            "status": status_filter,
        }
    )


def _update_member(request) -> JsonResponse:
    if request.content_type != "application/json":
        return _private_json({"error": "invalid"}, 400)

    data = request.data
    action = data.get("action")
    if not isinstance(action, str) or action not in _ACTIONS:
        return _private_json({"error": "invalid_action"}, 400)

    expected_keys = _PERMISSION_POST_KEYS if action == "permissions" else _BASE_POST_KEYS
    if set(data) != expected_keys:
        return _private_json({"error": "invalid"}, 400)

    grant_id = data.get("grant_id")
    if type(grant_id) is not int or grant_id <= 0:
        return _private_json({"error": "invalid"}, 400)

    target = data.get("target")
    if type(target) is not int or not 0 < target < 2**31:
        return _private_json({"error": "invalid_target"}, 400)

    revision = data.get("revision")
    if type(revision) is not int or revision < 1:
        return _private_json({"error": "invalid_revision"}, 400)

    raw_reason = data.get("reason")
    if not isinstance(raw_reason, str):
        return _private_json({"error": "invalid_reason"}, 400)
    reason = raw_reason.strip()
    if not 0 < len(reason) <= 500 or not reason.isprintable():
        return _private_json({"error": "invalid_reason"}, 400)

    form = {
        "grant_id": str(grant_id),
        "target": str(target),
        "revision": str(revision),
        "action": action,
        "reason": reason,
    }
    if action == "permissions":
        permissions = data.get("permissions")
        if (
            not isinstance(permissions, dict)
            or set(permissions) != _PERMISSION_SET
            or any(type(permissions[key]) is not bool for key in _PERMISSIONS)
        ):
            return _private_json({"error": "invalid_permissions"}, 400)
        for key in _PERMISSIONS:
            if permissions[key]:
                form[key] = "on"

    # Reuse platform._update_staff without mutating platform.py or the HTTP request.
    adapter = SimpleNamespace(
        POST=form,
        login_session=request.login_session,
        identity=request.identity,
    )
    status = platform._update_staff(adapter)
    if status == 400:
        return _private_json({"error": "invalid_change"}, 400)
    if status == 403:
        return _private_json({"error": "forbidden"}, 403)
    if status == 409:
        return _private_json({"error": "conflict"}, 409)
    if status != 200:
        return _private_json({"error": "invalid"}, status)

    updated = (
        Grant.objects.select_related("user")
        .only("id", "user__email", "active", "revision", *_PERMISSIONS)
        .get(pk=target)
    )
    return _private_json(
        {
            "item": _serialize_member(updated, request.login_session.grant_id),
            "action": action,
        }
    )


@core.endpoint(access="platform", method=("GET", "POST"))
@transaction.atomic
def staff_team(request):
    """List platform staff grants or apply audited permission/access updates."""
    denial = console_denial(request, "admin")
    if denial is not None:
        return denial
    if request.method == "GET":
        return _list_staff(request)
    return _update_member(request)


urlpatterns = [
    path("staff/team", staff_team),
]
