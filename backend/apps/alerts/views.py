"""Read-only, grant-scoped alerts derived from committed order and offer queues."""

from django.db import transaction
from django.db.models import Q
from django.http import JsonResponse
from django.utils import timezone

from apps.accounts.core import endpoint, error, require_scope
from apps.delivery.models import Driver, fleet_enabled
from apps.orders.kitchen_views import (
    _UNRELEASED,
    _kitchen_orders,
    _parse_order_id,
    _visible_restaurant_orders,
)
from apps.orders.models import Order, Trip, TripOffer
from apps.orders.offers import fleet_orders

_LOCALES = ("en", "ar")
_ORDER_STATUS_LABELS = {
    "awaiting_acceptance": ("awaiting acceptance", "بانتظار القبول"),
    "accepted": ("accepted", "مقبول"),
    "preparing": ("preparing", "قيد التحضير"),
    "ready": ("ready for pickup", "جاهز للاستلام"),
    "delivery_review": ("under delivery review", "قيد مراجعة التوصيل"),
    "out_for_delivery": ("out for delivery", "في طريق التوصيل"),
    "failed": ("delivery failed", "تعذر التوصيل"),
    "delivered": ("delivered", "تم التوصيل"),
    "rejected": ("declined", "مرفوض"),
    "cancelled": ("cancelled", "ملغى"),
    "expired": ("expired", "منتهي الصلاحية"),
}


def _json(payload, status=200):
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _parse_locale(params, user):
    if "locale" in params:
        locale = params["locale"]
        if locale not in _LOCALES:
            return None, error("invalid_locale", 400)
        return locale, None
    return (user.language if user.language in _LOCALES else "ar"), None


def _check_query(params, *, required, optional=()):
    allowed = set(required) | set(optional)
    keys = set(params.keys())
    if not set(required).issubset(keys) or not keys.issubset(allowed):
        return False
    return all(len(params.getlist(key)) == 1 for key in keys)


def _serialize_order_alert(order, locale):
    total = format(order.total, ".2f")
    if order.order_status == "awaiting_acceptance":
        if locale == "ar":
            title = f"طلب جديد {order.reference}"
            message = f"طلب جديد {order.reference} بانتظار القبول · {total} {order.currency}"
        else:
            title = f"New order {order.reference}"
            message = (
                f"New order {order.reference} is awaiting acceptance · {total} {order.currency}"
            )
    else:
        status_en, status_ar = _ORDER_STATUS_LABELS.get(
            order.order_status, (order.order_status, order.order_status)
        )
        if locale == "ar":
            title = f"الطلب {order.reference}"
            message = f"حالة الطلب {order.reference} الآن: {status_ar}."
        else:
            title = f"Order {order.reference}"
            message = f"Order {order.reference} is now {status_en}."
    return {
        "id": f"new-order:{order.pk}",
        "kind": "new_order",
        "order_id": str(order.pk),
        "reference": order.reference,
        "title": title,
        "message": message,
        "order_status": order.order_status,
        "fulfillment_mode": order.fulfillment_mode,
        "total": total,
        "currency": order.currency,
        "created_at": order.created_at.isoformat(),
        "expires_at": (
            order.acceptance_deadline_at.isoformat() if order.acceptance_deadline_at else None
        ),
    }


@endpoint(method=("GET",), access="restaurant")
@transaction.atomic
def kitchen_alerts(request):
    denied = require_scope(request, "kitchen")
    if denied is not None:
        return denied
    if not _check_query(request.GET, required=("grant_id",), optional=("locale",)):
        return error("invalid", 400)
    locale, locale_err = _parse_locale(request.GET, request.identity)
    if locale_err is not None:
        return locale_err

    now = timezone.now()
    restaurant = request.login_session.grant.restaurant
    orders = (
        Order.objects.filter(restaurant=restaurant, order_status="awaiting_acceptance")
        .exclude(_UNRELEASED)
        .filter(Q(acceptance_deadline_at__isnull=True) | Q(acceptance_deadline_at__gt=now))
        .order_by("created_at", "id")
    )
    return _json(
        {
            "alerts": [_serialize_order_alert(order, locale) for order in orders],
            "server_time": now.isoformat(),
        }
    )


@endpoint(method=("GET",), access="restaurant")
@transaction.atomic
def open_kitchen_alert(request):
    denied = require_scope(request, "kitchen")
    if denied is not None:
        return denied
    if not _check_query(request.GET, required=("grant_id", "order_id"), optional=("locale",)):
        return error("invalid", 400)
    locale, locale_err = _parse_locale(request.GET, request.identity)
    if locale_err is not None:
        return locale_err
    order_id = _parse_order_id(request.GET.get("order_id"))
    if order_id is None:
        return error("invalid", 400)

    restaurant = request.login_session.grant.restaurant
    order = (
        _visible_restaurant_orders(restaurant).prefetch_related("events").filter(pk=order_id).first()
    )
    if order is None:
        return error("order_not_found", 404)
    now = timezone.now()
    if (
        order.order_status == "awaiting_acceptance"
        and order.acceptance_deadline_at is not None
        and order.acceptance_deadline_at <= now
    ):
        return _json(
            {"error": "order_expired", "order_status": "expired", "actionable": False},
            status=409,
        )
    return _json(
        {
            "alert": _serialize_order_alert(order, locale),
            "order": _kitchen_orders([order])[0],
            "actionable": order.order_status == "awaiting_acceptance",
        }
    )


def _restaurant_label(order, locale):
    fallback = "ar" if locale == "en" else "en"
    names = order.restaurant_name if isinstance(order.restaurant_name, dict) else {}
    return names.get(locale) or names.get(fallback) or order.restaurant_slug


def _serialize_offer_alert(offer, locale):
    order = offer.trip.order
    restaurant = _restaurant_label(order, locale)
    if locale == "ar":
        title = f"عرض رحلة {order.reference}"
        message = f"عرض رحلة من {restaurant} للطلب {order.reference}."
    else:
        title = f"Trip offer {order.reference}"
        message = f"Trip offer from {restaurant} for order {order.reference}."
    return {
        "id": f"trip-offer:{offer.pk}",
        "kind": "trip_offer",
        "offer_id": str(offer.pk),
        "reference": order.reference,
        "restaurant": restaurant,
        "title": title,
        "message": message,
        "order_status": order.order_status,
        "status": offer.status,
        "expires_at": offer.expires_at.isoformat(),
        "created_at": offer.created_at.isoformat(),
    }


@endpoint(method=("GET",), access="driver")
@transaction.atomic
def driver_alerts(request):
    denied = require_scope(request, "driver")
    if denied is not None:
        return denied
    if not _check_query(request.GET, required=("grant_id",), optional=("locale",)):
        return error("invalid", 400)
    locale, locale_err = _parse_locale(request.GET, request.identity)
    if locale_err is not None:
        return locale_err

    driver = Driver.objects.approved().filter(grant=request.login_session.grant).first()
    if driver is None:
        return error("driver_not_approved", 403)
    now = timezone.now()
    if not fleet_enabled(driver.mode) or not driver.available:
        return _json({"alerts": [], "server_time": now.isoformat()})

    orders = fleet_orders(driver.mode, driver.restaurant_id)
    offers = (
        TripOffer.objects.filter(
            driver=driver,
            grant_revision=driver.grant.revision,
            trip__order__in=orders,
            status=TripOffer.Status.OFFERED,
            expires_at__gt=now,
            trip__status=Trip.Status.UNASSIGNED,
            trip__order__delivery_status="pending",
        )
        .select_related("trip__order")
        .order_by("created_at", "id")
    )
    return _json(
        {
            "alerts": [_serialize_offer_alert(offer, locale) for offer in offers],
            "server_time": now.isoformat(),
        }
    )


_OFFER_UNAVAILABLE_REASONS = {
    TripOffer.Status.RELEASED: "released",
    TripOffer.Status.WITHDRAWN: "withdrawn",
    TripOffer.Status.DECLINED: "declined",
    TripOffer.Status.CANCELLED: "cancelled",
    TripOffer.Status.ASSIGNED: "already_assigned",
    TripOffer.Status.COMPLETED: "completed",
}


def _offer_unavailable(reason, status):
    error_code = "offer_expired" if reason == "expired" else "offer_unavailable"
    return _json(
        {
            "error": error_code,
            "reason": reason,
            "status": status,
            "actionable": False,
        },
        status=409,
    )


@endpoint(method=("GET",), access="driver")
@transaction.atomic
def open_driver_alert(request):
    denied = require_scope(request, "driver")
    if denied is not None:
        return denied
    if not _check_query(request.GET, required=("grant_id", "offer_id"), optional=("locale",)):
        return error("invalid", 400)
    locale, locale_err = _parse_locale(request.GET, request.identity)
    if locale_err is not None:
        return locale_err
    offer_id = _parse_order_id(request.GET.get("offer_id"))
    if offer_id is None:
        return error("invalid", 400)

    driver = Driver.objects.approved().filter(grant=request.login_session.grant).first()
    if driver is None:
        return error("driver_not_approved", 403)

    scope_filter = {"trip__order__restaurant_id": driver.restaurant_id} if driver.mode == "merchant" else {}
    offer = (
        TripOffer.objects.select_related("trip__order")
        .filter(
            pk=offer_id,
            driver=driver,
            grant_revision=driver.grant.revision,
            trip__order__fulfillment_mode=driver.mode,
            **scope_filter,
        )
        .first()
    )
    if offer is None:
        return error("offer_not_found", 404)

    now = timezone.now()
    if not fleet_enabled(driver.mode):
        return _offer_unavailable("fleet_disabled", offer.status)
    if offer.status == TripOffer.Status.EXPIRED or (
        offer.status == TripOffer.Status.OFFERED and offer.expires_at <= now
    ):
        return _offer_unavailable("expired", TripOffer.Status.EXPIRED)
    if offer.status != TripOffer.Status.OFFERED:
        reason = _OFFER_UNAVAILABLE_REASONS.get(offer.status, "no_longer_available")
        return _offer_unavailable(reason, offer.status)
    if (
        offer.trip.status != Trip.Status.UNASSIGNED
        or offer.trip.order.delivery_status != "pending"
        or not fleet_orders(driver.mode, driver.restaurant_id)
        .filter(pk=offer.trip.order_id)
        .exists()
    ):
        return _offer_unavailable("no_longer_available", offer.status)
    if not driver.available:
        return _offer_unavailable("driver_unavailable", offer.status)

    order = offer.trip.order
    return _json(
        {
            "alert": _serialize_offer_alert(offer, locale),
            "trip": {
                "offer_id": str(offer.pk),
                "reference": order.reference,
                "restaurant": _restaurant_label(order, locale),
                "order_status": order.order_status,
                "status": offer.status,
                "expires_at": offer.expires_at.isoformat(),
            },
            "actionable": True,
        }
    )
