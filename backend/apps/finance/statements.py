"""Restaurant-scoped owner/manager earnings statements (UTC [start, end), single currency)."""

import csv
import io
import re
from datetime import UTC, datetime
from decimal import Decimal
from urllib.parse import urlencode
from uuid import UUID

from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import F
from django.db.models.functions import Coalesce
from django.http import HttpResponse, JsonResponse
from django.urls import path
from django.utils import timezone

from apps.accounts import core
from apps.accounts.console import render_console
from apps.orders.models import (
    CashReimbursement,
    Order,
    PaymentAttempt,
    PaymentEvent,
    Refund,
)

from .dates import as_utc
from .ledger import LedgerEntry, LedgerEntryKind, OrderClearance, payout_eligibility
from .terms import ZERO

_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_FILENAME_SAFE_RE = re.compile(r"[^A-Za-z0-9._-]+")
_CSV_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")
_CSV_COLUMNS = (
    "row_type",
    "posted_at_utc",
    "order_id",
    "order_reference",
    "entry_reference",
    "kind",
    "currency",
    "payment_method",
    "gross_sales",
    "discount_restaurant",
    "discount_platform",
    "fee_restaurant",
    "fee_platform",
    "fee_driver",
    "commission",
    "commission_memo",
    "refunds",
    "adjustments",
    "restaurant_net",
    "held_amount",
    "net_payable",
    "cash",
    "processor",
    "platform",
    "driver_amount",
    "payout_eligible",
    "hold_reason",
    "unposted_total",
    "original_entry_id",
)
_ALLOWED_PARAMS = frozenset(
    {
        "grant_id",
        "start",
        "end",
        "currency",
        "format",
        "page",
        "order_id",
        "reference",
        "restaurant_id",
        "legacy",
    }
)


_KIND_LABELS = {
    LedgerEntryKind.SALE: ("Sale", "بيع"),
    LedgerEntryKind.REFUND: ("Refund", "استرداد"),
    LedgerEntryKind.ADJUSTMENT: ("Adjustment", "تسوية"),
}
_HOLD_LABELS = {
    "not_delivered": ("Not delivered", "لم يتم التسليم"),
    "missing_snapshot": ("Terms snapshot missing", "لقطة الشروط مفقودة"),
    "no_approved_terms": ("No approved terms", "لا توجد شروط معتمدة"),
    "payout_evidence_missing": ("Payout evidence missing", "إثبات التحويل مفقود"),
    "clearance_missing": ("Clearance missing", "سجل التحقق مفقود"),
    "disputed": ("Disputed", "متنازع عليه"),
    "cash_unverified": ("Cash unverified", "النقد غير متحقق"),
    "provider_unverified": ("Provider unverified", "الدفع الإلكتروني غير متحقق"),
    "ledger_unposted": ("Ledger entry unposted", "قيد الدفتر غير مرحّل"),
}


def _query(grant_id, **items) -> str:
    data = {"grant_id": str(grant_id)}
    data.update({k: str(v) for k, v in items.items() if v not in (None, "")})
    return urlencode(data)


def _money(value: Decimal | None) -> str:
    return format(ZERO if value is None else value, ".2f")


def _single(params, key: str) -> tuple[str, bool]:
    values = params.getlist(key)
    if len(values) > 1:
        return "", False
    return (values[0] if values else ""), True


def _parse_uuid(raw: str) -> UUID | None:
    try:
        return UUID(raw)
    except ValueError:
        return None


def _parse_utc_datetime(raw: str) -> datetime | None:
    if _DATE_RE.fullmatch(raw):
        try:
            return datetime.strptime(raw, "%Y-%m-%d").replace(tzinfo=UTC)
        except ValueError:
            return None
    text = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    if dt.tzinfo is None or dt.utcoffset() is None:
        return None
    return as_utc(dt)


def _default_window() -> tuple[datetime, datetime]:
    now = timezone.now().astimezone(UTC)
    start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    if start.month == 12:
        end = start.replace(year=start.year + 1, month=1)
    else:
        end = start.replace(month=start.month + 1)
    return start, end


def _parse_params(params):
    if set(params) - _ALLOWED_PARAMS:
        return None, "invalid"
    parsed = {}
    for key in _ALLOWED_PARAMS - {"grant_id"}:
        value, ok = _single(params, key)
        if not ok or "\x00" in value:
            return None, "invalid"
        parsed[key] = value.strip()

    if parsed["format"] not in ("", "html", "json", "csv"):
        return None, "invalid"
    if "legacy" in params and parsed["legacy"] != "1":
        return None, "invalid"

    if parsed["page"]:
        if (
            not parsed["page"].isascii()
            or not parsed["page"].isdigit()
            or len(parsed["page"]) > 9
            or int(parsed["page"]) < 1
        ):
            return None, "invalid"
        parsed["page_num"] = int(parsed["page"])
    else:
        parsed["page_num"] = 1

    if parsed["restaurant_id"]:
        parsed["restaurant_uuid"] = _parse_uuid(parsed["restaurant_id"])
        if parsed["restaurant_uuid"] is None:
            return None, "invalid"
    else:
        parsed["restaurant_uuid"] = None

    if parsed["order_id"]:
        parsed["order_uuid"] = _parse_uuid(parsed["order_id"])
        if parsed["order_uuid"] is None:
            return None, "invalid"
    else:
        parsed["order_uuid"] = None

    if len(parsed["reference"]) > 24:
        return None, "invalid"
    parsed["reference"] = parsed["reference"].upper()

    if parsed["currency"] and not _CURRENCY_RE.fullmatch(parsed["currency"]):
        return None, "invalid"

    if bool(parsed["start"]) != bool(parsed["end"]):
        return None, "invalid"
    if parsed["start"]:
        start_dt = _parse_utc_datetime(parsed["start"])
        end_dt = _parse_utc_datetime(parsed["end"])
        if start_dt is None or end_dt is None or end_dt <= start_dt:
            return None, "invalid"
        parsed["start_dt"] = start_dt
        parsed["end_dt"] = end_dt
    else:
        parsed["start_dt"], parsed["end_dt"] = _default_window()

    return parsed, None


def _available_currencies(restaurant_id) -> list[str]:
    entry_currencies = set(
        LedgerEntry.objects.filter(order__restaurant_id=restaurant_id)
        .values_list("currency", flat=True)
        .distinct()
    )
    order_currencies = set(
        Order.objects.filter(restaurant_id=restaurant_id, order_status="delivered")
        .values_list("currency", flat=True)
        .distinct()
    )
    return sorted((entry_currencies | order_currencies) or set(settings.CATALOG_CURRENCIES))


def _row_from_entry(entry: LedgerEntry, *, clearance, sale_entry) -> dict:
    order = entry.order
    eligible, hold_reason = payout_eligibility(order, clearance=clearance, sale_entry=sale_entry)
    try:
        snapshot = order.terms_snapshot
    except ObjectDoesNotExist:
        snapshot = None

    if entry.kind == LedgerEntryKind.SALE:
        if snapshot is not None and snapshot.settlement_eligible:
            gross_sales = snapshot.subtotal
            discount_restaurant = snapshot.discount_restaurant_amount or ZERO
            discount_platform = snapshot.discount_platform_amount or ZERO
            fee_restaurant = snapshot.fee_restaurant_amount or ZERO
            fee_platform = snapshot.fee_platform_amount or ZERO
            fee_driver = snapshot.fee_driver_amount or ZERO
        else:
            gross_sales = order.subtotal
            discount_restaurant = ZERO
            discount_platform = ZERO
            fee_restaurant = ZERO
            fee_platform = ZERO
            fee_driver = entry.driver_amount
        commission = entry.commission
        refunds = ZERO
        adjustments = ZERO
    else:
        gross_sales = ZERO
        discount_restaurant = ZERO
        discount_platform = ZERO
        fee_restaurant = ZERO
        fee_platform = ZERO
        fee_driver = ZERO
        commission = ZERO
        refunds = entry.restaurant if entry.kind == LedgerEntryKind.REFUND else ZERO
        adjustments = entry.restaurant if entry.kind == LedgerEntryKind.ADJUSTMENT else ZERO

    held_amount = ZERO if eligible else entry.restaurant
    net_payable = entry.restaurant if eligible else ZERO

    return {
        "row_type": "entry",
        "id": str(entry.id),
        "order_id": str(order.pk),
        "order_reference": order.reference,
        "entry_reference": str(entry.id),
        "original_id": str(entry.original_id) if entry.original_id else None,
        "kind": entry.kind,
        "currency": entry.currency,
        "payment_method": order.payment_method,
        "posted_at": entry.posted_at.astimezone(UTC).isoformat(),
        "gross_sales": gross_sales,
        "discount_restaurant": discount_restaurant,
        "discount_platform": discount_platform,
        "fee_restaurant": fee_restaurant,
        "fee_platform": fee_platform,
        "fee_driver": fee_driver,
        "commission": commission,
        "commission_memo": entry.commission,
        "refunds": refunds,
        "adjustments": adjustments,
        "restaurant_net": entry.restaurant,
        "held_amount": held_amount,
        "net_payable": net_payable,
        "cash": entry.cash,
        "processor": entry.processor,
        "platform": entry.platform,
        "driver_amount": entry.driver_amount,
        "payout_eligible": eligible,
        "hold_reason": hold_reason,
    }


def _serialize_row(row: dict) -> dict:
    return {
        "id": row["id"],
        "order_id": row["order_id"],
        "order_reference": row["order_reference"],
        "entry_reference": row["entry_reference"],
        "original_id": row["original_id"],
        "kind": row["kind"],
        "currency": row["currency"],
        "payment_method": row["payment_method"],
        "posted_at": row["posted_at"],
        "gross_sales": _money(row["gross_sales"]),
        "discount_restaurant": _money(row["discount_restaurant"]),
        "discount_platform": _money(row["discount_platform"]),
        "fee_restaurant": _money(row["fee_restaurant"]),
        "fee_platform": _money(row["fee_platform"]),
        "fee_driver": _money(row["fee_driver"]),
        "commission": _money(row["commission"]),
        "commission_memo": _money(row["commission_memo"]),
        "refunds": _money(row["refunds"]),
        "adjustments": _money(row["adjustments"]),
        "restaurant_net": _money(row["restaurant_net"]),
        "held_amount": _money(row["held_amount"]),
        "net_payable": _money(row["net_payable"]),
        "cash": _money(row["cash"]),
        "processor": _money(row["processor"]),
        "platform": _money(row["platform"]),
        "driver_amount": _money(row["driver_amount"]),
        "payout_eligible": row["payout_eligible"],
        "hold_reason": row["hold_reason"],
    }


def _unposted_held_row(order: Order) -> dict:
    try:
        clearance = order.clearance
    except ObjectDoesNotExist:
        clearance = None
    try:
        proof = order.trip.proof
    except ObjectDoesNotExist:
        proof = None
    _, hold_reason = payout_eligibility(order, clearance=clearance, sale_entry=None)
    delivered_at = proof.created_at if proof is not None else order.updated_at
    cash_collected = proof.cash_collected if proof is not None else None
    processor_funds = order.total if order.payment_method != "cash_on_delivery" else ZERO
    return {
        "order_id": str(order.pk),
        "order_reference": order.reference,
        "currency": order.currency,
        "payment_method": order.payment_method,
        "delivered_at": delivered_at.astimezone(UTC).isoformat(),
        "total": order.total,
        "cash_collected": cash_collected,
        "processor_funds": processor_funds,
        "hold_reason": hold_reason,
    }


def _serialize_unposted_held(item: dict) -> dict:
    return {
        "order_id": item["order_id"],
        "order_reference": item["order_reference"],
        "currency": item["currency"],
        "payment_method": item["payment_method"],
        "delivered_at": item["delivered_at"],
        "total": _money(item["total"]),
        "cash_collected": (
            _money(item["cash_collected"]) if item["cash_collected"] is not None else None
        ),
        "processor_funds": _money(item["processor_funds"]),
        "payout_eligible": False,
        "hold_reason": item["hold_reason"],
    }


def _compute_totals(rows: list[dict], unposted_held: list[dict] = ()) -> dict:
    def total(field: str) -> Decimal:
        return sum((row[field] for row in rows), ZERO)

    gross_sales = total("gross_sales")
    discount_restaurant = total("discount_restaurant")
    discount_platform = total("discount_platform")
    fee_restaurant = total("fee_restaurant")
    fee_platform = total("fee_platform")
    fee_driver = total("fee_driver")
    commissions = total("commission")
    net_commissions = total("commission_memo")
    unposted_total = sum((item["total"] for item in unposted_held), ZERO)
    return {
        "gross_sales": _money(gross_sales),
        "discount_restaurant": _money(discount_restaurant),
        "discount_platform": _money(discount_platform),
        "discounts_total": _money(discount_restaurant + discount_platform),
        "fee_restaurant": _money(fee_restaurant),
        "fee_platform": _money(fee_platform),
        "fee_driver": _money(fee_driver),
        "fees_total": _money(fee_restaurant + fee_platform + fee_driver),
        "commissions": _money(commissions),
        "commission_adjustments": _money(net_commissions - commissions),
        "net_commissions": _money(net_commissions),
        "refunds": _money(total("refunds")),
        "adjustments": _money(total("adjustments")),
        "net_total": _money(total("restaurant_net")),
        "held_amount": _money(total("held_amount")),
        "net_payable": _money(total("net_payable")),
        "unposted_held_total": _money(unposted_total),
        "cash": _money(total("cash")),
        "processor": _money(total("processor")),
        "platform": _money(total("platform")),
        "driver_amount": _money(total("driver_amount")),
        "entry_count": len(rows),
        "unposted_held_count": len(unposted_held),
    }


def _build_entry_rows(entries: list[LedgerEntry]) -> list[dict]:
    if not entries:
        return []
    order_ids = {entry.order_id for entry in entries}
    sale_by_order = {
        entry.order_id: entry for entry in entries if entry.kind == LedgerEntryKind.SALE
    }
    missing_sales = order_ids - set(sale_by_order)
    if missing_sales:
        for sale in LedgerEntry.objects.filter(
            order_id__in=missing_sales, kind=LedgerEntryKind.SALE
        ):
            sale_by_order[sale.order_id] = sale
    clearances = {
        clearance.order_id: clearance
        for clearance in OrderClearance.objects.filter(order_id__in=order_ids)
    }
    return [
        _row_from_entry(
            entry,
            clearance=clearances.get(entry.order_id),
            sale_entry=sale_by_order.get(entry.order_id),
        )
        for entry in entries
    ]


def _csv_text(value: str) -> str:
    if value and value.startswith(_CSV_FORMULA_PREFIXES):
        return "'" + value
    return value


def _safe_filename(name: str) -> str:
    return _FILENAME_SAFE_RE.sub("-", name).strip("-") or "statement"


def _csv_response(
    rows: list[dict], unposted_held: list[dict], totals: dict, filename: str, currency: str
):
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=_CSV_COLUMNS, lineterminator="\n")
    writer.writeheader()
    for row in rows:
        writer.writerow(
            {
                "row_type": "entry",
                "posted_at_utc": row["posted_at"],
                "order_id": row["order_id"],
                "order_reference": _csv_text(row["order_reference"]),
                "entry_reference": _csv_text(row["entry_reference"]),
                "kind": row["kind"],
                "currency": row["currency"],
                "payment_method": row["payment_method"],
                "gross_sales": _money(row["gross_sales"]),
                "discount_restaurant": _money(row["discount_restaurant"]),
                "discount_platform": _money(row["discount_platform"]),
                "fee_restaurant": _money(row["fee_restaurant"]),
                "fee_platform": _money(row["fee_platform"]),
                "fee_driver": _money(row["fee_driver"]),
                "commission": _money(row["commission"]),
                "commission_memo": _money(row["commission_memo"]),
                "refunds": _money(row["refunds"]),
                "adjustments": _money(row["adjustments"]),
                "restaurant_net": _money(row["restaurant_net"]),
                "held_amount": _money(row["held_amount"]),
                "net_payable": _money(row["net_payable"]),
                "cash": _money(row["cash"]),
                "processor": _money(row["processor"]),
                "platform": _money(row["platform"]),
                "driver_amount": _money(row["driver_amount"]),
                "payout_eligible": "true" if row["payout_eligible"] else "false",
                "hold_reason": _csv_text(row["hold_reason"]),
                "unposted_total": _money(ZERO),
                "original_entry_id": row["original_id"] or "",
            }
        )
    for item in unposted_held:
        writer.writerow(
            {
                "row_type": "unposted_held",
                "posted_at_utc": item["delivered_at"],
                "order_id": item["order_id"],
                "order_reference": _csv_text(item["order_reference"]),
                "entry_reference": "",
                "kind": "held_unposted",
                "currency": item["currency"],
                "payment_method": item["payment_method"],
                "gross_sales": _money(ZERO),
                "discount_restaurant": _money(ZERO),
                "discount_platform": _money(ZERO),
                "fee_restaurant": _money(ZERO),
                "fee_platform": _money(ZERO),
                "fee_driver": _money(ZERO),
                "commission": _money(ZERO),
                "commission_memo": _money(ZERO),
                "refunds": _money(ZERO),
                "adjustments": _money(ZERO),
                "restaurant_net": _money(ZERO),
                "held_amount": _money(ZERO),
                "net_payable": _money(ZERO),
                "cash": _money(item["cash_collected"])
                if item["cash_collected"] is not None
                else _money(ZERO),
                "processor": _money(item["processor_funds"]),
                "platform": _money(ZERO),
                "driver_amount": _money(ZERO),
                "payout_eligible": "false",
                "hold_reason": _csv_text(item["hold_reason"]),
                "unposted_total": _money(item["total"]),
                "original_entry_id": "",
            }
        )
    writer.writerow(
        {
            "row_type": "total",
            "posted_at_utc": "",
            "order_id": "",
            "order_reference": "",
            "entry_reference": "",
            "kind": "summary",
            "currency": currency,
            "payment_method": "",
            "gross_sales": totals["gross_sales"],
            "discount_restaurant": totals["discount_restaurant"],
            "discount_platform": totals["discount_platform"],
            "fee_restaurant": totals["fee_restaurant"],
            "fee_platform": totals["fee_platform"],
            "fee_driver": totals["fee_driver"],
            "commission": totals["commissions"],
            "commission_memo": totals["net_commissions"],
            "refunds": totals["refunds"],
            "adjustments": totals["adjustments"],
            "restaurant_net": totals["net_total"],
            "held_amount": totals["held_amount"],
            "net_payable": totals["net_payable"],
            "cash": totals["cash"],
            "processor": totals["processor"],
            "platform": totals["platform"],
            "driver_amount": totals["driver_amount"],
            "payout_eligible": "",
            "hold_reason": "",
            "unposted_total": totals["unposted_held_total"],
            "original_entry_id": "",
        }
    )
    response = HttpResponse(buffer.getvalue(), content_type="text/csv; charset=utf-8")
    response["Content-Disposition"] = f'attachment; filename="{_safe_filename(filename)}.csv"'
    response["X-Content-Type-Options"] = "nosniff"
    return response


def _serialize_order_snapshot(order: Order) -> dict | None:
    try:
        snapshot = order.terms_snapshot
    except ObjectDoesNotExist:
        return None
    return {
        "currency": snapshot.currency,
        "settlement_eligible": snapshot.settlement_eligible,
        "ineligible_reason": snapshot.ineligible_reason,
        "commission_basis": snapshot.commission_basis,
        "commission_rate_percent": (
            format(snapshot.commission_rate_percent, ".4f")
            if snapshot.commission_rate_percent is not None
            else None
        ),
        "delivery_responsibility": snapshot.delivery_responsibility,
        "effective_delivery_owner": snapshot.effective_delivery_owner,
        "fee_allocation": snapshot.fee_allocation,
        "discount_funding": snapshot.discount_funding,
        "discount_platform_share_percent": (
            format(snapshot.discount_platform_share_percent, ".4f")
            if snapshot.discount_platform_share_percent is not None
            else None
        ),
        "rounding_policy": snapshot.rounding_policy,
        "subtotal": _money(snapshot.subtotal),
        "fee": _money(snapshot.fee),
        "discount": _money(snapshot.discount),
        "total": _money(snapshot.total),
        "commission_basis_amount": (
            _money(snapshot.commission_basis_amount)
            if snapshot.commission_basis_amount is not None
            else None
        ),
        "platform_commission": (
            _money(snapshot.platform_commission)
            if snapshot.platform_commission is not None
            else None
        ),
        "restaurant_merchandise_net": (
            _money(snapshot.restaurant_merchandise_net)
            if snapshot.restaurant_merchandise_net is not None
            else None
        ),
        "fee_platform_amount": (
            _money(snapshot.fee_platform_amount)
            if snapshot.fee_platform_amount is not None
            else None
        ),
        "fee_restaurant_amount": (
            _money(snapshot.fee_restaurant_amount)
            if snapshot.fee_restaurant_amount is not None
            else None
        ),
        "fee_driver_amount": (
            _money(snapshot.fee_driver_amount) if snapshot.fee_driver_amount is not None else None
        ),
        "discount_platform_amount": (
            _money(snapshot.discount_platform_amount)
            if snapshot.discount_platform_amount is not None
            else None
        ),
        "discount_restaurant_amount": (
            _money(snapshot.discount_restaurant_amount)
            if snapshot.discount_restaurant_amount is not None
            else None
        ),
        "restaurant_net_amount": (
            _money(snapshot.restaurant_net_amount)
            if snapshot.restaurant_net_amount is not None
            else None
        ),
        "platform_net_amount": (
            _money(snapshot.platform_net_amount)
            if snapshot.platform_net_amount is not None
            else None
        ),
        "promotion": order.promotion or {},
        "captured_at": snapshot.captured_at.astimezone(UTC).isoformat(),
    }


def _order_detail_response(request, restaurant, parsed):
    grant_id = request.login_session.grant_id
    qs = Order.objects.filter(restaurant_id=restaurant.pk).select_related(
        "terms_snapshot", "clearance", "trip__proof"
    )
    if parsed["order_uuid"] is not None:
        qs = qs.filter(pk=parsed["order_uuid"])
    if parsed["reference"]:
        qs = qs.filter(reference=parsed["reference"])
    if parsed["currency"]:
        qs = qs.filter(currency=parsed["currency"])
    order = qs.first()
    if order is None:
        return core.error("not_found", 404)

    entries = list(
        LedgerEntry.objects.filter(order=order)
        .select_related("order", "order__terms_snapshot")
        .order_by("posted_at", "id")
    )
    start, end = parsed["start_dt"], parsed["end_dt"]
    rows = _build_entry_rows([entry for entry in entries if start <= entry.posted_at < end])
    sale_entry = next((entry for entry in entries if entry.kind == LedgerEntryKind.SALE), None)
    try:
        clearance = order.clearance
    except ObjectDoesNotExist:
        clearance = None
    eligible, hold_reason = payout_eligibility(order, clearance=clearance, sale_entry=sale_entry)
    try:
        proof = order.trip.proof
    except ObjectDoesNotExist:
        proof = None

    unposted_held = []
    delivery_time = proof.created_at if proof is not None else order.updated_at
    if order.order_status == "delivered" and sale_entry is None and start <= delivery_time < end:
        unposted_held.append(_unposted_held_row(order))
    totals = _compute_totals(rows, unposted_held)
    if parsed["format"] == "csv":
        return _csv_response(
            rows,
            unposted_held,
            totals,
            f"statement-{restaurant.slug}-{order.reference}",
            order.currency,
        )

    timeline = [
        {
            "event_type": event.event_type,
            "from_status": event.from_status,
            "to_status": event.to_status,
            "actor_role": event.actor_role,
            "created_at": event.created_at.astimezone(UTC).isoformat(),
        }
        for event in order.events.order_by("created_at", "id")
    ]
    attempts = [
        {
            "method": attempt.method,
            "amount": _money(attempt.amount),
            "currency": attempt.currency,
            "status": attempt.status,
            "provider_status": attempt.provider_status,
            "created_at": attempt.created_at.astimezone(UTC).isoformat(),
        }
        for attempt in PaymentAttempt.objects.filter(order=order).order_by("created_at", "id")
    ]
    events = [
        {
            "kind": event.kind,
            "outcome": event.outcome,
            "needs_review": event.needs_review,
            "created_at": event.created_at.astimezone(UTC).isoformat(),
        }
        for event in PaymentEvent.objects.filter(attempt__order=order).order_by("created_at", "id")
    ]
    refunds = [
        {
            "amount": _money(refund.amount),
            "status": refund.status,
            "provider_status": refund.provider_status,
            "created_at": refund.created_at.astimezone(UTC).isoformat(),
            "updated_at": refund.updated_at.astimezone(UTC).isoformat(),
        }
        for refund in Refund.objects.filter(attempt__order=order).order_by("created_at", "id")
    ]
    reimbursements = [
        {
            "amount": _money(item.amount),
            "status": item.status,
            "created_at": item.created_at.astimezone(UTC).isoformat(),
            "events": [
                {
                    "status": ev.status,
                    "created_at": ev.created_at.astimezone(UTC).isoformat(),
                }
                for ev in item.events.order_by("created_at", "id")
            ],
        }
        for item in CashReimbursement.objects.filter(order=order)
        .prefetch_related("events")
        .order_by("created_at", "id")
    ]
    payment_history = {
        "attempts": attempts,
        "events": events,
        "refunds": refunds,
        "cash_reimbursements": reimbursements,
        "delivery_proof": (
            {
                "cash_collected": (
                    _money(proof.cash_collected) if proof.cash_collected is not None else None
                ),
                "currency": proof.currency,
                "created_at": proof.created_at.astimezone(UTC).isoformat(),
            }
            if proof is not None
            else None
        ),
    }

    serialized_rows = [_serialize_row(row) for row in rows]
    serialized_held = [_serialize_unposted_held(item) for item in unposted_held]
    period_params = {
        "start": parsed["start"] or parsed["start_dt"].date().isoformat(),
        "end": parsed["end"] or parsed["end_dt"].date().isoformat(),
        "currency": order.currency,
    }
    detail_params = {**period_params, "order_id": str(order.pk)}
    links = {
        "back": _query(grant_id, **period_params),
        "json": _query(grant_id, **detail_params, format="json"),
        "csv": _query(grant_id, **detail_params, format="csv"),
    }
    restaurant_data = {
        "id": str(restaurant.pk),
        "slug": restaurant.slug,
        "name_en": restaurant.name_en,
        "name_ar": restaurant.name_ar,
    }
    order_data = {
        "id": str(order.pk),
        "reference": order.reference,
        "order_status": order.order_status,
        "delivery_status": order.delivery_status,
        "payment_status": order.payment_status,
        "payment_method": order.payment_method,
        "fulfillment_mode": order.fulfillment_mode,
        "currency": order.currency,
        "subtotal": _money(order.subtotal),
        "fee": _money(order.fee),
        "discount": _money(order.discount),
        "total": _money(order.total),
        **({"promotion_code": order.promotion["code"]} if order.promotion else {}),
        "created_at": order.created_at.astimezone(UTC).isoformat(),
        "updated_at": order.updated_at.astimezone(UTC).isoformat(),
    }
    snapshot_data = _serialize_order_snapshot(order)
    clearance_data = {
        "cash_verified": clearance.cash_verified if clearance is not None else False,
        "provider_verified": clearance.provider_verified if clearance is not None else False,
        "disputed": clearance.disputed if clearance is not None else False,
        "payout_eligible": eligible,
        "hold_reason": hold_reason,
    }

    if parsed["format"] == "json":
        return JsonResponse(
            {
                "restaurant": restaurant_data,
                "period": {
                    "start": parsed["start_dt"].isoformat(),
                    "end": parsed["end_dt"].isoformat(),
                    "timezone": "UTC",
                    "cutoff": "[start, end)",
                },
                "currency": order.currency,
                "order": order_data,
                "terms_snapshot": snapshot_data,
                "clearance": clearance_data,
                "totals": totals,
                "entries": serialized_rows,
                "unposted_held_orders": serialized_held,
                "order_timeline": timeline,
                "payment_history": payment_history,
                "links": {k: f"/api/v1/workspace/statements?{v}" for k, v in links.items()},
            }
        )

    if parsed["legacy"] == "1":
        links["back"] = _query(grant_id, **period_params, legacy="1")
    locale = 0 if request.identity.language == "en" else 1
    for item in serialized_rows:
        item["kind_label"] = _KIND_LABELS[item["kind"]][locale]
    hold_label = (
        _HOLD_LABELS.get(hold_reason, (hold_reason, hold_reason))[locale] if hold_reason else ""
    )
    return render_console(
        request,
        "finance/statements.html",
        {
            "mode": "detail",
            "restaurant": restaurant_data,
            "order": order_data,
            "terms_snapshot": snapshot_data,
            "clearance": clearance_data,
            "hold_label": hold_label,
            "totals": totals,
            "entries": serialized_rows,
            "order_timeline": timeline,
            "payment_history": payment_history,
            "links": links,
        },
    )


@core.endpoint(method="GET", access="restaurant")
@transaction.atomic
def statements(request):
    denied = core.require_scope(request, "manager")
    if denied is not None:
        return denied

    parsed, err = _parse_params(request.GET)
    if err is not None:
        return core.error(err, 400)

    restaurant = request.login_session.grant.restaurant
    grant_id = request.login_session.grant_id
    if parsed["restaurant_uuid"] is not None and parsed["restaurant_uuid"] != restaurant.pk:
        return core.error("forbidden", 403)

    if parsed["order_uuid"] is not None or parsed["reference"]:
        return _order_detail_response(request, restaurant, parsed)

    available = _available_currencies(restaurant.pk)
    currency = parsed["currency"] or ("ILS" if "ILS" in available else available[0])
    start_dt = parsed["start_dt"]
    end_dt = parsed["end_dt"]

    entries = list(
        LedgerEntry.objects.filter(
            order__restaurant_id=restaurant.pk,
            currency=currency,
            posted_at__gte=start_dt,
            posted_at__lt=end_dt,
        )
        .select_related("order", "order__terms_snapshot")
        .order_by("posted_at", "id")
    )
    rows = _build_entry_rows(entries)
    unposted_qs = (
        Order.objects.filter(
            restaurant_id=restaurant.pk,
            order_status="delivered",
            currency=currency,
        )
        .exclude(ledger_entries__kind=LedgerEntryKind.SALE)
        .annotate(delivered_at=Coalesce(F("trip__proof__created_at"), F("updated_at")))
        .filter(delivered_at__gte=start_dt, delivered_at__lt=end_dt)
        .select_related("terms_snapshot", "clearance", "trip__proof")
        .order_by("delivered_at", "id")
    )
    unposted_held = [_unposted_held_row(order) for order in unposted_qs]
    totals = _compute_totals(rows, unposted_held)
    if parsed["format"] == "csv":
        start_label = start_dt.date().isoformat()
        end_label = end_dt.date().isoformat()
        return _csv_response(
            rows,
            unposted_held,
            totals,
            f"statement-{restaurant.slug}-{currency}-{start_label}-{end_label}",
            currency,
        )
    page = Paginator(rows, 100).get_page(parsed["page_num"])
    serialized_rows = [_serialize_row(row) for row in page.object_list]
    serialized_held = [_serialize_unposted_held(item) for item in unposted_held]
    start_input = parsed["start"] or start_dt.date().isoformat()
    end_input = parsed["end"] or end_dt.date().isoformat()
    period_params = {"start": start_input, "end": end_input, "currency": currency}
    links = {
        "html": _query(grant_id, **period_params),
        "json": _query(grant_id, **period_params, format="json"),
        "csv": _query(grant_id, **period_params, format="csv"),
    }
    restaurant_data = {
        "id": str(restaurant.pk),
        "slug": restaurant.slug,
        "name_en": restaurant.name_en,
        "name_ar": restaurant.name_ar,
    }
    period_data = {
        "start": start_dt.isoformat(),
        "end": end_dt.isoformat(),
        "timezone": "UTC",
        "cutoff": "[start, end)",
    }

    if parsed["format"] == "json":
        return JsonResponse(
            {
                "restaurant": restaurant_data,
                "period": period_data,
                "currency": currency,
                "available_currencies": available,
                "totals": totals,
                "rows": serialized_rows,
                "unposted_held_orders": serialized_held,
                "page": page.number,
                "has_next": page.has_next(),
                "has_previous": page.has_previous(),
                "links": {k: f"/api/v1/workspace/statements?{v}" for k, v in links.items()},
            }
        )

    html_extra = {"legacy": "1"} if parsed["legacy"] == "1" else {}
    if html_extra:
        links["html"] = _query(grant_id, **period_params, **html_extra)
    locale = 0 if request.identity.language == "en" else 1
    for item in serialized_rows:
        item["kind_label"] = _KIND_LABELS[item["kind"]][locale]
        item["hold_label"] = (
            _HOLD_LABELS.get(item["hold_reason"], (item["hold_reason"], item["hold_reason"]))[
                locale
            ]
            if item["hold_reason"]
            else ""
        )
        item["detail_query"] = _query(
            grant_id, **period_params, order_id=item["order_id"], **html_extra
        )
    for item in serialized_held:
        item["hold_label"] = _HOLD_LABELS.get(
            item["hold_reason"], (item["hold_reason"], item["hold_reason"])
        )[locale]
        item["detail_query"] = _query(
            grant_id, **period_params, order_id=item["order_id"], **html_extra
        )

    return render_console(
        request,
        "finance/statements.html",
        {
            "mode": "list",
            "restaurant": restaurant_data,
            "period": period_data,
            "start_input": start_input,
            "end_input": end_input,
            "currency": currency,
            "available_currencies": available,
            "totals": totals,
            "rows": serialized_rows,
            "unposted_held_orders": serialized_held,
            "page": page,
            "links": links,
            "prev_query": _query(
                grant_id, **period_params, page=page.previous_page_number(), **html_extra
            )
            if page.has_previous()
            else "",
            "next_query": _query(
                grant_id, **period_params, page=page.next_page_number(), **html_extra
            )
            if page.has_next()
            else "",
        },
    )


urlpatterns = [path("workspace/statements", statements)]
