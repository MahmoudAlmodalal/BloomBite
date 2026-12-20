"""Finance adjustments, refund allocation hooks, and unresolved refund exceptions."""

import re
from datetime import UTC, datetime
from decimal import Decimal
from urllib.parse import urlencode
from uuid import UUID

from django.core.exceptions import ObjectDoesNotExist
from django.core.paginator import Paginator
from django.db import IntegrityError, OperationalError, transaction
from django.db.models import Case, Exists, F, OuterRef, Sum, Value, When
from django.http import JsonResponse
from django.urls import path
from django.utils import timezone

from apps.accounts import audit, core
from apps.accounts.console import console_denial, render_console
from apps.orders.cash_models import CashReimbursement
from apps.orders.models import Order
from apps.orders.payment_models import PaymentEvent
from apps.orders.refund_models import Refund

from .dates import as_utc
from .ledger import (
    LedgerEntry,
    LedgerEntryKind,
    OrderClearance,
    order_links,
    payout_eligibility,
    serialize_entry,
)
from .terms import TWO_PLACES, ZERO, round_money

_CONFLICT_SQLSTATES = ("40001", "40P01")
_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_CLAIM_RE = re.compile(r"^[A-Z0-9][A-Z0-9._-]{0,63}$")
_SIGNED_AMOUNT_RE = re.compile(r"^-?[0-9]{1,8}(?:\.[0-9]{1,2})?$")
_MONEY_FIELDS = ("cash", "processor", "restaurant", "platform", "driver_amount", "commission")
_ALLOWED_KINDS = (LedgerEntryKind.REFUND, LedgerEntryKind.ADJUSTMENT)
_POST_FIELDS = {
    "grant_id",
    "reference",
    "adjustment_ref",
    "original_id",
    "cash",
    "processor",
    "restaurant",
    "platform",
    "driver_amount",
    "commission",
    "reason",
    "evidence",
    "csrfmiddlewaretoken",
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
    "unresolved_refund": ("Unresolved refund", "استرداد غير محسوم"),
}
_CHANNEL_LABELS = {
    "processor": ("Processor refund", "استرداد إلكتروني"),
    "cash": ("Cash reimbursement", "تعويض نقدي"),
    "adjustment": ("Staff adjustment", "تسوية مالية"),
}


def _money_str(value):
    return format(value if value is not None else ZERO, ".2f")


def _zero_map():
    return {field: ZERO for field in _MONEY_FIELDS}


def _format_map(values):
    return {field: _money_str(values[field]) for field in _MONEY_FIELDS}


def unresolved_refund(order) -> bool:
    """Return True while any processor refund or cash reimbursement remains unresolved."""
    return (
        Refund.objects.filter(attempt__order=order).exclude(status="completed").exists()
        or CashReimbursement.objects.filter(order=order).exclude(status="completed").exists()
    )


def _effective_eligibility(order, *, clearance, sale_entry, unresolved):
    eligible, reason = payout_eligibility(order, clearance=clearance, sale_entry=sale_entry)
    if eligible and unresolved:
        return False, "unresolved_refund"
    if not eligible and reason in ("", None) and unresolved:
        return False, "unresolved_refund"
    return eligible, reason


def _rounding_policy_for(order):
    try:
        snapshot = order.terms_snapshot
    except ObjectDoesNotExist:
        return "HALF_EVEN"
    return snapshot.rounding_policy or "HALF_EVEN"


def _allocate_cumulative(sale, cumulative, rounding_policy):
    """Allocate cumulative reversal proportionally using the frozen rounding policy."""
    total = sale.cash + sale.processor
    if cumulative <= ZERO:
        return ZERO, ZERO, ZERO, ZERO
    if cumulative == total:
        return sale.restaurant, sale.platform, sale.driver_amount, sale.commission
    r_comm = round_money(sale.commission * cumulative / total, rounding_policy)
    r_plat = round_money(sale.platform * cumulative / total, rounding_policy)
    r_drv = round_money(sale.driver_amount * cumulative / total, rounding_policy)
    r_rest = cumulative - r_plat - r_drv
    return r_rest, r_plat, r_drv, r_comm


def _post_refund_entry(
    order,
    *,
    channel,
    reference,
    amount,
    actor,
    reason,
    evidence,
    posted_at=None,
    allocation=None,
):
    existing = LedgerEntry.objects.filter(reference=reference).first()
    if existing is not None:
        return existing

    sale = LedgerEntry.objects.filter(order=order, kind=LedgerEntryKind.SALE).first()
    if sale is None:
        return None

    amount = Decimal(amount).quantize(TWO_PLACES)
    if amount <= ZERO:
        raise ValueError("invalid_refund_amount")

    if channel == "processor":
        if order.payment_method == "cash_on_delivery" or sale.processor <= ZERO:
            return None
        cap = sale.processor
    elif channel == "cash":
        if order.payment_method != "cash_on_delivery" or sale.cash <= ZERO:
            return None
        cap = sale.cash
    else:
        raise ValueError("invalid_channel")

    prev = LedgerEntry.objects.filter(order=order, kind=LedgerEntryKind.REFUND).aggregate(
        cash=Sum("cash"),
        processor=Sum("processor"),
        restaurant=Sum("restaurant"),
        platform=Sum("platform"),
        driver_amount=Sum("driver_amount"),
        commission=Sum("commission"),
    )
    prev_cash = prev["cash"] or ZERO
    prev_proc = prev["processor"] or ZERO
    prev_rest = prev["restaurant"] or ZERO
    prev_plat = prev["platform"] or ZERO
    prev_drv = prev["driver_amount"] or ZERO
    prev_comm = prev["commission"] or ZERO
    prev_refunded = -(prev_cash + prev_proc)

    if prev_refunded + amount > cap:
        raise ValueError("excess_refund")

    rounding_policy = _rounding_policy_for(order)
    if allocation is not None and allocation.lines:
        from .refund_allocations import RefundLineAllocation, compute_line_refund_delta

        posted_refs = set(
            LedgerEntry.objects.filter(order=order, kind=LedgerEntryKind.REFUND).values_list(
                "reference", flat=True
            )
        )
        prior_lines_list = []
        for row in RefundLineAllocation.objects.filter(order=order).exclude(pk=allocation.pk):
            if row.refund_id is not None:
                row_ref = f"order:{order.pk}:refund:{row.refund_id}"
            else:
                row_ref = f"order:{order.pk}:cash_reimbursement:{row.cash_reimbursement_id}"
            if row_ref in posted_refs:
                prior_lines_list.append(row.lines)
        try:
            snapshot = order.terms_snapshot
        except ObjectDoesNotExist:
            snapshot = None
        d_rest, d_plat, d_drv, d_comm = compute_line_refund_delta(
            order,
            snapshot,
            allocation.lines,
            prior_lines_list=prior_lines_list,
            rounding_policy=rounding_policy,
        )
        rest_delta = -d_rest
        plat_delta = -d_plat
        drv_delta = -d_drv
        comm_delta = -d_comm
    else:
        target_rest, target_plat, target_drv, target_comm = _allocate_cumulative(
            sale, prev_refunded + amount, rounding_policy
        )
        rest_delta = -(target_rest + prev_rest)
        plat_delta = -(target_plat + prev_plat)
        drv_delta = -(target_drv + prev_drv)
        comm_delta = -(target_comm + prev_comm)

    cash_delta = -amount if channel == "cash" else ZERO
    proc_delta = -amount if channel == "processor" else ZERO
    entry, _ = LedgerEntry.objects.get_or_create(
        reference=reference,
        defaults={
            "order": order,
            "driver": sale.driver,
            "currency": sale.currency,
            "kind": LedgerEntryKind.REFUND,
            "original": sale,
            "cash": cash_delta,
            "processor": proc_delta,
            "restaurant": rest_delta,
            "platform": plat_delta,
            "driver_amount": drv_delta,
            "commission": comm_delta,
            "posted_at": posted_at or timezone.now(),
            "actor": actor,
            "reason": (reason or "refund")[:500],
            "evidence": evidence[:255],
        },
    )
    return entry


def record_electronic_refund(order, refund, *, actor=None, posted_at=None):
    """Invalidate provider clearance on processor refund and post balanced entry when confirmed."""
    if refund.provider_status == "completed" or refund.status == "completed":
        OrderClearance.objects.filter(order=order, provider_verified=True).update(
            provider_verified=False, updated_at=timezone.now()
        )
    if refund.status != "completed":
        return None
    if refund.attempt.currency != order.currency:
        return None
    from .refund_allocations import RefundLineAllocation

    allocation = RefundLineAllocation.objects.filter(refund=refund).first()
    return _post_refund_entry(
        order,
        channel="processor",
        reference=f"order:{order.pk}:refund:{refund.pk}",
        amount=refund.amount,
        actor=actor or refund.actor,
        reason=refund.reason,
        evidence=f"refund:{refund.pk} claim:{refund.claim} {refund.evidence}",
        posted_at=posted_at,
        allocation=allocation,
    )


def record_cash_reimbursement(order, reimbursement, *, actor=None, evidence="", posted_at=None):
    """Post balanced cash reimbursement entry when confirmed without altering clearance flags."""
    if reimbursement.status != "completed":
        return None
    from .refund_allocations import RefundLineAllocation

    allocation = RefundLineAllocation.objects.filter(cash_reimbursement=reimbursement).first()
    return _post_refund_entry(
        order,
        channel="cash",
        reference=f"order:{order.pk}:cash_reimbursement:{reimbursement.pk}",
        amount=reimbursement.amount,
        actor=actor,
        reason=reimbursement.reason,
        evidence=f"cash_reimbursement:{reimbursement.pk} claim:{reimbursement.claim} {evidence}",
        posted_at=posted_at,
        allocation=allocation,
    )


def _single(params, key):
    if hasattr(params, "getlist"):
        values = params.getlist(key)
        if len(values) > 1:
            return None, False
        return (values[0] if values else ""), True
    value = params.get(key)
    return ("" if value is None else value), True


def _parse_uuid(raw):
    if not isinstance(raw, str):
        return None
    try:
        return UUID(raw.strip())
    except ValueError:
        return None


def _parse_utc_bound(raw):
    if not raw:
        return None, True
    if _DATE_RE.fullmatch(raw):
        try:
            return datetime.strptime(raw, "%Y-%m-%d").replace(tzinfo=UTC), True
        except ValueError:
            return None, False
    text = raw[:-1] + "+00:00" if raw.endswith("Z") else raw
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None, False
    if dt.tzinfo is None or dt.utcoffset() is None:
        return None, False
    utc = as_utc(dt)
    return utc, utc is not None


def _parse_signed_amount(raw):
    if raw is None or raw == "":
        return ZERO, True
    if isinstance(raw, bool) or not isinstance(raw, str):
        return None, False
    text = raw.strip()
    if not text:
        return ZERO, True
    if not _SIGNED_AMOUNT_RE.fullmatch(text):
        return None, False
    return Decimal(text).quantize(TWO_PLACES), True


def _parse_filters(params):
    parsed = {}
    for key in (
        "start",
        "end",
        "currency",
        "reference",
        "order_id",
        "restaurant_id",
        "kind",
        "format",
        "page",
    ):
        value, ok = _single(params, key)
        if not ok or not isinstance(value, str) or "\x00" in value:
            return None, "invalid"
        parsed[key] = value.strip()

    if len(parsed["reference"]) > 24:
        return None, "invalid"
    parsed["reference"] = parsed["reference"].upper()

    if parsed["format"] not in ("", "html", "json"):
        return None, "invalid"

    if parsed["currency"] and not _CURRENCY_RE.fullmatch(parsed["currency"]):
        return None, "invalid"

    if parsed["kind"] and parsed["kind"] not in _ALLOWED_KINDS:
        return None, "invalid"

    parsed["order_uuid"] = _parse_uuid(parsed["order_id"]) if parsed["order_id"] else None
    if parsed["order_id"] and parsed["order_uuid"] is None:
        return None, "invalid"

    parsed["restaurant_uuid"] = (
        _parse_uuid(parsed["restaurant_id"]) if parsed["restaurant_id"] else None
    )
    if parsed["restaurant_id"] and parsed["restaurant_uuid"] is None:
        return None, "invalid"

    start_dt, ok = _parse_utc_bound(parsed["start"])
    if not ok:
        return None, "invalid"
    end_dt, ok = _parse_utc_bound(parsed["end"])
    if not ok:
        return None, "invalid"
    if start_dt and end_dt and end_dt <= start_dt:
        return None, "invalid"
    parsed["start_dt"] = start_dt
    parsed["end_dt"] = end_dt
    return parsed, None


def _entry_channel(entry):
    if entry.kind == LedgerEntryKind.REFUND:
        if ":cash_reimbursement:" in entry.reference:
            return "cash"
        if ":refund:" in entry.reference:
            return "processor"
    return "adjustment"


def _parse_refund_ref_ids(entries):
    refund_ids = []
    cash_ids = []
    for entry in entries:
        if entry.kind != LedgerEntryKind.REFUND:
            continue
        if ":refund:" in entry.reference:
            tail = entry.reference.rsplit(":refund:", 1)[1]
            parsed = _parse_uuid(tail)
            if parsed is not None:
                refund_ids.append(parsed)
        elif ":cash_reimbursement:" in entry.reference:
            tail = entry.reference.rsplit(":cash_reimbursement:", 1)[1]
            if tail.isascii() and tail.isdigit():
                cash_ids.append(int(tail))
    return refund_ids, cash_ids


def _refund_history_map(refund_ids):
    if not refund_ids:
        return {}
    refunds = {
        row.pk: row
        for row in Refund.objects.filter(pk__in=refund_ids).select_related("actor", "attempt")
    }
    events_by_refund = {}
    for event in PaymentEvent.objects.filter(refund_id__in=refund_ids).order_by("created_at", "pk"):
        events_by_refund.setdefault(event.refund_id, []).append(event)
    history = {}
    for pk, refund in refunds.items():
        actor_email = refund.actor.email if refund.actor_id else "system"
        items = [
            {
                "status": event.outcome,
                "actor_email": actor_email,
                "evidence": refund.evidence,
                "created_at": event.created_at.isoformat(),
            }
            for event in events_by_refund.get(pk, [])
        ]
        if not items:
            items.append(
                {
                    "status": refund.status,
                    "actor_email": actor_email,
                    "evidence": refund.evidence,
                    "created_at": refund.created_at.isoformat(),
                }
            )
        history[str(pk)] = items
    return history


def _cash_history_map(cash_ids):
    if not cash_ids:
        return {}
    history = {}
    items = CashReimbursement.objects.filter(pk__in=cash_ids).prefetch_related("events__actor")
    for item in items:
        history[str(item.pk)] = [
            {
                "status": event.status,
                "actor_email": event.actor.email,
                "evidence": event.evidence,
                "created_at": event.created_at.isoformat(),
            }
            for event in item.events.all()
        ]
    return history


def _totals_and_breakdown(entries_qs):
    totals = {}
    breakdown = {}
    rows = (
        entries_qs.select_related(None)
        .annotate(
            channel=Case(
                When(
                    kind=LedgerEntryKind.REFUND,
                    reference__contains=":cash_reimbursement:",
                    then=Value("cash"),
                ),
                When(
                    kind=LedgerEntryKind.REFUND,
                    reference__contains=":refund:",
                    then=Value("processor"),
                ),
                default=Value("adjustment"),
            )
        )
        .values("currency", "channel")
        .order_by("currency", "channel")
        .annotate(**{field: Sum(field) for field in _MONEY_FIELDS})
    )
    for row in rows:
        currency = row["currency"]
        if currency not in totals:
            totals[currency] = _zero_map()
            breakdown[currency] = {
                "processor_refunds": _zero_map(),
                "cash_reimbursements": _zero_map(),
                "staff_adjustments": _zero_map(),
            }
        bucket = {
            "processor": "processor_refunds",
            "cash": "cash_reimbursements",
            "adjustment": "staff_adjustments",
        }[row["channel"]]
        for field in _MONEY_FIELDS:
            val = row[field] or ZERO
            totals[currency][field] += val
            breakdown[currency][bucket][field] += val
    return (
        {cur: _format_map(vals) for cur, vals in totals.items()},
        {
            cur: {name: _format_map(vals) for name, vals in channels.items()}
            for cur, channels in breakdown.items()
        },
    )


def _entry_payload(entry, *, sale_by_order, unresolved_ids, refund_hist, cash_hist, start_dt):
    order = entry.order
    try:
        clearance = order.clearance
    except ObjectDoesNotExist:
        clearance = None
    sale_entry = sale_by_order.get(order.pk)
    unresolved = order.pk in unresolved_ids
    data = serialize_entry(entry, clearance=clearance, sale_entry=sale_entry)
    eligible, hold_reason = _effective_eligibility(
        order, clearance=clearance, sale_entry=sale_entry, unresolved=unresolved
    )
    channel = _entry_channel(entry)
    if channel == "processor":
        history = refund_hist.get(entry.reference.rsplit(":refund:", 1)[1], [])
    elif channel == "cash":
        history = cash_hist.get(entry.reference.rsplit(":cash_reimbursement:", 1)[1], [])
    else:
        history = [
            {
                "status": "posted",
                "actor_email": entry.actor.email if entry.actor_id else "system",
                "evidence": entry.evidence,
                "created_at": entry.posted_at.isoformat(),
            }
        ]
    original = entry.original
    data.update(
        {
            "channel": channel,
            "actor_email": entry.actor.email if entry.actor_id else "system",
            "original_reference": original.reference if original is not None else None,
            "original_posted_at": original.posted_at.isoformat() if original is not None else None,
            "prior_period_correction": bool(
                start_dt is not None and original is not None and original.posted_at < start_dt
            ),
            "unresolved_refund": unresolved,
            "payout_eligible": eligible,
            "hold_reason": hold_reason,
            "history": history,
        }
    )
    return data


def _balances_for_orders(order_ids, unresolved_ids):
    if not order_ids:
        return []
    orders = {
        order.pk: order
        for order in Order.objects.filter(pk__in=order_ids).select_related(
            "terms_snapshot", "clearance"
        )
    }
    sales = {}
    adjustments = {order_id: _zero_map() for order_id in order_ids}
    refunded_total = {order_id: ZERO for order_id in order_ids}
    for entry in LedgerEntry.objects.filter(order_id__in=order_ids).order_by("posted_at", "id"):
        if entry.kind == LedgerEntryKind.SALE:
            sales[entry.order_id] = entry
            continue
        acc = adjustments[entry.order_id]
        for field in _MONEY_FIELDS:
            acc[field] += getattr(entry, field)
        if entry.kind == LedgerEntryKind.REFUND:
            refunded_total[entry.order_id] += -(entry.cash + entry.processor)

    rows = []
    for order_id in sorted(order_ids, key=lambda pk: orders[pk].reference):
        order = orders[order_id]
        sale = sales.get(order_id)
        adj = adjustments[order_id]
        try:
            clearance = order.clearance
        except ObjectDoesNotExist:
            clearance = None
        unresolved = order_id in unresolved_ids
        eligible, hold_reason = _effective_eligibility(
            order, clearance=clearance, sale_entry=sale, unresolved=unresolved
        )
        if sale is not None:
            sale_map = {field: getattr(sale, field) for field in _MONEY_FIELDS}
            net_map = {field: sale_map[field] + adj[field] for field in _MONEY_FIELDS}
            sale_total = sale.cash + sale.processor
            remaining = max(ZERO, sale_total - refunded_total[order_id])
            orig_sale = {
                **_format_map(sale_map),
                "reference": sale.reference,
                "posted_at": sale.posted_at.isoformat(),
            }
        else:
            net_map = adj
            remaining = ZERO
            orig_sale = None
        try:
            snap = order.terms_snapshot
            terms_info = {
                "commission_basis": snap.commission_basis,
                "commission_rate_percent": format(snap.commission_rate_percent, ".4f")
                if snap.commission_rate_percent is not None
                else None,
                "rounding_policy": snap.rounding_policy,
                "discount_funding": snap.discount_funding,
                "fee_allocation": snap.fee_allocation,
            }
        except ObjectDoesNotExist:
            terms_info = None
        rows.append(
            {
                "order_id": str(order.pk),
                "order_reference": order.reference,
                "restaurant_id": str(order.restaurant_id),
                "currency": order.currency,
                "order_status": order.order_status,
                "payment_method": order.payment_method,
                "payment_status": order.payment_status,
                "original_sale": orig_sale,
                "adjustments_net": _format_map(adj),
                "net_balance": _format_map(net_map),
                "remaining_refundable": _money_str(remaining),
                "unresolved_refund": unresolved,
                "payout_eligible": eligible,
                "hold_reason": hold_reason,
                "terms": terms_info,
                "links": {
                    **order_links(order.pk, order.reference),
                    "adjustments_order": f"/api/v1/staff/console/adjustments?reference={order.reference}",
                },
            }
        )
    return rows


def _filter_order_relation(qs, filters, *, prefix, time_field):
    if filters["start_dt"]:
        qs = qs.filter(**{f"{time_field}__gte": filters["start_dt"]})
    if filters["end_dt"]:
        qs = qs.filter(**{f"{time_field}__lt": filters["end_dt"]})
    if filters["currency"]:
        qs = qs.filter(**{f"{prefix}currency": filters["currency"]})
    if filters["reference"]:
        qs = qs.filter(**{f"{prefix}reference": filters["reference"]})
    if filters["order_uuid"]:
        qs = qs.filter(**{f"{prefix}id": filters["order_uuid"]})
    if filters["restaurant_uuid"]:
        qs = qs.filter(**{f"{prefix}restaurant_id": filters["restaurant_uuid"]})
    return qs


def _exceptions_and_pre_delivery(filters):
    sale_exists = LedgerEntry.objects.filter(order_id=OuterRef("attempt__order_id"), kind="sale")
    refund_qs = _filter_order_relation(
        Refund.objects.select_related("attempt__order", "actor")
        .annotate(has_sale=Exists(sale_exists))
        .order_by("created_at", "pk"),
        filters,
        prefix="attempt__order__",
        time_field="created_at",
    )
    unresolved_refunds = list(refund_qs.exclude(status="completed"))
    unposted_refunds = list(
        refund_qs.filter(status="completed", has_sale=False).order_by("created_at", "pk")
    )
    refund_hist = _refund_history_map(
        [row.pk for row in unresolved_refunds] + [row.pk for row in unposted_refunds]
    )

    cash_sale_exists = LedgerEntry.objects.filter(order_id=OuterRef("order_id"), kind="sale")
    cash_qs = _filter_order_relation(
        CashReimbursement.objects.select_related("order")
        .prefetch_related("events__actor")
        .annotate(has_sale=Exists(cash_sale_exists))
        .order_by("created_at", "pk"),
        filters,
        prefix="order__",
        time_field="created_at",
    )
    unresolved_cash = list(cash_qs.exclude(status="completed"))
    unposted_cash = list(cash_qs.filter(status="completed", has_sale=False))

    exceptions = []
    pre_delivery = []
    for refund in unresolved_refunds:
        order = refund.attempt.order
        exceptions.append(
            {
                "type": "unresolved_processor_refund",
                "channel": "processor",
                "order_id": str(order.pk),
                "order_reference": order.reference,
                "restaurant_id": str(order.restaurant_id),
                "currency": order.currency,
                "claim": refund.claim,
                "amount": _money_str(refund.amount),
                "status": refund.status,
                "provider_status": refund.provider_status,
                "reason": refund.reason,
                "evidence": refund.evidence,
                "actor_email": refund.actor.email if refund.actor_id else "system",
                "created_at": refund.created_at.isoformat(),
                "updated_at": refund.updated_at.isoformat(),
                "payout_eligible": False,
                "hold_reason": "unresolved_refund",
                "links": order_links(order.pk, order.reference),
                "history": refund_hist.get(str(refund.pk), []),
            }
        )
    for item in unresolved_cash:
        order = item.order
        events = list(item.events.all())
        exceptions.append(
            {
                "type": "unresolved_cash_reimbursement",
                "channel": "cash",
                "order_id": str(order.pk),
                "order_reference": order.reference,
                "restaurant_id": str(order.restaurant_id),
                "currency": order.currency,
                "claim": item.claim,
                "amount": _money_str(item.amount),
                "status": item.status,
                "provider_status": None,
                "reason": item.reason,
                "evidence": events[-1].evidence if events else "",
                "actor_email": events[0].actor.email if events else "system",
                "created_at": item.created_at.isoformat(),
                "updated_at": events[-1].created_at.isoformat()
                if events
                else item.created_at.isoformat(),
                "payout_eligible": False,
                "hold_reason": "unresolved_refund",
                "links": order_links(order.pk, order.reference),
                "history": [
                    {
                        "status": ev.status,
                        "actor_email": ev.actor.email,
                        "evidence": ev.evidence,
                        "created_at": ev.created_at.isoformat(),
                    }
                    for ev in events
                ],
            }
        )
    for refund in unposted_refunds:
        order = refund.attempt.order
        row = {
            "channel": "processor",
            "order_id": str(order.pk),
            "order_reference": order.reference,
            "restaurant_id": str(order.restaurant_id),
            "currency": order.currency,
            "claim": refund.claim,
            "amount": _money_str(refund.amount),
            "status": refund.status,
            "provider_status": refund.provider_status,
            "reason": refund.reason,
            "evidence": refund.evidence,
            "actor_email": refund.actor.email if refund.actor_id else "system",
            "created_at": refund.created_at.isoformat(),
            "updated_at": refund.updated_at.isoformat(),
            "earnings_impact": "0.00",
            "links": order_links(order.pk, order.reference),
            "history": refund_hist.get(str(refund.pk), []),
        }
        if order.order_status == "delivered":
            exceptions.append(
                {
                    **row,
                    "type": "unposted_delivered_refund",
                    "payout_eligible": False,
                    "hold_reason": "ledger_unposted",
                }
            )
        else:
            pre_delivery.append({**row, "type": "pre_delivery_reversal"})
    for item in unposted_cash:
        order = item.order
        events = list(item.events.all())
        exceptions.append(
            {
                "type": "unposted_delivered_refund",
                "channel": "cash",
                "order_id": str(order.pk),
                "order_reference": order.reference,
                "restaurant_id": str(order.restaurant_id),
                "currency": order.currency,
                "claim": item.claim,
                "amount": _money_str(item.amount),
                "status": item.status,
                "provider_status": None,
                "reason": item.reason,
                "evidence": events[-1].evidence if events else "",
                "actor_email": events[0].actor.email if events else "system",
                "created_at": item.created_at.isoformat(),
                "updated_at": events[-1].created_at.isoformat()
                if events
                else item.created_at.isoformat(),
                "payout_eligible": False,
                "hold_reason": "ledger_unposted",
                "links": order_links(order.pk, order.reference),
                "history": [
                    {
                        "status": ev.status,
                        "actor_email": ev.actor.email,
                        "evidence": ev.evidence,
                        "created_at": ev.created_at.isoformat(),
                    }
                    for ev in events
                ],
            }
        )
    return exceptions, pre_delivery


def _unresolved_order_ids(order_ids):
    if not order_ids:
        return set()
    proc = set(
        Refund.objects.filter(attempt__order_id__in=order_ids)
        .exclude(status="completed")
        .values_list("attempt__order_id", flat=True)
    )
    cash = set(
        CashReimbursement.objects.filter(order_id__in=order_ids)
        .exclude(status="completed")
        .values_list("order_id", flat=True)
    )
    return proc | cash


def _page_query(filters, **overrides):
    data = {
        key: filters[key]
        for key in ("start", "end", "currency", "reference", "order_id", "restaurant_id", "kind")
        if filters[key]
    }
    data.update({key: value for key, value in overrides.items() if value not in (None, "")})
    return urlencode(data)


def _wants_json(request, filters=None):
    fmt = filters["format"] if filters is not None else request.GET.get("format", "")
    if fmt == "json":
        return True
    if fmt == "html":
        return False
    return request.content_type == "application/json"


def _submit_adjustment(request):
    data = request.data
    if not set(data).issubset(_POST_FIELDS):
        return 400, "invalid", None, False
    values = {}
    for key in _POST_FIELDS - {"csrfmiddlewaretoken"}:
        val, ok = _single(data, key)
        if not ok:
            return 400, "invalid", None, False
        values[key] = val.strip() if isinstance(val, str) else val

    reference = values["reference"].upper() if isinstance(values["reference"], str) else ""
    adj_ref = values["adjustment_ref"].upper() if isinstance(values["adjustment_ref"], str) else ""
    reason = values["reason"] if isinstance(values["reason"], str) else ""
    evidence = values["evidence"] if isinstance(values["evidence"], str) else ""
    original_raw = values["original_id"] if isinstance(values["original_id"], str) else ""
    if (
        not reference
        or len(reference) > 24
        or not _CLAIM_RE.fullmatch(adj_ref)
        or not reason
        or len(reason) > 500
        or not evidence
        or len(evidence) > 255
    ):
        return 400, "invalid", None, False

    amounts = {}
    for field in _MONEY_FIELDS:
        parsed, ok = _parse_signed_amount(values[field])
        if not ok:
            return 400, "invalid_amount", None, False
        amounts[field] = parsed
    if all(amounts[field] == ZERO for field in _MONEY_FIELDS):
        return 400, "invalid_amount", None, False
    if (
        amounts["cash"] + amounts["processor"]
        != amounts["restaurant"] + amounts["platform"] + amounts["driver_amount"]
    ):
        return 400, "unbalanced", None, False

    original_uuid = None
    if original_raw:
        original_uuid = _parse_uuid(original_raw)
        if original_uuid is None:
            return 400, "invalid", None, False

    order = (
        Order.objects.select_for_update(of=("self",))
        .select_related("clearance", "terms_snapshot")
        .filter(reference=reference)
        .first()
    )
    if order is None:
        return 404, "order_not_found", None, False

    if original_uuid is not None:
        original = LedgerEntry.objects.filter(pk=original_uuid, order=order).first()
    else:
        original = LedgerEntry.objects.filter(order=order, kind=LedgerEntryKind.SALE).first()
    if original is None:
        return 409, "original_missing", None, False

    ledger_ref = f"adj:{adj_ref}"
    existing = LedgerEntry.objects.filter(reference=ledger_ref).first()
    if existing is not None:
        same = (
            existing.order_id == order.pk
            and existing.original_id == original.pk
            and existing.actor_id == request.identity.pk
            and existing.reason == reason
            and existing.evidence == evidence
            and all(getattr(existing, field) == amounts[field] for field in _MONEY_FIELDS)
        )
        if not same:
            return 409, "duplicate_adjustment", None, False
        return 200, "duplicate", existing, True

    totals = LedgerEntry.objects.filter(order=order).aggregate(
        cash=Sum("cash"), processor=Sum("processor")
    )
    net_cash = (totals["cash"] or ZERO) + amounts["cash"]
    net_proc = (totals["processor"] or ZERO) + amounts["processor"]
    if net_cash < ZERO or net_proc < ZERO:
        return 409, "excess_refund", None, False
    # A correction may reverse a prior discrepancy but cannot create a collection.
    sale = order.ledger_entries.get(kind=LedgerEntryKind.SALE)
    refunds = order.ledger_entries.filter(kind=LedgerEntryKind.REFUND).aggregate(
        cash=Sum("cash"), processor=Sum("processor")
    )
    if net_cash > sale.cash + (refunds["cash"] or ZERO) or net_proc > sale.processor + (
        refunds["processor"] or ZERO
    ):
        return 409, "unverified_collection", None, False

    # Invalidate concurrent settlement snapshots under PostgreSQL REPEATABLE READ.
    Order.objects.filter(pk=order.pk).update(updated_at=F("updated_at"))

    entry = LedgerEntry.objects.create(
        order=order,
        driver=original.driver,
        currency=original.currency,
        kind=LedgerEntryKind.ADJUSTMENT,
        reference=ledger_ref,
        original=original,
        posted_at=timezone.now(),
        actor=request.identity,
        reason=reason,
        evidence=evidence,
        **amounts,
    )
    audit.record(
        request,
        "finance_adjustment",
        restaurant_id=order.restaurant_id,
        target_user_id=order.customer_id,
        after={"order_id": str(order.pk), "reference": order.reference, "state": "posted"},
        reason=reason,
    )
    return 201, "created", entry, False


@transaction.atomic
def _render_response(request, filters, *, status=200, post_result=None):
    entries_qs = (
        LedgerEntry.objects.filter(kind__in=_ALLOWED_KINDS)
        .select_related(
            "order", "order__terms_snapshot", "order__clearance", "original", "driver", "actor"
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

    totals, breakdown = _totals_and_breakdown(entries_qs)
    page = Paginator(entries_qs, 25).get_page(filters["page"] or 1)
    page_entries = list(page.object_list)

    exceptions, pre_delivery = _exceptions_and_pre_delivery(filters)
    order_ids = {entry.order_id for entry in page_entries}
    for row in exceptions:
        order_ids.add(UUID(row["order_id"]))
    for row in pre_delivery:
        order_ids.add(UUID(row["order_id"]))
    if filters["reference"]:
        for pk in Order.objects.filter(reference=filters["reference"]).values_list("pk", flat=True):
            order_ids.add(pk)
    if filters["order_uuid"]:
        order_ids.add(filters["order_uuid"])

    sale_by_order = {
        sale.order_id: sale
        for sale in LedgerEntry.objects.filter(order_id__in=order_ids, kind=LedgerEntryKind.SALE)
    }
    unresolved_ids = _unresolved_order_ids(order_ids)
    refund_ids, cash_ids = _parse_refund_ref_ids(page_entries)
    refund_hist = _refund_history_map(refund_ids)
    cash_hist = _cash_history_map(cash_ids)

    serialized_entries = [
        _entry_payload(
            entry,
            sale_by_order=sale_by_order,
            unresolved_ids=unresolved_ids,
            refund_hist=refund_hist,
            cash_hist=cash_hist,
            start_dt=filters["start_dt"],
        )
        for entry in page_entries
    ]
    balances = _balances_for_orders(order_ids, unresolved_ids)

    if _wants_json(request, filters):
        payload = {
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
            "page": page.number,
            "has_next": page.has_next(),
            "has_previous": page.has_previous(),
        }
        if post_result is not None:
            payload.update(post_result)
        return JsonResponse(payload, status=status)

    locale = 0 if request.identity.language == "en" else 1
    for item in serialized_entries:
        item["channel_label"] = _CHANNEL_LABELS[item["channel"]][locale]
        item["hold_label"] = (
            _HOLD_LABELS.get(item["hold_reason"], (item["hold_reason"], item["hold_reason"]))[
                locale
            ]
            if item["hold_reason"]
            else ""
        )
    for item in exceptions:
        item["channel_label"] = _CHANNEL_LABELS[item["channel"]][locale]
        item["hold_label"] = _HOLD_LABELS.get(
            item["hold_reason"], (item["hold_reason"], item["hold_reason"])
        )[locale]
    for item in balances:
        item["hold_label"] = (
            _HOLD_LABELS.get(item["hold_reason"], (item["hold_reason"], item["hold_reason"]))[
                locale
            ]
            if item["hold_reason"]
            else ""
        )
    totals_rows = [
        {"currency": currency, "net": amounts, **breakdown[currency]}
        for currency, amounts in totals.items()
    ]
    return render_console(
        request,
        "finance/adjustments.html",
        {
            "filters": filters,
            "entries": serialized_entries,
            "totals_rows": totals_rows,
            "balances": balances,
            "exceptions": exceptions,
            "pre_delivery": pre_delivery,
            "page": page,
            "post_result": post_result,
            "status_code": status,
            "json_query": _page_query(filters, format="json"),
            "prev_query": _page_query(filters, page=page.previous_page_number())
            if page.has_previous()
            else "",
            "next_query": _page_query(filters, page=page.next_page_number())
            if page.has_next()
            else "",
            "kind_options": [
                (LedgerEntryKind.REFUND, ("Refund", "استرداد")[locale]),
                (LedgerEntryKind.ADJUSTMENT, ("Adjustment", "تسوية")[locale]),
            ],
        },
        status=status,
    )


@core.endpoint(("GET", "POST"), access="platform")
def adjustments_console(request):
    filters, err = _parse_filters(request.GET)
    if request.method == "POST":
        try:
            with transaction.atomic():
                denial = console_denial(request, "finance")
                if denial is not None:
                    return denial
                if err is not None:
                    return core.error(err, 400)
                status, code, entry, duplicate = _submit_adjustment(request)
        except IntegrityError:
            return core.error("conflict", 409)
        except OperationalError as exc:
            if getattr(exc.__cause__, "sqlstate", None) not in _CONFLICT_SQLSTATES:
                raise
            return core.error("conflict", 409)

        if _wants_json(request, filters):
            if entry is None:
                return core.error(code, status)
            unresolved = unresolved_refund(entry.order)
            sale_entry = LedgerEntry.objects.filter(
                order=entry.order, kind=LedgerEntryKind.SALE
            ).first()
            return JsonResponse(
                {
                    "adjustment": _entry_payload(
                        entry,
                        sale_by_order={entry.order_id: sale_entry} if sale_entry else {},
                        unresolved_ids={entry.order_id} if unresolved else set(),
                        refund_hist={},
                        cash_hist={},
                        start_dt=filters["start_dt"],
                    ),
                    "duplicate": duplicate,
                },
                status=status,
            )
        return _render_response(
            request,
            filters,
            status=status,
            post_result={"code": code, "duplicate": duplicate},
        )

    denial = console_denial(request, "finance")
    if denial is not None:
        return denial
    if err is not None:
        return core.error(err, 400)
    return _render_response(request, filters)


urlpatterns = [path("staff/console/adjustments", adjustments_console)]
