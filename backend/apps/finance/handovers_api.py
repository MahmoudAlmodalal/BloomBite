"""Browser-only JSON API for cashier COD handover and discrepancy reconciliation (#156)."""

import math
from collections import defaultdict
from datetime import UTC, datetime, time

from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.urls import path

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.orders.models import DeliveryProof, Trip, TripOffer

from .handovers import (
    _money,
    _open_dispute,
    _parse_console_filters,
    _record_handover,
    _resolve_dispute,
    _serialize_console_order,
    _strip_console_order,
)
from .ledger import LedgerEntry
from .terms import ZERO

DEFAULT_PAGE_SIZE = 25
MAX_PAGE_SIZE = 50
MAX_PAGE = 10_000

_ALLOWED_LIST_PARAMS = frozenset(
    {"start", "end", "currency", "driver_id", "reference", "page", "page_size"}
)
_RECORD_REQUIRED = frozenset(
    {"grant_id", "handover_reference", "amount", "received_at", "evidence"}
)
_RECORD_ALLOWED = _RECORD_REQUIRED | {"order_id", "order_reference", "currency", "notes"}
_DISPUTE_REQUIRED = frozenset(
    {"grant_id", "dispute_reference", "amount", "reason", "evidence"}
)
_DISPUTE_ALLOWED = _DISPUTE_REQUIRED | {"order_id", "order_reference", "currency"}
_RESOLVE_KEYS = frozenset(
    {"grant_id", "dispute_id", "revision", "resolution", "reason", "evidence"}
)


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _parse_bounded_int(raw: str, *, default: int, minimum: int, maximum: int) -> int | None:
    if raw == "":
        return default
    if not raw.isascii() or not raw.isdigit() or len(raw) > 9:
        return None
    value = int(raw)
    if value < minimum or value > maximum:
        return None
    return value


def _check_json_object(request, *, required: frozenset[str], allowed: frozenset[str]) -> bool:
    if request.content_type != "application/json" or not isinstance(request.data, dict):
        return False
    keys = set(request.data)
    return required <= keys and keys <= allowed


@core.endpoint(method="GET", access="platform")
def list_handovers(request):
    """Return bounded, filtered COD deliveries with handover history, disputes, and totals."""
    denial = console_denial(request, "cashier")
    if denial is not None:
        return denial

    if set(request.GET) - _ALLOWED_LIST_PARAMS:
        return core.error("invalid", 400)
    for key in request.GET:
        if len(request.GET.getlist(key)) != 1:
            return core.error("invalid", 400)

    page = _parse_bounded_int(
        request.GET.get("page", "").strip(), default=1, minimum=1, maximum=MAX_PAGE
    )
    page_size = _parse_bounded_int(
        request.GET.get("page_size", "").strip(),
        default=DEFAULT_PAGE_SIZE,
        minimum=1,
        maximum=MAX_PAGE_SIZE,
    )
    if page is None or page_size is None:
        return core.error("invalid", 400)

    filters, err = _parse_console_filters(request.GET)
    if err is not None:
        return core.error(err, 400)

    proofs_qs = (
        DeliveryProof.objects.filter(
            offer__status=TripOffer.Status.COMPLETED,
            trip__status=Trip.Status.DELIVERED,
            trip__order__payment_method="cash_on_delivery",
        )
        .select_related(
            "trip__order",
            "trip__order__terms_snapshot",
            "trip__order__clearance",
            "offer__driver__grant__user",
        )
        .prefetch_related("trip__order__cash_handovers", "trip__order__cash_disputes")
        .order_by("-created_at", "-pk")
    )
    if filters["start_date"]:
        proofs_qs = proofs_qs.filter(
            created_at__gte=datetime.combine(filters["start_date"], time.min, tzinfo=UTC)
        )
    if filters["end_date"]:
        proofs_qs = proofs_qs.filter(
            created_at__lt=datetime.combine(filters["end_date"], time.min, tzinfo=UTC)
        )
    if filters["currency"]:
        proofs_qs = proofs_qs.filter(trip__order__currency=filters["currency"])
    if filters["driver_pk"] is not None:
        proofs_qs = proofs_qs.filter(offer__driver_id=filters["driver_pk"])
    if filters["reference"]:
        proofs_qs = proofs_qs.filter(trip__order__reference=filters["reference"])

    all_proofs = list(proofs_qs)
    all_order_ids = [proof.trip.order_id for proof in all_proofs]
    ledger_by_order = defaultdict(list)
    if all_order_ids:
        for entry in LedgerEntry.objects.filter(order_id__in=all_order_ids):
            ledger_by_order[entry.order_id].append(entry)

    totals = defaultdict(
        lambda: {
            "cash_collected": ZERO,
            "cash_remitted": ZERO,
            "cash_owed": ZERO,
            "shortage": ZERO,
            "disputed_amount": ZERO,
            "driver_earnings": ZERO,
        }
    )
    serialized_all = []
    for proof in all_proofs:
        item = _serialize_console_order(proof, ledger_by_order)
        bucket = totals[item["currency"]]
        bucket["cash_collected"] += item["_collected_dec"]
        bucket["cash_remitted"] += item["_remitted_dec"]
        bucket["cash_owed"] += item["_owed_dec"]
        bucket["shortage"] += item["_shortage_dec"]
        bucket["disputed_amount"] += item["_disputed_dec"]
        bucket["driver_earnings"] += item["_earnings_dec"]
        serialized_all.append(_strip_console_order(item))

    totals_by_currency = {
        cur: {field: _money(val) for field, val in totals[cur].items()} for cur in sorted(totals)
    }
    total_count = len(serialized_all)
    total_pages = math.ceil(total_count / page_size) if total_count > 0 else 0
    offset = (page - 1) * page_size
    page_orders = serialized_all[offset : offset + page_size] if offset < total_count else []

    return _private_json(
        {
            "filters": {
                key: filters[key] for key in ("start", "end", "currency", "driver_id", "reference")
            },
            "orders": page_orders,
            "totals_by_currency": totals_by_currency,
            "page": page,
            "page_size": page_size,
            "total_count": total_count,
            "total_pages": total_pages,
            "has_next": page < total_pages,
            "has_previous": page > 1 and total_pages > 0,
        }
    )


def _run_mutation(handler, request, *, conflict_code: str):
    try:
        with transaction.atomic():
            payload, status, error_code = handler()
    except IntegrityError:
        return core.error(conflict_code, 409)
    if error_code is not None:
        return core.error(error_code, status)
    return _private_json(payload, status=status)


@core.endpoint(method="POST", access="platform")
@transaction.atomic
def record_handover(request):
    """Record a cashier-verified COD cash handover via the existing domain helper."""
    denial = console_denial(request, "cashier")
    if denial is not None:
        return denial
    if not _check_json_object(request, required=_RECORD_REQUIRED, allowed=_RECORD_ALLOWED):
        return core.error("invalid", 400)
    return _run_mutation(
        lambda: _record_handover(request, allow_naive_form=False),
        request,
        conflict_code="handover_conflict",
    )


@core.endpoint(method="POST", access="platform")
@transaction.atomic
def open_dispute(request):
    """Open a held COD cash discrepancy dispute via the existing domain helper."""
    denial = console_denial(request, "cashier")
    if denial is not None:
        return denial
    if not _check_json_object(request, required=_DISPUTE_REQUIRED, allowed=_DISPUTE_ALLOWED):
        return core.error("invalid", 400)
    return _run_mutation(
        lambda: _open_dispute(request),
        request,
        conflict_code="dispute_conflict",
    )


@core.endpoint(method="POST", access="platform")
@transaction.atomic
def resolve_dispute(request):
    """Resolve an open COD cash discrepancy dispute via the existing domain helper."""
    denial = console_denial(request, "cashier")
    if denial is not None:
        return denial
    if not _check_json_object(request, required=_RESOLVE_KEYS, allowed=_RESOLVE_KEYS):
        return core.error("invalid", 400)
    revision = request.data.get("revision")
    if isinstance(revision, bool) or not isinstance(revision, int) or revision < 1:
        return core.error("invalid", 400)
    return _run_mutation(
        lambda: _resolve_dispute(request),
        request,
        conflict_code="dispute_conflict",
    )


urlpatterns = [
    path("staff/handovers", list_handovers),
    path("staff/handovers/records", record_handover),
    path("staff/handovers/disputes", open_dispute),
    path("staff/handovers/disputes/resolve", resolve_dispute),
]
