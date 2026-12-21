"""Browser-only JSON API for finance electronic refund tracking and issuance (#146)."""

import math
import re
from datetime import UTC
from decimal import Decimal
from uuid import UUID

from django.db import IntegrityError, OperationalError, transaction
from django.db.models import Count, Q
from django.http import JsonResponse
from django.urls import path

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.finance.ledger import LedgerEntry, LedgerEntryKind
from apps.finance.refund_allocations import (
    RefundLineAllocation,
    line_breakdown,
    parse_line_allocations,
    reserved_line_amounts,
)

from .delivery import parse_cash
from .models import Order
from .payments import valid_payment_form
from .refund_models import Refund
from .refunds import _remaining, _sum, electronic_returns, issue_refund, net_amount

DEFAULT_PAGE_SIZE = 25
MAX_PAGE_SIZE = 50
MAX_PAGE = 10_000
MAX_QUERY_LENGTH = 64

_ALLOWED_LIST_PARAMS = frozenset(
    {"q", "reference", "status", "currency", "sort", "page", "page_size"}
)
_ALLOWED_ORDER_PARAMS = frozenset({"reference", "order_id"})
_ALLOWED_STATUSES = frozenset({"", "completed", "pending", "failed"})
_SORT_OPTIONS = {
    "": ("updated_desc", ("-updated_at", "-pk")),
    "updated_desc": ("updated_desc", ("-updated_at", "-pk")),
    "updated_asc": ("updated_asc", ("updated_at", "pk")),
    "created_desc": ("created_desc", ("-created_at", "-pk")),
    "created_asc": ("created_asc", ("created_at", "pk")),
}
_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")
_FORM_LIMITS = {
    "reference": 24,
    "claim": 64,
    "evidence": 500,
    "reason": 500,
    "amount": 11,
}
_ALLOWED_POST_FIELDS = frozenset({*_FORM_LIMITS, "grant_id", "line_allocations"})
_CONFLICT_SQLSTATES = ("40001", "40P01")
_ZERO = Decimal("0.00")


def _money(value: Decimal) -> str:
    return format(value, ".2f")


def _iso_utc(dt) -> str:
    return dt.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _private_error(code: str, status: int) -> JsonResponse:
    return _private_json({"error": code}, status=status)


def _single_param(querydict, key: str) -> str | None:
    values = querydict.getlist(key)
    if len(values) > 1:
        return None
    if not values:
        return ""
    value = values[0]
    if not isinstance(value, str) or "\x00" in value:
        return None
    return value.strip()


def _parse_int(raw: str, *, default: int, minimum: int, maximum: int) -> int | None:
    if raw == "":
        return default
    if not raw.isascii() or not raw.isdigit() or len(raw) > 9:
        return None
    value = int(raw)
    if value < minimum or value > maximum:
        return None
    return value


def _parse_uuid(raw: str) -> UUID | None:
    try:
        return UUID(raw)
    except ValueError:
        return None


def _allocations_by_refund_id(refunds) -> dict[UUID, list[dict]]:
    ids = [refund.pk for refund in refunds]
    if not ids:
        return {}
    return {
        row.refund_id: list(row.lines or [])
        for row in RefundLineAllocation.objects.filter(refund_id__in=ids)
        if row.refund_id is not None
    }


def _serialize_refund(refund: Refund, alloc_map: dict[UUID, list[dict]]) -> dict:
    attempt = refund.attempt
    order = attempt.order
    return {
        "id": str(refund.pk),
        "order_id": str(order.pk),
        "order_reference": order.reference,
        "restaurant_id": str(order.restaurant_id),
        "attempt_id": str(attempt.pk),
        "masked_reference": attempt.masked_reference,
        "claim": refund.claim,
        "amount": _money(refund.amount),
        "currency": attempt.currency,
        "status": refund.status,
        "provider_status": refund.provider_status,
        "order_payment_status": order.payment_status,
        "order_status": order.order_status,
        "reason": refund.reason,
        "evidence": refund.evidence,
        "actor_email": refund.actor.email if refund.actor_id else None,
        "is_system": refund.actor_id is None,
        "created_at": _iso_utc(refund.created_at),
        "updated_at": _iso_utc(refund.updated_at),
        "line_allocations": alloc_map.get(refund.pk, []),
    }


def _serialize_ledger_entries(order: Order) -> tuple[list[dict], dict | None]:
    entries = list(
        LedgerEntry.objects.filter(order=order)
        .select_related("actor")
        .order_by("posted_at", "id")
    )
    if not entries:
        return [], None

    sale_processor = _ZERO
    refunded_processor = _ZERO
    net_processor = _ZERO
    net_restaurant = _ZERO
    net_platform = _ZERO
    net_driver = _ZERO
    net_commission = _ZERO
    serialized = []
    for entry in entries:
        if entry.kind == LedgerEntryKind.SALE:
            sale_processor += entry.processor
        elif entry.kind == LedgerEntryKind.REFUND:
            refunded_processor += -entry.processor
        net_processor += entry.processor
        net_restaurant += entry.restaurant
        net_platform += entry.platform
        net_driver += entry.driver_amount
        net_commission += entry.commission
        serialized.append(
            {
                "id": str(entry.pk),
                "reference": entry.reference,
                "kind": entry.kind,
                "currency": entry.currency,
                "cash": _money(entry.cash),
                "processor": _money(entry.processor),
                "restaurant": _money(entry.restaurant),
                "platform": _money(entry.platform),
                "driver_amount": _money(entry.driver_amount),
                "commission": _money(entry.commission),
                "posted_at": _iso_utc(entry.posted_at),
                "actor_email": entry.actor.email if entry.actor_id else None,
            }
        )
    totals = {
        "currency": entries[0].currency,
        "sale_processor": _money(sale_processor),
        "refunded_processor": _money(refunded_processor),
        "net_processor": _money(net_processor),
        "net_restaurant": _money(net_restaurant),
        "net_platform": _money(net_platform),
        "net_driver": _money(net_driver),
        "net_commission": _money(net_commission),
    }
    return serialized, totals


def _promotion_lines_payload(order: Order) -> list[dict]:
    if not order.promotion:
        return []
    line_rows, fee_info = line_breakdown(order)
    reserved = reserved_line_amounts(order)
    items = []
    for row in line_rows:
        idx = row["index"]
        paid = row["paid"]
        res = reserved.get(idx, _ZERO)
        items.append(
            {
                "index": idx,
                "gross": _money(row["gross"]),
                "discount": _money(row["discount"]),
                "paid": _money(paid),
                "reserved": _money(res),
                "remaining": _money(max(_ZERO, paid - res)),
            }
        )
    if fee_info is not None and fee_info["paid"] > _ZERO:
        paid = fee_info["paid"]
        res = reserved.get("fee", _ZERO)
        items.append(
            {
                "index": "fee",
                "gross": _money(paid),
                "discount": _money(_ZERO),
                "paid": _money(paid),
                "reserved": _money(res),
                "remaining": _money(max(_ZERO, paid - res)),
            }
        )
    return items


@core.endpoint(method="GET", access="platform")
def staff_refunds_list(request):
    """Return filtered, sorted, paginated electronic refunds for finance staff."""
    denial = console_denial(request, "finance")
    if denial is not None:
        return denial

    if set(request.GET.keys()) - _ALLOWED_LIST_PARAMS:
        return _private_error("invalid_query", 400)

    q = _single_param(request.GET, "q")
    reference = _single_param(request.GET, "reference")
    status = _single_param(request.GET, "status")
    currency = _single_param(request.GET, "currency")
    sort_raw = _single_param(request.GET, "sort")
    page_raw = _single_param(request.GET, "page")
    page_size_raw = _single_param(request.GET, "page_size")
    if None in (q, reference, status, currency, sort_raw, page_raw, page_size_raw):
        return _private_error("invalid_query", 400)

    if len(q) > MAX_QUERY_LENGTH or len(reference) > 24:
        return _private_error("invalid_query", 400)
    if status not in _ALLOWED_STATUSES:
        return _private_error("invalid_query", 400)
    if currency and not _CURRENCY_RE.fullmatch(currency):
        return _private_error("invalid_query", 400)
    sort_spec = _SORT_OPTIONS.get(sort_raw)
    if sort_spec is None:
        return _private_error("invalid_query", 400)
    sort_key, order_by = sort_spec

    page = _parse_int(page_raw, default=1, minimum=1, maximum=MAX_PAGE)
    page_size = _parse_int(page_size_raw, default=DEFAULT_PAGE_SIZE, minimum=1, maximum=MAX_PAGE_SIZE)
    if page is None or page_size is None:
        return _private_error("invalid_query", 400)

    reference_norm = reference.upper()
    base_qs = Refund.objects.select_related("attempt__order", "actor")
    if reference_norm:
        base_qs = base_qs.filter(attempt__order__reference=reference_norm)
    if currency:
        base_qs = base_qs.filter(attempt__currency=currency)
    if q:
        q_uuid = _parse_uuid(q)
        cond = Q(attempt__order__reference__icontains=q) | Q(claim__icontains=q)
        if q_uuid is not None:
            cond |= Q(pk=q_uuid)
        base_qs = base_qs.filter(cond)

    counts = base_qs.aggregate(
        completed=Count("pk", filter=Q(status="completed")),
        pending=Count("pk", filter=Q(status="pending")),
        failed=Count("pk", filter=Q(status="failed")),
    )
    summary = {
        "total": counts["completed"] + counts["pending"] + counts["failed"],
        "completed": counts["completed"],
        "pending": counts["pending"],
        "failed": counts["failed"],
    }

    filtered_qs = base_qs.filter(status=status) if status else base_qs
    total_count = summary[status] if status else summary["total"]
    total_pages = max(1, math.ceil(total_count / page_size))
    offset = (page - 1) * page_size
    page_items = list(filtered_qs.order_by(*order_by)[offset : offset + page_size])
    alloc_map = _allocations_by_refund_id(page_items)
    currencies = sorted(
        Refund.objects.order_by()
        .values_list("attempt__currency", flat=True)
        .distinct()
    )

    return _private_json(
        {
            "items": [_serialize_refund(item, alloc_map) for item in page_items],
            "page": page,
            "page_size": page_size,
            "total_count": total_count,
            "total_pages": total_pages,
            "has_next": page < total_pages,
            "has_previous": page > 1,
            "filters": {
                "q": q,
                "reference": reference_norm,
                "status": status,
                "currency": currency,
                "sort": sort_key,
                "page": page,
                "page_size": page_size,
            },
            "currencies": currencies,
            "summary": summary,
            "links": {
                "legacy_console": "/api/v1/staff/console/refunds?legacy=1",
                "ledger": "/api/v1/staff/console/ledger",
                "finance_refunds": "/api/v1/staff/console/finance-refunds",
                "cash_reimbursements": "/api/v1/staff/console/cash-reimbursements",
            },
        }
    )


@core.endpoint(method="GET", access="platform")
def staff_refund_order_detail(request):
    """Return refund eligibility, prior refunds, customer confirmation, and ledger entries for one order."""
    denial = console_denial(request, "finance")
    if denial is not None:
        return denial

    if set(request.GET.keys()) - _ALLOWED_ORDER_PARAMS:
        return _private_error("invalid_query", 400)

    raw_ref = _single_param(request.GET, "reference")
    raw_order_id = _single_param(request.GET, "order_id")
    if raw_ref is None or raw_order_id is None:
        return _private_error("invalid_query", 400)
    if bool(raw_ref) == bool(raw_order_id):
        return _private_error("invalid_query", 400)

    if raw_ref:
        if len(raw_ref) > 24:
            return _private_error("invalid_query", 400)
        order = Order.objects.filter(reference=raw_ref.upper()).first()
    else:
        order_uuid = _parse_uuid(raw_order_id)
        if order_uuid is None:
            return _private_error("invalid_query", 400)
        order = Order.objects.filter(pk=order_uuid).first()

    if order is None:
        return _private_error("order_not_found", 404)

    attempt = order.payment_attempts.filter(status="paid", provider_status="paid").first()
    captured = attempt.amount if attempt else _ZERO
    completed_refunded = _sum(attempt.refunds.filter(status="completed")) if attempt else _ZERO
    reserved_refunded = _sum(attempt.refunds.all()) if attempt else _ZERO
    remaining = max(_remaining(attempt) if attempt else _ZERO, _ZERO)

    if order.payment_method == "cash_on_delivery":
        eligible = False
        ineligible_reason = "cash_on_delivery"
    elif attempt is None:
        eligible = False
        ineligible_reason = "no_captured_payment"
    elif attempt.currency != order.currency:
        eligible = False
        ineligible_reason = "currency_mismatch"
    elif attempt.amount != order.total:
        eligible = False
        ineligible_reason = "amount_mismatch"
    elif remaining <= _ZERO:
        eligible = False
        ineligible_reason = (
            "fully_refunded"
            if completed_refunded >= attempt.amount
            else "reserved_by_open_refunds"
        )
    else:
        eligible = True
        ineligible_reason = None

    refunds = list(
        Refund.objects.filter(attempt__order=order)
        .select_related("attempt__order", "actor")
        .order_by("created_at", "pk")
    )
    alloc_map = _allocations_by_refund_id(refunds)
    ledger_entries, ledger_totals = _serialize_ledger_entries(order)
    promotion = order.promotion or {}

    return _private_json(
        {
            "order_id": str(order.pk),
            "reference": order.reference,
            "restaurant_id": str(order.restaurant_id),
            "restaurant_name": order.restaurant_name,
            "payment_method": order.payment_method,
            "order_status": order.order_status,
            "payment_status": order.payment_status,
            "currency": order.currency,
            "subtotal": _money(order.subtotal),
            "fee": _money(order.fee),
            "discount": _money(order.discount),
            "total": _money(order.total),
            "has_promotion": bool(promotion),
            "promotion_code": promotion.get("code") if promotion else None,
            "eligible": eligible,
            "ineligible_reason": ineligible_reason,
            "attempt": (
                {
                    "id": str(attempt.pk),
                    "amount": _money(attempt.amount),
                    "currency": attempt.currency,
                    "status": attempt.status,
                    "provider_status": attempt.provider_status,
                    "masked_reference": attempt.masked_reference,
                    "net_captured": _money(net_amount(attempt)),
                }
                if attempt
                else None
            ),
            "captured_amount": _money(captured),
            "completed_refunded_amount": _money(completed_refunded),
            "reserved_refunded_amount": _money(reserved_refunded),
            "remaining_refundable": _money(remaining),
            "has_unresolved_refund": any(r.status != "completed" for r in refunds),
            "refunds": [_serialize_refund(r, alloc_map) for r in refunds],
            "customer_returns": electronic_returns(order),
            "ledger_entries": ledger_entries,
            "ledger_totals": ledger_totals,
            "promotion_lines": _promotion_lines_payload(order),
            "links": {
                "legacy_console": f"/api/v1/staff/console/refunds?legacy=1&reference={order.reference}",
                "ledger_order": f"/api/v1/staff/console/ledger?reference={order.reference}",
                "finance_history": f"/api/v1/staff/console/finance-history?order={order.pk}#payments",
                "adjustments_order": f"/api/v1/staff/console/adjustments?reference={order.reference}",
                "finance_refunds": "/api/v1/staff/console/finance-refunds",
                "orders_detail": f"/admin/orders?order_id={order.pk}",
            },
        }
    )


@core.endpoint(("POST",), access="platform")
def staff_refund_issue(request):
    """Issue or idempotently retry an approved electronic refund claim."""
    try:
        with transaction.atomic():
            denial = console_denial(request, "finance")
            if denial is not None:
                return denial

            if request.content_type != "application/json":
                return _private_error("invalid_payload", 400)

            data = request.data
            if set(data.keys()) - _ALLOWED_POST_FIELDS:
                return _private_error("invalid_payload", 400)

            raw_lines = None
            if "line_allocations" in data:
                value = data["line_allocations"]
                if value is not None and not isinstance(value, str):
                    return _private_error("invalid_payload", 400)
                raw_lines = value
                base_data = {k: v for k, v in data.items() if k != "line_allocations"}
            else:
                base_data = data

            if not valid_payment_form(base_data, _FORM_LIMITS):
                return _private_error("invalid_payload", 400)

            amount = parse_cash(data["amount"])
            claim = data["claim"].strip()
            reference = data["reference"].strip()
            reason = data["reason"].strip()
            evidence = data["evidence"].strip()
            if not amount or claim.startswith("auto:"):
                return _private_error("invalid", 400)

            order = Order.objects.select_for_update().filter(reference=reference).first()
            if order is None or order.payment_method == "cash_on_delivery":
                return _private_error("conflict", 409)

            existing = Refund.objects.filter(attempt__order=order, claim=claim).first()
            line_allocations, err = parse_line_allocations(
                raw_lines, order, amount, retry=existing.pk if existing else None
            )
            if err:
                status = 400 if err == "invalid_line_allocations" else 409
                return _private_error(err, status)

            existed_before = existing is not None
            previous_status = existing.status if existing else None
            accepted = issue_refund(
                order,
                request.identity,
                claim,
                amount,
                reason,
                evidence,
                line_allocations=line_allocations,
            )
            if not accepted:
                attempt = order.payment_attempts.filter(
                    status="paid", provider_status="paid"
                ).first()
                if (
                    attempt
                    and attempt.amount == order.total
                    and attempt.currency == order.currency
                    and not Refund.objects.filter(claim=claim).exists()
                    and amount > _remaining(attempt)
                ):
                    return _private_error("excess_amount", 409)
                return _private_error("conflict", 409)

            refund = (
                Refund.objects.select_related("attempt__order", "actor")
                .filter(claim=claim)
                .get()
            )
            alloc_map = _allocations_by_refund_id([refund])
            remaining = max(_ZERO, _remaining(refund.attempt))
            net_cap = net_amount(refund.attempt)
            ledger_entries, _ = _serialize_ledger_entries(order)
            customer_returns = electronic_returns(order)
    except IntegrityError:
        return _private_error("conflict", 409)
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) not in _CONFLICT_SQLSTATES:
            raise
        return _private_error("conflict", 409)

    return _private_json(
        {
            "refund": _serialize_refund(refund, alloc_map),
            "replayed": existed_before,
            "previous_status": previous_status,
            "order_payment_status": order.payment_status,
            "currency": order.currency,
            "remaining_refundable": _money(remaining),
            "net_captured": _money(net_cap),
            "customer_returns": customer_returns,
            "ledger_entries": ledger_entries,
        }
    )


urlpatterns = [
    path("staff/refunds", staff_refunds_list),
    path("staff/refunds/order", staff_refund_order_detail),
    path("staff/refunds/issue", staff_refund_issue),
]
