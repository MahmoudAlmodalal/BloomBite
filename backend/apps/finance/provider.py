"""Finance staff console and JSON endpoint for prepaid provider reconciliation."""

import hashlib
import json
import re
from datetime import UTC, datetime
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
from apps.accounts.console import console_denial, render_console
from apps.orders.models import Order, PaymentAttempt, PaymentEvent, Refund

from .dates import as_utc
from .ledger import ZERO, OrderClearance, order_links, payout_eligibility
from .provider_models import (
    ProviderDecision,
    ProviderMatchStatus,
    ProviderRecord,
    ProviderRecordType,
    ProviderReport,
    ProviderResolutionChoice,
)

_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_AMOUNT_RE = re.compile(r"^\d{1,10}(?:\.\d{1,2})?$")
_CONFLICT_SQLSTATES = ("40001", "40P01")
_PREPAID_METHODS = ("electronic", "apple_pay")
_ALLOWED_REPORTED_STATUSES = (
    "settled",
    "paid",
    "completed",
    "refunded",
    "disputed",
    "failed",
    "pending",
)
_PAYMENT_OK_STATUSES = ("settled", "paid", "completed")
_REFUND_OK_STATUSES = ("settled", "refunded", "completed")
_STATUS_FILTERS = (*ProviderMatchStatus.values, "unresolved", "resolved")
_MAX_IMPORT_ROWS = 500

_MATCH_LABELS = {
    ProviderMatchStatus.MATCHED: ("Matched", "مطابق"),
    ProviderMatchStatus.MISSING: ("Missing", "مفقود"),
    ProviderMatchStatus.DUPLICATED: ("Duplicated", "مكرر"),
    ProviderMatchStatus.MISMATCHED: ("Mismatched", "غير مطابق"),
    ProviderMatchStatus.DISPUTED: ("Disputed", "متنازع عليه"),
}
_TYPE_LABELS = {
    ProviderRecordType.PAYMENT: ("Payment", "دفعة"),
    ProviderRecordType.REFUND: ("Refund", "استرداد"),
}
_DECISION_LABELS = {
    ProviderResolutionChoice.RELEASE: ("Release payout", "السماح بالصرف"),
    ProviderResolutionChoice.DISMISS: ("Dismiss record", "استبعاد السجل"),
    ProviderResolutionChoice.HOLD: ("Keep held / dispute", "إبقاء التعليق / نزاع"),
}
_DETAIL_LABELS = {
    "": ("", ""),
    "amount_mismatch": ("Amount mismatch", "اختلاف المبلغ"),
    "currency_mismatch": ("Currency mismatch", "اختلاف العملة"),
    "missing_from_report": ("Missing from report", "مفقود من التقرير"),
    "missing_local": ("Missing in payment timeline", "غير موجود في سجل الدفع"),
    "duplicate_in_report": ("Duplicate line in report", "سطر مكرر في التقرير"),
    "duplicate_prior_report": ("Already reported previously", "مسجل في تقرير سابق"),
    "provider_disputed": ("Disputed by provider", "متنازع عليه لدى المزود"),
    "payment_event_review": ("Payment event needs review", "حدث دفع يحتاج مراجعة"),
    "status_mismatch": ("Status mismatch", "اختلاف الحالة"),
    "order_attempt_mismatch": ("Order and attempt disagree", "تعارض الطلب مع المحاولة"),
    "unexpected_cod": ("Unexpected cash-on-delivery reference", "مرجع دفع عند الاستلام غير متوقع"),
    "wrong_record_type": ("Record type mismatch", "اختلاف نوع السجل"),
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
_ERROR_LABELS = {
    "invalid": ("Check the submitted fields.", "تحقق من الحقول المرسلة."),
    "invalid_records": ("Check the provider report JSON records.", "تحقق من بيانات تقرير المزود."),
    "report_conflict": (
        "This report key already exists with different content.",
        "مفتاح التقرير موجود مسبقًا بمحتوى مختلف.",
    ),
    "record_not_found": ("Provider record not found.", "سجل المزود غير موجود."),
    "stale_revision": (
        "Refresh before retrying; the record changed.",
        "حدّث الصفحة قبل إعادة المحاولة؛ تم تعديل السجل.",
    ),
    "already_resolved": (
        "This record is already matched or resolved.",
        "هذا السجل مطابق أو محلول بالفعل.",
    ),
    "retry": ("Conflict detected. Refresh and retry.", "حدث تعارض. حدّث الصفحة وأعد المحاولة."),
    "conflict": ("Conflict detected. Refresh and retry.", "حدث تعارض. حدّث الصفحة وأعد المحاولة."),
}


def _money_str(value):
    return format(value, ".2f") if value is not None else None


def _clearance_dict(clearance):
    if clearance is None:
        return {"cash_verified": False, "provider_verified": False, "disputed": False}
    return {
        "cash_verified": clearance.cash_verified,
        "provider_verified": clearance.provider_verified,
        "disputed": clearance.disputed,
    }


def _single(data, key):
    if hasattr(data, "getlist"):
        values = data.getlist(key)
        if len(values) > 1:
            return None, False
        return (values[0] if values else None), True
    return data.get(key), True


def _parse_uuid(raw):
    if not isinstance(raw, str):
        return None
    try:
        return UUID(raw.strip())
    except ValueError:
        return None


def _parse_int(raw):
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw if raw > 0 else None
    if isinstance(raw, str) and raw.isascii() and raw.isdigit() and len(raw) <= 18:
        value = int(raw)
        return value if value > 0 else None
    return None


def _parse_text(raw, *, max_len, required=False):
    if raw is None:
        return (None if required else ""), not required
    if not isinstance(raw, str):
        return None, False
    cleaned = raw.strip()
    if len(cleaned) > max_len or "\x00" in cleaned:
        return None, False
    try:
        cleaned.encode("utf-8")
    except UnicodeEncodeError:
        return None, False
    if required and not cleaned:
        return None, False
    return cleaned, True


def _parse_utc_datetime(raw, *, required=False):
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        return (None, not required)
    if not isinstance(raw, str):
        return None, False
    text = raw.strip()
    if _DATE_RE.fullmatch(text):
        try:
            return datetime.strptime(text, "%Y-%m-%d").replace(tzinfo=UTC), True
        except ValueError:
            return None, False
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None, False
    if dt.tzinfo is None or dt.utcoffset() is None:
        return None, False
    utc = as_utc(dt)
    return utc, utc is not None


def _parse_amount(raw):
    if isinstance(raw, bool) or not isinstance(raw, str):
        return None
    text = raw.strip()
    if not _AMOUNT_RE.fullmatch(text):
        return None
    return Decimal(text).quantize(Decimal("0.01"))


def _normalize_ref(raw):
    parsed = _parse_uuid(raw)
    return str(parsed) if parsed is not None else raw.strip()


def _parse_filters(params):
    parsed = {}
    for key in (
        "start",
        "end",
        "currency",
        "status",
        "record_type",
        "reference",
        "report_id",
        "format",
        "page",
    ):
        value, ok = _single(params, key)
        if not ok or (value is not None and "\x00" in value):
            return None, "invalid"
        parsed[key] = (value or "").strip()

    if parsed["format"] not in ("", "html", "json"):
        return None, "invalid"
    if parsed["currency"] and not _CURRENCY_RE.fullmatch(parsed["currency"]):
        return None, "invalid"
    if parsed["status"] and parsed["status"] not in _STATUS_FILTERS:
        return None, "invalid"
    if parsed["record_type"] and parsed["record_type"] not in ProviderRecordType.values:
        return None, "invalid"
    if len(parsed["reference"]) > 128:
        return None, "invalid"

    start_dt, ok = _parse_utc_datetime(parsed["start"], required=False)
    if not ok:
        return None, "invalid"
    end_dt, ok = _parse_utc_datetime(parsed["end"], required=False)
    if not ok:
        return None, "invalid"
    if start_dt is not None and end_dt is not None and end_dt <= start_dt:
        return None, "invalid"
    parsed["start_dt"] = start_dt
    parsed["end_dt"] = end_dt

    if parsed["report_id"]:
        parsed["report_uuid"] = _parse_uuid(parsed["report_id"])
        if parsed["report_uuid"] is None:
            return None, "invalid"
    else:
        parsed["report_uuid"] = None

    if parsed["page"]:
        page_num = _parse_int(parsed["page"])
        if page_num is None:
            return None, "invalid"
        parsed["page_num"] = page_num
    else:
        parsed["page_num"] = 1

    return parsed, None


def _parse_import_payload(data):
    start_raw, ok_s = _single(data, "start")
    end_raw, ok_e = _single(data, "end")
    cur_raw, ok_c = _single(data, "currency")
    key_raw, ok_k = _single(data, "report_key")
    prov_raw, ok_p = _single(data, "provider_name")
    if not (ok_s and ok_e and ok_c and ok_k and ok_p):
        return None, "invalid"

    period_start, ok = _parse_utc_datetime(start_raw, required=True)
    if not ok:
        return None, "invalid"
    period_end, ok = _parse_utc_datetime(end_raw, required=True)
    if not ok or period_end <= period_start:
        return None, "invalid"

    currency, ok = _parse_text(cur_raw, max_len=3, required=True)
    if not ok or not _CURRENCY_RE.fullmatch(currency):
        return None, "invalid"

    report_key, ok = _parse_text(key_raw, max_len=128, required=False)
    if not ok:
        return None, "invalid"

    provider_name, ok = _parse_text(prov_raw, max_len=64, required=False)
    if not ok:
        return None, "invalid"
    provider_name = provider_name or "simulator"

    if "records" in data and not hasattr(data, "getlist"):
        raw_records = data.get("records")
    else:
        raw_json, ok_r = _single(data, "records_json")
        if not ok_r or raw_json is None:
            raw_json, ok_r = _single(data, "records")
        if not ok_r or not isinstance(raw_json, str):
            return None, "invalid_records"
        try:
            raw_records = json.loads(raw_json)
        except (ValueError, RecursionError):
            return None, "invalid_records"

    if not isinstance(raw_records, list) or len(raw_records) > _MAX_IMPORT_ROWS:
        return None, "invalid_records"

    normalized = []
    for item in raw_records:
        if not isinstance(item, dict):
            return None, "invalid_records"
        record_type = item.get("record_type", ProviderRecordType.PAYMENT)
        if not isinstance(record_type, str) or record_type not in ProviderRecordType.values:
            return None, "invalid_records"
        ref, ok = _parse_text(item.get("provider_reference"), max_len=128, required=True)
        if not ok:
            return None, "invalid_records"
        ref = _normalize_ref(ref)

        amount = _parse_amount(item.get("amount"))
        if amount is None:
            return None, "invalid_records"

        row_currency_raw = item.get("currency", currency)
        row_currency, ok = _parse_text(row_currency_raw, max_len=3, required=True)
        if not ok or not _CURRENCY_RE.fullmatch(row_currency):
            return None, "invalid_records"

        default_status = "refunded" if record_type == ProviderRecordType.REFUND else "settled"
        row_status = item.get("status", default_status)
        if not isinstance(row_status, str) or row_status not in _ALLOWED_REPORTED_STATUSES:
            return None, "invalid_records"

        rep_dt, ok = _parse_utc_datetime(item.get("reported_at"), required=False)
        if not ok:
            return None, "invalid_records"

        normalized.append(
            {
                "record_type": record_type,
                "provider_reference": ref,
                "amount": amount,
                "currency": row_currency,
                "status": row_status,
                "reported_at": rep_dt,
            }
        )

    canonical_rows = sorted(
        (
            {
                "record_type": row["record_type"],
                "provider_reference": row["provider_reference"],
                "amount": format(row["amount"], ".2f"),
                "currency": row["currency"],
                "status": row["status"],
                "reported_at": row["reported_at"].isoformat() if row["reported_at"] else "",
            }
            for row in normalized
        ),
        key=lambda r: (
            r["record_type"],
            r["provider_reference"],
            r["amount"],
            r["currency"],
            r["status"],
            r["reported_at"],
        ),
    )
    canonical = {
        "provider_name": provider_name,
        "currency": currency,
        "start": period_start.isoformat(),
        "end": period_end.isoformat(),
        "records": canonical_rows,
    }
    digest = hashlib.sha256(
        json.dumps(canonical, sort_keys=True, separators=(",", ":")).encode("utf-8")
    ).hexdigest()
    if not report_key:
        report_key = f"digest:{digest[:40]}"

    return {
        "report_key": report_key,
        "content_digest": digest,
        "provider_name": provider_name,
        "currency": currency,
        "period_start": period_start,
        "period_end": period_end,
        "records": normalized,
    }, None


def _expected_attempts_qs(*, start=None, end=None, currency=None, reference=None):
    qs = (
        PaymentAttempt.objects.filter(order__payment_method__in=_PREPAID_METHODS)
        .filter(Q(status="paid") | Q(provider_status="paid"))
        .select_related("order", "order__clearance", "order__terms_snapshot")
    )
    if start is not None:
        qs = qs.filter(created_at__gte=start)
    if end is not None:
        qs = qs.filter(created_at__lt=end)
    if currency:
        qs = qs.filter(currency=currency)
    if reference:
        ref_uuid = _parse_uuid(reference)
        if ref_uuid is not None:
            qs = qs.filter(pk=ref_uuid)
        else:
            qs = qs.filter(order__reference=reference.upper())
    return qs.order_by("created_at", "pk")


def _expected_refunds_qs(*, start=None, end=None, currency=None, reference=None):
    qs = (
        Refund.objects.filter(attempt__order__payment_method__in=_PREPAID_METHODS)
        .filter(Q(status="completed") | Q(provider_status="completed"))
        .select_related(
            "attempt",
            "attempt__order",
            "attempt__order__clearance",
            "attempt__order__terms_snapshot",
        )
    )
    if start is not None:
        qs = qs.filter(created_at__gte=start)
    if end is not None:
        qs = qs.filter(created_at__lt=end)
    if currency:
        qs = qs.filter(attempt__currency=currency)
    if reference:
        ref_uuid = _parse_uuid(reference)
        if ref_uuid is not None:
            qs = qs.filter(Q(pk=ref_uuid) | Q(attempt_id=ref_uuid))
        else:
            qs = qs.filter(attempt__order__reference=reference.upper())
    return qs.order_by("created_at", "pk")


def _recompute_order_clearance(order):
    """Update provider_verified and disputed strictly for prepaid orders."""
    if order.payment_method not in _PREPAID_METHODS:
        return
    records = list(ProviderRecord.objects.filter(order=order))
    if not records:
        return
    unresolved = [
        r for r in records if r.status != ProviderMatchStatus.MATCHED and r.resolved_at is None
    ]
    held_matched = [
        r
        for r in records
        if r.status == ProviderMatchStatus.MATCHED and r.resolution == ProviderResolutionChoice.HOLD
    ]
    has_disputed = any(
        r.status == ProviderMatchStatus.DISPUTED or r.resolution == ProviderResolutionChoice.HOLD
        for r in (*unresolved, *held_matched)
    )
    has_unresolved = bool(unresolved or held_matched)
    has_verified_payment = any(
        r.record_type == ProviderRecordType.PAYMENT
        and (
            (
                r.status == ProviderMatchStatus.MATCHED
                and r.resolution != ProviderResolutionChoice.HOLD
            )
            or (r.resolved_at is not None and r.resolution == ProviderResolutionChoice.RELEASE)
        )
        for r in records
    )
    clearance, _ = OrderClearance.objects.select_for_update().get_or_create(order=order)
    # A payment decision can predate a refund in a later provider report.
    verified_refunds = {
        r.refund_id
        for r in records
        if r.refund_id is not None
        and (
            r.status == ProviderMatchStatus.MATCHED
            or r.resolution == ProviderResolutionChoice.RELEASE
        )
    }
    new_verified = (
        has_verified_payment
        and not has_unresolved
        and not _expected_refunds_qs()
        .filter(attempt__order=order)
        .exclude(pk__in=verified_refunds)
        .exists()
    )
    new_disputed = has_disputed
    if clearance.provider_verified != new_verified or clearance.disputed != new_disputed:
        clearance.provider_verified = new_verified
        clearance.disputed = new_disputed
        clearance.save(update_fields=["provider_verified", "disputed", "updated_at"])
        Order.objects.filter(pk=order.pk).update(updated_at=F("updated_at"))


def _classify_row(
    row,
    *,
    seen_in_report,
    prior_reported_keys,
    attempts_by_id,
    refunds_by_id,
    cod_order_refs,
    open_event_attempts,
    open_event_refunds,
):
    rtype = row["record_type"]
    ref = row["provider_reference"]
    ref_key = (rtype, ref)
    rep_amount = row["amount"]
    rep_currency = row["currency"]
    rep_status = row["status"]
    rep_at = row["reported_at"]

    ref_uuid = _parse_uuid(ref)
    attempt = (
        attempts_by_id.get(ref_uuid) if ref_uuid and rtype == ProviderRecordType.PAYMENT else None
    )
    refund = (
        refunds_by_id.get(ref_uuid) if ref_uuid and rtype == ProviderRecordType.REFUND else None
    )
    other_attempt = (
        attempts_by_id.get(ref_uuid) if ref_uuid and rtype == ProviderRecordType.REFUND else None
    )
    other_refund = (
        refunds_by_id.get(ref_uuid) if ref_uuid and rtype == ProviderRecordType.PAYMENT else None
    )

    order = None
    exp_amount = None
    exp_currency = ""
    exp_status = ""
    linked_attempt = None
    linked_refund = None

    if attempt is not None:
        order = attempt.order
        linked_attempt = attempt
        if order.payment_method in _PREPAID_METHODS:
            exp_amount = attempt.amount
            exp_currency = attempt.currency
            exp_status = (
                "paid"
                if (attempt.status == "paid" or attempt.provider_status == "paid")
                else attempt.status
            )
    elif refund is not None:
        order = refund.attempt.order
        linked_attempt = refund.attempt
        linked_refund = refund
        if order.payment_method in _PREPAID_METHODS:
            exp_amount = refund.amount
            exp_currency = refund.attempt.currency
            exp_status = (
                "completed"
                if (refund.status == "completed" or refund.provider_status == "completed")
                else refund.status
            )

    if ref_key in seen_in_report:
        return {
            "record_type": rtype,
            "provider_reference": ref,
            "order": order if (order and order.payment_method in _PREPAID_METHODS) else None,
            "payment_attempt": linked_attempt
            if (order and order.payment_method in _PREPAID_METHODS)
            else None,
            "refund": linked_refund
            if (order and order.payment_method in _PREPAID_METHODS)
            else None,
            "reported_currency": rep_currency,
            "expected_currency": exp_currency,
            "reported_amount": rep_amount,
            "expected_amount": None,
            "reported_status": rep_status,
            "expected_status": exp_status,
            "reported_at": rep_at,
            "status": ProviderMatchStatus.DUPLICATED,
            "detail_code": "duplicate_in_report",
        }
    seen_in_report.add(ref_key)

    if (rtype, ref, rep_currency) in prior_reported_keys:
        return {
            "record_type": rtype,
            "provider_reference": ref,
            "order": order if (order and order.payment_method in _PREPAID_METHODS) else None,
            "payment_attempt": linked_attempt
            if (order and order.payment_method in _PREPAID_METHODS)
            else None,
            "refund": linked_refund
            if (order and order.payment_method in _PREPAID_METHODS)
            else None,
            "reported_currency": rep_currency,
            "expected_currency": exp_currency,
            "reported_amount": rep_amount,
            "expected_amount": None,
            "reported_status": rep_status,
            "expected_status": exp_status,
            "reported_at": rep_at,
            "status": ProviderMatchStatus.DUPLICATED,
            "detail_code": "duplicate_prior_report",
        }

    if attempt is None and refund is None:
        if other_attempt is not None or other_refund is not None:
            wrong_order = (
                other_attempt.order if other_attempt is not None else other_refund.attempt.order
            )
            is_prepaid = wrong_order.payment_method in _PREPAID_METHODS
            return {
                "record_type": rtype,
                "provider_reference": ref,
                "order": wrong_order if is_prepaid else None,
                "payment_attempt": other_attempt if is_prepaid else None,
                "refund": other_refund if is_prepaid else None,
                "reported_currency": rep_currency,
                "expected_currency": "",
                "reported_amount": rep_amount,
                "expected_amount": None,
                "reported_status": rep_status,
                "expected_status": "",
                "reported_at": rep_at,
                "status": ProviderMatchStatus.MISMATCHED,
                "detail_code": "wrong_record_type",
            }
        if ref.upper() in cod_order_refs:
            return {
                "record_type": rtype,
                "provider_reference": ref,
                "order": None,
                "payment_attempt": None,
                "refund": None,
                "reported_currency": rep_currency,
                "expected_currency": "",
                "reported_amount": rep_amount,
                "expected_amount": None,
                "reported_status": rep_status,
                "expected_status": "",
                "reported_at": rep_at,
                "status": ProviderMatchStatus.MISMATCHED,
                "detail_code": "unexpected_cod",
            }
        return {
            "record_type": rtype,
            "provider_reference": ref,
            "order": None,
            "payment_attempt": None,
            "refund": None,
            "reported_currency": rep_currency,
            "expected_currency": "",
            "reported_amount": rep_amount,
            "expected_amount": None,
            "reported_status": rep_status,
            "expected_status": "",
            "reported_at": rep_at,
            "status": ProviderMatchStatus.DISPUTED
            if rep_status == "disputed"
            else ProviderMatchStatus.MISSING,
            "detail_code": "provider_disputed" if rep_status == "disputed" else "missing_local",
        }

    if order.payment_method not in _PREPAID_METHODS:
        return {
            "record_type": rtype,
            "provider_reference": ref,
            "order": None,
            "payment_attempt": None,
            "refund": None,
            "reported_currency": rep_currency,
            "expected_currency": "",
            "reported_amount": rep_amount,
            "expected_amount": None,
            "reported_status": rep_status,
            "expected_status": "",
            "reported_at": rep_at,
            "status": ProviderMatchStatus.MISMATCHED,
            "detail_code": "unexpected_cod",
        }

    if rep_status == "disputed":
        status, detail = ProviderMatchStatus.DISPUTED, "provider_disputed"
    elif rep_currency != exp_currency:
        status, detail = ProviderMatchStatus.MISMATCHED, "currency_mismatch"
    elif rep_amount != exp_amount:
        status, detail = ProviderMatchStatus.MISMATCHED, "amount_mismatch"
    elif rtype == ProviderRecordType.PAYMENT and (
        linked_attempt.amount != order.total or linked_attempt.currency != order.currency
    ):
        status, detail = ProviderMatchStatus.MISMATCHED, "order_attempt_mismatch"
    elif (
        rtype == ProviderRecordType.PAYMENT
        and (exp_status != "paid" or rep_status not in _PAYMENT_OK_STATUSES)
    ) or (
        rtype == ProviderRecordType.REFUND
        and (exp_status != "completed" or rep_status not in _REFUND_OK_STATUSES)
    ):
        status, detail = ProviderMatchStatus.MISMATCHED, "status_mismatch"
    elif (rtype == ProviderRecordType.PAYMENT and linked_attempt.pk in open_event_attempts) or (
        rtype == ProviderRecordType.REFUND and linked_refund.pk in open_event_refunds
    ):
        status, detail = ProviderMatchStatus.DISPUTED, "payment_event_review"
    else:
        status, detail = ProviderMatchStatus.MATCHED, ""

    return {
        "record_type": rtype,
        "provider_reference": ref,
        "order": order,
        "payment_attempt": linked_attempt,
        "refund": linked_refund,
        "reported_currency": rep_currency,
        "expected_currency": exp_currency,
        "reported_amount": rep_amount,
        "expected_amount": exp_amount,
        "reported_status": rep_status,
        "expected_status": exp_status,
        "reported_at": rep_at,
        "status": status,
        "detail_code": detail,
    }


def _do_import(request, payload):
    existing = ProviderReport.objects.filter(report_key=payload["report_key"]).first()
    if existing is not None:
        if existing.content_digest == payload["content_digest"]:
            return existing, True, 200, None
        return None, False, 409, "report_conflict"

    candidate_uuids = {
        ref_uuid
        for row in payload["records"]
        if (ref_uuid := _parse_uuid(row["provider_reference"])) is not None
    }
    non_uuid_refs = {
        row["provider_reference"].upper()
        for row in payload["records"]
        if _parse_uuid(row["provider_reference"]) is None
    }
    exp_attempts = list(
        _expected_attempts_qs(
            start=payload["period_start"],
            end=payload["period_end"],
            currency=payload["currency"],
        )
    )
    exp_refunds = list(
        _expected_refunds_qs(
            start=payload["period_start"],
            end=payload["period_end"],
            currency=payload["currency"],
        )
    )

    candidate_attempts = list(
        PaymentAttempt.objects.filter(pk__in=candidate_uuids).select_related("order")
    )
    candidate_refunds = list(
        Refund.objects.filter(pk__in=candidate_uuids).select_related("attempt__order")
    )
    cod_order_refs = set(
        Order.objects.filter(
            reference__in=non_uuid_refs, payment_method="cash_on_delivery"
        ).values_list("reference", flat=True)
    )

    # Lock order: LoginSession/Grant (require_scope) -> Order (asc pk) -> ProviderReport -> OrderClearance.
    prepaid_order_ids = {
        row.order_id
        for row in (*exp_attempts, *candidate_attempts)
        if row.order.payment_method in _PREPAID_METHODS
    } | {
        row.attempt.order_id
        for row in (*exp_refunds, *candidate_refunds)
        if row.attempt.order.payment_method in _PREPAID_METHODS
    }
    locked_orders = {
        order.pk: order
        for order in Order.objects.select_for_update()
        .filter(pk__in=sorted(prepaid_order_ids))
        .order_by("pk")
    }

    all_attempt_ids = {a.pk for a in (*exp_attempts, *candidate_attempts)}
    all_refund_ids = {r.pk for r in (*exp_refunds, *candidate_refunds)}
    attempts_by_id = {
        a.pk: a
        for a in PaymentAttempt.objects.filter(pk__in=all_attempt_ids).select_related("order")
    }
    refunds_by_id = {
        r.pk: r
        for r in Refund.objects.filter(pk__in=all_refund_ids).select_related("attempt__order")
    }
    for row in attempts_by_id.values():
        if row.order_id in locked_orders:
            row.order = locked_orders[row.order_id]
    for row in refunds_by_id.values():
        if row.attempt.order_id in locked_orders:
            row.attempt.order = locked_orders[row.attempt.order_id]

    open_event_attempts = set(
        PaymentEvent.objects.filter(
            attempt_id__in=attempts_by_id.keys(), refund__isnull=True, needs_review=True
        ).values_list("attempt_id", flat=True)
    )
    open_event_refunds = set(
        PaymentEvent.objects.filter(
            refund_id__in=refunds_by_id.keys(), needs_review=True
        ).values_list("refund_id", flat=True)
    )

    candidate_refs = {row["provider_reference"] for row in payload["records"]}
    expected_refs = {str(a.pk) for a in exp_attempts} | {str(r.pk) for r in exp_refunds}
    prior_rows = list(
        ProviderRecord.objects.filter(
            provider_reference__in=(candidate_refs | expected_refs)
        ).values(
            "record_type", "provider_reference", "currency", "reported_currency", "reported_amount"
        )
    )
    prior_reported_keys = {
        (r["record_type"], r["provider_reference"], r["reported_currency"])
        for r in prior_rows
        if r["reported_amount"] is not None
    }
    prior_any_expected_keys = {
        (r["record_type"], r["provider_reference"], r["currency"]) for r in prior_rows
    }

    report = ProviderReport.objects.create(
        report_key=payload["report_key"],
        content_digest=payload["content_digest"],
        provider_name=payload["provider_name"],
        currency=payload["currency"],
        period_start=payload["period_start"],
        period_end=payload["period_end"],
        row_count=len(payload["records"]),
        imported_by=request.identity,
    )

    seen_in_report = set()
    to_create = []
    line_no = 0
    for row in payload["records"]:
        line_no += 1
        fields = _classify_row(
            row,
            seen_in_report=seen_in_report,
            prior_reported_keys=prior_reported_keys,
            attempts_by_id=attempts_by_id,
            refunds_by_id=refunds_by_id,
            cod_order_refs=cod_order_refs,
            open_event_attempts=open_event_attempts,
            open_event_refunds=open_event_refunds,
        )
        to_create.append(
            ProviderRecord(
                report=report,
                line_number=line_no,
                currency=payload["currency"],
                **fields,
            )
        )

    # Emit synthetic missing rows for expected prepaid records omitted from this report.
    for attempt in exp_attempts:
        ref = str(attempt.pk)
        key = (ProviderRecordType.PAYMENT, ref)
        if key in seen_in_report or (*key, payload["currency"]) in prior_any_expected_keys:
            continue
        line_no += 1
        to_create.append(
            ProviderRecord(
                report=report,
                line_number=line_no,
                record_type=ProviderRecordType.PAYMENT,
                provider_reference=ref,
                order=locked_orders[attempt.order_id],
                payment_attempt=attempts_by_id[attempt.pk],
                refund=None,
                currency=payload["currency"],
                reported_currency="",
                expected_currency=attempt.currency,
                reported_amount=None,
                expected_amount=attempt.amount,
                reported_status="",
                expected_status="paid",
                reported_at=None,
                status=ProviderMatchStatus.MISSING,
                detail_code="missing_from_report",
            )
        )

    for refund in exp_refunds:
        ref = str(refund.pk)
        key = (ProviderRecordType.REFUND, ref)
        if key in seen_in_report or (*key, payload["currency"]) in prior_any_expected_keys:
            continue
        line_no += 1
        to_create.append(
            ProviderRecord(
                report=report,
                line_number=line_no,
                record_type=ProviderRecordType.REFUND,
                provider_reference=ref,
                order=locked_orders[refund.attempt.order_id],
                payment_attempt=refund.attempt,
                refund=refunds_by_id[refund.pk],
                currency=payload["currency"],
                reported_currency="",
                expected_currency=refund.attempt.currency,
                reported_amount=None,
                expected_amount=refund.amount,
                reported_status="",
                expected_status="completed",
                reported_at=None,
                status=ProviderMatchStatus.MISSING,
                detail_code="missing_from_report",
            )
        )

    ProviderRecord.objects.bulk_create(to_create)

    affected_order_ids = sorted({rec.order_id for rec in to_create if rec.order_id is not None})
    for order_id in affected_order_ids:
        _recompute_order_clearance(locked_orders[order_id])

    audit.record(
        request,
        "provider_report_import",
        after={"reference": report.report_key[:24], "state": payload["currency"]},
        reason=(
            f"Imported {payload['currency']} "
            f"[{payload['period_start'].date()},{payload['period_end'].date()}) "
            f"rows={len(payload['records'])} total={len(to_create)}"
        ),
        status=201,
    )
    return report, False, 201, None


def _do_resolve(request):
    data = request.data
    raw_id, id_ok = _single(data, "record_id")
    raw_rev, rev_ok = _single(data, "revision")
    decision, dec_ok = _single(data, "decision")
    raw_ev, ev_ok = _single(data, "evidence")
    raw_reason, reason_ok = _single(data, "reason")
    if not (id_ok and rev_ok and dec_ok and ev_ok and reason_ok):
        return None, 400, "invalid"

    record_id = _parse_uuid(raw_id)
    revision = _parse_int(raw_rev)
    evidence, evidence_ok = _parse_text(raw_ev, max_len=255, required=True)
    reason, reason_valid = _parse_text(raw_reason, max_len=500, required=True)
    if (
        record_id is None
        or revision is None
        or decision not in ProviderResolutionChoice.values
        or not evidence_ok
        or not reason_valid
    ):
        return None, 400, "invalid"

    order_id = (
        ProviderRecord.objects.filter(pk=record_id).values_list("order_id", flat=True).first()
    )
    if order_id is None and not ProviderRecord.objects.filter(pk=record_id).exists():
        return None, 404, "record_not_found"

    # Lock order: LoginSession/Grant (require_scope) -> Order -> ProviderRecord -> OrderClearance.
    locked_order = None
    if order_id is not None:
        locked_order = Order.objects.select_for_update().filter(pk=order_id).first()

    record = (
        ProviderRecord.objects.select_for_update(of=("self",))
        .select_related("report", "order")
        .filter(pk=record_id)
        .first()
    )
    if record is None:
        return None, 404, "record_not_found"
    if record.revision != revision:
        return None, 409, "stale_revision"

    if decision in (ProviderResolutionChoice.RELEASE, ProviderResolutionChoice.DISMISS) and (
        record.resolved_at is not None
        or (
            record.status == ProviderMatchStatus.MATCHED
            and record.resolution != ProviderResolutionChoice.HOLD
        )
    ):
        return None, 409, "already_resolved"

    previous_status = record.status
    previous_resolution = record.resolution
    now = timezone.now()

    ProviderDecision.objects.create(
        record=record,
        decision=decision,
        previous_status=previous_status,
        previous_resolution=previous_resolution,
        evidence=evidence,
        reason=reason,
        actor=request.identity,
        created_at=now,
    )

    record.resolution = decision
    record.resolution_evidence = evidence
    record.resolution_reason = reason
    record.revision += 1
    if decision == ProviderResolutionChoice.HOLD:
        record.resolved_by = None
        record.resolved_at = None
    else:
        record.resolved_by = request.identity
        record.resolved_at = now
    record.save(
        update_fields=[
            "resolution",
            "resolution_evidence",
            "resolution_reason",
            "revision",
            "resolved_by",
            "resolved_at",
            "updated_at",
        ]
    )

    if locked_order is not None:
        _recompute_order_clearance(locked_order)

    audit.record(
        request,
        "provider_record_resolve",
        restaurant_id=locked_order.restaurant_id if locked_order else None,
        before={"state": previous_status, "revision": revision},
        after={
            "order_id": str(locked_order.pk) if locked_order else "",
            "reference": locked_order.reference if locked_order else record.provider_reference[:24],
            "state": decision,
            "revision": record.revision,
        },
        reason=f"Evidence: {evidence} · {reason}",
    )
    return record, 200, None


def _compute_totals(records):
    by_currency = {}

    def bucket(cur):
        return by_currency.setdefault(
            cur,
            {
                "expected_payments": ZERO,
                "reported_payments": ZERO,
                "expected_refunds": ZERO,
                "reported_refunds": ZERO,
                "unresolved_count": 0,
                "cross_currency_count": 0,
                "counts": {status: 0 for status in (*ProviderMatchStatus.values, "resolved")},
                "_seen_expected": set(),
            },
        )

    for rec in records:
        data = bucket(rec.currency)
        data["counts"][rec.status] += 1
        if rec.resolved_at is not None:
            data["counts"]["resolved"] += 1
        elif (
            rec.status != ProviderMatchStatus.MATCHED
            or rec.resolution == ProviderResolutionChoice.HOLD
        ):
            data["unresolved_count"] += 1

        if (
            rec.reported_currency
            and rec.expected_currency
            and rec.reported_currency != rec.expected_currency
        ):
            data["cross_currency_count"] += 1

        if rec.expected_amount is not None and rec.expected_currency == rec.currency:
            exp_key = (rec.record_type, rec.provider_reference)
            if exp_key not in data["_seen_expected"]:
                data["_seen_expected"].add(exp_key)
                if rec.record_type == ProviderRecordType.PAYMENT:
                    data["expected_payments"] += rec.expected_amount
                else:
                    data["expected_refunds"] += rec.expected_amount

        if rec.reported_amount is not None and rec.reported_currency == rec.currency:
            if rec.record_type == ProviderRecordType.PAYMENT:
                data["reported_payments"] += rec.reported_amount
            else:
                data["reported_refunds"] += rec.reported_amount

    result = {}
    for cur in sorted(by_currency):
        item = by_currency[cur]
        exp_net = item["expected_payments"] - item["expected_refunds"]
        rep_net = item["reported_payments"] - item["reported_refunds"]
        result[cur] = {
            "expected_payments": _money_str(item["expected_payments"]),
            "reported_payments": _money_str(item["reported_payments"]),
            "expected_refunds": _money_str(item["expected_refunds"]),
            "reported_refunds": _money_str(item["reported_refunds"]),
            "expected_net": _money_str(exp_net),
            "reported_net": _money_str(rep_net),
            "variance": _money_str(rep_net - exp_net),
            "unresolved_count": item["unresolved_count"],
            "cross_currency_count": item["cross_currency_count"],
            "counts": item["counts"],
        }
    return result


def _serialize_report(report):
    return {
        "id": str(report.id),
        "report_key": report.report_key,
        "provider_name": report.provider_name,
        "currency": report.currency,
        "period_start": report.period_start.isoformat(),
        "period_end": report.period_end.isoformat(),
        "row_count": report.row_count,
        "imported_by_id": report.imported_by_id,
        "imported_at": report.imported_at.isoformat(),
    }


def _serialize_record(record):
    order = record.order
    clearance = None
    eligible = None
    hold_reason = ""
    links = None
    if order is not None:
        try:
            clearance = order.clearance
        except ObjectDoesNotExist:
            clearance = None
        eligible, hold_reason = payout_eligibility(order, clearance=clearance)
        links = order_links(order.pk, order.reference)

    diff = None
    if (
        record.expected_amount is not None
        and record.reported_amount is not None
        and record.expected_currency == record.reported_currency
    ):
        diff = _money_str(record.reported_amount - record.expected_amount)

    resolved_effective = (
        record.status == ProviderMatchStatus.MATCHED
        and record.resolution != ProviderResolutionChoice.HOLD
    ) or record.resolved_at is not None

    return {
        "id": str(record.id),
        "report_id": str(record.report_id),
        "report_key": record.report.report_key,
        "line_number": record.line_number,
        "record_type": record.record_type,
        "provider_reference": record.provider_reference,
        "order_id": str(order.pk) if order else None,
        "order_reference": order.reference if order else None,
        "restaurant_id": str(order.restaurant_id) if order else None,
        "payment_attempt_id": str(record.payment_attempt_id) if record.payment_attempt_id else None,
        "refund_id": str(record.refund_id) if record.refund_id else None,
        "currency": record.currency,
        "expected_currency": record.expected_currency,
        "reported_currency": record.reported_currency,
        "expected_amount": _money_str(record.expected_amount),
        "reported_amount": _money_str(record.reported_amount),
        "difference": diff,
        "expected_status": record.expected_status,
        "reported_status": record.reported_status,
        "reported_at": record.reported_at.isoformat() if record.reported_at else None,
        "status": record.status,
        "detail_code": record.detail_code,
        "revision": record.revision,
        "resolution": record.resolution,
        "resolution_evidence": record.resolution_evidence,
        "resolution_reason": record.resolution_reason,
        "resolved_by_id": record.resolved_by_id,
        "resolved_at": record.resolved_at.isoformat() if record.resolved_at else None,
        "resolved_effective": resolved_effective,
        "payout_eligible": eligible,
        "hold_reason": hold_reason,
        "clearance": _clearance_dict(clearance) if order is not None else None,
        "links": links,
        "decisions": [
            {
                "id": str(d.id),
                "decision": d.decision,
                "previous_status": d.previous_status,
                "previous_resolution": d.previous_resolution,
                "evidence": d.evidence,
                "reason": d.reason,
                "actor_id": d.actor_id,
                "created_at": d.created_at.isoformat(),
            }
            for d in record.decisions.all()
        ],
    }


def _unreported_expected(filters):
    if filters["report_uuid"] is not None:
        return []
    reported_refs = set(ProviderRecord.objects.values_list("record_type", "provider_reference"))
    items = []
    if not filters["record_type"] or filters["record_type"] == ProviderRecordType.PAYMENT:
        for attempt in _expected_attempts_qs(
            start=filters["start_dt"],
            end=filters["end_dt"],
            currency=filters["currency"] or None,
            reference=filters["reference"] or None,
        ):
            ref = str(attempt.pk)
            if (ProviderRecordType.PAYMENT, ref) in reported_refs:
                continue
            order = attempt.order
            try:
                clearance = order.clearance
            except ObjectDoesNotExist:
                clearance = None
            eligible, hold_reason = payout_eligibility(order, clearance=clearance)
            items.append(
                {
                    "record_type": ProviderRecordType.PAYMENT,
                    "provider_reference": ref,
                    "order_id": str(order.pk),
                    "order_reference": order.reference,
                    "currency": attempt.currency,
                    "expected_amount": _money_str(attempt.amount),
                    "created_at": attempt.created_at.isoformat(),
                    "payout_eligible": eligible,
                    "hold_reason": hold_reason,
                    "links": order_links(order.pk, order.reference),
                }
            )
    if not filters["record_type"] or filters["record_type"] == ProviderRecordType.REFUND:
        for refund in _expected_refunds_qs(
            start=filters["start_dt"],
            end=filters["end_dt"],
            currency=filters["currency"] or None,
            reference=filters["reference"] or None,
        ):
            ref = str(refund.pk)
            if (ProviderRecordType.REFUND, ref) in reported_refs:
                continue
            order = refund.attempt.order
            try:
                clearance = order.clearance
            except ObjectDoesNotExist:
                clearance = None
            eligible, hold_reason = payout_eligibility(order, clearance=clearance)
            items.append(
                {
                    "record_type": ProviderRecordType.REFUND,
                    "provider_reference": ref,
                    "order_id": str(order.pk),
                    "order_reference": order.reference,
                    "currency": refund.attempt.currency,
                    "expected_amount": _money_str(refund.amount),
                    "created_at": refund.created_at.isoformat(),
                    "payout_eligible": eligible,
                    "hold_reason": hold_reason,
                    "links": order_links(order.pk, order.reference),
                }
            )
    return items


def _build_query(filters, **overrides):
    data = {
        key: filters[key]
        for key in ("start", "end", "currency", "status", "record_type", "reference", "report_id")
        if filters[key]
    }
    data.update({key: value for key, value in overrides.items() if value not in (None, "")})
    return urlencode(data)


@transaction.atomic
def _render_view(
    request,
    filters,
    *,
    status=200,
    error_code=None,
    notice=None,
    extra_json=None,
):
    reports_qs = ProviderReport.objects.order_by("-imported_at", "id")
    records_qs = (
        ProviderRecord.objects.select_related(
            "report", "order", "order__clearance", "order__terms_snapshot", "resolved_by"
        )
        .prefetch_related("decisions")
        .order_by("report__imported_at", "line_number", "id")
    )
    if filters["report_uuid"] is not None:
        reports_qs = reports_qs.filter(pk=filters["report_uuid"])
        records_qs = records_qs.filter(report_id=filters["report_uuid"])
    if filters["currency"]:
        reports_qs = reports_qs.filter(currency=filters["currency"])
        records_qs = records_qs.filter(currency=filters["currency"])
    if filters["start_dt"] is not None:
        reports_qs = reports_qs.filter(period_end__gt=filters["start_dt"])
        records_qs = records_qs.filter(report__period_end__gt=filters["start_dt"])
    if filters["end_dt"] is not None:
        reports_qs = reports_qs.filter(period_start__lt=filters["end_dt"])
        records_qs = records_qs.filter(report__period_start__lt=filters["end_dt"])

    totals = _compute_totals(list(records_qs))

    filtered_records_qs = records_qs
    if filters["record_type"]:
        filtered_records_qs = filtered_records_qs.filter(record_type=filters["record_type"])
    if filters["reference"]:
        ref = filters["reference"]
        filtered_records_qs = filtered_records_qs.filter(
            Q(provider_reference__iexact=ref) | Q(order__reference=ref.upper())
        )
    if filters["status"] == "unresolved":
        filtered_records_qs = filtered_records_qs.filter(
            Q(resolved_at__isnull=True)
            & (~Q(status=ProviderMatchStatus.MATCHED) | Q(resolution=ProviderResolutionChoice.HOLD))
        )
    elif filters["status"] == "resolved":
        filtered_records_qs = filtered_records_qs.filter(resolved_at__isnull=False)
    elif filters["status"]:
        filtered_records_qs = filtered_records_qs.filter(status=filters["status"])

    page = Paginator(filtered_records_qs, 25).get_page(filters["page_num"])
    serialized_records = [_serialize_record(rec) for rec in page.object_list]
    serialized_reports = [_serialize_report(rep) for rep in reports_qs[:20]]
    unreported = _unreported_expected(filters)

    wants_json = (
        filters["format"] == "json"
        or request.GET.get("format") == "json"
        or (request.method == "POST" and request.content_type == "application/json")
    )
    if wants_json:
        body = {
            "filters": {
                key: filters[key]
                for key in (
                    "start",
                    "end",
                    "currency",
                    "status",
                    "record_type",
                    "reference",
                    "report_id",
                )
            },
            "reports": serialized_reports,
            "records": serialized_records,
            "unreported_expected": unreported,
            "totals_by_currency": totals,
            "page": page.number,
            "has_next": page.has_next(),
            "has_previous": page.has_previous(),
        }
        if extra_json:
            body.update(extra_json)
        if error_code:
            body = {"error": error_code}
        return JsonResponse(body, status=status)

    locale = 0 if request.identity.language == "en" else 1
    for item in serialized_records:
        item["type_label"] = _TYPE_LABELS[item["record_type"]][locale]
        item["status_label"] = _MATCH_LABELS[item["status"]][locale]
        item["detail_label"] = _DETAIL_LABELS.get(
            item["detail_code"], (item["detail_code"], item["detail_code"])
        )[locale]
        item["hold_label"] = (
            _HOLD_LABELS.get(item["hold_reason"], (item["hold_reason"], item["hold_reason"]))[
                locale
            ]
            if item["hold_reason"]
            else ""
        )
        item["can_resolve"] = item["resolved_at"] is None and (
            item["status"] != ProviderMatchStatus.MATCHED
            or item["resolution"] == ProviderResolutionChoice.HOLD
        )
        for d in item["decisions"]:
            d["decision_label"] = _DECISION_LABELS[d["decision"]][locale]
    for item in unreported:
        item["type_label"] = _TYPE_LABELS[item["record_type"]][locale]
        item["hold_label"] = (
            _HOLD_LABELS.get(item["hold_reason"], (item["hold_reason"], item["hold_reason"]))[
                locale
            ]
            if item["hold_reason"]
            else ""
        )

    totals_rows = [{"currency": cur, **vals} for cur, vals in totals.items()]
    error_text = (
        _ERROR_LABELS.get(error_code, _ERROR_LABELS["invalid"])[locale] if error_code else ""
    )
    status_options = [
        *((val, labels[locale]) for val, labels in _MATCH_LABELS.items()),
        ("unresolved", ("Unresolved", "غير محلول")[locale]),
        ("resolved", ("Resolved", "محلول")[locale]),
    ]
    return render_console(
        request,
        "finance/provider.html",
        {
            "filters": filters,
            "reports": serialized_reports,
            "records": serialized_records,
            "unreported": unreported,
            "totals_rows": totals_rows,
            "page": page,
            "error": error_text,
            "notice": notice,
            "json_query": _build_query(filters, format="json"),
            "prev_query": _build_query(filters, page=page.previous_page_number())
            if page.has_previous()
            else "",
            "next_query": _build_query(filters, page=page.next_page_number())
            if page.has_next()
            else "",
            "status_options": status_options,
            "type_options": [(val, labels[locale]) for val, labels in _TYPE_LABELS.items()],
            "decision_options": [(val, labels[locale]) for val, labels in _DECISION_LABELS.items()],
        },
        status=status,
    )


@core.endpoint(method=("GET", "POST"), access="platform")
def provider_console(request):
    filters, err = _parse_filters(request.GET)
    if err is not None:
        return core.error(err, 400)

    if request.method == "GET":
        denial = console_denial(request, "provider_reconcile")
        if denial is not None:
            return denial
        return _render_view(request, filters)

    action, action_ok = _single(request.data, "action")
    if not action_ok or action not in ("import", "resolve"):
        with transaction.atomic():
            denial = console_denial(request, "provider_reconcile")
            if denial is not None:
                return denial
        return core.error("invalid", 400)

    if action == "import":
        for attempt in range(3):
            try:
                with transaction.atomic():
                    denial = console_denial(request, "provider_reconcile")
                    if denial is not None:
                        return denial
                    payload, p_err = _parse_import_payload(request.data)
                    if p_err is not None:
                        return _render_view(request, filters, status=400, error_code=p_err)
                    report, reprocessed, status, r_err = _do_import(request, payload)
                if r_err is not None:
                    return _render_view(request, filters, status=status, error_code=r_err)
                report_filters = {
                    **filters,
                    "report_id": str(report.id),
                    "report_uuid": report.id,
                }
                return _render_view(
                    request,
                    report_filters,
                    status=status,
                    notice="reprocessed" if reprocessed else "imported",
                    extra_json={"report": _serialize_report(report), "reprocessed": reprocessed},
                )
            except IntegrityError:
                if attempt < 2:
                    continue
                return _render_view(request, filters, status=409, error_code="conflict")
            except OperationalError as exc:
                if getattr(exc.__cause__, "sqlstate", None) not in _CONFLICT_SQLSTATES:
                    raise
                if attempt < 2:
                    continue
                return _render_view(request, filters, status=409, error_code="retry")

    try:
        with transaction.atomic():
            denial = console_denial(request, "provider_reconcile")
            if denial is not None:
                return denial
            record, status, r_err = _do_resolve(request)
    except IntegrityError:
        return _render_view(request, filters, status=409, error_code="conflict")
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) not in _CONFLICT_SQLSTATES:
            raise
        return _render_view(request, filters, status=409, error_code="retry")

    if r_err is not None:
        return _render_view(request, filters, status=status, error_code=r_err)
    record = (
        ProviderRecord.objects.select_related(
            "report", "order", "order__clearance", "order__terms_snapshot", "resolved_by"
        )
        .prefetch_related("decisions")
        .get(pk=record.pk)
    )
    return _render_view(
        request,
        filters,
        status=200,
        notice="resolved",
        extra_json={"record": _serialize_record(record)},
    )


urlpatterns = [path("staff/console/provider", provider_console)]
