"""Browser-only JSON API for reviewing and posting balanced financial adjustments (#155)."""

import math
from uuid import UUID

from django.db import IntegrityError, OperationalError, transaction
from django.http import JsonResponse
from django.urls import path

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.orders.models import Order

from . import adjustments
from .ledger import LedgerEntry, LedgerEntryKind

DEFAULT_PAGE_SIZE = 25
MAX_PAGE_SIZE = 50
MAX_PAGE = 10_000

_ALLOWED_GET_PARAMS = frozenset(
    {
        "start",
        "end",
        "currency",
        "reference",
        "order_id",
        "restaurant_id",
        "kind",
        "page",
        "page_size",
    }
)


def _private(response):
    response["Cache-Control"] = "private, no-store"
    return response


def _private_json(payload, status=200):
    return _private(JsonResponse(payload, status=status))


def _private_error(code, status=400):
    return _private(core.error(code, status))


def _parse_int(raw, *, default, minimum, maximum):
    if raw == "":
        return default
    if not raw.isascii() or not raw.isdigit() or len(raw) > 9:
        return None
    value = int(raw)
    if value < minimum or value > maximum:
        return None
    return value


def _handle_get(request):
    denial = console_denial(request, "finance")
    if denial is not None:
        return _private(denial)

    if set(request.GET) - _ALLOWED_GET_PARAMS:
        return _private_error("invalid", 400)
    for key in request.GET:
        if len(request.GET.getlist(key)) != 1:
            return _private_error("invalid", 400)

    filters, err = adjustments._parse_filters(request.GET)
    if err is not None:
        return _private_error(err, 400)

    page = _parse_int(filters["page"], default=1, minimum=1, maximum=MAX_PAGE)
    if page is None:
        return _private_error("invalid", 400)
    page_size = _parse_int(
        request.GET.get("page_size", "").strip(),
        default=DEFAULT_PAGE_SIZE,
        minimum=1,
        maximum=MAX_PAGE_SIZE,
    )
    if page_size is None:
        return _private_error("invalid", 400)

    with transaction.atomic():
        entries_qs = (
            LedgerEntry.objects.filter(kind__in=adjustments._ALLOWED_KINDS)
            .select_related(
                "order",
                "order__terms_snapshot",
                "order__clearance",
                "original",
                "driver",
                "actor",
            )
            .order_by("posted_at", "id")
        )
        if filters["start_dt"]:
            entries_qs = entries_qs.filter(posted_at__gte=filters["start_dt"])
        if filters["end_dt"]:
            entries_qs = entries_qs.filter(posted_at__lt=filters["end_dt"])
        if filters["currency"]:
            entries_qs = entries_qs.filter(currency=filters["currency"])
        if filters["reference"]:
            entries_qs = entries_qs.filter(order__reference=filters["reference"])
        if filters["order_uuid"]:
            entries_qs = entries_qs.filter(order_id=filters["order_uuid"])
        if filters["restaurant_uuid"]:
            entries_qs = entries_qs.filter(order__restaurant_id=filters["restaurant_uuid"])
        if filters["kind"]:
            entries_qs = entries_qs.filter(kind=filters["kind"])

        totals, breakdown = adjustments._totals_and_breakdown(entries_qs)
        total_count = entries_qs.count()
        total_pages = math.ceil(total_count / page_size) if total_count > 0 else 0
        offset = (page - 1) * page_size
        page_entries = list(entries_qs[offset : offset + page_size]) if offset < total_count else []

        exceptions, pre_delivery = adjustments._exceptions_and_pre_delivery(filters)
        order_ids = {entry.order_id for entry in page_entries}
        for row in exceptions:
            order_ids.add(UUID(row["order_id"]))
        for row in pre_delivery:
            order_ids.add(UUID(row["order_id"]))
        if filters["reference"]:
            for pk in Order.objects.filter(reference=filters["reference"]).values_list(
                "pk", flat=True
            ):
                order_ids.add(pk)
        if filters["order_uuid"]:
            order_ids.add(filters["order_uuid"])

        sale_by_order = {
            sale.order_id: sale
            for sale in LedgerEntry.objects.filter(
                order_id__in=order_ids, kind=LedgerEntryKind.SALE
            )
        }
        unresolved_ids = adjustments._unresolved_order_ids(order_ids)
        refund_ids, cash_ids = adjustments._parse_refund_ref_ids(page_entries)
        refund_hist = adjustments._refund_history_map(refund_ids)
        cash_hist = adjustments._cash_history_map(cash_ids)

        serialized_entries = [
            adjustments._entry_payload(
                entry,
                sale_by_order=sale_by_order,
                unresolved_ids=unresolved_ids,
                refund_hist=refund_hist,
                cash_hist=cash_hist,
                start_dt=filters["start_dt"],
            )
            for entry in page_entries
        ]
        balances = adjustments._balances_for_orders(order_ids, unresolved_ids)

    return _private_json(
        {
            "filters": {
                key: filters[key]
                for key in (
                    "start",
                    "end",
                    "currency",
                    "reference",
                    "order_id",
                    "restaurant_id",
                    "kind",
                )
            },
            "entries": serialized_entries,
            "totals_by_currency": totals,
            "breakdown_by_currency": breakdown,
            "balances_by_order": balances,
            "exceptions": exceptions,
            "pre_delivery_reversals": pre_delivery,
            "page": page,
            "page_size": page_size,
            "total_count": total_count,
            "total_pages": total_pages,
            "has_next": page < total_pages,
            "has_previous": page > 1,
        }
    )


def _handle_post(request):
    try:
        with transaction.atomic():
            denial = console_denial(request, "finance")
            if denial is not None:
                return _private(denial)
            if request.GET:
                return _private_error("invalid", 400)
            if request.content_type != "application/json":
                return _private_error("invalid", 400)
            status, code, entry, duplicate = adjustments._submit_adjustment(request)
    except IntegrityError:
        return _private_error("conflict", 409)
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) not in adjustments._CONFLICT_SQLSTATES:
            raise
        return _private_error("conflict", 409)

    if entry is None:
        return _private_error(code, status)

    unresolved = adjustments.unresolved_refund(entry.order)
    sale_entry = LedgerEntry.objects.filter(
        order=entry.order, kind=LedgerEntryKind.SALE
    ).first()
    return _private_json(
        {
            "adjustment": adjustments._entry_payload(
                entry,
                sale_by_order={entry.order_id: sale_entry} if sale_entry else {},
                unresolved_ids={entry.order_id} if unresolved else set(),
                refund_hist={},
                cash_hist={},
                start_dt=None,
            ),
            "duplicate": duplicate,
        },
        status=status,
    )


@core.endpoint(("GET", "POST"), access="platform")
def staff_adjustments(request):
    if request.method == "POST":
        return _handle_post(request)
    return _handle_get(request)


urlpatterns = [path("staff/adjustments", staff_adjustments)]
