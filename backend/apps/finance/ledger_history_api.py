"""Browser-only, MFA-verified JSON API for tracing ledger entries and financial history."""

import math
import re
from datetime import UTC
from urllib.parse import urlencode

from django.core.exceptions import ObjectDoesNotExist
from django.db import transaction
from django.http import JsonResponse
from django.urls import path

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.orders.models import Order
from apps.orders.payment_models import PaymentEvent

from .ledger import LedgerEntry, LedgerEntryKind, serialize_entry, serialize_held_order
from .ledger_views import _CURRENCY_RE, _parse_uuid, _single, _totals_by_currency

DEFAULT_PAGE_SIZE = 25
MAX_PAGE_SIZE = 50
MAX_PAGE = 10_000
MAX_HELD_ORDERS = 50
MAX_HISTORY_EVENTS = 200
MAX_CASH_REIMBURSEMENTS = 100

_LEDGER_ALLOWED_PARAMS = frozenset(
    {"reference", "order_id", "restaurant_id", "currency", "kind", "page", "page_size"}
)
_HISTORY_ALLOWED_PARAMS = frozenset({"order"})
_SAFE_FILENAME_REF_RE = re.compile(r"^[A-Z0-9-]{1,24}$")


def _iso_utc(dt) -> str:
    return dt.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _money_str(value) -> str:
    return format(value, ".2f")


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    response["X-Content-Type-Options"] = "nosniff"
    return response


def _private_error(code: str, status: int = 400) -> JsonResponse:
    return _private_json({"error": code}, status=status)


def _private_denial(denial: JsonResponse) -> JsonResponse:
    denial["Cache-Control"] = "private, no-store"
    denial["X-Content-Type-Options"] = "nosniff"
    return denial


def _parse_int(raw: str, *, default: int, minimum: int, maximum: int) -> int | None:
    if raw == "":
        return default
    if not raw.isascii() or not raw.isdigit() or len(raw) > 9:
        return None
    value = int(raw)
    if value < minimum or value > maximum:
        return None
    return value


def _parse_ledger_filters(params):
    if set(params) - _LEDGER_ALLOWED_PARAMS:
        return None, "invalid"

    parsed = {}
    for key in _LEDGER_ALLOWED_PARAMS:
        value, ok = _single(params, key)
        if not ok or "\x00" in value:
            return None, "invalid"
        parsed[key] = value.strip()

    if len(parsed["reference"]) > 24:
        return None, "invalid"
    parsed["reference"] = parsed["reference"].upper()

    if parsed["order_id"]:
        parsed["order_uuid"] = _parse_uuid(parsed["order_id"])
        if parsed["order_uuid"] is None:
            return None, "invalid"
    else:
        parsed["order_uuid"] = None

    if parsed["restaurant_id"]:
        parsed["restaurant_uuid"] = _parse_uuid(parsed["restaurant_id"])
        if parsed["restaurant_uuid"] is None:
            return None, "invalid"
    else:
        parsed["restaurant_uuid"] = None

    if parsed["currency"] and not _CURRENCY_RE.fullmatch(parsed["currency"]):
        return None, "invalid"

    if parsed["kind"] and parsed["kind"] not in LedgerEntryKind.values:
        return None, "invalid"

    page = _parse_int(parsed["page"], default=1, minimum=1, maximum=MAX_PAGE)
    if page is None:
        return None, "invalid"
    parsed["page_num"] = page

    page_size = _parse_int(
        parsed["page_size"], default=DEFAULT_PAGE_SIZE, minimum=1, maximum=MAX_PAGE_SIZE
    )
    if page_size is None:
        return None, "invalid"
    parsed["page_size_num"] = page_size

    return parsed, None


def _filter_query(filters: dict, **overrides) -> str:
    data = {
        key: filters[key]
        for key in ("reference", "order_id", "restaurant_id", "currency", "kind")
        if filters[key]
    }
    for key, value in overrides.items():
        if value not in (None, ""):
            data[key] = value
    return urlencode(data)


def _build_ledger_payload(filters: dict) -> dict:
    entries_qs = LedgerEntry.objects.select_related(
        "order", "order__terms_snapshot", "order__clearance", "driver", "actor"
    ).order_by("posted_at", "id")
    if filters["reference"]:
        entries_qs = entries_qs.filter(order__reference=filters["reference"])
    if filters["order_uuid"]:
        entries_qs = entries_qs.filter(order_id=filters["order_uuid"])
    if filters["restaurant_uuid"]:
        entries_qs = entries_qs.filter(order__restaurant_id=filters["restaurant_uuid"])
    if filters["currency"]:
        entries_qs = entries_qs.filter(currency=filters["currency"])
    if filters["kind"]:
        entries_qs = entries_qs.filter(kind=filters["kind"])

    totals = _totals_by_currency(entries_qs)
    total_count = entries_qs.count()
    page_num = filters["page_num"]
    page_size = filters["page_size_num"]
    total_pages = math.ceil(total_count / page_size) if total_count > 0 else 0
    offset = (page_num - 1) * page_size
    page_entries = list(entries_qs[offset : offset + page_size]) if offset < total_count else []

    sale_by_order = {
        entry.order_id: entry for entry in page_entries if entry.kind == LedgerEntryKind.SALE
    }
    missing_sale_ids = [
        entry.order_id for entry in page_entries if entry.order_id not in sale_by_order
    ]
    if missing_sale_ids:
        for sale in LedgerEntry.objects.filter(
            order_id__in=missing_sale_ids, kind=LedgerEntryKind.SALE
        ):
            sale_by_order[sale.order_id] = sale

    serialized_entries = []
    for entry in page_entries:
        try:
            clearance = entry.order.clearance
        except ObjectDoesNotExist:
            clearance = None
        serialized_entries.append(
            serialize_entry(
                entry,
                clearance=clearance,
                sale_entry=sale_by_order.get(entry.order_id),
            )
        )

    held_orders = []
    held_orders_truncated = False
    if not filters["kind"] or filters["kind"] == LedgerEntryKind.SALE:
        held_qs = (
            Order.objects.filter(order_status="delivered")
            .exclude(ledger_entries__kind=LedgerEntryKind.SALE)
            .select_related("terms_snapshot", "clearance", "trip__proof")
            .order_by("-updated_at", "id")
        )
        if filters["reference"]:
            held_qs = held_qs.filter(reference=filters["reference"])
        if filters["order_uuid"]:
            held_qs = held_qs.filter(pk=filters["order_uuid"])
        if filters["restaurant_uuid"]:
            held_qs = held_qs.filter(restaurant_id=filters["restaurant_uuid"])
        if filters["currency"]:
            held_qs = held_qs.filter(currency=filters["currency"])
        rows = list(held_qs[: MAX_HELD_ORDERS + 1])
        held_orders_truncated = len(rows) > MAX_HELD_ORDERS
        held_orders = [serialize_held_order(order) for order in rows[:MAX_HELD_ORDERS]]

    console_qs = _filter_query(filters, page=page_num if page_num > 1 else None)
    json_qs = _filter_query(filters, format="json", page=page_num if page_num > 1 else None)
    export_qs = _filter_query(
        filters,
        page=page_num if page_num > 1 else None,
        page_size=page_size if page_size != DEFAULT_PAGE_SIZE else None,
    )

    return {
        "filters": {
            "reference": filters["reference"],
            "order_id": filters["order_id"],
            "restaurant_id": filters["restaurant_id"],
            "currency": filters["currency"],
            "kind": filters["kind"],
        },
        "totals_by_currency": totals,
        "entries": serialized_entries,
        "held_orders": held_orders,
        "held_orders_truncated": held_orders_truncated,
        "page": page_num,
        "page_size": page_size,
        "total_count": total_count,
        "total_pages": total_pages,
        "has_next": total_pages > 0 and page_num < total_pages,
        "has_previous": page_num > 1 and total_count > 0,
        "legacy_console_url": f"/api/v1/staff/console/ledger{'?' + console_qs if console_qs else ''}",
        "legacy_json_url": f"/api/v1/staff/console/ledger?{json_qs}",
        "export_url": f"/api/v1/staff/ledger/export{'?' + export_qs if export_qs else ''}",
    }


def _export_filename(reference: str) -> str:
    if reference and _SAFE_FILENAME_REF_RE.fullmatch(reference):
        return f"ledger-{reference}.json"
    return "ledger.json"


@core.endpoint(method="GET", access="platform")
@transaction.atomic
def ledger_list(request):
    """Return paginated immutable ledger entries, held orders, and exact totals by currency."""
    denial = console_denial(request, "finance")
    if denial is not None:
        return _private_denial(denial)

    filters, err = _parse_ledger_filters(request.GET)
    if err is not None:
        return _private_error(err, 400)

    return _private_json(_build_ledger_payload(filters))


@core.endpoint(method="GET", access="platform")
@transaction.atomic
def ledger_export(request):
    """Return the filtered JSON ledger output as a downloadable attachment."""
    denial = console_denial(request, "finance")
    if denial is not None:
        return _private_denial(denial)

    filters, err = _parse_ledger_filters(request.GET)
    if err is not None:
        return _private_error(err, 400)

    response = _private_json(_build_ledger_payload(filters))
    response["Content-Disposition"] = f'attachment; filename="{_export_filename(filters["reference"])}"'
    return response


@core.endpoint(method="GET", access="platform")
@transaction.atomic
def finance_history(request):
    """Return one order's financial, status, payment, and cash reimbursement history."""
    denial = console_denial(request, "finance")
    if denial is not None and console_denial(request, "provider_reconcile") is not None:
        return _private_denial(denial)

    if set(request.GET) - _HISTORY_ALLOWED_PARAMS:
        return _private_error("invalid", 400)
    raw_order, ok = _single(request.GET, "order")
    if not ok or "\x00" in raw_order or not raw_order.strip():
        return _private_error("invalid", 400)
    order_uuid = _parse_uuid(raw_order)
    if order_uuid is None:
        return _private_error("invalid", 400)

    order = Order.objects.select_related("restaurant").filter(pk=order_uuid).first()
    if order is None:
        return _private_error("order_not_found", 404)

    order_event_rows = list(
        order.events.order_by("created_at", "pk")[: MAX_HISTORY_EVENTS + 1]
    )
    order_events_truncated = len(order_event_rows) > MAX_HISTORY_EVENTS
    order_events = [
        {
            "id": event.pk,
            "created_at": _iso_utc(event.created_at),
            "event_type": event.event_type,
            "from_status": event.from_status,
            "to_status": event.to_status,
            "actor_role": event.actor_role,
            "reason": event.reason,
        }
        for event in order_event_rows[:MAX_HISTORY_EVENTS]
    ]

    payment_rows = list(
        PaymentEvent.objects.filter(attempt__order=order)
        .select_related("attempt", "refund")
        .order_by("created_at", "pk")[: MAX_HISTORY_EVENTS + 1]
    )
    payment_events_truncated = len(payment_rows) > MAX_HISTORY_EVENTS
    payment_events = [
        {
            "id": event.pk,
            "created_at": _iso_utc(event.created_at),
            "kind": event.kind,
            "outcome": event.outcome,
            "needs_review": bool(event.needs_review),
            "amount": _money_str(event.refund.amount if event.refund_id else event.attempt.amount),
            "currency": event.attempt.currency,
            "attempt_suffix": str(event.attempt_id)[-8:],
            "masked_reference": event.attempt.masked_reference,
            "refund_suffix": str(event.refund_id)[-8:] if event.refund_id else None,
        }
        for event in payment_rows[:MAX_HISTORY_EVENTS]
    ]

    reimbursement_rows = list(
        order.cash_reimbursements.order_by("created_at", "pk")[: MAX_CASH_REIMBURSEMENTS + 1]
    )
    cash_reimbursements_truncated = len(reimbursement_rows) > MAX_CASH_REIMBURSEMENTS
    cash_reimbursements = [
        {
            "id": item.pk,
            "claim": item.claim,
            "created_at": _iso_utc(item.created_at),
            "status": item.status,
            "amount": _money_str(item.amount),
            "currency": order.currency,
            "reason": item.reason,
        }
        for item in reimbursement_rows[:MAX_CASH_REIMBURSEMENTS]
    ]

    can_view_ledger = console_denial(request, "finance") is None
    restaurant_name = order.restaurant_name if isinstance(order.restaurant_name, dict) else {}

    return _private_json(
        {
            "order": {
                "id": str(order.pk),
                "reference": order.reference,
                "restaurant_id": str(order.restaurant_id),
                "restaurant_slug": order.restaurant_slug,
                "restaurant_name_en": str(restaurant_name.get("en") or order.restaurant.name_en),
                "restaurant_name_ar": str(restaurant_name.get("ar") or order.restaurant.name_ar),
                "order_status": order.order_status,
                "delivery_status": order.delivery_status,
                "payment_method": order.payment_method,
                "payment_status": order.payment_status,
                "currency": order.currency,
                "subtotal": _money_str(order.subtotal),
                "fee": _money_str(order.fee),
                "discount": _money_str(order.discount),
                "total": _money_str(order.total),
                "created_at": _iso_utc(order.created_at),
            },
            "order_events": order_events,
            "order_events_truncated": order_events_truncated,
            "payment_events": payment_events,
            "payment_events_truncated": payment_events_truncated,
            "cash_reimbursements": cash_reimbursements,
            "cash_reimbursements_truncated": cash_reimbursements_truncated,
            "can_view_ledger": can_view_ledger,
            "links": {
                "ledger_order": (
                    f"/api/v1/staff/ledger?reference={order.reference}" if can_view_ledger else None
                ),
                "legacy_ledger_order": (
                    f"/api/v1/staff/console/ledger?reference={order.reference}"
                    if can_view_ledger
                    else None
                ),
                "legacy_history": f"/api/v1/staff/console/finance-history?order={order.pk}",
            },
        }
    )


urlpatterns = [
    path("staff/ledger", ledger_list),
    path("staff/ledger/export", ledger_export),
    path("staff/finance-history", finance_history),
]
