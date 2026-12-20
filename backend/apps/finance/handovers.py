"""Driver shift balances and cashier-verified COD handover endpoints (#96)."""

import re
from collections import defaultdict
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from urllib.parse import urlencode
from uuid import UUID

from django.core.exceptions import ObjectDoesNotExist
from django.core.paginator import Paginator
from django.db import IntegrityError, transaction
from django.db.models import F, Sum
from django.http import JsonResponse
from django.urls import path
from django.utils import timezone

from apps.accounts import audit, core
from apps.accounts.console import console_denial, render_console
from apps.delivery.models import Driver
from apps.orders.models import DeliveryProof, Order, Trip, TripOffer

from .dates import as_utc
from .handovers_models import (
    CashDispute,
    CashDisputeResolution,
    CashDisputeStatus,
    CashHandover,
)
from .ledger import LedgerEntry, LedgerEntryKind, OrderClearance, order_links, payout_eligibility
from .terms import ZERO

_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_AMOUNT_RE = re.compile(r"^\d{1,10}(?:\.\d{1,2})?$")
_MAX_WINDOW_DAYS = 366

_STATUS_LABELS = {
    "pending": ("Pending handover", "بانتظار التسليم"),
    "short": ("Short handover", "تسليم ناقص"),
    "disputed": ("Disputed", "متنازع عليه"),
    "verified": ("Verified", "تم التحقق"),
}
_ERROR_LABELS = {
    "invalid": ("Check the submitted details.", "تحقق من التفاصيل المرسلة."),
    "order_not_found": ("Order not found.", "الطلب غير موجود."),
    "not_cod_order": (
        "Only cash-on-delivery orders support handovers.",
        "طلبات الدفع عند الاستلام فقط تدعم التسليم.",
    ),
    "not_delivered": (
        "Order must be delivered with proof first.",
        "يجب تسليم الطلب مع إثبات التسليم أولاً.",
    ),
    "currency_mismatch": ("Currency does not match the order.", "العملة لا تطابق الطلب."),
    "driver_mismatch": (
        "Driver does not match the completed delivery.",
        "السائق لا يطابق التسليم المكتمل.",
    ),
    "exceeds_cash_collected": (
        "Amount exceeds the remaining cash owed.",
        "المبلغ يتجاوز النقد المتبقي المستحق.",
    ),
    "handover_conflict": (
        "Handover reference already used with different details.",
        "مرجع التسليم مستخدم بتفاصيل مختلفة.",
    ),
    "dispute_conflict": (
        "Dispute reference already used with different details.",
        "مرجع النزاع مستخدم بتفاصيل مختلفة.",
    ),
    "dispute_not_found": ("Dispute not found.", "النزاع غير موجود."),
    "stale_revision": (
        "Dispute was updated; refresh and retry.",
        "تم تحديث النزاع؛ حدّث وأعد المحاولة.",
    ),
    "shortage_open": (
        "Cannot clear dispute while a cash shortage remains.",
        "لا يمكن إغلاق النزاع كمسوى مع بقاء عجز نقدي.",
    ),
    "retry": ("Concurrent update detected; please retry.", "حدث تحديث متزامن؛ أعد المحاولة."),
}


def _money(value):
    return format(value, ".2f") if value is not None else None


def _parse_date(raw):
    if not raw or not _DATE_RE.fullmatch(raw):
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError:
        return None


def _parse_balance_params(params):
    allowed = {"grant_id", "start", "end", "currency"}
    if set(params) - allowed:
        return None, "invalid"
    values = {}
    for key in ("start", "end", "currency"):
        items = params.getlist(key)
        if len(items) > 1:
            return None, "invalid"
        raw = items[0].strip() if items else ""
        if "\x00" in raw:
            return None, "invalid"
        values[key] = raw

    today = timezone.now().astimezone(UTC).date()
    start_date = _parse_date(values["start"]) if values["start"] else None
    end_date = _parse_date(values["end"]) if values["end"] else None
    if values["start"] and start_date is None:
        return None, "invalid"
    if values["end"] and end_date is None:
        return None, "invalid"

    if start_date == date.max or end_date == date.min:
        return None, "invalid"
    if start_date is None and end_date is None:
        start_date = today
        end_date = today + timedelta(days=1)
    elif start_date is not None and end_date is None:
        end_date = start_date + timedelta(days=1)
    elif start_date is None and end_date is not None:
        start_date = end_date - timedelta(days=1)

    if start_date >= end_date or (end_date - start_date).days > _MAX_WINDOW_DAYS:
        return None, "invalid"

    currency = values["currency"] or None
    if currency is not None and not _CURRENCY_RE.fullmatch(currency):
        return None, "invalid"

    return (start_date, end_date, currency), None


def _utc_bounds(start_date, end_date):
    return (
        datetime.combine(start_date, time.min, tzinfo=UTC),
        datetime.combine(end_date, time.min, tzinfo=UTC),
    )


def _clearance_flags(order):
    try:
        clearance = order.clearance
    except ObjectDoesNotExist:
        return False, False
    return clearance.cash_verified, clearance.disputed


def _trip_figures(proof, driver_id, ledger_by_order):
    order = proof.trip.order
    is_cod = order.payment_method == "cash_on_delivery"
    handovers = list(order.cash_handovers.all())
    disputes = list(order.cash_disputes.all())

    order_entries = ledger_by_order.get(order.pk, [])
    has_sale = any(e.kind == LedgerEntryKind.SALE for e in order_entries)
    if has_sale:
        earnings = sum((e.driver_amount for e in order_entries if e.driver_id == driver_id), ZERO)
        earnings_status = "posted"
    else:
        earnings = None
        earnings_status = "pending_terms"

    cash_verified, clearance_disputed = _clearance_flags(order)
    if not is_cod:
        collected = ZERO
        remitted = ZERO
        owed = ZERO
        shortage = ZERO
        disputed_amount = ZERO
        handover_status = "not_applicable"
        cash_verified = False
        disputed = False
    else:
        collected = proof.cash_collected if proof.cash_collected is not None else ZERO
        remitted = sum((h.amount for h in handovers), ZERO)
        owed = max(collected - remitted, ZERO)
        open_disputes = [d for d in disputes if d.status == CashDisputeStatus.OPEN]
        disputed_amount = sum((d.amount for d in open_disputes), ZERO)
        disputed = clearance_disputed or bool(open_disputes)
        shortage = owed if ZERO < remitted < collected else ZERO
        if disputed:
            handover_status = "disputed"
        elif collected == ZERO or (remitted == collected and not disputed):
            handover_status = "verified"
        elif remitted > ZERO:
            handover_status = "short"
        else:
            handover_status = "pending"

    delivered_utc = proof.created_at.astimezone(UTC)
    return {
        "shift_date": delivered_utc.date().isoformat(),
        "order_id": str(order.pk),
        "order_reference": order.reference,
        "delivered_at": delivered_utc.isoformat(),
        "payment_method": order.payment_method,
        "currency": order.currency,
        "delivery_earnings": _money(earnings),
        "earnings_status": earnings_status,
        "cash_collected": _money(collected),
        "cash_remitted": _money(remitted),
        "cash_owed": _money(owed),
        "shortage": _money(shortage),
        "disputed_amount": _money(disputed_amount),
        "handover_status": handover_status,
        "cash_verified": cash_verified,
        "disputed": disputed,
        "handovers": [
            {
                "reference": h.reference,
                "amount": _money(h.amount),
                "received_at": h.received_at.astimezone(UTC).isoformat(),
            }
            for h in handovers
        ],
        "disputes": [
            {
                "reference": d.reference,
                "amount": _money(d.amount),
                "status": d.status,
                "resolution": d.resolution,
            }
            for d in disputes
        ],
        "_earnings_dec": earnings if earnings is not None else ZERO,
        "_collected_dec": collected,
        "_remitted_dec": remitted,
        "_owed_dec": owed,
        "_shortage_dec": shortage,
        "_disputed_dec": disputed_amount,
    }


def _empty_bucket():
    return {
        "trips_count": 0,
        "delivery_earnings": ZERO,
        "earnings_pending_count": 0,
        "cash_collected": ZERO,
        "cash_remitted": ZERO,
        "cash_owed": ZERO,
        "shortage": ZERO,
        "disputed_amount": ZERO,
    }


def _add_to_bucket(bucket, row):
    bucket["trips_count"] += 1
    bucket["delivery_earnings"] += row["_earnings_dec"]
    if row["earnings_status"] != "posted":
        bucket["earnings_pending_count"] += 1
    bucket["cash_collected"] += row["_collected_dec"]
    bucket["cash_remitted"] += row["_remitted_dec"]
    bucket["cash_owed"] += row["_owed_dec"]
    bucket["shortage"] += row["_shortage_dec"]
    bucket["disputed_amount"] += row["_disputed_dec"]


def _format_bucket(bucket):
    return {
        "trips_count": bucket["trips_count"],
        "delivery_earnings": _money(bucket["delivery_earnings"]),
        "earnings_pending_count": bucket["earnings_pending_count"],
        "cash_collected": _money(bucket["cash_collected"]),
        "cash_remitted": _money(bucket["cash_remitted"]),
        "cash_owed": _money(bucket["cash_owed"]),
        "shortage": _money(bucket["shortage"]),
        "disputed_amount": _money(bucket["disputed_amount"]),
    }


def _public_trip(row):
    return {k: v for k, v in row.items() if not k.startswith("_") and k != "shift_date"}


@core.endpoint(method="GET", access="driver")
@transaction.atomic
def driver_balance(request):
    denial = core.require_scope(request, "driver")
    if denial is not None:
        return denial
    driver = Driver.objects.approved().filter(grant=request.login_session.grant).first()
    if driver is None:
        return core.error("driver_not_approved", 403)

    parsed, err = _parse_balance_params(request.GET)
    if err is not None:
        return core.error(err, 400)
    start_date, end_date, currency = parsed
    start_dt, end_dt = _utc_bounds(start_date, end_date)

    proofs_qs = (
        DeliveryProof.objects.filter(
            offer__driver=driver,
            offer__status=TripOffer.Status.COMPLETED,
            trip__status=Trip.Status.DELIVERED,
            created_at__gte=start_dt,
            created_at__lt=end_dt,
        )
        .select_related("trip__order", "trip__order__clearance")
        .prefetch_related("trip__order__cash_handovers", "trip__order__cash_disputes")
        .order_by("created_at", "pk")
    )
    if currency is not None:
        proofs_qs = proofs_qs.filter(trip__order__currency=currency)

    proofs = list(proofs_qs)
    order_ids = [proof.trip.order_id for proof in proofs]
    ledger_by_order = defaultdict(list)
    if order_ids:
        for entry in LedgerEntry.objects.filter(order_id__in=order_ids):
            ledger_by_order[entry.order_id].append(entry)

    shift_buckets = defaultdict(_empty_bucket)
    shift_trips = defaultdict(list)
    currency_totals = defaultdict(_empty_bucket)

    for proof in proofs:
        row = _trip_figures(proof, driver.pk, ledger_by_order)
        key = (row["shift_date"], row["currency"])
        _add_to_bucket(shift_buckets[key], row)
        shift_trips[key].append(_public_trip(row))
        _add_to_bucket(currency_totals[row["currency"]], row)

    shifts = [
        {
            "shift_date": shift_date,
            "currency": cur,
            **_format_bucket(shift_buckets[(shift_date, cur)]),
            "trips": shift_trips[(shift_date, cur)],
        }
        for shift_date, cur in sorted(shift_buckets)
    ]
    return JsonResponse(
        {
            "driver_id": driver.pk,
            "grant_id": driver.grant_id,
            "timezone": "UTC",
            "start": start_date.isoformat(),
            "end": end_date.isoformat(),
            "currency": currency,
            "shifts": shifts,
            "totals_by_currency": {
                cur: _format_bucket(currency_totals[cur]) for cur in sorted(currency_totals)
            },
        }
    )


def _single_param(params, key):
    items = params.getlist(key)
    if len(items) > 1:
        return None, False
    raw = items[0].strip() if items else ""
    if "\x00" in raw:
        return None, False
    return raw, True


def _parse_console_filters(params):
    parsed = {}
    for key in ("start", "end", "currency", "driver_id", "reference", "format", "page"):
        raw, ok = _single_param(params, key)
        if not ok:
            return None, "invalid"
        parsed[key] = raw

    if parsed["format"] not in ("", "html", "json"):
        return None, "invalid"
    if parsed["currency"] and not _CURRENCY_RE.fullmatch(parsed["currency"]):
        return None, "invalid"
    if len(parsed["reference"]) > 24:
        return None, "invalid"
    parsed["reference"] = parsed["reference"].upper()

    start_date = _parse_date(parsed["start"]) if parsed["start"] else None
    end_date = _parse_date(parsed["end"]) if parsed["end"] else None
    if parsed["start"] and start_date is None:
        return None, "invalid"
    if parsed["end"] and end_date is None:
        return None, "invalid"
    if (
        start_date
        and end_date
        and (start_date >= end_date or (end_date - start_date).days > _MAX_WINDOW_DAYS)
    ):
        return None, "invalid"
    parsed["start_date"] = start_date
    parsed["end_date"] = end_date

    if parsed["driver_id"]:
        if not (
            parsed["driver_id"].isascii()
            and parsed["driver_id"].isdigit()
            and len(parsed["driver_id"]) <= 18
        ):
            return None, "invalid"
        driver_pk = int(parsed["driver_id"])
        if driver_pk <= 0:
            return None, "invalid"
        parsed["driver_pk"] = driver_pk
    else:
        parsed["driver_pk"] = None

    return parsed, None


def _page_query(filters, **overrides):
    data = {
        key: filters[key]
        for key in ("start", "end", "currency", "driver_id", "reference")
        if filters[key]
    }
    data.update({key: value for key, value in overrides.items() if value not in (None, "")})
    return urlencode(data)


def _serialize_dispute(dispute):
    return {
        "id": str(dispute.id),
        "order_id": str(dispute.order_id),
        "driver_id": dispute.driver_id,
        "reference": dispute.reference,
        "currency": dispute.currency,
        "amount": _money(dispute.amount),
        "status": dispute.status,
        "resolution": dispute.resolution,
        "reason": dispute.reason,
        "evidence": dispute.evidence,
        "opened_by_id": dispute.opened_by_id,
        "opened_at": dispute.opened_at.astimezone(UTC).isoformat(),
        "resolution_reason": dispute.resolution_reason,
        "resolution_evidence": dispute.resolution_evidence,
        "resolved_by_id": dispute.resolved_by_id,
        "resolved_at": dispute.resolved_at.astimezone(UTC).isoformat()
        if dispute.resolved_at
        else None,
        "revision": dispute.revision,
    }


def _serialize_console_order(proof, ledger_by_order):
    order = proof.trip.order
    driver = proof.offer.driver
    row = _trip_figures(proof, driver.pk, ledger_by_order)
    try:
        clearance = order.clearance
    except ObjectDoesNotExist:
        clearance = None
    sale_entry = next(
        (e for e in ledger_by_order.get(order.pk, []) if e.kind == LedgerEntryKind.SALE), None
    )
    eligible, hold_reason = payout_eligibility(order, clearance=clearance, sale_entry=sale_entry)
    return {
        "order_id": row["order_id"],
        "order_reference": row["order_reference"],
        "restaurant_id": str(order.restaurant_id),
        "driver_id": driver.pk,
        "driver_name": driver.grant.user.name or driver.grant.user.email,
        "shift_date": row["shift_date"],
        "delivered_at": row["delivered_at"],
        "currency": row["currency"],
        "cash_collected": row["cash_collected"],
        "cash_remitted": row["cash_remitted"],
        "cash_owed": row["cash_owed"],
        "shortage": row["shortage"],
        "disputed_amount": row["disputed_amount"],
        "driver_earnings": row["delivery_earnings"],
        "earnings_status": row["earnings_status"],
        "handover_status": row["handover_status"],
        "clearance": {
            "cash_verified": bool(clearance.cash_verified) if clearance else False,
            "provider_verified": bool(clearance.provider_verified) if clearance else False,
            "disputed": bool(clearance.disputed) if clearance else False,
        },
        "payout_eligible": eligible,
        "hold_reason": hold_reason,
        "handovers": [_serialize_handover(h) for h in order.cash_handovers.all()],
        "disputes": [_serialize_dispute(d) for d in order.cash_disputes.all()],
        "links": order_links(order.pk, order.reference),
        "_earnings_dec": row["_earnings_dec"],
        "_collected_dec": row["_collected_dec"],
        "_remitted_dec": row["_remitted_dec"],
        "_owed_dec": row["_owed_dec"],
        "_shortage_dec": row["_shortage_dec"],
        "_disputed_dec": row["_disputed_dec"],
    }


def _strip_console_order(item):
    return {k: v for k, v in item.items() if not k.startswith("_")}


def _data_single(data, key):
    if hasattr(data, "getlist"):
        items = data.getlist(key)
        if len(items) > 1:
            return None, False
        return (items[0] if items else None), True
    return data.get(key), True


def _parse_text(raw, *, max_len, required=False):
    if raw is None:
        return (None if required else ""), not required
    if not isinstance(raw, str):
        return None, False
    cleaned = raw.strip()
    if len(cleaned) > max_len or "\x00" in cleaned:
        return None, False
    if required and not cleaned:
        return None, False
    return cleaned, True


def _parse_positive_amount(raw):
    if isinstance(raw, bool) or not isinstance(raw, str):
        return None
    text = raw.strip()
    if not _AMOUNT_RE.fullmatch(text):
        return None
    value = Decimal(text).quantize(Decimal("0.01"))
    return value if value > ZERO else None


def _parse_utc_datetime(raw, *, allow_naive_form=False):
    if not isinstance(raw, str):
        return None
    text = raw.strip()
    if not text:
        return None
    if allow_naive_form and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?", text):
        text = text + "Z"
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    if dt.tzinfo is None or dt.utcoffset() is None:
        return None
    return as_utc(dt)


def _parse_uuid(raw):
    if not isinstance(raw, str):
        return None
    try:
        return UUID(raw.strip())
    except ValueError:
        return None


def _lock_cod_order(data):
    raw_order_id, id_ok = _data_single(data, "order_id")
    raw_ref, ref_ok = _data_single(data, "order_reference")
    if not (id_ok and ref_ok):
        return None, None, 400, "invalid"
    order_id_text = (raw_order_id or "").strip() if isinstance(raw_order_id, str) else ""
    order_ref = (raw_ref or "").strip().upper() if isinstance(raw_ref, str) else ""
    if (raw_order_id is not None and not isinstance(raw_order_id, str)) or (
        raw_ref is not None and not isinstance(raw_ref, str)
    ):
        return None, None, 400, "invalid"
    if not order_id_text and not order_ref:
        return None, None, 400, "invalid"

    qs = Order.objects.select_for_update(of=("self",))
    if order_id_text:
        order_uuid = _parse_uuid(order_id_text)
        if order_uuid is None:
            return None, None, 400, "invalid"
        qs = qs.filter(pk=order_uuid)
    if order_ref:
        if len(order_ref) > 24:
            return None, None, 400, "invalid"
        qs = qs.filter(reference=order_ref)

    order = qs.first()
    if order is None:
        return None, None, 404, "order_not_found"
    if order.payment_method != "cash_on_delivery":
        return None, None, 409, "not_cod_order"
    if order.order_status != "delivered":
        return None, None, 409, "not_delivered"
    proof = (
        DeliveryProof.objects.select_related("trip", "offer__driver__grant__user")
        .filter(
            trip__order=order,
            trip__status=Trip.Status.DELIVERED,
            offer__status=TripOffer.Status.COMPLETED,
        )
        .first()
    )
    if proof is None or proof.cash_collected is None:
        return None, None, 409, "not_delivered"
    if proof.currency != order.currency:
        return None, None, 409, "currency_mismatch"
    return order, proof, 200, None


def _sync_clearance(order, proof):
    clearance, _ = OrderClearance.objects.select_for_update().get_or_create(order=order)
    remitted = (
        CashHandover.objects.filter(order=order).aggregate(total=Sum("amount"))["total"] or ZERO
    )
    has_open_dispute = CashDispute.objects.filter(
        order=order, status=CashDisputeStatus.OPEN
    ).exists()
    clearance.disputed = has_open_dispute
    clearance.cash_verified = (not has_open_dispute) and (remitted == proof.cash_collected)
    clearance.save(update_fields=["cash_verified", "disputed", "updated_at"])
    Order.objects.filter(pk=order.pk).update(updated_at=F("updated_at"))
    return clearance, remitted


def _fresh_order_payload(order_pk):
    proof = (
        DeliveryProof.objects.select_related(
            "trip__order",
            "trip__order__terms_snapshot",
            "trip__order__clearance",
            "offer__driver__grant__user",
        )
        .prefetch_related("trip__order__cash_handovers", "trip__order__cash_disputes")
        .get(trip__order_id=order_pk)
    )
    ledger_by_order = {order_pk: list(LedgerEntry.objects.filter(order_id=order_pk))}
    return _strip_console_order(_serialize_console_order(proof, ledger_by_order))


def _serialize_handover(handover):
    return {
        "id": str(handover.id),
        "order_id": str(handover.order_id),
        "driver_id": handover.driver_id,
        "reference": handover.reference,
        "currency": handover.currency,
        "amount": _money(handover.amount),
        "received_at": handover.received_at.astimezone(UTC).isoformat(),
        "evidence": handover.evidence,
        "notes": handover.notes,
        "recorded_by_id": handover.recorded_by_id,
        "recorded_at": handover.recorded_at.astimezone(UTC).isoformat(),
    }


def _record_handover(request, *, allow_naive_form=False):
    data = request.data
    raw_ref, ref_ok = _data_single(data, "handover_reference")
    raw_amount, amt_ok = _data_single(data, "amount")
    raw_received, rec_ok = _data_single(data, "received_at")
    raw_evidence, ev_ok = _data_single(data, "evidence")
    raw_currency, cur_ok = _data_single(data, "currency")
    raw_notes, note_ok = _data_single(data, "notes")
    if not (ref_ok and amt_ok and rec_ok and ev_ok and cur_ok and note_ok):
        return None, 400, "invalid"

    handover_ref, ok1 = _parse_text(raw_ref, max_len=128, required=True)
    evidence, ok2 = _parse_text(raw_evidence, max_len=255, required=True)
    notes, ok3 = _parse_text(raw_notes, max_len=500, required=False)
    amount = _parse_positive_amount(raw_amount)
    received_at = _parse_utc_datetime(raw_received, allow_naive_form=allow_naive_form)
    if not (ok1 and ok2 and ok3) or amount is None or received_at is None:
        return None, 400, "invalid"

    currency = ""
    if raw_currency is not None and str(raw_currency).strip() != "":
        if not isinstance(raw_currency, str) or not _CURRENCY_RE.fullmatch(raw_currency.strip()):
            return None, 400, "invalid"
        currency = raw_currency.strip()

    order, proof, status, err = _lock_cod_order(data)
    if err is not None:
        return None, status, err
    if currency and currency != order.currency:
        return None, 409, "currency_mismatch"

    existing = CashHandover.objects.filter(reference=handover_ref).first()
    if existing is not None:
        if (
            existing.order_id == order.pk
            and existing.amount == amount
            and existing.received_at == received_at
            and existing.evidence == evidence
            and existing.currency == order.currency
            and existing.notes == notes
        ):
            return (
                {
                    "handover": _serialize_handover(existing),
                    "order": _fresh_order_payload(order.pk),
                    "replayed": True,
                },
                200,
                None,
            )
        return None, 409, "handover_conflict"

    remitted = (
        CashHandover.objects.filter(order=order).aggregate(total=Sum("amount"))["total"] or ZERO
    )
    if remitted + amount > proof.cash_collected:
        return None, 409, "exceeds_cash_collected"

    handover = CashHandover.objects.create(
        order=order,
        driver=proof.offer.driver,
        currency=order.currency,
        amount=amount,
        reference=handover_ref,
        received_at=received_at,
        evidence=evidence,
        notes=notes,
        recorded_by=request.identity,
    )
    clearance, total_remitted = _sync_clearance(order, proof)
    audit.record(
        request,
        "cash_handover_recorded",
        restaurant_id=order.restaurant_id,
        after={
            "order_id": str(order.pk),
            "reference": handover.reference,
            "state": "verified" if clearance.cash_verified else "short",
        },
        reason=f"{handover.reference} {format(amount, '.2f')} {order.currency} ({format(total_remitted, '.2f')}/{format(proof.cash_collected, '.2f')})",
    )
    return (
        {
            "handover": _serialize_handover(handover),
            "order": _fresh_order_payload(order.pk),
            "replayed": False,
        },
        201,
        None,
    )


def _parse_int(raw):
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw if raw > 0 else None
    if isinstance(raw, str) and raw.isascii() and raw.isdigit() and len(raw) <= 18:
        value = int(raw)
        return value if value > 0 else None
    return None


def _open_dispute(request):
    data = request.data
    raw_ref, ref_ok = _data_single(data, "dispute_reference")
    raw_amount, amt_ok = _data_single(data, "amount")
    raw_reason, rsn_ok = _data_single(data, "reason")
    raw_evidence, ev_ok = _data_single(data, "evidence")
    raw_currency, cur_ok = _data_single(data, "currency")
    if not (ref_ok and amt_ok and rsn_ok and ev_ok and cur_ok):
        return None, 400, "invalid"

    dispute_ref, ok1 = _parse_text(raw_ref, max_len=128, required=True)
    reason, ok2 = _parse_text(raw_reason, max_len=500, required=True)
    evidence, ok3 = _parse_text(raw_evidence, max_len=255, required=True)
    amount = _parse_positive_amount(raw_amount)
    if not (ok1 and ok2 and ok3) or amount is None:
        return None, 400, "invalid"

    currency = ""
    if raw_currency is not None and str(raw_currency).strip() != "":
        if not isinstance(raw_currency, str) or not _CURRENCY_RE.fullmatch(raw_currency.strip()):
            return None, 400, "invalid"
        currency = raw_currency.strip()

    order, proof, status, err = _lock_cod_order(data)
    if err is not None:
        return None, status, err
    if currency and currency != order.currency:
        return None, 409, "currency_mismatch"

    existing = CashDispute.objects.filter(reference=dispute_ref).first()
    if existing is not None:
        if (
            existing.order_id == order.pk
            and existing.amount == amount
            and existing.reason == reason
            and existing.evidence == evidence
            and existing.currency == order.currency
        ):
            return (
                {
                    "dispute": _serialize_dispute(existing),
                    "order": _fresh_order_payload(order.pk),
                    "replayed": True,
                },
                200,
                None,
            )
        return None, 409, "dispute_conflict"

    open_total = (
        CashDispute.objects.filter(order=order, status=CashDisputeStatus.OPEN).aggregate(
            total=Sum("amount")
        )["total"]
        or ZERO
    )
    if open_total + amount > proof.cash_collected:
        return None, 409, "exceeds_cash_collected"

    dispute = CashDispute.objects.create(
        order=order,
        driver=proof.offer.driver,
        currency=order.currency,
        amount=amount,
        reference=dispute_ref,
        reason=reason,
        evidence=evidence,
        opened_by=request.identity,
    )
    _sync_clearance(order, proof)
    audit.record(
        request,
        "cash_dispute_opened",
        restaurant_id=order.restaurant_id,
        after={
            "order_id": str(order.pk),
            "reference": dispute.reference,
            "state": dispute.status,
            "revision": dispute.revision,
        },
        reason=reason,
    )
    return (
        {
            "dispute": _serialize_dispute(dispute),
            "order": _fresh_order_payload(order.pk),
            "replayed": False,
        },
        201,
        None,
    )


def _resolve_dispute(request):
    data = request.data
    raw_id, id_ok = _data_single(data, "dispute_id")
    raw_rev, rev_ok = _data_single(data, "revision")
    raw_res, res_ok = _data_single(data, "resolution")
    raw_reason, rsn_ok = _data_single(data, "reason")
    raw_evidence, ev_ok = _data_single(data, "evidence")
    if not (id_ok and rev_ok and res_ok and rsn_ok and ev_ok):
        return None, 400, "invalid"

    dispute_id = _parse_uuid(raw_id)
    revision = _parse_int(raw_rev)
    resolution, ok1 = _parse_text(raw_res, max_len=24, required=True)
    reason, ok2 = _parse_text(raw_reason, max_len=500, required=True)
    evidence, ok3 = _parse_text(raw_evidence, max_len=255, required=True)
    if (
        dispute_id is None
        or revision is None
        or not (ok1 and ok2 and ok3)
        or resolution not in CashDisputeResolution.values
    ):
        return None, 400, "invalid"

    lookup = CashDispute.objects.filter(pk=dispute_id).values("order_id").first()
    if lookup is None:
        return None, 404, "dispute_not_found"

    order = Order.objects.select_for_update(of=("self",)).filter(pk=lookup["order_id"]).first()
    if order is None or order.payment_method != "cash_on_delivery":
        return None, 409, "not_cod_order"
    proof = DeliveryProof.objects.filter(trip__order=order).first()
    if proof is None or proof.cash_collected is None:
        return None, 409, "not_delivered"

    dispute = CashDispute.objects.select_for_update().get(pk=dispute_id)
    if dispute.status == CashDisputeStatus.RESOLVED:
        if (
            dispute.resolution == resolution
            and dispute.resolution_reason == reason
            and dispute.resolution_evidence == evidence
        ):
            return (
                {
                    "dispute": _serialize_dispute(dispute),
                    "order": _fresh_order_payload(order.pk),
                    "replayed": True,
                },
                200,
                None,
            )
        return None, 409, "dispute_conflict"

    if dispute.revision != revision:
        return None, 409, "stale_revision"

    remitted = (
        CashHandover.objects.filter(order=order).aggregate(total=Sum("amount"))["total"] or ZERO
    )
    if resolution == CashDisputeResolution.CLEARED and remitted < proof.cash_collected:
        return None, 409, "shortage_open"

    prev_rev = dispute.revision
    dispute.status = CashDisputeStatus.RESOLVED
    dispute.resolution = resolution
    dispute.resolution_reason = reason
    dispute.resolution_evidence = evidence
    dispute.resolved_by = request.identity
    dispute.resolved_at = timezone.now()
    dispute.revision += 1
    dispute.save(
        update_fields=[
            "status",
            "resolution",
            "resolution_reason",
            "resolution_evidence",
            "resolved_by",
            "resolved_at",
            "revision",
        ]
    )
    clearance, _ = _sync_clearance(order, proof)
    audit.record(
        request,
        "cash_dispute_resolved",
        restaurant_id=order.restaurant_id,
        before={
            "order_id": str(order.pk),
            "reference": dispute.reference,
            "state": "open",
            "revision": prev_rev,
        },
        after={
            "order_id": str(order.pk),
            "reference": dispute.reference,
            "state": "verified" if clearance.cash_verified else resolution,
            "revision": dispute.revision,
        },
        reason=reason,
    )
    return (
        {
            "dispute": _serialize_dispute(dispute),
            "order": _fresh_order_payload(order.pk),
            "replayed": False,
        },
        200,
        None,
    )


def _wants_json(request):
    return request.GET.get("format") == "json" or request.content_type == "application/json"


def _render_console_response(request, filters, *, status=200, error_code=None, success_msg=None):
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
    page = Paginator(serialized_all, 25).get_page(filters["page"] or 1)
    page_orders = list(page.object_list)

    if filters["format"] == "json":
        return JsonResponse(
            {
                "filters": {
                    key: filters[key]
                    for key in ("start", "end", "currency", "driver_id", "reference")
                },
                "orders": page_orders,
                "totals_by_currency": totals_by_currency,
                "page": page.number,
                "has_next": page.has_next(),
                "has_previous": page.has_previous(),
            },
            status=status,
        )

    locale = 0 if request.identity.language == "en" else 1
    for item in page_orders:
        item["status_label"] = _STATUS_LABELS[item["handover_status"]][locale]
    error_msg = (
        _ERROR_LABELS.get(error_code, _ERROR_LABELS["invalid"])[locale] if error_code else None
    )
    totals_rows = [{"currency": cur, **amounts} for cur, amounts in totals_by_currency.items()]
    return render_console(
        request,
        "finance/handovers.html",
        {
            "filters": filters,
            "orders": page_orders,
            "totals_rows": totals_rows,
            "page": page,
            "error": error_msg,
            "success": success_msg,
            "filter_query": _page_query(filters),
            "json_query": _page_query(filters, format="json"),
            "prev_query": _page_query(filters, page=page.previous_page_number())
            if page.has_previous()
            else "",
            "next_query": _page_query(filters, page=page.next_page_number())
            if page.has_next()
            else "",
        },
        status=status,
    )


@core.endpoint(method=("GET", "POST"), access="platform")
@transaction.atomic
def handovers_console(request):
    denial = console_denial(request, "cashier")
    if denial is not None:
        return denial

    filters, err = _parse_console_filters(request.GET)
    if err is not None:
        return core.error(err, 400)

    if request.method == "POST":
        action, act_ok = _data_single(request.data, "action")
        if not act_ok or not isinstance(action, str):
            return (
                core.error("invalid", 400)
                if _wants_json(request)
                else _render_console_response(request, filters, status=400, error_code="invalid")
            )
        allow_naive = request.content_type != "application/json"
        try:
            with transaction.atomic():
                if action == "record_handover":
                    payload, status, error_code = _record_handover(
                        request, allow_naive_form=allow_naive
                    )
                elif action == "open_dispute":
                    payload, status, error_code = _open_dispute(request)
                elif action == "resolve_dispute":
                    payload, status, error_code = _resolve_dispute(request)
                else:
                    payload, status, error_code = None, 400, "invalid"
        except IntegrityError:
            payload, status, error_code = (
                None,
                409,
                "dispute_conflict"
                if action in ("open_dispute", "resolve_dispute")
                else "handover_conflict",
            )

        if _wants_json(request):
            if error_code is not None:
                return core.error(error_code, status)
            return JsonResponse(payload, status=status)
        locale = 0 if request.identity.language == "en" else 1
        success_msg = None
        if error_code is None:
            messages = {
                "record_handover": ("Handover recorded.", "تم تسجيل تسليم النقد."),
                "open_dispute": ("Dispute opened.", "تم فتح النزاع."),
                "resolve_dispute": ("Dispute resolved.", "تم حل النزاع."),
            }
            success_msg = messages[action][locale]
        return _render_console_response(
            request, filters, status=status, error_code=error_code, success_msg=success_msg
        )

    return _render_console_response(request, filters)


urlpatterns = [
    path("delivery/balance", driver_balance),
    path("staff/console/handovers", handovers_console),
]
