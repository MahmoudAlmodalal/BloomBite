"""Staff console views for overdue orders, controlled cancellations, and timelines."""

from uuid import UUID

from django.db import IntegrityError, OperationalError, transaction
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_exempt

from apps.accounts import audit, core
from apps.accounts.console import console_denial, render_console
from apps.accounts.rollout import maybe_redirect_console

from .cases import resolve_case
from .delivery import parse_cash
from .models import CashException, DeliveryCase, Order, Trip
from .offers import end_trip
from .refunds import auto_reverse

_CONFLICT_SQLSTATES = ("40001", "40P01")
_CANCELLATION_REQUEST_STATUSES = ("accepted", "preparing", "ready", "out_for_delivery")
_NON_CANCELLABLE_STATUSES = (
    "awaiting_payment",
    "delivered",
    "delivery_review",
    "failed",
    "rejected",
    "cancelled",
    "expired",
)
_MAX_REASON_LENGTH = 500

_ERRORS = {
    "order_not_found": ("Order not found.", "الطلب غير موجود."),
    "reason_required": (
        "Enter a cancellation reason of up to 500 characters.",
        "أدخل سبب إلغاء لا يزيد عن 500 حرف.",
    ),
    "invalid_transition": (
        "This order can no longer be cancelled.",
        "لم يعد بالإمكان إلغاء هذا الطلب.",
    ),
    "conflict": (
        "The order changed. Review the latest state before retrying.",
        "تغيّرت حالة الطلب. راجع آخر تحديث قبل إعادة المحاولة.",
    ),
    "invalid": ("Check the submitted details.", "تحقق من التفاصيل المرسلة."),
}


def _parse_order_id(raw_id):
    if isinstance(raw_id, UUID):
        return raw_id
    try:
        return UUID(str(raw_id))
    except (ValueError, TypeError, AttributeError):
        return None


def _extract_order_id(request):
    order_id = getattr(request, "_order_id", None)
    if order_id is None and request.resolver_match is not None:
        order_id = request.resolver_match.kwargs.get("order_id")
    return _parse_order_id(order_id)


def _cash_orders():
    return Order.objects.filter(
        order_status="out_for_delivery",
        delivery_status="picked_up",
        trip__status=Trip.Status.PICKED_UP,
        payment_method="cash_on_delivery",
        payment_status="cash_due",
        trip__cash_exception__isnull=True,
    )


def _authorize_cash(request):
    data = request.data
    fields = {"action", "order_id", "grant_id", "amount", "reason"}
    if set(data) - {"csrfmiddlewaretoken"} != fields or (
        hasattr(data, "getlist") and any(len(data.getlist(key)) != 1 for key in fields)
    ):
        return 400, "invalid"
    amount = parse_cash(data["amount"])
    reason = data["reason"]
    if amount is None or not isinstance(reason, str) or not 1 <= len(reason.strip()) <= 500:
        return 400, "invalid"
    order = (
        _cash_orders()
        .select_for_update(of=("self",))
        .filter(pk=_parse_order_id(data["order_id"]))
        .first()
    )
    if not order:
        return 409, "conflict"
    if amount >= order.total:
        return 400, "invalid"
    CashException.objects.create(
        trip=order.trip, authorized_by=request.identity, amount=amount, reason=reason.strip()
    )
    # Invalidate any concurrent delivery using a pre-waiver repeatable-read snapshot.
    order.save(update_fields=["updated_at"])
    audit.record(
        request,
        "order_cash_exception",
        restaurant_id=order.restaurant_id,
        target_user_id=order.customer_id,
        after={"order_id": str(order.pk), "reference": order.reference},
        reason=reason.strip(),
    )
    return 200, None


def display_restaurant_title(order, en):
    """Return the localized restaurant title for console list and timeline views."""
    if en:
        return (
            order.restaurant_name.get("en")
            or order.restaurant.name_en
            or order.restaurant_slug
        )
    return (
        order.restaurant_name.get("ar")
        or order.restaurant.name_ar
        or order.restaurant_name.get("en")
        or order.restaurant_slug
    )


def _queue_context(request, now):
    en = request.identity.language == "en"
    overdue_orders = list(
        Order.objects.filter(
            order_status="awaiting_acceptance",
            acceptance_deadline_at__isnull=False,
            acceptance_deadline_at__lte=now,
        )
        .select_related("restaurant", "customer")
        .order_by("acceptance_deadline_at", "id")
    )
    cancellation_requests = list(
        Order.objects.filter(
            cancellation_requested_at__isnull=False,
            order_status__in=_CANCELLATION_REQUEST_STATUSES,
        )
        .select_related("restaurant", "customer")
        .order_by("cancellation_requested_at", "id")
    )
    for order in (*overdue_orders, *cancellation_requests):
        order.display_restaurant = (
            (order.restaurant_name.get("en") if en else order.restaurant_name.get("ar"))
            or order.restaurant.name_en
            if en
            else (
                order.restaurant_name.get("ar")
                or order.restaurant.name_ar
                or order.restaurant_name.get("en")
                or order.restaurant_slug
            )
        )
        if en and not order.display_restaurant:
            order.display_restaurant = order.restaurant_slug
    return {
        "cases": DeliveryCase.objects.filter(resolved_at=None)
        .select_related("reported_by", "offer__trip__order", "offer__trip__cash_exception")
        .order_by("reported_at"),
        "cash_orders": _cash_orders().order_by("created_at"),
        "overdue_orders": overdue_orders,
        "cancellation_requests": cancellation_requests,
        "now": now,
    }


def _perform_cancel(request):
    data = request.data
    order_id = _parse_order_id(data.get("order_id"))
    if order_id is None:
        return 404, "order_not_found"

    if hasattr(data, "getlist") and len(data.getlist("reason")) > 1:
        return 400, "invalid"
    raw_reason = data.get("reason", "")
    if not isinstance(raw_reason, str):
        return 400, "reason_required"
    reason = raw_reason.strip()
    if not reason or len(reason) > _MAX_REASON_LENGTH:
        return 400, "reason_required"

    order = Order.objects.select_for_update().filter(pk=order_id).first()
    if order is None:
        return 404, "order_not_found"
    if order.order_status in _NON_CANCELLABLE_STATUSES:
        return 409, "invalid_transition"

    # A form opened before handoff cannot cancel a meal already with the driver.
    if order.delivery_status == "picked_up" and data.get("after_pickup") != "yes":
        return 409, "conflict"

    old_status = order.order_status
    if order.delivery_status == "picked_up" and order.payment_status == "cash_due":
        order.payment_status = "uncollected"
    order.order_status = "cancelled"
    order.delivery_status = "cancelled"
    order.cancellation_reason = reason
    order.save(
        update_fields=[
            "order_status",
            "delivery_status",
            "payment_status",
            "cancellation_reason",
            "updated_at",
        ]
    )
    end_trip(order)
    auto_reverse(order)
    order.events.create(
        event_type="ops_cancelled",
        from_status=old_status,
        to_status="cancelled",
        actor=request.identity,
        actor_role="platform_operations",
        reason=reason,
    )
    audit.record(
        request,
        "order_cancel",
        restaurant_id=order.restaurant_id,
        target_user_id=order.customer_id,
        before={"order_status": old_status},
        after={
            "order_id": str(order.pk),
            "reference": order.reference,
            "order_status": "cancelled",
        },
        reason=reason,
    )
    return 200, None


@core.endpoint(access="platform", method=("GET", "POST"))
def orders_console(request):
    now = timezone.now()
    status = 200
    error_key = None
    saved = False

    if request.method == "POST":
        try:
            with transaction.atomic():
                denial = console_denial(request, "operations")
                if denial is not None:
                    return denial
                action = request.data.get("action")
                if action == "resolve_case":
                    status, error_key = resolve_case(request)
                elif action == "authorize_cash":
                    status, error_key = _authorize_cash(request)
                elif action == "cancel":
                    status, error_key = _perform_cancel(request)
                else:
                    status, error_key = 400, "invalid"
                saved = action if status == 200 else False
        except IntegrityError:
            status, error_key = 409, "conflict"
        except OperationalError as exc:
            if getattr(exc.__cause__, "sqlstate", None) in _CONFLICT_SQLSTATES:
                status, error_key = 409, "conflict"
            else:
                raise
    else:
        denial = console_denial(request, "operations")
        if denial is not None:
            return denial

    locale = 0 if request.identity.language == "en" else 1
    redirect = maybe_redirect_console(request, "orders", "/admin/orders")
    if redirect is not None:
        return redirect
    context = _queue_context(request, now)
    context["saved"] = saved
    if error_key is not None:
        context["error"] = _ERRORS[error_key][locale]
    return render_console(request, "orders/console_orders.html", context, status=status)


@core.endpoint(access="platform", method=("GET",))
def _order_timeline_dispatch(request):
    denial = console_denial(request, "operations")
    if denial is not None and console_denial(request, "support") is not None:
        return denial

    parsed_id = _extract_order_id(request)
    if parsed_id is None:
        return core.error("order_not_found", 404)

    order = Order.objects.select_related("restaurant", "customer").filter(pk=parsed_id).first()
    if order is None:
        return core.error("order_not_found", 404)

    en = request.identity.language == "en"
    redirect = maybe_redirect_console(request, "orders", f"/admin/orders?order_id={order.pk}")
    if redirect is not None:
        return redirect
    restaurant_title = display_restaurant_title(order, en)
    events = list(order.events.select_related("actor").order_by("created_at", "id"))
    return render_console(
        request,
        "orders/console_timeline.html",
        {
            "order": order,
            "restaurant_title": restaurant_title,
            "events": events,
            "cases": DeliveryCase.objects.filter(offer__trip__order=order)
            .select_related("reported_by", "resolved_by", "waiver")
            .order_by("reported_at")
            if denial is None
            else (),
        },
    )


@csrf_exempt
@never_cache
def order_timeline_console(request, order_id):
    """Render the ordered lifecycle timeline for an order to operations or support staff."""
    request._order_id = order_id
    return _order_timeline_dispatch(request)
