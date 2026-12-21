"""Platform admin restaurant performance report and scoped drill-down."""

import re
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from urllib.parse import urlencode
from uuid import UUID

from django.conf import settings
from django.core.exceptions import ObjectDoesNotExist
from django.db import transaction
from django.db.models import F, OuterRef, Subquery, Sum
from django.db.models.functions import Coalesce
from django.http import JsonResponse
from django.urls import path
from django.utils import timezone

from apps.accounts import core
from apps.accounts.console import console_denial, render_console
from apps.catalog.models import Restaurant
from apps.orders.models import (
    DeliveryProof,
    Order,
    OrderEvent,
    PaymentAttempt,
    PaymentEvent,
    Refund,
)

from .dates import as_utc
from .ledger import LedgerEntry, LedgerEntryKind, order_links, payout_eligibility
from .terms import ZERO

PERFORMANCE_PATH = "/api/v1/staff/console/performance"

_EXCEPTION_LABELS = {
    "unposted_delivered": ("Unposted delivery", "توصيل غير مرحّل"),
    "held_ledger_entry": ("Held entry", "قيد معلّق"),
    "payment_review": ("Payment review", "مراجعة دفع"),
    "failed_delivery": ("Failed delivery", "توصيل فاشل"),
    "amount_mismatch": ("Amount mismatch", "فارق في المبلغ"),
    "ledger_imbalance": ("Ledger imbalance", "عدم توازن الدفتر"),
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
    "needs_review": ("Needs provider review", "بحاجة لمراجعة المزود"),
    "sale_order_mismatch": ("Sale/order mismatch", "عدم تطابق البيع مع الطلب"),
    "unbalanced_entry": ("Unbalanced entry", "قيد غير متوازن"),
}

_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_QUERY_KEYS = (
    "start",
    "end",
    "currency",
    "restaurant_id",
    "order_id",
    "reference",
    "format",
    "page",
)

_DECIMAL_FIELDS = (
    "gross_sales",
    "merchandise_subtotal",
    "delivery_fees",
    "discounts",
    "cancellation_amount",
    "failed_amount",
    "posted_sales_order_total",
    "unposted_held_amount",
    "sale_entries_total",
    "refunds",
    "adjustments",
    "cash",
    "processor",
    "restaurant_payable",
    "platform_revenue",
    "driver_earnings",
    "commission",
    "eligible_restaurant_amount",
    "held_amount",
    "paid_out",
)
_COUNT_FIELDS = (
    "delivered_order_count",
    "posted_sales_count",
    "unposted_delivered_count",
    "cancellation_count",
    "failed_order_count",
    "payment_review_count",
    "entry_count",
    "held_entry_count",
    "amount_mismatch_count",
    "ledger_imbalance_count",
)


def _money_str(value):
    return format(value if value is not None else ZERO, ".2f")


def _single(params, key):
    values = params.getlist(key)
    if len(values) > 1:
        return None, False
    return (values[0] if values else ""), True


def _parse_uuid(raw):
    try:
        return UUID(raw)
    except ValueError:
        return None


def _parse_utc_boundary(raw):
    text = raw.strip()
    if _DATE_RE.fullmatch(text):
        try:
            return datetime.strptime(text, "%Y-%m-%d").replace(tzinfo=UTC)
        except ValueError:
            return None
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    if dt.tzinfo is None or dt.utcoffset() is None:
        return None
    return as_utc(dt)


def _default_period():
    today = timezone.now().astimezone(UTC).date()
    start = datetime(today.year, today.month, 1, tzinfo=UTC)
    if today.month == 12:
        end = datetime(today.year + 1, 1, 1, tzinfo=UTC)
    else:
        end = datetime(today.year, today.month + 1, 1, tzinfo=UTC)
    return start, end


def _parse_filters(params):
    parsed = {}
    for key in _QUERY_KEYS:
        value, ok = _single(params, key)
        if not ok or "\x00" in value:
            return None, "invalid"
        try:
            value.encode("utf-8")
        except UnicodeEncodeError:
            return None, "invalid"
        parsed[key] = value.strip()

    if parsed["format"] not in ("", "html", "json"):
        return None, "invalid"

    if len(parsed["reference"]) > 24:
        return None, "invalid"
    parsed["reference"] = parsed["reference"].upper()

    if parsed["currency"] and not _CURRENCY_RE.fullmatch(parsed["currency"]):
        return None, "invalid"

    for key, out_key in (("restaurant_id", "restaurant_uuid"), ("order_id", "order_uuid")):
        if parsed[key]:
            parsed[out_key] = _parse_uuid(parsed[key])
            if parsed[out_key] is None:
                return None, "invalid"
        else:
            parsed[out_key] = None

    if not parsed["start"] and not parsed["end"]:
        start, end = _default_period()
    else:
        start = _parse_utc_boundary(parsed["start"]) if parsed["start"] else None
        end = _parse_utc_boundary(parsed["end"]) if parsed["end"] else None
        if parsed["start"] and start is None:
            return None, "invalid"
        if parsed["end"] and end is None:
            return None, "invalid"
        if start is None:
            start = end - timedelta(days=30)
        if end is None:
            end = start + timedelta(days=30)
    if start >= end:
        return None, "invalid"

    parsed["start_dt"] = start
    parsed["end_dt"] = end
    return parsed, None


def _paid_out_by_key(start, end, currency="", restaurant_id=None):
    """Attribute a payment to its contributing entries, including carried corrections."""
    from .batch_models import BeneficiaryType, SettlementBatchItem

    paid = SettlementBatchItem.objects.filter(
        active=True,
        beneficiary_type=BeneficiaryType.RESTAURANT,
        batch__payout__isnull=False,
        entry_posted_at__gte=start,
        entry_posted_at__lt=end,
    )
    if currency:
        paid = paid.filter(batch__currency=currency)
    if restaurant_id:
        paid = paid.filter(batch__restaurant_id=restaurant_id)
    totals = paid.values_list("batch__restaurant_id", "batch__currency").annotate(Sum("amount"))
    return {(restaurant, code): amount for restaurant, code, amount in totals}


def _new_bucket():
    bucket = {field: ZERO for field in _DECIMAL_FIELDS}
    for field in _COUNT_FIELDS:
        bucket[field] = 0
    return bucket


def _safe_clearance(order):
    try:
        return order.clearance
    except ObjectDoesNotExist:
        return None


def _delivered_orders_qs(start, end, currency, restaurant_id=None):
    sale_posted_at = Subquery(
        LedgerEntry.objects.filter(order=OuterRef("pk"), kind=LedgerEntryKind.SALE).values(
            "posted_at"
        )[:1]
    )
    proof_created_at = Subquery(
        DeliveryProof.objects.filter(trip__order=OuterRef("pk")).values("created_at")[:1]
    )
    delivered_event_at = Subquery(
        OrderEvent.objects.filter(order=OuterRef("pk"), to_status="delivered")
        .order_by("created_at", "id")
        .values("created_at")[:1]
    )
    qs = (
        Order.objects.filter(order_status="delivered")
        .select_related("restaurant", "terms_snapshot", "clearance")
        .annotate(
            event_at=Coalesce(sale_posted_at, proof_created_at, delivered_event_at, F("updated_at"))
        )
        .filter(event_at__gte=start, event_at__lt=end)
    )
    if currency:
        qs = qs.filter(currency=currency)
    if restaurant_id:
        qs = qs.filter(restaurant_id=restaurant_id)
    return qs


def _status_orders_qs(status, start, end, currency, restaurant_id=None):
    status_event_at = Subquery(
        OrderEvent.objects.filter(order=OuterRef("pk"), to_status=status)
        .order_by("created_at", "id")
        .values("created_at")[:1]
    )
    qs = (
        Order.objects.filter(order_status=status)
        .select_related("restaurant")
        .annotate(event_at=Coalesce(status_event_at, F("updated_at")))
        .filter(event_at__gte=start, event_at__lt=end)
    )
    if currency:
        qs = qs.filter(currency=currency)
    if restaurant_id:
        qs = qs.filter(restaurant_id=restaurant_id)
    return qs


def _serialize_bucket(bucket):
    outstanding_balance = bucket["restaurant_payable"] - bucket["paid_out"]
    eligible_balance = bucket["eligible_restaurant_amount"] - bucket["paid_out"]
    sales_delta = bucket["posted_sales_order_total"] - bucket["sale_entries_total"]
    ledger_net_total = bucket["cash"] + bucket["processor"]
    ledger_distribution_total = (
        bucket["restaurant_payable"] + bucket["platform_revenue"] + bucket["driver_earnings"]
    )
    balance_delta = ledger_net_total - ledger_distribution_total
    math_balanced = (
        sales_delta == ZERO
        and balance_delta == ZERO
        and bucket["gross_sales"]
        == bucket["posted_sales_order_total"] + bucket["unposted_held_amount"]
        and outstanding_balance == eligible_balance + bucket["held_amount"]
    )
    exception_count = (
        bucket["unposted_delivered_count"]
        + bucket["held_entry_count"]
        + bucket["amount_mismatch_count"]
        + bucket["ledger_imbalance_count"]
        + bucket["payment_review_count"]
        + bucket["failed_order_count"]
    )
    return {
        "delivered_order_count": bucket["delivered_order_count"],
        "posted_sales_count": bucket["posted_sales_count"],
        "unposted_delivered_count": bucket["unposted_delivered_count"],
        "cancellation_count": bucket["cancellation_count"],
        "cancellation_amount": _money_str(bucket["cancellation_amount"]),
        "failed_order_count": bucket["failed_order_count"],
        "failed_amount": _money_str(bucket["failed_amount"]),
        "payment_review_count": bucket["payment_review_count"],
        "entry_count": bucket["entry_count"],
        "gross_sales": _money_str(bucket["gross_sales"]),
        "merchandise_subtotal": _money_str(bucket["merchandise_subtotal"]),
        "delivery_fees": _money_str(bucket["delivery_fees"]),
        "discounts": _money_str(bucket["discounts"]),
        "refunds": _money_str(bucket["refunds"]),
        "adjustments": _money_str(bucket["adjustments"]),
        "cash": _money_str(bucket["cash"]),
        "processor": _money_str(bucket["processor"]),
        "restaurant_payable": _money_str(bucket["restaurant_payable"]),
        "platform_revenue": _money_str(bucket["platform_revenue"]),
        "driver_earnings": _money_str(bucket["driver_earnings"]),
        "commission": _money_str(bucket["commission"]),
        "paid_out": _money_str(bucket["paid_out"]),
        "outstanding_balance": _money_str(outstanding_balance),
        "eligible_balance": _money_str(eligible_balance),
        "held_amount": _money_str(bucket["held_amount"]),
        "unposted_held_amount": _money_str(bucket["unposted_held_amount"]),
        "reconciliation": {
            "posted_sales_order_total": _money_str(bucket["posted_sales_order_total"]),
            "sale_entries_total": _money_str(bucket["sale_entries_total"]),
            "sales_delta": _money_str(sales_delta),
            "unposted_delivered_total": _money_str(bucket["unposted_held_amount"]),
            "refund_entries_total": _money_str(bucket["refunds"]),
            "adjustment_entries_total": _money_str(bucket["adjustments"]),
            "ledger_net_total": _money_str(ledger_net_total),
            "ledger_distribution_total": _money_str(ledger_distribution_total),
            "balance_delta": _money_str(balance_delta),
            "math_balanced": math_balanced,
            "has_exceptions": exception_count > 0 or not math_balanced,
            "exception_count": exception_count,
        },
    }


def _exception_item(code, order, *, currency, reason="", amount=None, entry_reference=""):
    return {
        "code": code,
        "reason": reason,
        "restaurant_id": str(order.restaurant_id),
        "restaurant_slug": order.restaurant.slug,
        "order_id": str(order.pk),
        "order_reference": order.reference,
        "entry_reference": entry_reference,
        "currency": currency,
        "amount": _money_str(amount if amount is not None else order.total),
    }


def _build_query_url(start, end, *, currency="", restaurant_id=None, order_id=None, fmt=""):
    params = {"start": start.isoformat(), "end": end.isoformat()}
    if currency:
        params["currency"] = currency
    if restaurant_id:
        params["restaurant_id"] = str(restaurant_id)
    if order_id:
        params["order_id"] = str(order_id)
    if fmt:
        params["format"] = fmt
    return f"{PERFORMANCE_PATH}?{urlencode(params)}"


def _serialize_clearance(clearance):
    if clearance is None:
        return {"cash_verified": False, "provider_verified": False, "disputed": False}
    return {
        "cash_verified": clearance.cash_verified,
        "provider_verified": clearance.provider_verified,
        "disputed": clearance.disputed,
    }


def _serialize_snapshot(order):
    try:
        snap = order.terms_snapshot
    except ObjectDoesNotExist:
        return None
    return {
        "settlement_eligible": snap.settlement_eligible,
        "ineligible_reason": snap.ineligible_reason,
        "currency": snap.currency,
        "commission_basis": snap.commission_basis,
        "commission_rate_percent": (
            format(snap.commission_rate_percent, ".4f")
            if snap.commission_rate_percent is not None
            else None
        ),
        "delivery_responsibility": snap.delivery_responsibility,
        "fee_allocation": snap.fee_allocation,
        "discount_funding": snap.discount_funding,
        "rounding_policy": snap.rounding_policy,
        "platform_commission": (
            _money_str(snap.platform_commission) if snap.platform_commission is not None else None
        ),
        "restaurant_net_amount": (
            _money_str(snap.restaurant_net_amount)
            if snap.restaurant_net_amount is not None
            else None
        ),
        "platform_net_amount": (
            _money_str(snap.platform_net_amount) if snap.platform_net_amount is not None else None
        ),
        "fee_driver_amount": (
            _money_str(snap.fee_driver_amount) if snap.fee_driver_amount is not None else None
        ),
        "payout_evidence_ref": snap.payout_evidence_ref,
        "captured_at": snap.captured_at.isoformat(),
    }


def _build_restaurant_detail(
    restaurant,
    start,
    end,
    currency,
    *,
    delivered_orders,
    cancelled_orders,
    failed_orders,
    entries,
    sale_by_order,
    review_order_ids,
):
    items = {}

    def ensure(order):
        item = items.get(order.pk)
        if item is None:
            eligible, hold_reason = payout_eligibility(
                order,
                clearance=_safe_clearance(order),
                sale_entry=sale_by_order.get(order.pk),
            )
            item = {
                "order_id": str(order.pk),
                "reference": order.reference,
                "restaurant_id": str(order.restaurant_id),
                "restaurant_slug": order.restaurant.slug,
                "order_status": order.order_status,
                "delivery_status": order.delivery_status,
                "payment_method": order.payment_method,
                "payment_status": order.payment_status,
                "currency": order.currency,
                "subtotal": _money_str(order.subtotal),
                "fee": _money_str(order.fee),
                "discount": _money_str(order.discount),
                "total": _money_str(order.total),
                "event_at": None,
                "in_period_reasons": [],
                "ledger_posted": order.pk in sale_by_order,
                "payout_eligible": eligible,
                "hold_reason": hold_reason,
                "needs_payment_review": order.pk in review_order_ids,
                "commission_dec": ZERO,
                "restaurant_payable_dec": ZERO,
                "platform_revenue_dec": ZERO,
                "driver_earnings_dec": ZERO,
                "drilldown_url": _build_query_url(
                    start,
                    end,
                    currency=currency or order.currency,
                    restaurant_id=order.restaurant_id,
                    order_id=order.pk,
                ),
            }
            items[order.pk] = item
        return item

    for reason, group in (
        ("delivered", delivered_orders),
        ("cancelled", cancelled_orders),
        ("failed", failed_orders),
    ):
        for order in group:
            item = ensure(order)
            if reason not in item["in_period_reasons"]:
                item["in_period_reasons"].append(reason)
            if item["event_at"] is None or order.event_at < item["event_at"]:
                item["event_at"] = order.event_at

    for entry in entries:
        item = ensure(entry.order)
        if entry.kind not in item["in_period_reasons"]:
            item["in_period_reasons"].append(entry.kind)
        if item["event_at"] is None or entry.posted_at < item["event_at"]:
            item["event_at"] = entry.posted_at
        item["commission_dec"] += Decimal(entry.commission)
        item["restaurant_payable_dec"] += Decimal(entry.restaurant)
        item["platform_revenue_dec"] += Decimal(entry.platform)
        item["driver_earnings_dec"] += Decimal(entry.driver_amount)

    orders_list = []
    for item in sorted(
        items.values(),
        key=lambda row: (row["event_at"], row["reference"]),
    ):
        orders_list.append(
            {
                **{k: v for k, v in item.items() if not k.endswith("_dec") and k != "event_at"},
                "event_timestamp": item["event_at"].isoformat() if item["event_at"] else None,
                "commission": _money_str(item["commission_dec"]),
                "restaurant_payable": _money_str(item["restaurant_payable_dec"]),
                "platform_revenue": _money_str(item["platform_revenue_dec"]),
                "driver_earnings": _money_str(item["driver_earnings_dec"]),
            }
        )

    return {
        "restaurant": {
            "id": str(restaurant.pk),
            "slug": restaurant.slug,
            "name": {"en": restaurant.name_en, "ar": restaurant.name_ar},
        },
        "orders": orders_list,
    }


def _build_order_detail(order, start, end):
    clearance = _safe_clearance(order)
    all_entries = list(LedgerEntry.objects.filter(order=order).order_by("posted_at", "id"))
    sale_entry = next((e for e in all_entries if e.kind == LedgerEntryKind.SALE), None)
    eligible, hold_reason = payout_eligibility(order, clearance=clearance, sale_entry=sale_entry)
    try:
        proof = order.trip.proof
    except ObjectDoesNotExist:
        proof = None

    order_events = list(order.events.order_by("created_at", "id"))
    delivered_at = sale_entry.posted_at if sale_entry else (proof.created_at if proof else None)
    cancelled_at = next((ev.created_at for ev in order_events if ev.to_status == "cancelled"), None)
    if delivered_at is None:
        delivered_at = next(
            (ev.created_at for ev in order_events if ev.to_status == "delivered"), None
        )

    attempts = list(PaymentAttempt.objects.filter(order=order).order_by("created_at", "id"))
    payment_events = list(
        PaymentEvent.objects.filter(attempt__order=order).order_by("created_at", "id")
    )
    refunds = list(Refund.objects.filter(attempt__order=order).order_by("created_at", "id"))

    sum_fields = ("cash", "processor", "restaurant", "platform", "driver_amount", "commission")
    in_period_totals = {field: ZERO for field in sum_fields}
    all_time_totals = {field: ZERO for field in sum_fields}
    serialized_entries = []
    order_exceptions = set()

    for entry in all_entries:
        in_period = start <= entry.posted_at < end
        for field in sum_fields:
            amount = Decimal(getattr(entry, field))
            all_time_totals[field] += amount
            if in_period:
                in_period_totals[field] += amount
        if entry.cash + entry.processor != entry.restaurant + entry.platform + entry.driver_amount:
            order_exceptions.add("ledger_imbalance")
        serialized_entries.append(
            {
                "id": str(entry.id),
                "kind": entry.kind,
                "reference": entry.reference,
                "original_id": str(entry.original_id) if entry.original_id else None,
                "currency": entry.currency,
                "cash": _money_str(entry.cash),
                "processor": _money_str(entry.processor),
                "restaurant": _money_str(entry.restaurant),
                "platform": _money_str(entry.platform),
                "driver_amount": _money_str(entry.driver_amount),
                "commission": _money_str(entry.commission),
                "posted_at": entry.posted_at.isoformat(),
                "reason": entry.reason,
                "evidence": entry.evidence,
                "in_period": in_period,
                "payout_eligible": eligible,
                "hold_reason": hold_reason,
            }
        )

    if order.order_status == "delivered" and sale_entry is None:
        order_exceptions.add("unposted_delivered")
        if hold_reason:
            order_exceptions.add(hold_reason)
    if sale_entry is not None:
        if sale_entry.currency != order.currency or (
            Decimal(sale_entry.cash) + Decimal(sale_entry.processor) != Decimal(order.total)
        ):
            order_exceptions.add("amount_mismatch")
        if not eligible:
            order_exceptions.add("held_ledger_entry")
            if hold_reason:
                order_exceptions.add(hold_reason)
    if order.order_status == "failed":
        order_exceptions.add("failed_delivery")
    if any(ev.needs_review for ev in payment_events):
        order_exceptions.add("payment_review")

    links = order_links(order.pk, order.reference)
    links["restaurant_drilldown"] = _build_query_url(
        start, end, currency=order.currency, restaurant_id=order.restaurant_id
    )
    return {
        "order": {
            "order_id": str(order.pk),
            "reference": order.reference,
            "restaurant_id": str(order.restaurant_id),
            "restaurant_slug": order.restaurant.slug,
            "restaurant_name": {"en": order.restaurant.name_en, "ar": order.restaurant.name_ar},
            "order_status": order.order_status,
            "delivery_status": order.delivery_status,
            "payment_method": order.payment_method,
            "payment_status": order.payment_status,
            "fulfillment_mode": order.fulfillment_mode,
            "currency": order.currency,
            "subtotal": _money_str(order.subtotal),
            "fee": _money_str(order.fee),
            "discount": _money_str(order.discount),
            "total": _money_str(order.total),
            "created_at": order.created_at.isoformat(),
            "delivered_at": delivered_at.isoformat() if delivered_at else None,
            "cancelled_at": cancelled_at.isoformat() if cancelled_at else None,
            "cancellation_reason": order.cancellation_reason,
            "decline_reason": order.decline_reason,
            "cash_collected": (
                _money_str(proof.cash_collected)
                if proof is not None and proof.cash_collected is not None
                else None
            ),
            "clearance": _serialize_clearance(clearance),
            "payout_eligible": eligible,
            "hold_reason": hold_reason,
            "terms_snapshot": _serialize_snapshot(order),
        },
        "order_events": [
            {
                "event_type": ev.event_type,
                "from_status": ev.from_status,
                "to_status": ev.to_status,
                "actor_role": ev.actor_role,
                "reason": ev.reason,
                "created_at": ev.created_at.isoformat(),
            }
            for ev in order_events
        ],
        "payment_attempts": [
            {
                "id": str(attempt.id),
                "method": attempt.method,
                "amount": _money_str(attempt.amount),
                "currency": attempt.currency,
                "status": attempt.status,
                "provider_status": attempt.provider_status,
                "masked_reference": attempt.masked_reference,
                "created_at": attempt.created_at.isoformat(),
            }
            for attempt in attempts
        ],
        "payment_events": [
            {
                "id": ev.pk,
                "attempt_id": str(ev.attempt_id),
                "refund_id": str(ev.refund_id) if ev.refund_id else None,
                "kind": ev.kind,
                "outcome": ev.outcome,
                "needs_review": ev.needs_review,
                "created_at": ev.created_at.isoformat(),
            }
            for ev in payment_events
        ],
        "refunds": [
            {
                "id": str(refund.id),
                "attempt_id": str(refund.attempt_id),
                "amount": _money_str(refund.amount),
                "status": refund.status,
                "provider_status": refund.provider_status,
                "reason": refund.reason,
                "evidence": refund.evidence,
                "created_at": refund.created_at.isoformat(),
            }
            for refund in refunds
        ],
        "ledger_entries": serialized_entries,
        "ledger_totals": {
            "in_period": {field: _money_str(in_period_totals[field]) for field in sum_fields},
            "all_time": {field: _money_str(all_time_totals[field]) for field in sum_fields},
        },
        "exceptions": sorted(order_exceptions),
        "links": links,
    }


def _resolve_scope(filters):
    restaurant = None
    if filters["restaurant_uuid"]:
        restaurant = Restaurant.objects.filter(pk=filters["restaurant_uuid"]).first()
        if restaurant is None:
            return None, None, "not_found"

    order = None
    if filters["order_uuid"] or filters["reference"]:
        qs = Order.objects.select_related(
            "restaurant", "terms_snapshot", "clearance", "trip__proof"
        )
        if filters["order_uuid"] and filters["reference"]:
            order = qs.filter(pk=filters["order_uuid"], reference=filters["reference"]).first()
        elif filters["order_uuid"]:
            order = qs.filter(pk=filters["order_uuid"]).first()
        else:
            order = qs.filter(reference=filters["reference"]).first()
        if order is None:
            return None, None, "not_found"
        if restaurant is not None and order.restaurant_id != restaurant.pk:
            return None, None, "not_found"
        if filters["currency"] and order.currency != filters["currency"]:
            return None, None, "not_found"
        if restaurant is None:
            restaurant = order.restaurant

    return restaurant, order, None


def _build_report(start, end, currency, *, restaurant=None):
    buckets = {}
    currency_buckets = {}
    restaurants = {}
    exceptions = []
    restaurant_id = restaurant.pk if restaurant is not None else None

    def get_bucket(rest, curr):
        key = (rest.pk, curr)
        restaurants[rest.pk] = rest
        if key not in buckets:
            buckets[key] = _new_bucket()
        if curr not in currency_buckets:
            currency_buckets[curr] = _new_bucket()
        return buckets[key]

    delivered_orders = list(_delivered_orders_qs(start, end, currency, restaurant_id=restaurant_id))
    cancelled_orders = list(
        _status_orders_qs("cancelled", start, end, currency, restaurant_id=restaurant_id)
    )
    failed_orders = list(
        _status_orders_qs("failed", start, end, currency, restaurant_id=restaurant_id)
    )
    entries_qs = LedgerEntry.objects.filter(posted_at__gte=start, posted_at__lt=end).select_related(
        "order", "order__restaurant", "order__terms_snapshot", "order__clearance"
    )
    if currency:
        entries_qs = entries_qs.filter(currency=currency)
    if restaurant_id:
        entries_qs = entries_qs.filter(order__restaurant_id=restaurant_id)
    entries = list(entries_qs)

    sale_by_order = {
        entry.order_id: entry for entry in entries if entry.kind == LedgerEntryKind.SALE
    }
    needed_sale_ids = {order.pk for order in delivered_orders} | {
        entry.order_id for entry in entries
    }
    missing_sale_ids = needed_sale_ids - set(sale_by_order)
    if missing_sale_ids:
        for sale in LedgerEntry.objects.filter(
            order_id__in=missing_sale_ids, kind=LedgerEntryKind.SALE
        ):
            sale_by_order[sale.order_id] = sale

    relevant_order_ids = (
        {order.pk for order in delivered_orders}
        | {order.pk for order in cancelled_orders}
        | {order.pk for order in failed_orders}
        | {entry.order_id for entry in entries}
    )
    review_order_ids = (
        set(
            PaymentEvent.objects.filter(attempt__order_id__in=relevant_order_ids, needs_review=True)
            .values_list("attempt__order_id", flat=True)
            .distinct()
        )
        if relevant_order_ids
        else set()
    )
    review_seen = set()

    def track_review(order, curr):
        key = (order.restaurant_id, curr, order.pk)
        if order.pk in review_order_ids and key not in review_seen:
            review_seen.add(key)
            get_bucket(order.restaurant, curr)["payment_review_count"] += 1
            exceptions.append(
                _exception_item("payment_review", order, currency=curr, reason="needs_review")
            )

    for order in delivered_orders:
        bucket = get_bucket(order.restaurant, order.currency)
        total = Decimal(order.total)
        bucket["delivered_order_count"] += 1
        bucket["gross_sales"] += total
        bucket["merchandise_subtotal"] += Decimal(order.subtotal)
        bucket["delivery_fees"] += Decimal(order.fee)
        bucket["discounts"] += Decimal(order.discount)
        sale = sale_by_order.get(order.pk)
        if sale is None:
            _, hold_reason = payout_eligibility(
                order, clearance=_safe_clearance(order), sale_entry=None
            )
            bucket["unposted_delivered_count"] += 1
            bucket["unposted_held_amount"] += total
            exceptions.append(
                _exception_item(
                    "unposted_delivered",
                    order,
                    currency=order.currency,
                    reason=hold_reason,
                    amount=total,
                )
            )
        else:
            bucket["posted_sales_count"] += 1
            bucket["posted_sales_order_total"] += total
            sale_net = Decimal(sale.cash) + Decimal(sale.processor)
            if sale.currency != order.currency or sale_net != total:
                bucket["amount_mismatch_count"] += 1
                exceptions.append(
                    _exception_item(
                        "amount_mismatch",
                        order,
                        currency=order.currency,
                        reason="sale_order_mismatch",
                        amount=total - sale_net,
                        entry_reference=sale.reference,
                    )
                )
        track_review(order, order.currency)

    for order in cancelled_orders:
        bucket = get_bucket(order.restaurant, order.currency)
        bucket["cancellation_count"] += 1
        bucket["cancellation_amount"] += Decimal(order.total)
        track_review(order, order.currency)

    for order in failed_orders:
        bucket = get_bucket(order.restaurant, order.currency)
        total = Decimal(order.total)
        bucket["failed_order_count"] += 1
        bucket["failed_amount"] += total
        exceptions.append(
            _exception_item(
                "failed_delivery",
                order,
                currency=order.currency,
                reason="not_delivered",
                amount=total,
            )
        )
        track_review(order, order.currency)

    for entry in entries:
        order = entry.order
        bucket = get_bucket(order.restaurant, entry.currency)
        cash = Decimal(entry.cash)
        processor = Decimal(entry.processor)
        restaurant_amt = Decimal(entry.restaurant)
        platform_amt = Decimal(entry.platform)
        driver_amt = Decimal(entry.driver_amount)
        commission = Decimal(entry.commission)
        net = cash + processor

        bucket["entry_count"] += 1
        bucket["cash"] += cash
        bucket["processor"] += processor
        bucket["restaurant_payable"] += restaurant_amt
        bucket["platform_revenue"] += platform_amt
        bucket["driver_earnings"] += driver_amt
        bucket["commission"] += commission

        if entry.kind == LedgerEntryKind.SALE:
            bucket["sale_entries_total"] += net
        elif entry.kind == LedgerEntryKind.REFUND:
            bucket["refunds"] += net
        elif entry.kind == LedgerEntryKind.ADJUSTMENT:
            bucket["adjustments"] += net

        if net != restaurant_amt + platform_amt + driver_amt:
            bucket["ledger_imbalance_count"] += 1
            exceptions.append(
                _exception_item(
                    "ledger_imbalance",
                    order,
                    currency=entry.currency,
                    reason="unbalanced_entry",
                    amount=net - (restaurant_amt + platform_amt + driver_amt),
                    entry_reference=entry.reference,
                )
            )

        eligible, hold_reason = payout_eligibility(
            order,
            clearance=_safe_clearance(order),
            sale_entry=sale_by_order.get(order.pk),
        )
        if eligible:
            bucket["eligible_restaurant_amount"] += restaurant_amt
        else:
            bucket["held_amount"] += restaurant_amt
            bucket["held_entry_count"] += 1
            exceptions.append(
                _exception_item(
                    "held_ledger_entry",
                    order,
                    currency=entry.currency,
                    reason=hold_reason,
                    amount=restaurant_amt,
                    entry_reference=entry.reference,
                )
            )
        track_review(order, entry.currency)

    paid_out_map = _paid_out_by_key(start, end, currency=currency, restaurant_id=restaurant_id)
    rows = []
    sorted_keys = sorted(
        buckets,
        key=lambda item: (item[1], restaurants[item[0]].slug, str(item[0])),
    )
    for rid, curr in sorted_keys:
        rest = restaurants[rid]
        bucket = buckets[(rid, curr)]
        bucket["paid_out"] = Decimal(paid_out_map.get((rid, curr), ZERO))
        curr_bucket = currency_buckets[curr]
        for field in (*_DECIMAL_FIELDS, *_COUNT_FIELDS):
            curr_bucket[field] += bucket[field]
        rows.append(
            {
                "restaurant_id": str(rid),
                "restaurant_slug": rest.slug,
                "restaurant_name": {"en": rest.name_en, "ar": rest.name_ar},
                "currency": curr,
                "drilldown_url": _build_query_url(start, end, currency=curr, restaurant_id=rid),
                **_serialize_bucket(bucket),
            }
        )

    totals_by_currency = {
        curr: _serialize_bucket(currency_buckets[curr]) for curr in sorted(currency_buckets)
    }
    exceptions.sort(
        key=lambda item: (
            item["currency"],
            item["restaurant_slug"],
            item["order_reference"],
            item["code"],
            item["entry_reference"],
        )
    )
    restaurant_detail = None
    if restaurant is not None:
        restaurant_detail = _build_restaurant_detail(
            restaurant,
            start,
            end,
            currency,
            delivered_orders=delivered_orders,
            cancelled_orders=cancelled_orders,
            failed_orders=failed_orders,
            entries=entries,
            sale_by_order=sale_by_order,
            review_order_ids=review_order_ids,
        )
    return rows, totals_by_currency, exceptions, restaurant_detail


@core.endpoint(method="GET", access="platform")
@transaction.atomic
def performance_console(request):
    return _performance(request, dashboard=False)


@core.endpoint(method="GET", access="platform")
@transaction.atomic
def dashboard_performance(request):
    return _performance(request, dashboard=True)


def _performance(request, *, dashboard):
    denial = console_denial(request, "admin")
    if denial is not None:
        return denial

    if dashboard and set(request.GET) - (set(_QUERY_KEYS) - {"format", "page"}):
        return core.error("invalid", 400)
    try:
        filters, err = _parse_filters(request.GET)
    except OverflowError:
        return core.error("invalid", 400)
    if err is not None:
        return core.error(err, 400)

    restaurant, order, scope_err = _resolve_scope(filters)
    if scope_err is not None:
        return core.error(scope_err, 404)

    start, end = filters["start_dt"], filters["end_dt"]
    report_currency = filters["currency"] or (order.currency if order is not None else "")
    rows, totals_by_currency, exceptions, restaurant_detail = _build_report(
        start, end, report_currency, restaurant=restaurant
    )
    order_detail = _build_order_detail(order, start, end) if order is not None else None
    payload = {
        "period": {
            "start": start.isoformat(),
            "end": end.isoformat(),
            "timezone": "UTC",
        },
        "rows": rows,
        "totals_by_currency": totals_by_currency,
        "exceptions": exceptions,
    }
    if restaurant_detail is not None and filters["restaurant_uuid"]:
        payload["restaurant_detail"] = restaurant_detail
    if order_detail is not None:
        payload["order_detail"] = order_detail

    if dashboard:
        query = {key: filters[key] for key in _QUERY_KEYS if key not in ("format", "page")}
        encoded = urlencode({key: value for key, value in query.items() if value})
        legacy = "/api/v1/staff/console/performance?"
        payload.update(
            filters=query, currencies=sorted(settings.CATALOG_CURRENCIES),
            restaurants=[
                {"id": str(pk), "slug": slug, "name": {"ar": ar, "en": en}}
                for pk, slug, ar, en in Restaurant.objects.filter(
                    pk__in=[row["restaurant_id"] for row in rows]
                ).order_by("slug").values_list("pk", "slug", "name_ar", "name_en")
            ],
            legacy_url=legacy + "legacy=1&" + encoded,
            legacy_json_url=legacy + "format=json&" + encoded,
            export_url="/api/v1/staff/performance/export?" + encoded,
        )
        response = JsonResponse(payload)
        response["Cache-Control"] = "private, no-store"
        if request.path.endswith("/export"):
            suffix = order.reference if order else f"{start.date()}-{end.date()}"
            response["Content-Disposition"] = f'attachment; filename="performance-{suffix}.json"'
        return response

    if filters["format"] == "json":
        return JsonResponse(payload)

    locale = 0 if request.identity.language == "en" else 1
    for row in rows:
        name = row["restaurant_name"]
        row["restaurant_title"] = (
            (name["en"] or name["ar"] or row["restaurant_slug"])
            if locale == 0
            else (name["ar"] or name["en"] or row["restaurant_slug"])
        )
    totals_rows = [{"currency": curr, **data} for curr, data in totals_by_currency.items()]
    for exc in exceptions:
        exc["code_label"] = _EXCEPTION_LABELS.get(exc["code"], (exc["code"], exc["code"]))[locale]
        exc["reason_label"] = _HOLD_LABELS.get(exc["reason"], (exc["reason"], exc["reason"]))[
            locale
        ]
        exc["drilldown_url"] = _build_query_url(
            start,
            end,
            currency=exc["currency"],
            restaurant_id=exc["restaurant_id"],
            order_id=exc["order_id"],
        )
    if "restaurant_detail" in payload:
        r_name = payload["restaurant_detail"]["restaurant"]["name"]
        payload["restaurant_detail"]["title"] = (
            (r_name["en"] or r_name["ar"] or payload["restaurant_detail"]["restaurant"]["slug"])
            if locale == 0
            else (
                r_name["ar"] or r_name["en"] or payload["restaurant_detail"]["restaurant"]["slug"]
            )
        )
        for item in payload["restaurant_detail"]["orders"]:
            item["hold_label"] = (
                _HOLD_LABELS.get(item["hold_reason"], (item["hold_reason"], item["hold_reason"]))[
                    locale
                ]
                if item["hold_reason"]
                else ""
            )
    if order_detail is not None:
        hr = order_detail["order"]["hold_reason"]
        order_detail["hold_label"] = _HOLD_LABELS.get(hr, (hr, hr))[locale] if hr else ""

    return render_console(
        request,
        "finance/performance.html",
        {
            "filters": filters,
            "form_start": filters["start"] or start.isoformat(),
            "form_end": filters["end"] or end.isoformat(),
            "period": payload["period"],
            "rows": rows,
            "totals_rows": totals_rows,
            "exceptions": exceptions,
            "restaurant_detail": payload.get("restaurant_detail"),
            "order_detail": order_detail,
            "json_url": _build_query_url(
                start,
                end,
                currency=filters["currency"],
                restaurant_id=filters["restaurant_uuid"],
                order_id=filters["order_uuid"],
                fmt="json",
            )
            + (
                f"&{urlencode({'reference': filters['reference']})}" if filters["reference"] else ""
            ),
            "all_restaurants_url": _build_query_url(start, end, currency=filters["currency"]),
        },
    )


urlpatterns = [
    path("staff/console/performance", performance_console),
    path("staff/performance", dashboard_performance),
    path("staff/performance/export", dashboard_performance),
]
