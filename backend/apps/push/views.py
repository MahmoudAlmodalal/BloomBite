"""Customer-scoped push preference endpoints."""

from uuid import UUID

from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.utils import timezone

from apps.accounts.core import endpoint, error
from apps.cart.services import require_active_customer
from apps.support.models import SupportCase

from .channel import channel_status, delivery_enabled, get_channel, send_push
from .models import PushDelivery, PushDevice, PushPreference
from .services import (
    generic_lock_screen_copy,
    hash_device_token,
    is_category_enabled,
    register_device,
    remove_session_devices,
    validate_device_token,
)

_PREF_FIELDS = frozenset({"operational_enabled", "promotional_enabled"})
_DEVICE_FIELDS = frozenset({"device_token", "platform", "permission_state", "locale"})
_PLATFORMS = frozenset(
    {PushDevice.PLATFORM_WEB, PushDevice.PLATFORM_ANDROID, PushDevice.PLATFORM_IOS}
)
_PERMISSIONS = frozenset(
    {
        PushDevice.PERMISSION_DEFAULT,
        PushDevice.PERMISSION_GRANTED,
        PushDevice.PERMISSION_DENIED,
    }
)
_LOCALES = frozenset({"ar", "en"})


def _serialize_state(user, session) -> dict:
    pref = PushPreference.objects.filter(user=user).first()
    device = PushDevice.objects.filter(user=user, session=session).first()
    return {
        "operational_enabled": pref.operational_enabled if pref else True,
        "promotional_enabled": pref.promotional_enabled if pref else False,
        "promotional_opted_in_at": (
            pref.promotional_opted_in_at.isoformat()
            if pref and pref.promotional_enabled and pref.promotional_opted_in_at
            else None
        ),
        **channel_status(),
        "device": (
            {
                "platform": device.platform,
                "permission_state": device.permission_state,
                "locale": device.locale,
                "active": (
                    delivery_enabled() and device.permission_state == PushDevice.PERMISSION_GRANTED
                ),
            }
            if device
            else None
        ),
    }


@endpoint(method=("GET", "POST"), access="customer")
def preferences(request):
    if request.GET:
        return error("invalid", 400)

    if request.method == "GET":
        with transaction.atomic():
            if not require_active_customer(request):
                return error("unauthorized", 401)
            return JsonResponse(_serialize_state(request.identity, request.login_session))

    data = request.data
    if not data or not set(data.keys()).issubset(_PREF_FIELDS):
        return error("invalid", 400)
    for value in data.values():
        if not isinstance(value, bool):
            return error("invalid", 400)

    now = timezone.now()
    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)

        pref, _ = PushPreference.objects.select_for_update().get_or_create(
            user=request.identity,
            defaults={
                "operational_enabled": True,
                "promotional_enabled": False,
                "promotional_opted_in_at": None,
            },
        )
        updates = []
        cancelled_categories = []

        if "operational_enabled" in data:
            next_op = data["operational_enabled"]
            pref.operational_enabled = next_op
            updates.append("operational_enabled")
            if not next_op:
                cancelled_categories.append(PushDelivery.CATEGORY_OPERATIONAL)

        if "promotional_enabled" in data:
            next_promo = data["promotional_enabled"]
            pref.promotional_enabled = next_promo
            updates.append("promotional_enabled")
            if next_promo:
                if pref.promotional_opted_in_at is None:
                    pref.promotional_opted_in_at = now
                    updates.append("promotional_opted_in_at")
            else:
                pref.promotional_opted_in_at = None
                updates.append("promotional_opted_in_at")
                cancelled_categories.append(PushDelivery.CATEGORY_PROMOTIONAL)

        pref.save(update_fields=[*updates, "updated_at"])
        if cancelled_categories:
            PushDelivery.objects.filter(
                recipient=request.identity,
                category__in=cancelled_categories,
                status=PushDelivery.STATUS_PENDING,
            ).update(
                status=PushDelivery.STATUS_CANCELLED,
                last_error="opted_out",
                updated_at=now,
            )

        return JsonResponse(_serialize_state(request.identity, request.login_session))


@endpoint(method=("POST",), access="customer")
def device(request):
    if request.GET:
        return error("invalid", 400)
    data = request.data
    if not set(data.keys()).issubset(_DEVICE_FIELDS):
        return error("invalid", 400)

    token = validate_device_token(data.get("device_token"))
    if token is None:
        return error("invalid", 400)

    platform = data.get("platform", PushDevice.PLATFORM_WEB)
    if not isinstance(platform, str) or platform not in _PLATFORMS:
        return error("invalid", 400)

    permission_state = data.get("permission_state")
    if not isinstance(permission_state, str) or permission_state not in _PERMISSIONS:
        return error("invalid", 400)

    default_locale = request.identity.language if request.identity.language in _LOCALES else "ar"
    locale = data.get("locale", default_locale)
    if not isinstance(locale, str) or locale not in _LOCALES:
        return error("invalid", 400)

    try:
        with transaction.atomic():
            if not require_active_customer(request):
                return error("unauthorized", 401)
            register_device(
                user=request.identity,
                session=request.login_session,
                device_token=token,
                platform=platform,
                permission_state=permission_state,
                locale=locale,
            )
            return JsonResponse(_serialize_state(request.identity, request.login_session))
    except IntegrityError:
        return error("retry", 409)


@endpoint(method=("POST",), access="customer")
def device_remove(request):
    if request.GET:
        return error("invalid", 400)
    data = request.data
    if not set(data.keys()).issubset({"device_token"}):
        return error("invalid", 400)

    token_digest = None
    if "device_token" in data:
        token = validate_device_token(data["device_token"])
        if token is None:
            return error("invalid", 400)
        token_digest = hash_device_token(token)

    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)
        removed = remove_session_devices(
            user=request.identity,
            session=request.login_session,
            token_digest=token_digest,
        )
        state = _serialize_state(request.identity, request.login_session)
        return JsonResponse({"removed": removed, "device": state["device"]})


def _parse_delivery_id(data):
    if set(data) != {"id"}:
        return None
    if hasattr(data, "getlist") and len(data.getlist("id")) != 1:
        return None
    raw_id = data.get("id")
    if not isinstance(raw_id, str):
        return None
    try:
        return UUID(raw_id)
    except ValueError:
        return None


@endpoint(method=("POST",), access="customer")
def open_push(request):
    if request.GET:
        return error("invalid", 400)
    delivery_id = _parse_delivery_id(request.data)
    if delivery_id is None:
        return error("invalid", 400)

    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)
        if not delivery_enabled():
            return error("not_found", 404)
        delivery = (
            PushDelivery.objects.select_for_update()
            .select_related("inbox_entry")
            .filter(
                pk=delivery_id,
                recipient=request.identity,
                inbox_entry__recipient=request.identity,
            )
            .first()
        )
        if delivery is None:
            return error("not_found", 404)
        entry = delivery.inbox_entry
        destination = f"/orders/{entry.order_id}" if entry.order_id else "/inbox"
        if entry.case_reference:
            if not SupportCase.objects.filter(
                reference=entry.case_reference, customer=request.identity
            ).exists():
                return error("not_found", 404)
            destination = f"/help?case={entry.case_reference}"
        if delivery.opened_at is None:
            delivery.opened_at = timezone.now()
            delivery.save(update_fields=["opened_at", "updated_at"])

        return JsonResponse(
            {
                "id": str(delivery.pk),
                "inbox_entry_id": str(delivery.inbox_entry_id),
                "category": delivery.category,
                "destination": destination,
                "order_id": str(entry.order_id) if entry.order_id else None,
            }
        )


@endpoint(method=("POST",), access="customer")
def test_push(request):
    if request.GET:
        return error("invalid", 400)
    if not delivery_enabled() or get_channel().name != PushDelivery.CHANNEL_TEST:
        return error("not_found", 404)
    if set(request.data) != {"category"}:
        return error("invalid", 400)
    category = request.data.get("category")
    if category not in (PushDelivery.CATEGORY_OPERATIONAL, PushDelivery.CATEGORY_PROMOTIONAL):
        return error("invalid", 400)

    with transaction.atomic():
        if not require_active_customer(request):
            return error("unauthorized", 401)
        device_row = PushDevice.objects.filter(
            user=request.identity,
            session=request.login_session,
            permission_state=PushDevice.PERMISSION_GRANTED,
        ).first()
        if device_row is None:
            return error("permission_required", 409)
        if not is_category_enabled(request.identity.pk, category):
            return error("opted_out", 409)

        title, body = generic_lock_screen_copy(category, device_row.locale)
        send_push(
            {
                "delivery_id": f"preview-{request.login_session.pk}",
                "channel": PushDelivery.CHANNEL_TEST,
                "category": category,
                "locale": device_row.locale,
                "title": title,
                "body": body,
            }
        )
        return JsonResponse(
            {
                "channel": PushDelivery.CHANNEL_TEST,
                "category": category,
                "title": title,
                "body": body,
                "destination": "/inbox",
            }
        )
