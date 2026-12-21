"""Browser-only JSON API for staff payment review and delayed reconciliation."""

import math
from datetime import UTC

from django.db import transaction
from django.db.models import Exists, F, OuterRef
from django.http import JsonResponse
from django.urls import path

from apps.accounts import audit, core
from apps.accounts.console import console_denial
from apps.accounts.models import OperatorEvent

from .hosted import recheck
from .models import Order
from .payment_models import PaymentAttempt, PaymentEvent
from .payments import available_payment_methods, valid_payment_form
from .refunds import recheck_refunds

LEGACY_PAYMENTS_URL = "/api/v1/staff/console/payments"
DEFAULT_PAGE_SIZE = 25
MAX_PAGE_SIZE = 50
MAX_PAGE = 10_000
MAX_REFERENCE_LENGTH = 24
_ALLOWED_LIST_PARAMS = frozenset({"reference", "page", "page_size"})


def _iso_utc(dt) -> str:
    return dt.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _parse_int(raw: str, *, default: int, minimum: int, maximum: int) -> int | None:
    if raw == "":
        return default
    if not raw.isascii() or not raw.isdigit() or len(raw) > 9:
        return None
    value = int(raw)
    if value < minimum or value > maximum:
        return None
    return value


def _serialize_orders(orders: list[Order], *, can_check: bool) -> list[dict]:
    if not orders:
        return []
    order_ids = [order.pk for order in orders]
    by_id: dict = {}
    items: list[dict] = []
    for order in orders:
        item = {
            "id": str(order.pk),
            "reference": order.reference,
            "order_status": order.order_status,
            "payment_status": order.payment_status,
            "payment_method": order.payment_method,
            "currency": order.currency,
            "total": format(order.total, ".2f"),
            "unresolved": bool(order.unresolved),
            "created_at": _iso_utc(order.created_at),
            "attempts": [],
            "timeline": [],
            "checks": [],
        }
        by_id[order.pk] = item
        items.append(item)

    # Never expose full attempt UUIDs or hosted provider session URLs.
    attempts = PaymentAttempt.objects.filter(order_id__in=order_ids).order_by("created_at", "pk")
    for attempt in attempts:
        by_id[attempt.order_id]["attempts"].append(
            {
                "attempt_suffix": str(attempt.pk)[-8:],
                "method": attempt.method,
                "masked_reference": attempt.masked_reference,
                "amount": format(attempt.amount, ".2f"),
                "currency": attempt.currency,
                "status": attempt.status,
                "provider_status": attempt.provider_status,
                "created_at": _iso_utc(attempt.created_at),
            }
        )

    timeline = (
        PaymentEvent.objects.filter(attempt__order_id__in=order_ids)
        .select_related("attempt", "refund")
        .order_by("created_at", "pk")
    )
    for event in timeline:
        amount = event.refund.amount if event.refund_id else event.attempt.amount
        by_id[event.attempt.order_id]["timeline"].append(
            {
                "id": event.pk,
                "created_at": _iso_utc(event.created_at),
                "attempt_suffix": str(event.attempt_id)[-8:],
                "masked_reference": event.attempt.masked_reference,
                "refund_suffix": str(event.refund_id)[-8:] if event.refund_id else None,
                "amount": format(amount, ".2f"),
                "currency": event.attempt.currency,
                "kind": event.kind,
                "outcome": event.outcome,
                "needs_review": bool(event.needs_review),
            }
        )

    if can_check:
        by_reference = {item["reference"]: item for item in items}
        checks = OperatorEvent.objects.filter(
            action="payment_recheck", after__reference__in=list(by_reference)
        ).order_by("created_at", "pk")
        for check in checks:
            target = by_reference.get(check.after.get("reference"))
            if target is not None:
                target["checks"].append(
                    {
                        "id": check.pk,
                        "created_at": _iso_utc(check.created_at),
                        "operator_id": check.operator_id,
                        "reason": check.reason,
                        "state": str(check.after.get("state", "")),
                        "status": check.status,
                        "unresolved": check.status == 202,
                    }
                )

    return items


@core.endpoint(method="GET", access="platform")
def staff_payments_review(request):
    """Return unresolved payments or a single order payment timeline by reference."""
    denial = console_denial(request, "operations")
    if denial is not None and console_denial(request, "support") is not None:
        return denial

    if set(request.GET) - _ALLOWED_LIST_PARAMS:
        return core.error("invalid_query", 400)
    for key in request.GET:
        if len(request.GET.getlist(key)) != 1:
            return core.error("invalid_query", 400)

    reference = request.GET.get("reference", "").strip().upper()
    if len(reference) > MAX_REFERENCE_LENGTH or "\x00" in reference:
        return core.error("invalid", 400)

    page = _parse_int(request.GET.get("page", ""), default=1, minimum=1, maximum=MAX_PAGE)
    if page is None:
        return core.error("invalid_page", 400)

    page_size = _parse_int(
        request.GET.get("page_size", ""),
        default=DEFAULT_PAGE_SIZE,
        minimum=1,
        maximum=MAX_PAGE_SIZE,
    )
    if page_size is None:
        return core.error("invalid_page_size", 400)

    events = PaymentEvent.objects.filter(attempt__order_id=OuterRef("pk"))
    orders = Order.objects.annotate(unresolved=Exists(events.filter(needs_review=True)))
    if reference:
        orders = orders.filter(Exists(events), reference=reference)
    else:
        orders = orders.filter(unresolved=True)
    orders = orders.order_by("created_at", "pk")

    total_count = orders.count()
    total_pages = max(1, math.ceil(total_count / page_size))
    offset = (page - 1) * page_size
    page_rows = list(orders[offset : offset + page_size])
    can_check = core.check_permission(request.login_session, "operations") is None

    return _private_json(
        {
            "can_check": can_check,
            "reference": reference,
            "items": _serialize_orders(page_rows, can_check=can_check),
            "page": page,
            "page_size": page_size,
            "total_count": total_count,
            "total_pages": total_pages,
            "has_next": page < total_pages,
            "has_previous": page > 1,
            "legacy_url": LEGACY_PAYMENTS_URL,
        }
    )


@core.endpoint(method="POST", access="platform")
def staff_payments_reconcile(request):
    """Recheck an unresolved payment under the order lock and record one audit note."""
    with transaction.atomic():
        denial = console_denial(request, "operations")
        if denial is not None:
            return denial
        data = request.data
        if not valid_payment_form(
            data, {"reference": MAX_REFERENCE_LENGTH, "evidence": 200, "resolution": 200}
        ):
            return core.error("invalid", 400)
        reference = data["reference"].strip().upper()
        evidence = data["evidence"].strip()
        resolution = data["resolution"].strip()

        order = Order.objects.select_for_update().filter(reference=reference).first()
        if not order:
            return core.error("conflict", 409)
        open_events = PaymentEvent.objects.filter(attempt__order=order, needs_review=True)
        if not open_events.exists():
            return core.error("conflict", 409)

        before = order.payment_status
        enabled = "electronic" in available_payment_methods(order.currency, native=False)
        # Only retry a reversal that was outstanding when the operator reviewed it.
        if enabled and open_events.filter(kind="refund").exists():
            recheck_refunds(order)
        if enabled and recheck(order):
            # A conflicting callback may concern an earlier attempt. Only clear
            # conflicts whose own simulator ledger agrees with the settled receipt.
            open_events.exclude(kind="refund").filter(
                attempt__status__in=("paid", "failed"),
                attempt__provider_status=F("attempt__status"),
                attempt__amount=order.total,
                attempt__currency=order.currency,
            ).update(needs_review=False)
        resolved = not open_events.exists()
        audit_status = 200 if resolved else 202
        audit.record(
            request,
            "payment_recheck",
            restaurant_id=order.restaurant_id,
            target_user_id=order.customer_id,
            before={"state": before},
            after={
                "reference": order.reference,
                "order_id": str(order.pk),
                "state": order.payment_status,
            },
            reason=f"Evidence: {evidence} · Resolution: {resolution}",
            status=audit_status,
        )
        order.unresolved = not resolved
        item = _serialize_orders([order], can_check=True)[0]

    return _private_json(
        {
            "result": "resolved" if resolved else "open",
            "resolved": resolved,
            "reference": order.reference,
            "order_status": order.order_status,
            "payment_status": order.payment_status,
            "audit_status": audit_status,
            "item": item,
        }
    )


urlpatterns = [
    path("staff/payments", staff_payments_review),
    path("staff/payments/reconcile", staff_payments_reconcile),
]
