"""Keep secrets and private profile values out of operational history."""

import re

from apps.catalog.services.onboarding import PROFILE_FIELDS

from .models import OperatorEvent
from .models.core import FINANCE_PERMISSIONS

_PRIVATE_TEXT = re.compile(r"\S+@\S+|\+?\d(?:[ ()-]*\d){6,}|[A-Za-z0-9_-]{32,}")

_PUBLIC_KEYS = {
    "active",
    "can_manage",
    "operations",
    "finance",
    "support",
    *FINANCE_PERMISSIONS,
    "member_role",
    "role",
    "state",
    "revision",
    "published",
    "suspended",
    "pending_publication",
    "target_user_id",
    "item_id",
    "grant_id",
    "member_id",
    "zone_id",
    "selected_mode",
    "fleet_restaurant_id",
    "priority",
    "delivery_terms",
    "order_id",
    "reference",
    "order_status",
}


def _snapshot(values):
    return {key: value for key, value in (values or {}).items() if key in _PUBLIC_KEYS}


def record(
    request,
    action,
    *,
    restaurant_id=None,
    target_user_id=None,
    before=None,
    after=None,
    reason="",
    status=200,
):
    previous, current = _snapshot(before), _snapshot(after)
    if action == "save":
        for key in PROFILE_FIELDS:
            if before[key] != after[key]:
                previous[key] = "[redacted]" if before[key] else ""
                current[key] = "[redacted]" if after[key] else ""
    return OperatorEvent.objects.create(
        operator_id=request.identity.pk,
        action=action,
        restaurant_id=restaurant_id,
        target_user_id=target_user_id,
        before=previous,
        after=current,
        reason=_PRIVATE_TEXT.sub("[redacted]", reason)[:500],
        status=status,
    )
