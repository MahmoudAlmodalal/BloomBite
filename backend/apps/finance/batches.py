"""Finance settlement batches console and JSON endpoint (#99)."""

import re
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from urllib.parse import urlencode
from uuid import UUID

from django.core.exceptions import ObjectDoesNotExist
from django.core.paginator import Paginator
from django.db import IntegrityError, OperationalError, transaction
from django.db.models import F, Q
from django.http import JsonResponse
from django.urls import path
from django.utils import timezone

from apps.accounts import audit, core
from apps.accounts.console import console_denial
from apps.accounts.rollout import redirect_product_page
from apps.catalog.models import Restaurant
from apps.delivery.models import Driver
from apps.orders.models import DeliveryProof, Order, Trip, TripOffer

from . import batch_models  # noqa: F401
from .batch_models import (
    BatchDecisionAction,
    BatchStatus,
    BeneficiaryType,
    SettlementBatch,
    SettlementBatchDecision,
    SettlementBatchItem,
)
from .ledger import ZERO, LedgerEntry, LedgerEntryKind, order_links, payout_eligibility

_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_CONFLICT_SQLSTATES = ("40001", "40P01")
_MAX_WINDOW_DAYS = 366
_GET_PARAMS = {
    "grant_id",
    "start",
    "end",
    "currency",
    "beneficiary_type",
    "beneficiary_id",
    "status",
    "batch_id",
    "format",
    "page",
    "legacy",
}

_ERROR_LABELS = {
    "invalid": ("Check the submitted fields.", "تحقق من الحقول المرسلة."),
    "not_found": ("Record not found.", "السجل غير موجود."),
    "no_eligible_entries": (
        "No eligible unbatched entries found for this beneficiary and period.",
        "لا توجد قيود مؤهلة غير مجمّعة لهذا المستفيد وهذه الفترة.",
    ),
    "entry_already_batched": (
        "One or more selected entries are already reserved in another batch.",
        "قيد واحد أو أكثر محجوز بالفعل في دفعة أخرى.",
    ),
    "negative_entry_omitted": (
        "All eligible negative entries before the period cutoff must be included.",
        "يجب تضمين جميع القيود السالبة المؤهلة قبل نهاية الفترة.",
    ),
    "self_approval_forbidden": (
        "You cannot review a batch you prepared or submitted.",
        "لا يمكنك مراجعة دفعة قمت بإعدادها أو إعادة تقديمها.",
    ),
    "stale_revision": (
        "Refresh before retrying; the batch changed.",
        "حدّث الصفحة قبل إعادة المحاولة؛ تم تعديل الدفعة.",
    ),
    "invalid_transition": (
        "This action is not valid for the current batch status.",
        "هذا الإجراء غير متاح لحالة الدفعة الحالية.",
    ),
    "total_mismatch": (
        "Batch totals do not reconcile to the contributing entries.",
        "إجماليات الدفعة لا تطابق القيود المضمّنة.",
    ),
    "disputed": ("Order is disputed.", "الطلب متنازع عليه."),
    "cash_unverified": ("Cash handover is unverified.", "تسليم النقد غير متحقق."),
    "provider_unverified": ("Provider payment is unverified.", "الدفع الإلكتروني غير متحقق."),
    "unresolved_refund": ("Order has an unresolved refund.", "يوجد استرداد غير محسوم للطلب."),
    "conflict": (
        "Concurrent update detected. Refresh and retry.",
        "حدث تحديث متزامن. حدّث الصفحة وأعد المحاولة.",
    ),
}
_STATUS_LABELS = {
    BatchStatus.PENDING_REVIEW: ("Pending review", "بانتظار المراجعة"),
    BatchStatus.RETURNED: ("Returned", "معادة"),
    BatchStatus.APPROVED: ("Approved", "معتمدة"),
}
_BENEFICIARY_LABELS = {
    BeneficiaryType.RESTAURANT: ("Restaurant", "مطعم"),
    BeneficiaryType.DRIVER: ("Driver", "سائق"),
}


def _money(value):
    return format(value if value is not None else ZERO, ".2f")


def _single(data, key):
    if hasattr(data, "getlist"):
        values = data.getlist(key)
        if len(values) > 1:
            return None, False
        return (values[0] if values else None), True
    return data.get(key), True


def _parse_date(raw):
    if not raw or not _DATE_RE.fullmatch(raw):
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError:
        return None


def _parse_uuid(raw):
    if not isinstance(raw, str):
        return None
    try:
        return UUID(raw.strip())
    except ValueError:
        return None


def _parse_pos_int(raw):
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw if raw > 0 else None
    if isinstance(raw, str) and raw.isascii() and raw.isdigit() and len(raw) <= 18:
        value = int(raw)
        return value if value > 0 else None
    return None


def _parse_text(raw, *, max_len=500, required=False):
    if raw is None:
        return (None if required else ""), not required
    if not isinstance(raw, str):
        return None, False
    cleaned = raw.strip()
    if required and not cleaned:
        return None, False
    if len(cleaned) > max_len:
        return None, False
    return cleaned, True


def _parse_beneficiary_id(beneficiary_type, raw):
    if beneficiary_type == BeneficiaryType.RESTAURANT:
        parsed = _parse_uuid(raw)
        return (str(parsed), parsed) if parsed is not None else (None, None)
    if beneficiary_type == BeneficiaryType.DRIVER:
        parsed = _parse_pos_int(raw)
        return (str(parsed), parsed) if parsed is not None else (None, None)
    return None, None


def _parse_entry_ids(data):
    if "entry_ids" not in data:
        return None, True
    if hasattr(data, "getlist"):
        raw_vals = [v.strip() for v in data.getlist("entry_ids") if v.strip()]
        if len(raw_vals) == 1 and "," in raw_vals[0]:
            raw_vals = [part.strip() for part in raw_vals[0].split(",") if part.strip()]
        if not raw_vals:
            return None, False
    else:
        raw = data.get("entry_ids")
        if raw is None:
            return None, True
        if not isinstance(raw, list) or not raw:
            return None, False
        raw_vals = raw
    parsed = []
    seen = set()
    for item in raw_vals:
        uid = _parse_uuid(item)
        if uid is None or uid in seen:
            return None, False
        seen.add(uid)
        parsed.append(uid)
    return parsed, True


def _utc_bounds(start_date, end_date):
    return (
        datetime.combine(start_date, time.min, tzinfo=UTC),
        datetime.combine(end_date, time.min, tzinfo=UTC),
    )


def _hold_bucket(reason):
    if reason == "disputed":
        return "disputed"
    if reason in ("cash_unverified", "provider_unverified"):
        return "unreconciled"
    return "held"


def _entry_amount(entry, beneficiary_type):
    return (
        entry.restaurant if beneficiary_type == BeneficiaryType.RESTAURANT else entry.driver_amount
    )


def _beneficiary_entry_filter(beneficiary_type, beneficiary_pk):
    if beneficiary_type == BeneficiaryType.RESTAURANT:
        return Q(order__restaurant_id=beneficiary_pk) & ~Q(restaurant=ZERO)
    return Q(driver_id=beneficiary_pk) & ~Q(driver_amount=ZERO)


def _negative_entry_filter(beneficiary_type):
    if beneficiary_type == BeneficiaryType.RESTAURANT:
        return Q(restaurant__lt=ZERO)
    return Q(driver_amount__lt=ZERO)


def _beneficiary_label(beneficiary_type, obj):
    if obj is None:
        return ""
    if beneficiary_type == BeneficiaryType.RESTAURANT:
        return obj.name_en or obj.slug
    user = getattr(getattr(obj, "grant", None), "user", None)
    return (user.name or user.email) if user is not None else f"Driver #{obj.pk}"


def _clearance_for(order):
    try:
        return order.clearance
    except ObjectDoesNotExist:
        return None


def _resolve_beneficiary(beneficiary_type, beneficiary_pk):
    if beneficiary_type == BeneficiaryType.RESTAURANT:
        return Restaurant.objects.filter(pk=beneficiary_pk).first()
    return Driver.objects.select_related("grant__user").filter(pk=beneficiary_pk).first()


def _lock_and_write_orders(order_ids, *, write=True):
    ids = sorted(set(order_ids))
    if not ids:
        return []
    locked = list(Order.objects.select_for_update(of=("self",)).filter(pk__in=ids).order_by("pk"))
    if write and locked:
        Order.objects.filter(pk__in=[o.pk for o in locked]).update(updated_at=F("updated_at"))
    return locked


def _candidate_entries_qs(beneficiary_type, beneficiary_pk, currency, start_dt, end_dt):
    return (
        LedgerEntry.objects.filter(
            _beneficiary_entry_filter(beneficiary_type, beneficiary_pk),
            currency=currency,
        )
        .filter(
            Q(posted_at__gte=start_dt, posted_at__lt=end_dt)
            | (Q(posted_at__lt=start_dt) & _negative_entry_filter(beneficiary_type))
        )
        .select_related("order", "order__clearance", "order__terms_snapshot", "driver__grant__user")
        .order_by("posted_at", "id")
    )


def _sale_map(order_ids):
    if not order_ids:
        return {}
    return {
        row.order_id: row
        for row in LedgerEntry.objects.filter(order_id__in=order_ids, kind=LedgerEntryKind.SALE)
    }


def _active_batch_map(entry_ids, beneficiary_type):
    if not entry_ids:
        return {}
    return {
        entry_id: str(batch_id)
        for entry_id, batch_id in SettlementBatchItem.objects.filter(
            ledger_entry_id__in=entry_ids,
            beneficiary_type=beneficiary_type,
            active=True,
        ).values_list("ledger_entry_id", "batch_id")
    }


def _serialize_candidate(
    entry, beneficiary_type, amount, is_carry_in, *, hold_reason="", bucket=""
):
    order = entry.order
    row = {
        "ledger_entry_id": str(entry.id),
        "entry_reference": entry.reference,
        "order_id": str(order.pk),
        "order_reference": order.reference,
        "kind": entry.kind,
        "amount": _money(amount),
        "is_carry_in": is_carry_in,
        "posted_at": entry.posted_at.isoformat(),
        "links": order_links(order.pk, order.reference),
    }
    if hold_reason:
        row["hold_reason"] = hold_reason
        row["bucket"] = bucket
    return row


def _collect_group(beneficiary_type, beneficiary_obj, currency, start_dt, end_dt):
    b_pk = beneficiary_obj.pk
    entries = list(_candidate_entries_qs(beneficiary_type, b_pk, currency, start_dt, end_dt))
    entry_ids = [e.id for e in entries]
    order_ids = {e.order_id for e in entries}
    sale_by_order = _sale_map(order_ids)
    active_map = _active_batch_map(entry_ids, beneficiary_type)

    eligible = []
    eligible_objs = []
    eligible_total = ZERO
    carry_in_total = ZERO
    carry_in_count = 0

    excluded_entries = []
    held_total = ZERO
    held_count = 0
    disputed_total = ZERO
    disputed_count = 0
    unreconciled_total = ZERO
    unreconciled_count = 0

    already_included = []
    already_total = ZERO

    for entry in entries:
        amount = _entry_amount(entry, beneficiary_type)
        is_carry_in = entry.posted_at < start_dt
        if entry.id in active_map:
            row = _serialize_candidate(entry, beneficiary_type, amount, is_carry_in)
            row["batch_id"] = active_map[entry.id]
            already_included.append(row)
            already_total += amount
            continue

        ok, reason = payout_eligibility(
            entry.order,
            clearance=_clearance_for(entry.order),
            sale_entry=sale_by_order.get(entry.order_id),
        )
        if ok:
            eligible.append(_serialize_candidate(entry, beneficiary_type, amount, is_carry_in))
            eligible_objs.append((entry, amount, is_carry_in))
            eligible_total += amount
            if is_carry_in:
                carry_in_total += amount
                carry_in_count += 1
        else:
            bucket = _hold_bucket(reason)
            excluded_entries.append(
                _serialize_candidate(
                    entry, beneficiary_type, amount, is_carry_in, hold_reason=reason, bucket=bucket
                )
            )
            if bucket == "disputed":
                disputed_total += amount
                disputed_count += 1
            elif bucket == "unreconciled":
                unreconciled_total += amount
                unreconciled_count += 1
            else:
                held_total += amount
                held_count += 1

    # Surface delivered orders in [start_dt, end_dt) without a posted sale entry.
    proof_filter = {
        "offer__status": TripOffer.Status.COMPLETED,
        "trip__status": Trip.Status.DELIVERED,
        "trip__order__currency": currency,
        "created_at__gte": start_dt,
        "created_at__lt": end_dt,
    }
    if beneficiary_type == BeneficiaryType.RESTAURANT:
        proof_filter["trip__order__restaurant_id"] = b_pk
    else:
        proof_filter["offer__driver_id"] = b_pk

    proofs = (
        DeliveryProof.objects.filter(**proof_filter)
        .select_related("trip__order", "trip__order__clearance", "trip__order__terms_snapshot")
        .order_by("created_at", "pk")
    )
    unposted_orders = []
    proof_order_ids = [p.trip.order_id for p in proofs]
    posted_sale_ids = set(
        LedgerEntry.objects.filter(
            order_id__in=proof_order_ids, kind=LedgerEntryKind.SALE
        ).values_list("order_id", flat=True)
    )
    for proof in proofs:
        order = proof.trip.order
        if order.pk in posted_sale_ids:
            continue
        _, reason = payout_eligibility(order, clearance=_clearance_for(order), sale_entry=None)
        bucket = _hold_bucket(reason)
        if bucket == "disputed":
            disputed_count += 1
        elif bucket == "unreconciled":
            unreconciled_count += 1
        else:
            held_count += 1
        unposted_orders.append(
            {
                "order_id": str(order.pk),
                "order_reference": order.reference,
                "order_total": _money(order.total),
                "delivered_at": proof.created_at.isoformat(),
                "hold_reason": reason,
                "bucket": bucket,
                "amount": None,
                "links": order_links(order.pk, order.reference),
            }
        )

    recomputed = sum((Decimal(row["amount"]) for row in eligible), ZERO)
    return {
        "data": {
            "beneficiary_type": beneficiary_type,
            "beneficiary_id": str(b_pk),
            "beneficiary_label": _beneficiary_label(beneficiary_type, beneficiary_obj),
            "currency": currency,
            "eligible_count": len(eligible),
            "eligible_total": _money(eligible_total),
            "carry_in_count": carry_in_count,
            "carry_in_total": _money(carry_in_total),
            "reconciles": recomputed == eligible_total,
            "eligible_entries": eligible,
            "already_included_count": len(already_included),
            "already_included_total": _money(already_total),
            "already_included": already_included,
            "excluded": {
                "held_total": _money(held_total),
                "held_count": held_count,
                "disputed_total": _money(disputed_total),
                "disputed_count": disputed_count,
                "unreconciled_total": _money(unreconciled_total),
                "unreconciled_count": unreconciled_count,
                "entries": excluded_entries,
                "unposted_orders": unposted_orders,
            },
        },
        "eligible_objs": eligible_objs,
        "excluded_entries": excluded_entries,
        "active_map": active_map,
        "all_entries": entries,
    }


def _build_preview(filters):
    start_dt, end_dt = filters["start_dt"], filters["end_dt"]
    keys = set()
    entries_qs = LedgerEntry.objects.select_related("order")
    if filters["currency"]:
        entries_qs = entries_qs.filter(currency=filters["currency"])
    entries_qs = entries_qs.filter(
        Q(posted_at__gte=start_dt, posted_at__lt=end_dt)
        | (Q(posted_at__lt=start_dt) & (Q(restaurant__lt=ZERO) | Q(driver_amount__lt=ZERO)))
    )
    for entry in entries_qs:
        if entry.restaurant != ZERO and (entry.posted_at >= start_dt or entry.restaurant < ZERO):
            keys.add((BeneficiaryType.RESTAURANT, entry.order.restaurant_id, entry.currency))
        if (
            entry.driver_id is not None
            and entry.driver_amount != ZERO
            and (entry.posted_at >= start_dt or entry.driver_amount < ZERO)
        ):
            keys.add((BeneficiaryType.DRIVER, entry.driver_id, entry.currency))

    proof_qs = DeliveryProof.objects.filter(
        offer__status=TripOffer.Status.COMPLETED,
        trip__status=Trip.Status.DELIVERED,
        created_at__gte=start_dt,
        created_at__lt=end_dt,
    ).select_related("trip__order", "offer")
    if filters["currency"]:
        proof_qs = proof_qs.filter(trip__order__currency=filters["currency"])
    for proof in proof_qs:
        order = proof.trip.order
        keys.add((BeneficiaryType.RESTAURANT, order.restaurant_id, order.currency))
        keys.add((BeneficiaryType.DRIVER, proof.offer.driver_id, order.currency))

    groups = []
    for btype, bpk, cur in sorted(keys, key=lambda item: (item[0], str(item[1]), item[2])):
        if filters["beneficiary_type"] and btype != filters["beneficiary_type"]:
            continue
        if filters["beneficiary_pk"] is not None and bpk != filters["beneficiary_pk"]:
            continue
        obj = _resolve_beneficiary(btype, bpk)
        if obj is None:
            continue
        group = _collect_group(btype, obj, cur, start_dt, end_dt)["data"]
        if (
            group["eligible_count"]
            or group["already_included_count"]
            or group["excluded"]["held_count"]
            or group["excluded"]["disputed_count"]
            or group["excluded"]["unreconciled_count"]
        ):
            groups.append(group)
    return groups


def _serialize_item(item):
    order = item.order
    entry = item.ledger_entry
    return {
        "id": str(item.id),
        "ledger_entry_id": str(item.ledger_entry_id),
        "entry_reference": entry.reference,
        "order_id": str(item.order_id),
        "order_reference": order.reference,
        "kind": entry.kind,
        "amount": _money(item.amount),
        "is_carry_in": item.is_carry_in,
        "posted_at": item.entry_posted_at.isoformat(),
        "active": item.active,
        "links": order_links(order.pk, order.reference),
    }


def _serialize_decision(decision):
    return {
        "id": str(decision.id),
        "action": decision.action,
        "submission": decision.submission,
        "revision": decision.revision,
        "previous_status": decision.previous_status,
        "new_status": decision.new_status,
        "total_amount": _money(decision.total_amount),
        "carry_in_amount": _money(decision.carry_in_amount),
        "entry_count": decision.entry_count,
        "actor_id": decision.actor_id,
        "reason": decision.reason,
        "created_at": decision.created_at.isoformat(),
    }


def _serialize_batch(batch, *, include_detail=False):
    obj = batch.restaurant if batch.beneficiary_type == BeneficiaryType.RESTAURANT else batch.driver
    payload = {
        "id": str(batch.id),
        "beneficiary_type": batch.beneficiary_type,
        "beneficiary_id": batch.beneficiary_id,
        "beneficiary_label": _beneficiary_label(batch.beneficiary_type, obj),
        "currency": batch.currency,
        "start": batch.period_start.astimezone(UTC).date().isoformat(),
        "end": batch.period_end.astimezone(UTC).date().isoformat(),
        "period_start": batch.period_start.isoformat(),
        "period_end": batch.period_end.isoformat(),
        "status": batch.status,
        "submission": batch.submission,
        "revision": batch.revision,
        "total_amount": _money(batch.total_amount),
        "carry_in_amount": _money(batch.carry_in_amount),
        "negative_balance": batch.total_amount < ZERO,
        "entry_count": batch.entry_count,
        "prepared_by_id": batch.prepared_by_id,
        "prepared_at": batch.prepared_at.isoformat(),
        "submitted_by_id": batch.submitted_by_id,
        "submitted_at": batch.submitted_at.isoformat(),
        "reviewed_by_id": batch.reviewed_by_id,
        "reviewed_at": batch.reviewed_at.isoformat() if batch.reviewed_at else None,
        "return_reason": batch.return_reason,
        "notes": batch.notes,
    }
    if include_detail:
        sub_items = [
            item
            for item in batch.items.select_related("ledger_entry", "order").filter(
                submission=batch.submission
            )
        ]
        recomputed = sum((item.amount for item in sub_items), ZERO)
        origins = _active_batch_map(
            {item.ledger_entry.original_id for item in sub_items if item.ledger_entry.original_id},
            batch.beneficiary_type,
        )
        payload["unpaid_approval"] = batch.status == BatchStatus.APPROVED and not hasattr(
            batch, "payout"
        )
        payload["items"] = []
        for item in sub_items:
            row = _serialize_item(item)
            origin = origins.get(item.ledger_entry.original_id)
            row["original_batch_id"] = origin if origin != str(batch.pk) else None
            payload["items"].append(row)
        payload["reconciles"] = (
            recomputed == batch.total_amount and len(sub_items) == batch.entry_count
        )
        payload["decisions"] = [_serialize_decision(d) for d in batch.decisions.all()]
    return payload


def _select_entries(collected, requested_ids):
    if requested_ids is None:
        return collected["eligible_objs"], None, 200
    all_by_id = {e.id: e for e in collected["all_entries"]}
    eligible_by_id = {e.id: (e, amt, carry) for e, amt, carry in collected["eligible_objs"]}
    active_map = collected["active_map"]
    selected = []
    for uid in requested_ids:
        if uid in active_map:
            return None, "entry_already_batched", 409
        if uid not in all_by_id:
            return None, "invalid", 400
        if uid not in eligible_by_id:
            excluded_match = next(
                (
                    row
                    for row in collected["excluded_entries"]
                    if row["ledger_entry_id"] == str(uid)
                ),
                None,
            )
            reason = excluded_match["hold_reason"] if excluded_match else "invalid"
            return None, reason, 409
        selected.append(eligible_by_id[uid])
    selected_set = {e.id for e, _, _ in selected}
    for entry, amt, _ in collected["eligible_objs"]:
        if amt < ZERO and entry.id not in selected_set:
            return None, "negative_entry_omitted", 409
    return selected, None, 200


def _prepare_batch(request):
    data = request.data
    btype, bt_ok = _single(data, "beneficiary_type")
    raw_bid, bi_ok = _single(data, "beneficiary_id")
    currency, cur_ok = _single(data, "currency")
    raw_start, s_ok = _single(data, "start")
    raw_end, e_ok = _single(data, "end")
    raw_notes, n_ok = _parse_text(_single(data, "notes")[0], max_len=500, required=False)
    entry_ids, ids_ok = _parse_entry_ids(data)
    if not (bt_ok and bi_ok and cur_ok and s_ok and e_ok and n_ok and ids_ok):
        return None, 400, "invalid", None
    if btype not in BeneficiaryType.values:
        return None, 400, "invalid", None
    _, bpk = _parse_beneficiary_id(btype, raw_bid)
    if bpk is None or not isinstance(currency, str) or not _CURRENCY_RE.fullmatch(currency.strip()):
        return None, 400, "invalid", None
    currency = currency.strip()
    start_date = _parse_date(raw_start.strip()) if isinstance(raw_start, str) else None
    end_date = _parse_date(raw_end.strip()) if isinstance(raw_end, str) else None
    if (
        start_date is None
        or end_date is None
        or start_date >= end_date
        or (end_date - start_date).days > _MAX_WINDOW_DAYS
    ):
        return None, 400, "invalid", None

    beneficiary = _resolve_beneficiary(btype, bpk)
    if beneficiary is None:
        return None, 404, "not_found", None

    start_dt, end_dt = _utc_bounds(start_date, end_date)
    pre_order_ids = list(
        _candidate_entries_qs(btype, bpk, currency, start_dt, end_dt).values_list(
            "order_id", flat=True
        )
    )
    _lock_and_write_orders(pre_order_ids, write=True)

    collected = _collect_group(btype, beneficiary, currency, start_dt, end_dt)
    selected, err_code, err_status = _select_entries(collected, entry_ids)
    if err_code is not None:
        transaction.set_rollback(True)
        return None, err_status, err_code, {"excluded": collected["data"]["excluded"]}
    if not selected:
        transaction.set_rollback(True)
        return None, 409, "no_eligible_entries", {"excluded": collected["data"]["excluded"]}

    total_amount = sum((amt for _, amt, _ in selected), ZERO)
    if total_amount <= ZERO:
        transaction.set_rollback(True)
        return None, 409, "nonpositive_batch", None
    carry_in_amount = sum((amt for _, amt, carry in selected if carry), ZERO)
    now = timezone.now()
    batch = SettlementBatch.objects.create(
        beneficiary_type=btype,
        restaurant=beneficiary if btype == BeneficiaryType.RESTAURANT else None,
        driver=beneficiary if btype == BeneficiaryType.DRIVER else None,
        currency=currency,
        period_start=start_dt,
        period_end=end_dt,
        status=BatchStatus.PENDING_REVIEW,
        submission=1,
        revision=1,
        total_amount=total_amount,
        carry_in_amount=carry_in_amount,
        entry_count=len(selected),
        prepared_by=request.identity,
        prepared_at=now,
        submitted_by=request.identity,
        submitted_at=now,
        notes=raw_notes,
    )
    SettlementBatchItem.objects.bulk_create(
        [
            SettlementBatchItem(
                batch=batch,
                submission=1,
                ledger_entry=entry,
                order_id=entry.order_id,
                beneficiary_type=btype,
                amount=amount,
                is_carry_in=is_carry_in,
                entry_posted_at=entry.posted_at,
                active=True,
            )
            for entry, amount, is_carry_in in selected
        ]
    )
    SettlementBatchDecision.objects.create(
        batch=batch,
        action=BatchDecisionAction.PREPARE,
        submission=1,
        revision=1,
        previous_status="",
        new_status=BatchStatus.PENDING_REVIEW,
        total_amount=total_amount,
        carry_in_amount=carry_in_amount,
        entry_count=len(selected),
        actor=request.identity,
        reason=raw_notes or "Prepared settlement batch",
        created_at=now,
    )
    audit.record(
        request,
        "settlement_batch_prepare",
        restaurant_id=batch.restaurant_id,
        after={"reference": str(batch.id)[:24], "state": batch.status, "revision": batch.revision},
        reason=f"{btype}:{batch.beneficiary_id} {currency} {start_date}..{end_date} total={_money(total_amount)}",
        status=201,
    )
    return batch, 201, None, {"excluded": collected["data"]["excluded"]}


def recheck_batch_eligibility(batch, *, lock_orders=True, write_orders=True):
    """Recheck batch items, totals, and omitted negative entries; shared with payout (#100)."""
    btype = batch.beneficiary_type
    bpk = batch.restaurant_id if btype == BeneficiaryType.RESTAURANT else batch.driver_id

    active_order_ids = set(batch.items.filter(active=True).values_list("order_id", flat=True))
    # A reservation is not payment. Settle batches containing deductions first,
    # in submission order, so another batch cannot bypass a reserved refund.
    reservations = SettlementBatchItem.objects.filter(
        active=True,
        amount__lt=ZERO,
        beneficiary_type=btype,
        batch__restaurant_id=batch.restaurant_id,
        batch__driver_id=batch.driver_id,
        batch__currency=batch.currency,
        batch__payout__isnull=True,
        entry_posted_at__lt=batch.period_end,
    ).order_by("batch__submitted_at", "batch_id")
    priority = reservations.values_list("batch_id", flat=True).first()
    neg_qs = (
        LedgerEntry.objects.filter(
            _beneficiary_entry_filter(btype, bpk),
            _negative_entry_filter(btype),
            currency=batch.currency,
            posted_at__lt=batch.period_end,
        )
        .exclude(batch_items__beneficiary_type=btype, batch_items__active=True)
        .select_related("order", "order__clearance", "order__terms_snapshot")
        .order_by("posted_at", "id")
    )
    neg_order_ids = set(neg_qs.values_list("order_id", flat=True))
    neg_order_ids.update(reservations.values_list("order_id", flat=True))
    order_ids = sorted(active_order_ids | neg_order_ids)

    if lock_orders and order_ids:
        _lock_and_write_orders(order_ids, write=write_orders)

    items = list(
        batch.items.filter(active=True)
        .select_related("ledger_entry", "order", "order__clearance", "order__terms_snapshot")
        .order_by("entry_posted_at", "id")
    )
    item_order_ids = {item.order_id for item in items}
    sale_by_order = _sale_map(item_order_ids | neg_order_ids)

    ineligible_items = []
    total_amount = ZERO
    carry_in_amount = ZERO
    reconcile_ok = bool(items)
    for item in items:
        entry = item.ledger_entry
        expected_amount = _entry_amount(entry, btype)
        owner_ok = (
            entry.order.restaurant_id == batch.restaurant_id
            if btype == BeneficiaryType.RESTAURANT
            else entry.driver_id == batch.driver_id
        )
        if (
            item.beneficiary_type != btype
            or not owner_ok
            or entry.currency != batch.currency
            or item.amount != expected_amount
        ):
            reconcile_ok = False
        total_amount += item.amount
        if item.is_carry_in:
            carry_in_amount += item.amount

        ok, reason = payout_eligibility(
            item.order,
            clearance=_clearance_for(item.order),
            sale_entry=sale_by_order.get(item.order_id),
        )
        if not ok:
            ineligible_items.append(
                {
                    "ledger_entry_id": str(item.ledger_entry_id),
                    "entry_reference": entry.reference,
                    "order_id": str(item.order_id),
                    "order_reference": item.order.reference,
                    "amount": _money(item.amount),
                    "hold_reason": reason,
                    "bucket": _hold_bucket(reason),
                }
            )

    if (
        total_amount != batch.total_amount
        or carry_in_amount != batch.carry_in_amount
        or len(items) != batch.entry_count
    ):
        reconcile_ok = False

    missing_negative = []
    pending_negative = []
    # Re-evaluate negative entries after locking order rows.
    for entry in (
        LedgerEntry.objects.filter(
            _beneficiary_entry_filter(btype, bpk),
            _negative_entry_filter(btype),
            currency=batch.currency,
            posted_at__lt=batch.period_end,
        )
        .exclude(batch_items__beneficiary_type=btype, batch_items__active=True)
        .select_related("order", "order__clearance", "order__terms_snapshot")
        .order_by("posted_at", "id")
    ):
        amount = _entry_amount(entry, btype)
        is_carry = entry.posted_at < batch.period_start
        ok, reason = payout_eligibility(
            entry.order,
            clearance=_clearance_for(entry.order),
            sale_entry=sale_by_order.get(entry.order_id),
        )
        if ok:
            missing_negative.append(_serialize_candidate(entry, btype, amount, is_carry))
        else:
            pending_negative.append(
                _serialize_candidate(
                    entry, btype, amount, is_carry, hold_reason=reason, bucket=_hold_bucket(reason)
                )
            )

    if not items or total_amount <= ZERO:
        ok, reason = False, "no_eligible_entries"
    elif not reconcile_ok:
        ok, reason = False, "total_mismatch"
    elif ineligible_items:
        ok, reason = False, ineligible_items[0]["hold_reason"]
    elif missing_negative:
        ok, reason = False, "negative_entry_omitted"
    elif priority and priority != batch.pk:
        ok, reason = False, "unpaid_correction"
    else:
        ok, reason = True, ""

    return {
        "ok": ok,
        "reason": reason,
        "ineligible_items": ineligible_items,
        "missing_negative_entries": missing_negative,
        "pending_negative_entries": pending_negative,
        "total_amount": total_amount,
        "carry_in_amount": carry_in_amount,
        "entry_count": len(items),
        "order_ids": order_ids,
    }


def _serialize_recheck(recheck):
    return {
        "ok": recheck["ok"],
        "reason": recheck["reason"],
        "ineligible_items": recheck["ineligible_items"],
        "missing_negative_entries": recheck["missing_negative_entries"],
        "pending_negative_entries": recheck["pending_negative_entries"],
        "total_amount": _money(recheck["total_amount"]),
        "carry_in_amount": _money(recheck["carry_in_amount"]),
        "entry_count": recheck["entry_count"],
    }


def _resubmit_batch(request):
    data = request.data
    raw_id, id_ok = _single(data, "batch_id")
    raw_rev, rev_ok = _single(data, "revision")
    reason, reason_ok = _parse_text(_single(data, "reason")[0], max_len=500, required=True)
    entry_ids, ids_ok = _parse_entry_ids(data)
    if not (id_ok and rev_ok and reason_ok and ids_ok):
        return None, 400, "invalid", None
    batch_uuid = _parse_uuid(raw_id)
    revision = _parse_pos_int(raw_rev)
    if batch_uuid is None or revision is None:
        return None, 400, "invalid", None

    pre = SettlementBatch.objects.filter(pk=batch_uuid).first()
    if pre is None:
        return None, 404, "not_found", None
    if pre.status != BatchStatus.RETURNED:
        return None, 409, "invalid_transition", None
    if pre.revision != revision:
        return None, 409, "stale_revision", None

    btype = pre.beneficiary_type
    bpk = pre.restaurant_id if btype == BeneficiaryType.RESTAURANT else pre.driver_id
    prev_order_ids = set(pre.items.values_list("order_id", flat=True))
    cand_order_ids = set(
        _candidate_entries_qs(
            btype, bpk, pre.currency, pre.period_start, pre.period_end
        ).values_list("order_id", flat=True)
    )
    _lock_and_write_orders(prev_order_ids | cand_order_ids, write=True)

    batch = SettlementBatch.objects.select_for_update(of=("self",)).get(pk=batch_uuid)
    if batch.status != BatchStatus.RETURNED:
        transaction.set_rollback(True)
        return None, 409, "invalid_transition", None
    if batch.revision != revision:
        transaction.set_rollback(True)
        return None, 409, "stale_revision", None
    if batch.items.filter(active=True).exists():
        transaction.set_rollback(True)
        return None, 409, "conflict", None

    beneficiary = _resolve_beneficiary(btype, bpk)
    if beneficiary is None:
        transaction.set_rollback(True)
        return None, 404, "not_found", None

    collected = _collect_group(
        btype, beneficiary, batch.currency, batch.period_start, batch.period_end
    )
    selected, err_code, err_status = _select_entries(collected, entry_ids)
    if err_code is not None:
        transaction.set_rollback(True)
        return None, err_status, err_code, {"excluded": collected["data"]["excluded"]}
    if not selected:
        transaction.set_rollback(True)
        return None, 409, "no_eligible_entries", {"excluded": collected["data"]["excluded"]}

    total_amount = sum((amt for _, amt, _ in selected), ZERO)
    if total_amount <= ZERO:
        transaction.set_rollback(True)
        return None, 409, "nonpositive_batch", None
    carry_in_amount = sum((amt for _, amt, carry in selected if carry), ZERO)
    now = timezone.now()
    batch.submission += 1
    batch.revision += 1
    batch.status = BatchStatus.PENDING_REVIEW
    batch.total_amount = total_amount
    batch.carry_in_amount = carry_in_amount
    batch.entry_count = len(selected)
    batch.submitted_by = request.identity
    batch.submitted_at = now
    batch.save(
        update_fields=[
            "submission",
            "revision",
            "status",
            "total_amount",
            "carry_in_amount",
            "entry_count",
            "submitted_by",
            "submitted_at",
            "updated_at",
        ]
    )
    SettlementBatchItem.objects.bulk_create(
        [
            SettlementBatchItem(
                batch=batch,
                submission=batch.submission,
                ledger_entry=entry,
                order_id=entry.order_id,
                beneficiary_type=btype,
                amount=amount,
                is_carry_in=is_carry_in,
                entry_posted_at=entry.posted_at,
                active=True,
            )
            for entry, amount, is_carry_in in selected
        ]
    )
    SettlementBatchDecision.objects.create(
        batch=batch,
        action=BatchDecisionAction.RESUBMIT,
        submission=batch.submission,
        revision=batch.revision,
        previous_status=BatchStatus.RETURNED,
        new_status=BatchStatus.PENDING_REVIEW,
        total_amount=total_amount,
        carry_in_amount=carry_in_amount,
        entry_count=len(selected),
        actor=request.identity,
        reason=reason,
        created_at=now,
    )
    audit.record(
        request,
        "settlement_batch_resubmit",
        restaurant_id=batch.restaurant_id,
        before={"state": BatchStatus.RETURNED, "revision": revision},
        after={"reference": str(batch.id)[:24], "state": batch.status, "revision": batch.revision},
        reason=reason,
    )
    return batch, 200, None, {"excluded": collected["data"]["excluded"]}


def _approve_batch(request):
    data = request.data
    raw_id, id_ok = _single(data, "batch_id")
    raw_rev, rev_ok = _single(data, "revision")
    reason, reason_ok = _parse_text(_single(data, "reason")[0], max_len=500, required=False)
    if not (id_ok and rev_ok and reason_ok):
        return None, 400, "invalid", None
    batch_uuid = _parse_uuid(raw_id)
    revision = _parse_pos_int(raw_rev)
    if batch_uuid is None or revision is None:
        return None, 400, "invalid", None

    pre = SettlementBatch.objects.filter(pk=batch_uuid).first()
    if pre is None:
        return None, 404, "not_found", None
    if request.identity.pk in (pre.prepared_by_id, pre.submitted_by_id):
        return None, 403, "self_approval_forbidden", None
    if pre.status != BatchStatus.PENDING_REVIEW:
        return None, 409, "invalid_transition", None
    if pre.revision != revision:
        return None, 409, "stale_revision", None

    recheck = recheck_batch_eligibility(pre, lock_orders=True, write_orders=True)
    batch = SettlementBatch.objects.select_for_update(of=("self",)).get(pk=batch_uuid)
    if request.identity.pk in (batch.prepared_by_id, batch.submitted_by_id):
        transaction.set_rollback(True)
        return None, 403, "self_approval_forbidden", None
    if batch.status != BatchStatus.PENDING_REVIEW:
        transaction.set_rollback(True)
        return None, 409, "invalid_transition", None
    if batch.revision != revision:
        transaction.set_rollback(True)
        return None, 409, "stale_revision", None
    active_order_ids = set(batch.items.filter(active=True).values_list("order_id", flat=True))
    if not active_order_ids.issubset(recheck["order_ids"]):
        transaction.set_rollback(True)
        return None, 409, "conflict", None
    if not recheck["ok"]:
        transaction.set_rollback(True)
        return None, 409, recheck["reason"], {"recheck": _serialize_recheck(recheck)}

    now = timezone.now()
    batch.status = BatchStatus.APPROVED
    batch.reviewed_by = request.identity
    batch.reviewed_at = now
    batch.revision += 1
    batch.save(update_fields=["status", "reviewed_by", "reviewed_at", "revision", "updated_at"])
    SettlementBatchDecision.objects.create(
        batch=batch,
        action=BatchDecisionAction.APPROVE,
        submission=batch.submission,
        revision=batch.revision,
        previous_status=BatchStatus.PENDING_REVIEW,
        new_status=BatchStatus.APPROVED,
        total_amount=batch.total_amount,
        carry_in_amount=batch.carry_in_amount,
        entry_count=batch.entry_count,
        actor=request.identity,
        reason=reason or "Approved settlement batch",
        created_at=now,
    )
    audit.record(
        request,
        "settlement_batch_approve",
        restaurant_id=batch.restaurant_id,
        before={"state": BatchStatus.PENDING_REVIEW, "revision": revision},
        after={"reference": str(batch.id)[:24], "state": batch.status, "revision": batch.revision},
        reason=reason or "Approved settlement batch",
    )
    return batch, 200, None, {"recheck": _serialize_recheck(recheck)}


def _return_batch(request):
    data = request.data
    raw_id, id_ok = _single(data, "batch_id")
    raw_rev, rev_ok = _single(data, "revision")
    reason, reason_ok = _parse_text(_single(data, "reason")[0], max_len=500, required=True)
    if not (id_ok and rev_ok and reason_ok):
        return None, 400, "invalid", None
    batch_uuid = _parse_uuid(raw_id)
    revision = _parse_pos_int(raw_rev)
    if batch_uuid is None or revision is None:
        return None, 400, "invalid", None

    pre = SettlementBatch.objects.filter(pk=batch_uuid).first()
    if pre is None:
        return None, 404, "not_found", None
    if request.identity.pk in (pre.prepared_by_id, pre.submitted_by_id):
        return None, 403, "self_approval_forbidden", None
    if pre.status not in (BatchStatus.PENDING_REVIEW, BatchStatus.APPROVED):
        return None, 409, "invalid_transition", None
    if pre.revision != revision:
        return None, 409, "stale_revision", None

    order_ids = list(pre.items.filter(active=True).values_list("order_id", flat=True))
    _lock_and_write_orders(order_ids, write=True)

    batch = SettlementBatch.objects.select_for_update(of=("self",)).get(pk=batch_uuid)
    if request.identity.pk in (batch.prepared_by_id, batch.submitted_by_id):
        transaction.set_rollback(True)
        return None, 403, "self_approval_forbidden", None
    if batch.status == BatchStatus.APPROVED:
        if hasattr(batch, "payout") or recheck_batch_eligibility(batch)["ok"]:
            transaction.set_rollback(True)
            return None, 409, "invalid_transition", None
    elif batch.status != BatchStatus.PENDING_REVIEW:
        transaction.set_rollback(True)
        return None, 409, "invalid_transition", None
    if batch.revision != revision:
        transaction.set_rollback(True)
        return None, 409, "stale_revision", None

    now = timezone.now()
    batch.items.filter(active=True).update(active=False)
    batch.status = BatchStatus.RETURNED
    batch.reviewed_by = request.identity
    batch.reviewed_at = now
    batch.return_reason = reason
    batch.revision += 1
    batch.save(
        update_fields=[
            "status",
            "reviewed_by",
            "reviewed_at",
            "return_reason",
            "revision",
            "updated_at",
        ]
    )
    SettlementBatchDecision.objects.create(
        batch=batch,
        action=BatchDecisionAction.RETURN,
        submission=batch.submission,
        revision=batch.revision,
        previous_status=pre.status,
        new_status=BatchStatus.RETURNED,
        total_amount=batch.total_amount,
        carry_in_amount=batch.carry_in_amount,
        entry_count=batch.entry_count,
        actor=request.identity,
        reason=reason,
        created_at=now,
    )
    audit.record(
        request,
        "settlement_batch_return",
        restaurant_id=batch.restaurant_id,
        before={"state": pre.status, "revision": revision},
        after={"reference": str(batch.id)[:24], "state": batch.status, "revision": batch.revision},
        reason=reason,
    )
    return batch, 200, None, None


def _check_view_access(request):
    session = request.login_session
    if session.native:
        return core.error("forbidden", 403)
    if "grant_id" in request.GET:
        raw_gid, ok = _single(request.GET, "grant_id")
        if not ok:
            return core.error("invalid", 400)
        if raw_gid is None or str(raw_gid) != str(session.grant_id):
            return core.error("forbidden", 403)
    if (
        core.check_permission(session, "settlement_prepare") is not None
        and core.check_permission(session, "settlement_review") is not None
    ):
        return core.error("forbidden", 403)
    return None


def _parse_filters(params):
    if set(params) - _GET_PARAMS:
        return None, "invalid"
    raw = {}
    for key in _GET_PARAMS - {"grant_id"}:
        val, ok = _single(params, key)
        if not ok:
            return None, "invalid"
        raw[key] = val.strip() if isinstance(val, str) else ""

    fmt = raw["format"]
    if fmt not in ("", "html", "json"):
        return None, "invalid"
    if "legacy" in params and raw["legacy"] != "1":
        return None, "invalid"

    today = timezone.now().astimezone(UTC).date()
    start_date = _parse_date(raw["start"]) if raw["start"] else None
    end_date = _parse_date(raw["end"]) if raw["end"] else None
    if (raw["start"] and start_date is None) or (raw["end"] and end_date is None):
        return None, "invalid"
    if start_date == date.max or end_date == date.min:
        return None, "invalid"
    if start_date is None and end_date is None:
        start_date, end_date = today, today + timedelta(days=1)
    elif start_date is not None and end_date is None:
        end_date = start_date + timedelta(days=1)
    elif start_date is None and end_date is not None:
        start_date = end_date - timedelta(days=1)
    if start_date >= end_date or (end_date - start_date).days > _MAX_WINDOW_DAYS:
        return None, "invalid"

    currency = raw["currency"]
    if currency and not _CURRENCY_RE.fullmatch(currency):
        return None, "invalid"

    btype = raw["beneficiary_type"]
    if btype and btype not in BeneficiaryType.values:
        return None, "invalid"

    bid_str, bid_val = "", None
    if raw["beneficiary_id"]:
        if not btype:
            return None, "invalid"
        bid_str, bid_val = _parse_beneficiary_id(btype, raw["beneficiary_id"])
        if bid_val is None:
            return None, "invalid"

    status = raw["status"]
    if status and status not in BatchStatus.values:
        return None, "invalid"

    batch_uuid = None
    if raw["batch_id"]:
        batch_uuid = _parse_uuid(raw["batch_id"])
        if batch_uuid is None:
            return None, "invalid"

    page = _parse_pos_int(raw["page"]) if raw["page"] else 1
    if page is None:
        return None, "invalid"

    start_dt, end_dt = _utc_bounds(start_date, end_date)
    return (
        {
            "start": start_date.isoformat(),
            "end": end_date.isoformat(),
            "start_dt": start_dt,
            "end_dt": end_dt,
            "currency": currency,
            "beneficiary_type": btype,
            "beneficiary_id": bid_str,
            "beneficiary_pk": bid_val,
            "status": status,
            "batch_id": str(batch_uuid) if batch_uuid else "",
            "batch_uuid": batch_uuid,
            "format": fmt,
            "page": page,
            "legacy": raw["legacy"],
        },
        None,
    )


def _page_query(filters, **overrides):
    data = {
        k: filters[k]
        for k in ("start", "end", "currency", "beneficiary_type", "beneficiary_id", "status")
        if filters[k]
    }
    if filters["legacy"] == "1" and overrides.get("format") != "json":
        data["legacy"] = "1"
    data.update({k: v for k, v in overrides.items() if v not in (None, "")})
    return urlencode(data)


def _wants_json(request, filters):
    if filters["format"] == "json":
        return True
    if filters["format"] == "html":
        return False
    return request.method == "POST" and request.content_type == "application/json"


@transaction.atomic
def _render_response(
    request, filters, *, status=200, error_code=None, notice=None, extra_json=None
):
    as_json = _wants_json(request, filters)
    if as_json and error_code:
        return JsonResponse({"error": error_code, **(extra_json or {})}, status=status)
    if as_json and extra_json and "batch" in extra_json:
        return JsonResponse(extra_json, status=status)

    batches = SettlementBatch.objects.select_related("restaurant", "driver__grant__user")
    matches = batches.filter(period_start__lt=filters["end_dt"], period_end__gt=filters["start_dt"])
    for key in ("currency", "beneficiary_type", "status"):
        if filters[key]:
            matches = matches.filter(**{key: filters[key]})
    if filters["beneficiary_pk"] is not None:
        matches = matches.filter(**{filters["beneficiary_type"] + "_id": filters["beneficiary_pk"]})
    page = Paginator(matches, 25).get_page(filters["page"])
    selected = (extra_json or {}).get("batch")
    if not selected and filters["batch_uuid"]:
        obj = batches.filter(pk=filters["batch_uuid"]).first()
        if obj:
            selected = _serialize_batch(obj, include_detail=True)
    payload = {
        "timezone": "UTC",
        "filters": {
            k: filters[k]
            for k in (
                "start",
                "end",
                "currency",
                "beneficiary_type",
                "beneficiary_id",
                "status",
                "batch_id",
            )
        },
        "batches": [_serialize_batch(b) for b in page.object_list],
        "selected_batch": selected,
        "preview": _build_preview(filters),
        "page": page.number,
        "has_next": page.has_next(),
        "has_previous": page.has_previous(),
    }
    if as_json:
        return JsonResponse(payload, status=status)

    locale = 0 if request.identity.language == "en" else 1
    for row in payload["batches"]:
        row["status_label"] = _STATUS_LABELS[row["status"]][locale]
        row["detail_query"] = _page_query(filters, batch_id=row["id"], page=page.number)
    for group in payload["preview"]:
        group["beneficiary_type_label"] = _BENEFICIARY_LABELS[group["beneficiary_type"]][locale]
    if selected:
        selected["status_label"] = _STATUS_LABELS[selected["status"]][locale]
        selected["can_review"] = (
            request.login_session.grant.settlement_review
            and request.identity.pk not in (selected["prepared_by_id"], selected["submitted_by_id"])
        )
    redirect = redirect_product_page(request, "finance/batches.html")
    if redirect is not None:
        return redirect
    response = JsonResponse({"error": "legacy_html_retired"}, status=410)
    response["Cache-Control"] = "no-store"
    return response


_ACTIONS = {
    "prepare": ("settlement_prepare", _prepare_batch, "prepared"),
    "resubmit": ("settlement_prepare", _resubmit_batch, "resubmitted"),
    "approve": ("settlement_review", _approve_batch, "approved"),
    "return": ("settlement_review", _return_batch, "returned"),
}


@core.endpoint(method=("GET", "POST"), access="platform")
def batches_console(request):
    filters, err = _parse_filters(request.GET)
    if request.method == "POST":
        action, act_ok = _single(request.data, "action")
        spec = _ACTIONS.get(action) if act_ok and isinstance(action, str) else None
        if spec is None:
            denial = _check_view_access(request)
            if denial is not None:
                return denial
            return core.error("invalid", 400)
        cap, handler, notice = spec
        if not _wants_json(request, filters):
            denial = console_denial(request, cap)
            if denial is not None:
                return denial
            if err is not None:
                return core.error(err, 400)
            response = JsonResponse({"error": "legacy_html_retired"}, status=410)
            response["Cache-Control"] = "no-store"
            return response
        try:
            with transaction.atomic():
                denial = console_denial(request, cap)
                if denial is not None:
                    return denial
                if err is not None:
                    return core.error(err, 400)
                batch, status, error_code, extra = handler(request)
        except IntegrityError:
            return _render_response(request, filters, status=409, error_code="conflict")
        except OperationalError as exc:
            if getattr(exc.__cause__, "sqlstate", None) not in _CONFLICT_SQLSTATES:
                raise
            return _render_response(request, filters, status=409, error_code="conflict")
        if error_code is not None:
            return _render_response(
                request, filters, status=status, error_code=error_code, extra_json=extra
            )
        batch = SettlementBatch.objects.select_related("restaurant", "driver__grant__user").get(
            pk=batch.pk
        )
        return _render_response(
            request,
            filters,
            status=status,
            notice=notice,
            extra_json={"batch": _serialize_batch(batch, include_detail=True), **(extra or {})},
        )

    denial = _check_view_access(request)
    if denial is not None:
        return denial
    if err is not None:
        return core.error(err, 400)
    return _render_response(request, filters)


urlpatterns = [path("staff/console/batches", batches_console)]
