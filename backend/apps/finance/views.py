"""Finance-only staff console and HTTP API for dated commercial terms."""

import re
from datetime import UTC, datetime
from decimal import Decimal
from uuid import UUID

from django.conf import settings
from django.db import IntegrityError, OperationalError, transaction
from django.db.models import F
from django.http import JsonResponse
from django.utils import timezone

from apps.accounts import audit, core
from apps.accounts.console import console_denial, render_console
from apps.catalog.models import Restaurant
from apps.orders.models import Order

from .dates import as_utc
from .terms import (
    FOUR_PLACES,
    HUNDRED,
    ZERO,
    CommissionBasis,
    DeliveryResponsibility,
    DiscountFunding,
    FeeAllocation,
    FinanceTerms,
    OrderTermsSnapshot,
    RoundingPolicy,
    SettlementIneligibleError,
    TermsStatus,
    applicable_terms,
    assert_settlement_eligible,
    serialize_snapshot,
    serialize_terms,
)

_CONFLICT_SQLSTATES = ("40001", "40P01")
_PERCENT_RE = re.compile(r"^\d+(?:\.\d{1,4})?$")
_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")

_POLICY_FIELDS = (
    "currency",
    "commission_basis",
    "commission_rate_percent",
    "delivery_responsibility",
    "fee_allocation",
    "discount_funding",
    "discount_platform_share_percent",
    "rounding_policy",
    "effective_immediately",
    "effective_from",
    "effective_to",
)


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


def _parse_bool(raw, *, default=False):
    if raw is None:
        return default, True
    if isinstance(raw, bool):
        return raw, True
    if isinstance(raw, str):
        if raw.lower() in ("true", "1", "on", "yes"):
            return True, True
        if raw.lower() in ("false", "0", "off", "no", ""):
            return False, True
    return False, False


def _parse_percent(raw):
    if isinstance(raw, bool) or not isinstance(raw, str):
        return None
    text = raw.strip()
    if not _PERCENT_RE.fullmatch(text):
        return None
    value = Decimal(text).quantize(FOUR_PLACES)
    if value < ZERO or value > HUNDRED:
        return None
    return value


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


def _parse_utc_datetime(raw, *, allow_empty=False, allow_naive_form=False):
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        return (None, True) if allow_empty else (None, False)
    if not isinstance(raw, str):
        return None, False
    text = raw.strip()
    if _DATE_RE.fullmatch(text):
        try:
            dt = datetime.strptime(text, "%Y-%m-%d").replace(tzinfo=UTC)
        except ValueError:
            return None, False
        return dt, True
    if allow_naive_form and re.fullmatch(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?", text):
        text = text + "Z"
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


def _validate_policy_fields(data, *, existing=None, allow_naive_form=False):
    def get(key, fallback=None):
        val, ok = _single(data, key)
        if not ok:
            raise ValueError("invalid")
        if val is None:
            return fallback
        return val

    try:
        currency_raw = get("currency", existing.currency if existing else None)
        if (
            not isinstance(currency_raw, str)
            or not _CURRENCY_RE.fullmatch(currency_raw.strip())
            or currency_raw.strip() not in settings.CATALOG_CURRENCIES
        ):
            return None, "invalid_currency"
        currency = currency_raw.strip()

        commission_basis = get("commission_basis", existing.commission_basis if existing else None)
        if commission_basis not in CommissionBasis.values:
            return None, "invalid_commission_basis"

        rate_raw = get(
            "commission_rate_percent",
            format(existing.commission_rate_percent, ".4f") if existing else None,
        )
        commission_rate_percent = _parse_percent(rate_raw)
        if commission_rate_percent is None:
            return None, "invalid_commission_rate"

        delivery_responsibility = get(
            "delivery_responsibility", existing.delivery_responsibility if existing else None
        )
        if delivery_responsibility not in DeliveryResponsibility.values:
            return None, "invalid_delivery_responsibility"

        fee_allocation = get("fee_allocation", existing.fee_allocation if existing else None)
        if fee_allocation not in FeeAllocation.values:
            return None, "invalid_fee_allocation"

        discount_funding = get("discount_funding", existing.discount_funding if existing else None)
        if discount_funding not in DiscountFunding.values:
            return None, "invalid_discount_funding"

        share_default = (
            format(existing.discount_platform_share_percent, ".4f")
            if existing is not None
            else (
                "0.0000"
                if discount_funding == DiscountFunding.RESTAURANT
                else ("100.0000" if discount_funding == DiscountFunding.PLATFORM else None)
            )
        )
        share_raw = get("discount_platform_share_percent", share_default)
        discount_platform_share_percent = _parse_percent(share_raw)
        if discount_platform_share_percent is None:
            return None, "invalid_discount_share"
        if (
            (
                discount_funding == DiscountFunding.RESTAURANT
                and discount_platform_share_percent != ZERO
            )
            or (
                discount_funding == DiscountFunding.PLATFORM
                and discount_platform_share_percent != HUNDRED
            )
            or (
                discount_funding == DiscountFunding.SHARED
                and not (ZERO < discount_platform_share_percent < HUNDRED)
            )
        ):
            return None, "invalid_discount_share"

        rounding_policy = get(
            "rounding_policy", existing.rounding_policy if existing else RoundingPolicy.HALF_EVEN
        )
        if rounding_policy not in RoundingPolicy.values:
            return None, "invalid_rounding_policy"

        imm_raw, imm_ok = _single(data, "effective_immediately")
        if not imm_ok:
            return None, "invalid"
        effective_immediately, imm_valid = _parse_bool(
            imm_raw, default=existing.effective_immediately if existing else False
        )
        if not imm_valid:
            return None, "invalid_effective_date"

        from_provided = "effective_from" in data
        from_raw, from_ok = _single(data, "effective_from")
        if not from_ok:
            return None, "invalid"
        if from_provided:
            effective_from, from_valid = _parse_utc_datetime(
                from_raw, allow_empty=effective_immediately, allow_naive_form=allow_naive_form
            )
            if not from_valid:
                return None, "invalid_effective_date"
            if effective_from is not None:
                effective_immediately = False
        elif existing is not None:
            effective_from = None if effective_immediately else existing.effective_from
        else:
            effective_from = None

        if not effective_immediately and effective_from is None:
            return None, "invalid_effective_date"

        to_provided = "effective_to" in data
        to_raw, to_ok = _single(data, "effective_to")
        if not to_ok:
            return None, "invalid"
        if to_provided:
            effective_to, to_valid = _parse_utc_datetime(
                to_raw, allow_empty=True, allow_naive_form=allow_naive_form
            )
            if not to_valid:
                return None, "invalid_effective_date"
        elif existing is not None:
            effective_to = existing.effective_to
        else:
            effective_to = None

        if (
            effective_from is not None
            and effective_to is not None
            and effective_to <= effective_from
        ):
            return None, "invalid_effective_date"
    except ValueError:
        return None, "invalid"

    return {
        "currency": currency,
        "commission_basis": commission_basis,
        "commission_rate_percent": commission_rate_percent,
        "delivery_responsibility": delivery_responsibility,
        "fee_allocation": fee_allocation,
        "discount_funding": discount_funding,
        "discount_platform_share_percent": discount_platform_share_percent,
        "rounding_policy": rounding_policy,
        "effective_immediately": effective_immediately,
        "effective_from": effective_from,
        "effective_to": effective_to,
    }, None


def _do_create(request, *, allow_naive_form=False):
    data = request.data
    raw_restaurant, ok = _single(data, "restaurant_id")
    restaurant_id = _parse_uuid(raw_restaurant) if ok else None
    if restaurant_id is None:
        return None, 400, "invalid_restaurant"
    restaurant = Restaurant.objects.filter(pk=restaurant_id).first()
    if restaurant is None:
        return None, 404, "restaurant_not_found"

    policy, err = _validate_policy_fields(data, allow_naive_form=allow_naive_form)
    if err is not None:
        return None, 400, err

    now = timezone.now()
    if policy["effective_from"] is not None and policy["effective_from"] < now:
        return None, 409, "retroactive_effective_date"
    if policy["effective_to"] is not None and policy["effective_to"] <= now:
        return None, 409, "retroactive_effective_date"

    ev_ref, ref_ok = _parse_text(_single(data, "payout_evidence_ref")[0], max_len=255)
    ev_note, note_ok = _parse_text(_single(data, "payout_evidence_note")[0], max_len=500)
    reason, reason_ok = _parse_text(_single(data, "reason")[0], max_len=500, required=True)
    if not (ref_ok and note_ok and reason_ok):
        return None, 400, "invalid"

    terms = FinanceTerms.objects.create(
        restaurant=restaurant,
        created_by=request.identity,
        payout_evidence_ref=ev_ref,
        payout_evidence_note=ev_note,
        last_reason=reason,
        **policy,
    )
    audit.record(
        request,
        "finance_terms_create",
        restaurant_id=restaurant.pk,
        after={"state": terms.status, "revision": terms.revision},
        reason=reason,
    )
    return terms, 201, None


def _lock_terms(data):
    raw_id, id_ok = _single(data, "terms_id")
    raw_rev, rev_ok = _single(data, "revision")
    terms_id = _parse_uuid(raw_id) if id_ok else None
    revision = _parse_int(raw_rev) if rev_ok else None
    if terms_id is None:
        return None, 400, "invalid_terms_id"
    terms = (
        FinanceTerms.objects.select_for_update(of=("self",))
        .select_related("restaurant")
        .filter(pk=terms_id)
        .first()
    )
    if terms is None:
        return None, 404, "terms_not_found"
    if terms.status == TermsStatus.APPROVED:
        return None, 409, "terms_immutable"
    if revision is None:
        return None, 400, "invalid_revision"
    if terms.revision != revision:
        return None, 409, "stale_revision"
    return terms, 200, None


def _do_update(request, *, allow_naive_form=False):
    data = request.data
    terms, status, err = _lock_terms(data)
    if err is not None:
        return None, status, err

    policy, p_err = _validate_policy_fields(data, existing=terms, allow_naive_form=allow_naive_form)
    if p_err is not None:
        return None, 400, p_err

    now = timezone.now()
    if policy["effective_from"] is not None and policy["effective_from"] < now:
        return None, 409, "retroactive_effective_date"
    if policy["effective_to"] is not None and policy["effective_to"] <= now:
        return None, 409, "retroactive_effective_date"

    reason, reason_ok = _parse_text(_single(data, "reason")[0], max_len=500, required=True)
    if not reason_ok:
        return None, 400, "invalid"

    changed = any(getattr(terms, field) != policy[field] for field in _POLICY_FIELDS)
    for field in _POLICY_FIELDS:
        setattr(terms, field, policy[field])

    update_fields = [*_POLICY_FIELDS, "last_reason", "revision", "updated_at"]
    if "payout_evidence_ref" in data:
        ev_ref, ref_ok = _parse_text(_single(data, "payout_evidence_ref")[0], max_len=255)
        if not ref_ok:
            return None, 400, "invalid"
        if ev_ref != terms.payout_evidence_ref:
            changed = True
        terms.payout_evidence_ref = ev_ref
        update_fields.append("payout_evidence_ref")
    if "payout_evidence_note" in data:
        ev_note, note_ok = _parse_text(_single(data, "payout_evidence_note")[0], max_len=500)
        if not note_ok:
            return None, 400, "invalid"
        terms.payout_evidence_note = ev_note
        update_fields.append("payout_evidence_note")

    if changed:
        terms.payout_evidence_signed_off_by = None
        terms.payout_evidence_signed_off_at = None
        update_fields.extend(["payout_evidence_signed_off_by", "payout_evidence_signed_off_at"])

    prev_rev = terms.revision
    terms.last_reason = reason
    terms.revision += 1
    terms.save(update_fields=update_fields)
    audit.record(
        request,
        "finance_terms_update",
        restaurant_id=terms.restaurant_id,
        before={"state": terms.status, "revision": prev_rev},
        after={"state": terms.status, "revision": terms.revision},
        reason=reason,
    )
    return terms, 200, None


def _do_sign_off(request):
    data = request.data
    terms, status, err = _lock_terms(data)
    if err is not None:
        return None, status, err

    ev_ref, ref_ok = _parse_text(
        _single(data, "payout_evidence_ref")[0], max_len=255, required=True
    )
    ev_note, note_ok = _parse_text(_single(data, "payout_evidence_note")[0], max_len=500)
    reason, reason_ok = _parse_text(_single(data, "reason")[0], max_len=500, required=True)
    if not (ref_ok and note_ok and reason_ok):
        return None, 400, "invalid"

    prev_rev = terms.revision
    terms.payout_evidence_ref = ev_ref
    terms.payout_evidence_note = ev_note
    terms.payout_evidence_signed_off_by = request.identity
    terms.payout_evidence_signed_off_at = timezone.now()
    terms.last_reason = reason
    terms.revision += 1
    terms.save(
        update_fields=[
            "payout_evidence_ref",
            "payout_evidence_note",
            "payout_evidence_signed_off_by",
            "payout_evidence_signed_off_at",
            "last_reason",
            "revision",
            "updated_at",
        ]
    )
    audit.record(
        request,
        "finance_terms_evidence_signoff",
        restaurant_id=terms.restaurant_id,
        before={"state": terms.status, "revision": prev_rev},
        after={"state": terms.status, "revision": terms.revision},
        reason=reason,
    )
    return terms, 200, None


def _has_overlap(restaurant_id, currency, effective_from, effective_to):
    existing = FinanceTerms.objects.filter(
        restaurant_id=restaurant_id,
        currency=currency,
        status=TermsStatus.APPROVED,
    )
    for other in existing:
        if other.effective_from == effective_from:
            return True
        if other.effective_to is not None:
            if effective_from < other.effective_to and (
                effective_to is None or other.effective_from < effective_to
            ):
                return True
        elif effective_from > other.effective_from:
            if effective_to is not None:
                return True
        elif effective_to is None or effective_to > other.effective_from:
            return True
    return False


def _do_approve(request):
    data = request.data
    terms, status, err = _lock_terms(data)
    if err is not None:
        return None, status, err

    reason, reason_ok = _parse_text(_single(data, "reason")[0], max_len=500, required=True)
    if not reason_ok:
        return None, 400, "invalid"

    if not terms.payout_evidence_ref or terms.payout_evidence_signed_off_at is None:
        return None, 409, "evidence_signoff_required"

    # Serialize concurrent approvals for the same restaurant under REPEATABLE READ.
    Restaurant.objects.select_for_update().get(pk=terms.restaurant_id)

    now = timezone.now()
    effective_from = now if terms.effective_immediately else terms.effective_from
    if effective_from is None or effective_from < now:
        return None, 409, "retroactive_effective_date"
    if terms.effective_to is not None and terms.effective_to <= effective_from:
        return None, 409, "retroactive_effective_date"
    if _has_overlap(terms.restaurant_id, terms.currency, effective_from, terms.effective_to):
        return None, 409, "terms_overlap"

    prev_rev = terms.revision
    terms.effective_from = effective_from
    terms.status = TermsStatus.APPROVED
    terms.approved_by = request.identity
    terms.approved_at = now
    terms.last_reason = reason
    terms.revision += 1
    terms.save(
        update_fields=[
            "effective_from",
            "status",
            "approved_by",
            "approved_at",
            "last_reason",
            "revision",
            "updated_at",
        ]
    )
    # Bump xmin on the restaurant row so concurrent REPEATABLE READ approvals retry as 409.
    Restaurant.objects.filter(pk=terms.restaurant_id).update(sort_order=F("sort_order"))
    audit.record(
        request,
        "finance_terms_approve",
        restaurant_id=terms.restaurant_id,
        before={"state": TermsStatus.DRAFT, "revision": prev_rev},
        after={"state": terms.status, "revision": terms.revision},
        reason=reason,
    )
    return terms, 200, None


def _run_json_mutation(request, fn):
    try:
        with transaction.atomic():
            denial = console_denial(request, "finance")
            if denial is not None:
                return denial
            terms, status, err = fn(request)
    except IntegrityError:
        return core.error("terms_conflict", 409)
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) in _CONFLICT_SQLSTATES:
            return core.error("terms_conflict", 409)
        raise
    if err is not None:
        return core.error(err, status)
    return JsonResponse({"terms": serialize_terms(terms)}, status=status)


_MESSAGES = {
    "invalid": ("Check the submitted fields.", "تحقق من الحقول المرسلة."),
    "invalid_restaurant": ("Select a valid restaurant.", "اختر مطعماً صالحاً."),
    "restaurant_not_found": ("Restaurant not found.", "المطعم غير موجود."),
    "invalid_currency": ("Choose a supported currency.", "اختر عملة مدعومة."),
    "invalid_commission_basis": ("Choose a valid commission basis.", "اختر أساس عمولة صالحاً."),
    "invalid_commission_rate": (
        "Enter an exact commission rate between 0 and 100.",
        "أدخل نسبة عمولة دقيقة بين 0 و100.",
    ),
    "invalid_delivery_responsibility": (
        "Choose a valid delivery responsibility.",
        "اختر مسؤولية توصيل صالحة.",
    ),
    "invalid_fee_allocation": ("Choose a valid fee allocation.", "اختر توزيع رسوم صالحاً."),
    "invalid_discount_funding": ("Choose a valid discount funding.", "اختر تمويل خصم صالحاً."),
    "invalid_discount_share": (
        "Platform discount share must match the funding policy.",
        "يجب أن تطابق حصة المنصة سياسة تمويل الخصم.",
    ),
    "invalid_rounding_policy": ("Choose a valid rounding policy.", "اختر سياسة تقريب صالحة."),
    "invalid_effective_date": (
        "Enter valid UTC effective dates with end after start.",
        "أدخل تواريخ سريان UTC صالحة بحيث يكون الانتهاء بعد البدء.",
    ),
    "invalid_terms_id": ("Invalid agreement identifier.", "معرّف اتفاقية غير صالح."),
    "terms_not_found": ("Agreement not found.", "الاتفاقية غير موجودة."),
    "invalid_revision": ("Invalid agreement revision.", "إصدار اتفاقية غير صالح."),
    "stale_revision": (
        "Agreement changed. Refresh and review before retrying.",
        "تغيرت الاتفاقية. حدّث الصفحة قبل إعادة المحاولة.",
    ),
    "terms_immutable": (
        "Approved agreements are immutable and cannot be edited retroactively.",
        "الاتفاقيات المعتمدة غير قابلة للتعديل بأثر رجعي.",
    ),
    "evidence_signoff_required": (
        "Finance payout evidence sign-off is required before activation.",
        "مطلوب توقيع الشؤون المالية على إثبات الدفع قبل التفعيل.",
    ),
    "retroactive_effective_date": (
        "Effective dates cannot be set retroactively in the past.",
        "لا يمكن تحديد تواريخ سريان بأثر رجعي في الماضي.",
    ),
    "terms_overlap": (
        "Agreement window overlaps an existing approved agreement.",
        "فترة الاتفاقية تتداخل مع اتفاقية معتمدة حالية.",
    ),
    "terms_conflict": (
        "Concurrent update detected. Refresh and try again.",
        "تم رصد تحديث متزامن. حدّث الصفحة وحاول مجددًا.",
    ),
}

_ACTIONS = {
    "create": lambda request: _do_create(request, allow_naive_form=True),
    "update": lambda request: _do_update(request, allow_naive_form=True),
    "sign_off": _do_sign_off,
    "approve": _do_approve,
}


@core.endpoint(method=("GET", "POST"), access="platform")
def terms_console(request):
    status = 200
    error_key = None
    success_action = None

    if request.method == "POST":
        try:
            with transaction.atomic():
                denial = console_denial(request, "finance")
                if denial is not None:
                    return denial
                action, ok = _single(request.data, "action")
                handler = _ACTIONS.get(action) if ok else None
                if handler is None:
                    status, error_key = 400, "invalid"
                else:
                    _, status, error_key = handler(request)
                    if error_key is None:
                        success_action = action
        except IntegrityError:
            status, error_key = 409, "terms_conflict"
        except OperationalError as exc:
            if getattr(exc.__cause__, "sqlstate", None) in _CONFLICT_SQLSTATES:
                status, error_key = 409, "terms_conflict"
            else:
                raise
    else:
        denial = console_denial(request, "finance")
        if denial is not None:
            return denial

    locale = 0 if request.identity.language == "en" else 1
    raw_restaurant, ok_r = _single(request.GET, "restaurant_id")
    raw_ref, ok_ref = _single(request.GET, "reference")
    selected_restaurant_id = ""
    agreements = FinanceTerms.objects.select_related("restaurant").order_by(
        "-effective_from", "-created_at", "id"
    )
    snapshots = OrderTermsSnapshot.objects.select_related("order", "terms").order_by(
        "-captured_at", "-id"
    )
    if ok_r and raw_restaurant:
        parsed_restaurant = _parse_uuid(raw_restaurant)
        if parsed_restaurant is not None:
            selected_restaurant_id = str(parsed_restaurant)
            agreements = agreements.filter(restaurant_id=parsed_restaurant)
            snapshots = snapshots.filter(order__restaurant_id=parsed_restaurant)
    reference_filter = ""
    if ok_ref and raw_ref:
        cleaned = raw_ref.strip().upper()
        if len(cleaned) <= 24 and "\x00" not in cleaned:
            reference_filter = cleaned
            snapshots = snapshots.filter(order__reference=cleaned)

    success_labels = {
        "create": ("Draft agreement saved.", "تم حفظ مسودة الاتفاقية."),
        "update": (
            "Draft updated; re-sign payout evidence before activation.",
            "تم تحديث المسودة؛ يرجى إعادة توقيع الإثبات قبل التفعيل.",
        ),
        "sign_off": ("Payout evidence signed off.", "تم توقيع إثبات الدفع."),
        "approve": ("Agreement approved and activated.", "تم اعتماد الاتفاقية وتفعيلها."),
    }
    context = {
        "restaurants": Restaurant.objects.order_by("slug"),
        "currencies": settings.CATALOG_CURRENCIES,
        "commission_bases": CommissionBasis.choices,
        "delivery_responsibilities": DeliveryResponsibility.choices,
        "fee_allocations": FeeAllocation.choices,
        "discount_fundings": DiscountFunding.choices,
        "rounding_policies": RoundingPolicy.choices,
        "selected_restaurant_id": selected_restaurant_id,
        "reference_filter": reference_filter,
        "agreements": agreements[:100],
        "snapshots": snapshots[:100],
        "error_message": _MESSAGES.get(error_key, _MESSAGES["invalid"])[locale]
        if error_key
        else None,
        "success_message": success_labels[success_action][locale] if success_action else None,
    }
    return render_console(request, "finance/terms.html", context, status=status)


@core.endpoint(method="GET", access="platform")
def terms_list(request):
    denial = console_denial(request, "finance")
    if denial is not None:
        return denial
    qs = FinanceTerms.objects.select_related("restaurant").order_by(
        "-effective_from", "-created_at", "id"
    )
    restaurant_id = None
    raw_restaurant, ok = _single(request.GET, "restaurant_id")
    if not ok:
        return core.error("invalid", 400)
    if raw_restaurant:
        restaurant_id = _parse_uuid(raw_restaurant)
        if restaurant_id is None:
            return core.error("invalid_restaurant", 400)
        qs = qs.filter(restaurant_id=restaurant_id)

    currency = None
    raw_currency, ok = _single(request.GET, "currency")
    if not ok:
        return core.error("invalid", 400)
    if raw_currency:
        currency = raw_currency.strip()
        if not _CURRENCY_RE.fullmatch(currency):
            return core.error("invalid_currency", 400)
        qs = qs.filter(currency=currency)

    raw_status, ok = _single(request.GET, "status")
    if not ok:
        return core.error("invalid", 400)
    if raw_status:
        if raw_status not in TermsStatus.values:
            return core.error("invalid_status", 400)
        qs = qs.filter(status=raw_status)

    payload = {"terms": [serialize_terms(item) for item in qs]}
    raw_at, ok = _single(request.GET, "at")
    if not ok:
        return core.error("invalid", 400)
    if raw_at:
        at, valid = _parse_utc_datetime(raw_at)
        if not valid or restaurant_id is None or currency is None:
            return core.error("invalid_effective_date", 400)
        found = applicable_terms(restaurant_id, currency, at=at)
        payload["applicable"] = serialize_terms(found) if found is not None else None
    return JsonResponse(payload)


@core.endpoint(method="POST", access="platform")
def terms_create(request):
    return _run_json_mutation(request, _do_create)


@core.endpoint(method="POST", access="platform")
def terms_update(request):
    return _run_json_mutation(request, _do_update)


@core.endpoint(method="POST", access="platform")
def terms_sign_off(request):
    return _run_json_mutation(request, _do_sign_off)


@core.endpoint(method="POST", access="platform")
def terms_approve(request):
    return _run_json_mutation(request, _do_approve)


def _find_order_from_query(params):
    raw_order_id, ok_id = _single(params, "order_id")
    raw_ref, ok_ref = _single(params, "reference")
    if not (ok_id and ok_ref):
        return None, 400, "invalid"
    if raw_order_id:
        order_id = _parse_uuid(raw_order_id)
        if order_id is None:
            return None, 400, "invalid_order_id"
        order = Order.objects.select_related("restaurant").filter(pk=order_id).first()
    elif raw_ref:
        ref = raw_ref.strip().upper()
        if not ref or len(ref) > 24 or "\x00" in ref:
            return None, 400, "invalid_reference"
        order = Order.objects.select_related("restaurant").filter(reference=ref).first()
    else:
        return None, 400, "invalid"
    if order is None:
        return None, 404, "order_not_found"
    return order, 200, None


@core.endpoint(method="GET", access="platform")
def terms_orders(request):
    denial = console_denial(request, "finance")
    if denial is not None:
        return denial
    qs = OrderTermsSnapshot.objects.select_related("order", "terms").order_by("-captured_at", "-id")
    raw_restaurant, ok = _single(request.GET, "restaurant_id")
    if not ok:
        return core.error("invalid", 400)
    if raw_restaurant:
        restaurant_id = _parse_uuid(raw_restaurant)
        if restaurant_id is None:
            return core.error("invalid_restaurant", 400)
        qs = qs.filter(order__restaurant_id=restaurant_id)

    raw_order_id, ok = _single(request.GET, "order_id")
    if not ok:
        return core.error("invalid", 400)
    if raw_order_id:
        order_id = _parse_uuid(raw_order_id)
        if order_id is None:
            return core.error("invalid_order_id", 400)
        qs = qs.filter(order_id=order_id)

    raw_ref, ok = _single(request.GET, "reference")
    if not ok:
        return core.error("invalid", 400)
    if raw_ref:
        ref = raw_ref.strip().upper()
        if len(ref) > 24 or "\x00" in ref:
            return core.error("invalid_reference", 400)
        qs = qs.filter(order__reference=ref)

    raw_eligible, ok = _single(request.GET, "settlement_eligible")
    if not ok:
        return core.error("invalid", 400)
    if raw_eligible is not None and raw_eligible != "":
        eligible, valid = _parse_bool(raw_eligible)
        if not valid:
            return core.error("invalid", 400)
        qs = qs.filter(settlement_eligible=eligible)

    return JsonResponse({"orders": [serialize_snapshot(item) for item in qs[:100]]})


@core.endpoint(method="GET", access="platform")
def terms_settlement_check(request):
    denial = console_denial(request, "finance")
    if denial is not None:
        return denial
    order, status, err = _find_order_from_query(request.GET)
    if err is not None:
        return core.error(err, status)
    try:
        snapshot = assert_settlement_eligible(order)
    except SettlementIneligibleError as exc:
        return JsonResponse(
            {
                "eligible": False,
                "error": "settlement_ineligible",
                "reason": exc.reason,
                "order_id": str(order.pk),
                "reference": order.reference,
            },
            status=409,
        )
    return JsonResponse(
        {
            "eligible": True,
            "order_id": str(order.pk),
            "reference": order.reference,
            "snapshot": serialize_snapshot(snapshot),
        }
    )
