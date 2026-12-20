"""Support-to-finance refund request workflow reusing apps.orders refunds and cash payouts."""

import json
import re
from dataclasses import dataclass
from decimal import Decimal
from hashlib import sha256
from uuid import UUID, uuid4

from django.core.paginator import Paginator
from django.db import IntegrityError, OperationalError, transaction
from django.db.models import Sum
from django.http import JsonResponse
from django.utils import timezone

from apps.accounts import audit, core
from apps.accounts.console import console_denial, render_console
from apps.cart.services import require_active_customer
from apps.notifications.registry import register_kind
from apps.notifications.services import enqueue_event
from apps.orders.cash import submit_cash_action
from apps.orders.cash_models import CashReimbursement
from apps.orders.delivery import parse_cash
from apps.orders.models import DeliveryProof, Order
from apps.orders.payments import available_payment_methods
from apps.orders.refund_models import Refund
from apps.orders.refunds import issue_refund, recheck_refunds

from .finance_models import SupportRefundEvent, SupportRefundRequest
from .models import SupportCase, SupportCaseEvent
from .services import parse_case_reference

MAX_TEXT_LENGTH = 500
_SUBMISSION_KEY_RE = re.compile(r"^[a-zA-Z0-9_.:-]{1,128}$")
_CLAIM_RE = re.compile(r"^[A-Z0-9][A-Z0-9._-]{0,63}$")
_ORDER_REF_RE = re.compile(r"^BB-[A-F0-9]{8}$")
_VALID_STATUSES = set(SupportRefundRequest.Status.values)
_VALID_ACTIONS = {"approve", "reject", "retry", "complete", "fail", "reconcile"}
_NOTIFICATIONS_REGISTERED = False

_STATUS_LABELS = {
    SupportRefundRequest.Status.REQUESTED: ("Awaiting finance review", "بانتظار مراجعة المالية"),
    SupportRefundRequest.Status.PENDING: ("Pending payout", "بانتظار إتمام الدفع"),
    SupportRefundRequest.Status.FAILED: ("Failed", "تعذّر الإتمام"),
    SupportRefundRequest.Status.REJECTED: ("Rejected", "مرفوض"),
    SupportRefundRequest.Status.COMPLETED: ("Completed", "مكتمل"),
}

_EVENT_LABELS = {
    SupportRefundEvent.EventType.REQUESTED: ("Submitted to finance", "تم الإرسال إلى المالية"),
    SupportRefundEvent.EventType.APPROVED: ("Approved by finance", "تمت الموافقة من المالية"),
    SupportRefundEvent.EventType.REJECTED: ("Rejected by finance", "تم الرفض من المالية"),
    SupportRefundEvent.EventType.PENDING: ("Pending confirmation", "بانتظار التأكيد"),
    SupportRefundEvent.EventType.FAILED: ("Payout failed", "تعذّر الدفع"),
    SupportRefundEvent.EventType.RETRIED: ("Retry initiated", "تمت إعادة المحاولة"),
    SupportRefundEvent.EventType.COMPLETED: ("Refund confirmed", "تم تأكيد الاسترداد"),
    SupportRefundEvent.EventType.RECONCILED: ("Reconciled", "تمت المطابقة"),
}

_ERRORS = {
    "conflict": (
        "This request conflicted with a newer update or existing claim. Refresh and retry.",
        "تعارض هذا الطلب مع تحديث أحدث أو مطالبة حالية. حدّث الصفحة وحاول مرة أخرى.",
    ),
    "active_request_exists": (
        "This case already has an open refund request awaiting completion or review.",
        "يوجد بالفعل طلب استرداد مفتوح لهذا الطلب بانتظار المراجعة أو الإتمام.",
    ),
    "escalation_already_requested": (
        "A refund request has already been recorded for this escalation.",
        "تم تسجيل طلب استرداد مسبقًا لهذا التصعيد.",
    ),
    "exceeds_refundable_limit": (
        "The requested amount exceeds the remaining refundable balance for this order.",
        "المبلغ المطلوب يتجاوز الرصيد القابل للاسترداد المتبقي لهذا الطلب.",
    ),
    "refund_unavailable": (
        "This order is not eligible for a refund in its current payment state.",
        "هذا الطلب غير مؤهل للاسترداد في حالة الدفع الحالية.",
    ),
    "order_mismatch": (
        "The order reference does not match the linked support case.",
        "مرجع الطلب لا يطابق طلب الدعم المرتبط.",
    ),
    "case_not_found": (
        "No support case was found with that reference.",
        "لم يتم العثور على طلب دعم بهذا المرجع.",
    ),
    "invalid_transition": (
        "That finance action is not available in the current request status.",
        "هذا الإجراء المالي غير متاح في حالة الطلب الحالية.",
    ),
    "invalid_payload": (
        "Check all required fields and provide a positive amount.",
        "تحقق من جميع الحقول المطلوبة وأدخل مبلغًا موجبًا.",
    ),
    "amount_mismatch": (
        "The approval amount does not match the requested refund amount.",
        "مبلغ الموافقة لا يطابق مبلغ الاسترداد المطلوب.",
    ),
}

_SUCCESS_MESSAGES = {
    "submit": (
        "Refund request recorded for finance review. No money was issued.",
        "تم تسجيل طلب الاسترداد لمراجعة المالية. لم يتم صرف أي مبلغ.",
    ),
    "approve": (
        "Finance approval processed through the existing refund workflow.",
        "تمت معالجة موافقة المالية عبر مسار الاسترداد المعتمد.",
    ),
    "reject": (
        "Refund request rejected. No money was issued.",
        "تم رفض طلب الاسترداد. لم يتم صرف أي مبلغ.",
    ),
    "retry": (
        "Refund retry recorded under the original claim.",
        "تم تسجيل إعادة المحاولة تحت المطالبة الأصلية.",
    ),
    "complete": (
        "Cash reimbursement marked completed.",
        "تم تأكيد إتمام التعويض النقدي.",
    ),
    "fail": (
        "Cash reimbursement marked failed. Balance remains reserved for retry.",
        "تم تسجيل تعذّر التعويض النقدي. يبقى الرصيد محجوزًا لإعادة المحاولة.",
    ),
    "reconcile": (
        "Request status reconciled with the order payment ledger.",
        "تمت مطابقة حالة الطلب مع سجل مدفوعات الطلب.",
    ),
}


@dataclass(frozen=True)
class RefundableState:
    eligible: bool
    remaining: Decimal
    attempt: object = None


@dataclass(frozen=True)
class FinanceResult:
    request_obj: SupportRefundRequest | None
    status_code: int
    error_code: str | None = None
    replayed: bool = False


def _render_pending(payload: dict) -> tuple[str, str]:
    ref = str(payload.get("case_reference") or "").strip()
    return (
        f"Finance is processing a refund for support case {ref}.",
        f"يتابع الفريق المالي معالجة استرداد لطلب الدعم {ref}.",
    )


def _render_failed(payload: dict) -> tuple[str, str]:
    ref = str(payload.get("case_reference") or "").strip()
    return (
        f"A refund attempt for support case {ref} could not be completed. Please contact support.",
        f"تعذّر إكمال محاولة الاسترداد لطلب الدعم {ref}. يرجى التواصل مع الدعم.",
    )


def _render_rejected(payload: dict) -> tuple[str, str]:
    ref = str(payload.get("case_reference") or "").strip()
    return (
        f"Your refund review for support case {ref} was not approved.",
        f"لم تتم الموافقة على مراجعة الاسترداد لطلب الدعم {ref}.",
    )


def register_finance_notification_kinds() -> None:
    """Register localized privacy-safe customer notifications for finance decisions."""
    global _NOTIFICATIONS_REGISTERED
    if _NOTIFICATIONS_REGISTERED:
        return
    register_kind("support_refund_pending", _render_pending)
    register_kind("support_refund_failed", _render_failed)
    register_kind("support_refund_rejected", _render_rejected)
    _NOTIFICATIONS_REGISTERED = True


def _enqueue_refund_event(req: SupportRefundRequest, event: SupportRefundEvent) -> None:
    if event.visibility != SupportRefundEvent.Visibility.PUBLIC:
        return
    status = event.to_status
    payload = {"case_reference": req.case.reference}
    if status == SupportRefundRequest.Status.PENDING:
        kind = "support_refund_pending"
    elif status == SupportRefundRequest.Status.FAILED:
        kind = "support_refund_failed"
    elif status == SupportRefundRequest.Status.REJECTED:
        kind = "support_refund_rejected"
    else:
        # Completed payouts already have a canonical order-linked refund alert.
        return
    enqueue_event(
        event_key=f"support_refund:{req.pk}:event:{event.pk}",
        recipient_id=req.case.customer_id,
        kind=kind,
        order_id=None,
        case_reference=req.case.reference,
        payload=payload,
    )


def _fingerprint(data: dict) -> str:
    return sha256(json.dumps(data, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def _parse_uuid(raw) -> UUID | None:
    if not isinstance(raw, str):
        return None
    try:
        parsed = UUID(raw)
    except (ValueError, TypeError, AttributeError):
        return None
    return parsed if str(parsed) == raw.lower() else None


def _parse_int(raw) -> int | None:
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw if 0 < raw < 2**63 else None
    if isinstance(raw, str) and raw.isascii() and raw.isdigit() and len(raw) <= 19:
        value = int(raw)
        return value if 0 < value < 2**63 else None
    return None


def _parse_single_query(request, key: str) -> tuple[bool, str | None]:
    values = request.GET.getlist(key)
    if len(values) > 1:
        return False, None
    return True, values[0] if values else None


def _clean_text(raw, *, required: bool = True, max_length: int = MAX_TEXT_LENGTH) -> str | None:
    if raw is None and not required:
        return ""
    if not isinstance(raw, str):
        return None
    cleaned = raw.strip()
    if required and not cleaned:
        return None
    if len(cleaned) > max_length:
        return None
    return cleaned


def _valid_single_form_values(data) -> bool:
    if hasattr(data, "getlist"):
        return all(len(data.getlist(key)) == 1 for key in data)
    return True


def _derive_claim(case: SupportCase, submission_key: str) -> str:
    digest = sha256(f"{case.pk}:{submission_key}".encode()).hexdigest()[:12].upper()
    return f"SUP-{case.reference[3:]}-{digest}"


def _build_order_reason(case: SupportCase, rationale: str) -> str:
    return f"Support case {case.reference}: {rationale}"[:MAX_TEXT_LENGTH]


def refundable_state(order: Order) -> RefundableState:
    """Compute eligibility and remaining refundable limit reusing apps.orders invariants."""
    if order.payment_method == "cash_on_delivery":
        if order.payment_status != "paid":
            return RefundableState(False, Decimal("0.00"))
        proof = DeliveryProof.objects.filter(trip__order=order).first()
        if (
            proof is None
            or proof.cash_collected is None
            or proof.cash_collected <= 0
            or proof.currency != order.currency
        ):
            return RefundableState(False, Decimal("0.00"))
        reserved = order.cash_reimbursements.aggregate(total=Sum("amount"))["total"] or Decimal(
            "0.00"
        )
        remaining = max(Decimal("0.00"), proof.cash_collected - reserved)
        return RefundableState(remaining > 0, remaining)

    if order.payment_status not in ("paid", "partially_refunded"):
        return RefundableState(False, Decimal("0.00"))
    attempt = order.payment_attempts.filter(status="paid", provider_status="paid").first()
    if attempt is None or attempt.amount != order.total or attempt.currency != order.currency:
        return RefundableState(False, Decimal("0.00"))
    reserved = attempt.refunds.aggregate(total=Sum("amount"))["total"] or Decimal("0.00")
    remaining = max(Decimal("0.00"), attempt.amount - reserved)
    return RefundableState(remaining > 0, remaining, attempt=attempt)


def _linked_record(req: SupportRefundRequest):
    if req.payment_method == "cash_on_delivery":
        return req.cash_reimbursement
    return req.refund


def _detect_ledger_drift(req: SupportRefundRequest) -> bool:
    linked = _linked_record(req)
    if linked is not None:
        return linked.status != req.status
    if req.status != SupportRefundRequest.Status.REQUESTED:
        return False
    if req.payment_method == "cash_on_delivery":
        return CashReimbursement.objects.filter(
            claim=req.claim, order_id=req.order_id, amount=req.amount
        ).exists()
    return Refund.objects.filter(
        claim=req.claim,
        attempt__order_id=req.order_id,
        amount=req.amount,
        actor_id__isnull=False,
    ).exists()


def _record_audit(
    request,
    action: str,
    req: SupportRefundRequest,
    *,
    before_status: str,
) -> None:
    if request is None:
        return
    audit.record(
        request,
        f"support_refund_{action}",
        restaurant_id=req.order.restaurant_id,
        target_user_id=req.case.customer_id,
        before={
            "state": before_status,
            "reference": req.case.reference,
            "order_id": str(req.order_id),
        },
        after={
            "state": req.status,
            "reference": req.case.reference,
            "order_id": str(req.order_id),
        },
        reason=f"action={action} status={req.status}",
    )


def _sync_locked_request(
    req: SupportRefundRequest,
    *,
    actor=None,
    submission_key: str = "",
    fingerprint: str = "",
    evidence: str = "",
    force_event: bool = False,
    request=None,
) -> bool:
    """Reconcile SupportRefundRequest with its matching Refund or CashReimbursement row."""
    changed = False
    newly_linked = False
    old_status = req.status
    now = timezone.now()

    if req.payment_method == "cash_on_delivery":
        record = req.cash_reimbursement
        if record is None and req.status == SupportRefundRequest.Status.REQUESTED:
            candidate = CashReimbursement.objects.filter(
                claim=req.claim, order_id=req.order_id, amount=req.amount
            ).first()
            if candidate is not None:
                req.cash_reimbursement = candidate
                record = candidate
                newly_linked = True
                changed = True
                if req.decided_at is None:
                    last_evt = candidate.events.order_by("created_at", "pk").first()
                    req.decided_by = actor or (last_evt.actor if last_evt else None)
                    req.decided_at = now
    else:
        record = req.refund
        if record is None and req.status == SupportRefundRequest.Status.REQUESTED:
            candidate = (
                Refund.objects.select_related("attempt", "actor")
                .filter(
                    claim=req.claim,
                    attempt__order_id=req.order_id,
                    amount=req.amount,
                    actor_id__isnull=False,
                )
                .first()
            )
            if candidate is not None:
                req.refund = candidate
                record = candidate
                newly_linked = True
                changed = True
                if req.decided_at is None:
                    req.decided_by = actor or candidate.actor
                    req.decided_at = now

    if record is not None and record.status in ("pending", "failed", "completed"):
        if req.status != record.status:
            req.status = record.status
            changed = True
        if req.status == SupportRefundRequest.Status.COMPLETED and req.confirmed_at is None:
            req.confirmed_at = now
            changed = True

    if changed:
        req.revision += 1
        req.save(
            update_fields=[
                "refund",
                "cash_reimbursement",
                "decided_by",
                "decided_at",
                "status",
                "confirmed_at",
                "revision",
                "updated_at",
            ]
        )

    if changed or force_event:
        if not changed:
            event_type = SupportRefundEvent.EventType.RECONCILED
            visibility = SupportRefundEvent.Visibility.INTERNAL
        elif req.status == SupportRefundRequest.Status.COMPLETED:
            event_type = SupportRefundEvent.EventType.COMPLETED
            visibility = SupportRefundEvent.Visibility.PUBLIC
        elif req.status == SupportRefundRequest.Status.FAILED:
            event_type = SupportRefundEvent.EventType.FAILED
            visibility = SupportRefundEvent.Visibility.PUBLIC
        elif req.status == SupportRefundRequest.Status.PENDING:
            event_type = (
                SupportRefundEvent.EventType.PENDING
                if newly_linked or old_status != req.status
                else SupportRefundEvent.EventType.RECONCILED
            )
            visibility = (
                SupportRefundEvent.Visibility.PUBLIC
                if newly_linked or old_status != req.status
                else SupportRefundEvent.Visibility.INTERNAL
            )
        else:
            event_type = SupportRefundEvent.EventType.RECONCILED
            visibility = SupportRefundEvent.Visibility.INTERNAL
        event = SupportRefundEvent.objects.create(
            refund_request=req,
            actor=actor,
            actor_role=(
                SupportRefundEvent.ActorRole.FINANCE
                if actor is not None
                else SupportRefundEvent.ActorRole.SYSTEM
            ),
            event_type=event_type,
            visibility=visibility,
            from_status=old_status,
            to_status=req.status,
            evidence=evidence,
            submission_key=submission_key,
            request_fingerprint=fingerprint,
        )
        if visibility == SupportRefundEvent.Visibility.PUBLIC:
            _enqueue_refund_event(req, event)
        if changed and request is not None:
            _record_audit(request, "reconcile", req, before_status=old_status)
    return changed


def _sync_if_drifted(request_ids: list[UUID]) -> None:
    if not request_ids:
        return
    rows = list(
        SupportRefundRequest.objects.select_related(
            "case", "order", "refund", "cash_reimbursement"
        ).filter(pk__in=request_ids)
    )
    drifted = [(row.order_id, row.pk) for row in rows if _detect_ledger_drift(row)]
    for order_id, req_id in drifted:
        try:
            with transaction.atomic():
                Order.objects.select_for_update(of=("self",)).get(pk=order_id)
                req = (
                    SupportRefundRequest.objects.select_for_update(of=("self",))
                    .select_related("case", "order", "refund", "cash_reimbursement")
                    .get(pk=req_id)
                )
                _sync_locked_request(req)
        except (IntegrityError, OperationalError):
            continue


def _serialize_event_staff(event: SupportRefundEvent) -> dict:
    return {
        "id": str(event.pk),
        "event_type": event.event_type,
        "actor_role": event.actor_role,
        "actor_email": event.actor.email if event.actor else None,
        "from_status": event.from_status,
        "to_status": event.to_status,
        "evidence": event.evidence,
        "created_at": event.created_at.isoformat(),
    }


def serialize_staff_request(req: SupportRefundRequest, *, replayed: bool | None = None) -> dict:
    state = refundable_state(req.order)
    linked = _linked_record(req)
    events = list(req.events.select_related("actor").order_by("created_at", "id"))
    payload = {
        "id": str(req.pk),
        "case_id": str(req.case_id),
        "case_reference": req.case.reference,
        "order_id": str(req.order_id),
        "order_reference": req.order.reference,
        "order_payment_method": req.payment_method,
        "order_payment_status": req.order.payment_status,
        "order_total": format(req.order.total, ".2f"),
        "remaining_refundable": format(state.remaining, ".2f"),
        "eligible": state.eligible,
        "claim": req.claim,
        "amount": format(req.amount, ".2f"),
        "currency": req.currency,
        "rationale": req.rationale,
        "status": req.status,
        "revision": req.revision,
        "escalation_key": req.escalation_key,
        "requested_by": {
            "id": req.requested_by_id,
            "email": req.requested_by.email,
        },
        "decided_by": (
            {"id": req.decided_by_id, "email": req.decided_by.email}
            if req.decided_by_id
            else None
        ),
        "decided_at": req.decided_at.isoformat() if req.decided_at else None,
        "decision_evidence": req.decision_evidence,
        "confirmed_at": req.confirmed_at.isoformat() if req.confirmed_at else None,
        "linked_record_id": str(linked.pk) if linked is not None else None,
        "linked_record_kind": (
            "cash" if req.payment_method == "cash_on_delivery" else "electronic"
        )
        if linked is not None
        else None,
        "events": [_serialize_event_staff(evt) for evt in events],
        "created_at": req.created_at.isoformat(),
        "updated_at": req.updated_at.isoformat(),
    }
    if replayed is not None:
        payload["replayed"] = replayed
    return payload


def serialize_customer_refunds(case: SupportCase) -> dict:
    """Customer-safe finance view: omit unreviewed requests and all private staff fields."""
    rows = list(
        SupportRefundRequest.objects.filter(case=case)
        .exclude(status=SupportRefundRequest.Status.REQUESTED)
        .select_related("refund", "cash_reimbursement")
        .order_by("created_at", "id")
    )
    items = []
    confirmed_total = Decimal("0.00")
    order_payment_status = case.order.payment_status

    for req in rows:
        kind = "cash" if req.payment_method == "cash_on_delivery" else "electronic"
        if req.status == SupportRefundRequest.Status.REJECTED:
            items.append(
                {
                    "id": str(req.pk),
                    "kind": kind,
                    "status": "rejected",
                    "confirmed": False,
                    "confirmed_at": None,
                    "updated_at": req.updated_at.isoformat(),
                }
            )
            continue
        linked = _linked_record(req)
        if linked is None:
            continue
        status = linked.status
        confirmed = status == "completed"
        item = {
            "id": str(req.pk),
            "kind": kind,
            "amount": format(req.amount, ".2f"),
            "currency": req.currency,
            "status": status,
            "confirmed": confirmed,
            "confirmed_at": req.confirmed_at.isoformat() if confirmed and req.confirmed_at else None,
            "updated_at": req.updated_at.isoformat(),
        }
        if confirmed:
            confirmed_total += req.amount
            if order_payment_status == "partially_refunded":
                item["refund_scope"] = "partial"
            elif order_payment_status == "refunded":
                item["refund_scope"] = "full"
            else:
                item["refund_scope"] = "partial"
        items.append(item)

    return {
        "case_reference": case.reference,
        "order_reference": case.order.reference,
        "currency": case.order.currency,
        "order_payment_status": order_payment_status,
        "refunds": items,
        "confirmed_refund_total": format(confirmed_total, ".2f"),
        "has_confirmed_refund": confirmed_total > 0,
    }


def _validate_submit_payload(data) -> dict | None:
    if not _valid_single_form_values(data):
        return None
    allowed = {
        "grant_id",
        "csrfmiddlewaretoken",
        "reference",
        "order_reference",
        "amount",
        "rationale",
        "submission_key",
        "escalation_key",
        "claim",
    }
    if not set(data).issubset(allowed):
        return None
    reference = parse_case_reference(data.get("reference"))
    amount = parse_cash(data.get("amount"))
    rationale = _clean_text(data.get("rationale"), required=True)
    submission_key = _clean_text(data.get("submission_key"), required=True, max_length=128)
    order_ref_raw = _clean_text(data.get("order_reference"), required=False, max_length=24)
    escalation_raw = _clean_text(data.get("escalation_key"), required=False, max_length=128)
    claim_raw = _clean_text(data.get("claim"), required=False, max_length=64)

    if (
        reference is None
        or amount is None
        or amount <= 0
        or rationale is None
        or submission_key is None
        or not _SUBMISSION_KEY_RE.match(submission_key)
        or order_ref_raw is None
        or escalation_raw is None
        or claim_raw is None
    ):
        return None

    order_reference = order_ref_raw.upper() if order_ref_raw else ""
    if order_reference and not _ORDER_REF_RE.match(order_reference):
        return None

    escalation_key = escalation_raw or submission_key
    if not _SUBMISSION_KEY_RE.match(escalation_key):
        return None

    claim = claim_raw.upper() if claim_raw else ""
    if claim and (not _CLAIM_RE.match(claim) or claim.startswith("AUTO:")):
        return None

    canonical = {
        "amount": format(amount, ".2f"),
        "claim": claim,
        "escalation_key": escalation_key,
        "order_reference": order_reference,
        "rationale": rationale,
        "reference": reference,
    }
    return {
        **canonical,
        "amount_decimal": amount,
        "submission_key": submission_key,
        "fingerprint": _fingerprint(canonical),
    }


def _validate_decision_payload(data) -> dict | None:
    if not _valid_single_form_values(data):
        return None
    allowed = {
        "grant_id",
        "csrfmiddlewaretoken",
        "request_id",
        "action",
        "revision",
        "evidence",
        "submission_key",
        "amount",
    }
    if not set(data).issubset(allowed):
        return None
    request_id = _parse_uuid(data.get("request_id"))
    action = _clean_text(data.get("action"), required=True, max_length=24)
    revision = _parse_int(data.get("revision"))
    submission_key = _clean_text(data.get("submission_key"), required=True, max_length=128)
    evidence = _clean_text(data.get("evidence"), required=(action != "reconcile"))
    amount_raw = _clean_text(data.get("amount"), required=False, max_length=11)

    if (
        request_id is None
        or action not in _VALID_ACTIONS
        or revision is None
        or submission_key is None
        or not _SUBMISSION_KEY_RE.match(submission_key)
        or evidence is None
        or amount_raw is None
    ):
        return None

    amount = None
    if amount_raw:
        amount = parse_cash(amount_raw)
        if amount is None or amount <= 0:
            return None

    canonical = {
        "action": action,
        "amount": format(amount, ".2f") if amount is not None else "",
        "evidence": evidence,
        "request_id": str(request_id),
        "revision": revision,
    }
    return {
        **canonical,
        "request_uuid": request_id,
        "amount_decimal": amount,
        "submission_key": submission_key,
        "fingerprint": _fingerprint(canonical),
    }


def _submit_refund_request(request) -> FinanceResult:
    payload = _validate_submit_payload(request.data)
    if payload is None:
        return FinanceResult(None, 400, "invalid_payload")

    try:
        with transaction.atomic():
            case_ref = (
                SupportCase.objects.filter(reference=payload["reference"])
                .values("pk", "order_id")
                .first()
            )
            if case_ref is None:
                return FinanceResult(None, 404, "case_not_found")

            # Lock order first to match apps.orders and apps.support.views locking order.
            order = Order.objects.select_for_update(of=("self",)).get(pk=case_ref["order_id"])
            case = SupportCase.objects.select_for_update(of=("self",)).get(pk=case_ref["pk"])

            existing = (
                SupportRefundRequest.objects.select_related(
                    "case", "order", "requested_by", "decided_by", "refund", "cash_reimbursement"
                )
                .filter(case=case, submission_key=payload["submission_key"])
                .first()
            )
            if existing is not None:
                if existing.request_fingerprint != payload["fingerprint"]:
                    return FinanceResult(None, 409, "conflict")
                return FinanceResult(existing, 200, replayed=True)

            if payload["order_reference"] and payload["order_reference"] != order.reference:
                return FinanceResult(None, 409, "order_mismatch")

            if SupportRefundRequest.objects.filter(
                case=case, status__in=SupportRefundRequest.OPEN_STATUSES
            ).exists():
                return FinanceResult(None, 409, "active_request_exists")

            if (
                SupportRefundRequest.objects.filter(
                    case=case, escalation_key=payload["escalation_key"]
                )
                .exclude(status=SupportRefundRequest.Status.REJECTED)
                .exists()
            ):
                return FinanceResult(None, 409, "escalation_already_requested")

            claim = payload["claim"] or _derive_claim(case, payload["submission_key"])
            if SupportRefundRequest.objects.filter(claim=claim).exists():
                return FinanceResult(None, 409, "conflict")

            state = refundable_state(order)
            if not state.eligible:
                return FinanceResult(None, 409, "refund_unavailable")
            if payload["amount_decimal"] > state.remaining:
                return FinanceResult(None, 409, "exceeds_refundable_limit")

            latest_escalation = (
                SupportCaseEvent.objects.filter(
                    case=case, event_type=SupportCaseEvent.EventType.ESCALATED
                )
                .order_by("-created_at", "-id")
                .first()
            )
            req = SupportRefundRequest.objects.create(
                case=case,
                order=order,
                escalation_event=latest_escalation,
                requested_by=request.identity,
                payment_method=order.payment_method,
                claim=claim,
                amount=payload["amount_decimal"],
                currency=order.currency,
                rationale=payload["rationale"],
                order_reason=_build_order_reason(case, payload["rationale"]),
                status=SupportRefundRequest.Status.REQUESTED,
                submission_key=payload["submission_key"],
                escalation_key=payload["escalation_key"],
                request_fingerprint=payload["fingerprint"],
            )
            SupportRefundEvent.objects.create(
                refund_request=req,
                actor=request.identity,
                actor_role=SupportRefundEvent.ActorRole.SUPPORT,
                event_type=SupportRefundEvent.EventType.REQUESTED,
                visibility=SupportRefundEvent.Visibility.INTERNAL,
                from_status="",
                to_status=SupportRefundRequest.Status.REQUESTED,
                evidence=payload["rationale"],
                submission_key=payload["submission_key"],
                request_fingerprint=payload["fingerprint"],
            )
            # Invalidate concurrent REPEATABLE READ snapshots on the order.
            order.save(update_fields=["updated_at"])
            _record_audit(request, "submit", req, before_status="")
            return FinanceResult(req, 201)
    except IntegrityError:
        return FinanceResult(None, 409, "conflict")
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) not in ("40001", "40P01"):
            raise
        return FinanceResult(None, 409, "conflict")


def _apply_electronic_approve(request, order, req, payload, now) -> FinanceResult:
    if req.status != SupportRefundRequest.Status.REQUESTED:
        return FinanceResult(None, 409, "invalid_transition")
    existing_refund = Refund.objects.select_related("attempt", "actor").filter(claim=req.claim).first()
    if existing_refund is not None:
        if not (
            existing_refund.attempt.order_id == order.pk
            and existing_refund.amount == req.amount
            and existing_refund.actor_id is not None
        ):
            return FinanceResult(None, 409, "conflict")
        _sync_locked_request(
            req,
            actor=request.identity,
            submission_key=payload["submission_key"],
            fingerprint=payload["fingerprint"],
            evidence=payload["evidence"],
            force_event=True,
            request=request,
        )
        req.order = order
        return FinanceResult(req, 200)

    state = refundable_state(order)
    if not state.eligible:
        return FinanceResult(None, 409, "refund_unavailable")
    if req.amount > state.remaining:
        return FinanceResult(None, 409, "exceeds_refundable_limit")

    accepted = issue_refund(
        order,
        request.identity,
        req.claim,
        req.amount,
        req.order_reason,
        payload["evidence"],
    )
    if not accepted:
        return FinanceResult(None, 409, "conflict")

    refund = Refund.objects.get(claim=req.claim)
    before = req.status
    req.order = order
    req.refund = refund
    req.decided_by = request.identity
    req.decided_at = now
    req.decision_evidence = payload["evidence"]
    req.status = refund.status
    if refund.status == "completed":
        req.confirmed_at = now
    req.revision += 1
    req.save(
        update_fields=[
            "refund",
            "decided_by",
            "decided_at",
            "decision_evidence",
            "status",
            "confirmed_at",
            "revision",
            "updated_at",
        ]
    )
    event_type = (
        SupportRefundEvent.EventType.COMPLETED
        if refund.status == "completed"
        else SupportRefundEvent.EventType.FAILED
        if refund.status == "failed"
        else SupportRefundEvent.EventType.PENDING
    )
    event = SupportRefundEvent.objects.create(
        refund_request=req,
        actor=request.identity,
        actor_role=SupportRefundEvent.ActorRole.FINANCE,
        event_type=event_type,
        visibility=SupportRefundEvent.Visibility.PUBLIC,
        from_status=before,
        to_status=req.status,
        evidence=payload["evidence"],
        submission_key=payload["submission_key"],
        request_fingerprint=payload["fingerprint"],
    )
    _enqueue_refund_event(req, event)
    _record_audit(request, "approve", req, before_status=before)
    return FinanceResult(req, 200)


def _apply_cash_approve(request, order, req, payload, now) -> FinanceResult:
    if req.status != SupportRefundRequest.Status.REQUESTED:
        return FinanceResult(None, 409, "invalid_transition")
    existing_item = CashReimbursement.objects.filter(claim=req.claim).first()
    if existing_item is not None:
        if not (existing_item.order_id == order.pk and existing_item.amount == req.amount):
            return FinanceResult(None, 409, "conflict")
        _sync_locked_request(
            req,
            actor=request.identity,
            submission_key=payload["submission_key"],
            fingerprint=payload["fingerprint"],
            evidence=payload["evidence"],
            force_event=True,
            request=request,
        )
        return FinanceResult(req, 200)

    state = refundable_state(order)
    if not state.eligible:
        return FinanceResult(None, 409, "refund_unavailable")
    if req.amount > state.remaining:
        return FinanceResult(None, 409, "exceeds_refundable_limit")

    status = submit_cash_action(
        {
            "action": "approve",
            "reference": order.reference,
            "amount": format(req.amount, ".2f"),
            "reason": req.order_reason,
            "claim": req.claim,
            "evidence": payload["evidence"],
        },
        request.identity,
    )
    if status != 200:
        return FinanceResult(None, status, "conflict")
    item = order.cash_reimbursements.get(claim=req.claim)

    before = req.status
    req.cash_reimbursement = item
    req.decided_by = request.identity
    req.decided_at = now
    req.decision_evidence = payload["evidence"]
    req.status = SupportRefundRequest.Status.PENDING
    req.revision += 1
    req.save(
        update_fields=[
            "cash_reimbursement",
            "decided_by",
            "decided_at",
            "decision_evidence",
            "status",
            "revision",
            "updated_at",
        ]
    )
    event = SupportRefundEvent.objects.create(
        refund_request=req,
        actor=request.identity,
        actor_role=SupportRefundEvent.ActorRole.FINANCE,
        event_type=SupportRefundEvent.EventType.APPROVED,
        visibility=SupportRefundEvent.Visibility.PUBLIC,
        from_status=before,
        to_status=req.status,
        evidence=payload["evidence"],
        submission_key=payload["submission_key"],
        request_fingerprint=payload["fingerprint"],
    )
    _enqueue_refund_event(req, event)
    _record_audit(request, "approve", req, before_status=before)
    return FinanceResult(req, 200)


def _apply_cash_transition(request, order, req, payload, now) -> FinanceResult:
    transitions = {
        "complete": ("pending", "completed", SupportRefundEvent.EventType.COMPLETED),
        "fail": ("pending", "failed", SupportRefundEvent.EventType.FAILED),
        "retry": ("failed", "pending", SupportRefundEvent.EventType.RETRIED),
    }
    expected_from, target, event_type = transitions[payload["action"]]
    if req.payment_method != "cash_on_delivery" or req.cash_reimbursement_id is None:
        return FinanceResult(None, 409, "invalid_transition")
    item = CashReimbursement.objects.select_for_update().get(pk=req.cash_reimbursement_id)
    if item.status != expected_from or req.status != expected_from:
        return FinanceResult(None, 409, "invalid_transition")

    status = submit_cash_action(
        {
            "action": payload["action"],
            "claim": req.claim,
            "revision": item.revision,
            "evidence": payload["evidence"],
        },
        request.identity,
    )
    if status != 200:
        return FinanceResult(None, status, "conflict")

    before = req.status
    req.status = target
    if target == "completed":
        req.confirmed_at = now
    req.revision += 1
    req.save(update_fields=["status", "confirmed_at", "revision", "updated_at"])
    event = SupportRefundEvent.objects.create(
        refund_request=req,
        actor=request.identity,
        actor_role=SupportRefundEvent.ActorRole.FINANCE,
        event_type=event_type,
        visibility=SupportRefundEvent.Visibility.PUBLIC,
        from_status=before,
        to_status=target,
        evidence=payload["evidence"],
        submission_key=payload["submission_key"],
        request_fingerprint=payload["fingerprint"],
    )
    _enqueue_refund_event(req, event)
    _record_audit(request, payload["action"], req, before_status=before)
    return FinanceResult(req, 200)


def _apply_electronic_retry(request, order, req, payload, now) -> FinanceResult:
    if (
        req.payment_method == "cash_on_delivery"
        or req.refund_id is None
        or req.status != SupportRefundRequest.Status.FAILED
    ):
        return FinanceResult(None, 409, "invalid_transition")
    refund = Refund.objects.select_related("actor").get(pk=req.refund_id)
    if refund.status != "failed":
        return FinanceResult(None, 409, "invalid_transition")

    accepted = issue_refund(
        order,
        refund.actor or request.identity,
        refund.claim,
        refund.amount,
        refund.reason,
        refund.evidence,
    )
    if not accepted:
        return FinanceResult(None, 409, "conflict")

    refund.refresh_from_db()
    before = req.status
    req.order = order
    req.status = refund.status
    if refund.status == "completed":
        req.confirmed_at = now
    req.revision += 1
    req.save(update_fields=["status", "confirmed_at", "revision", "updated_at"])
    event_type = (
        SupportRefundEvent.EventType.COMPLETED
        if refund.status == "completed"
        else SupportRefundEvent.EventType.PENDING
        if refund.status == "pending"
        else SupportRefundEvent.EventType.RETRIED
    )
    visibility = (
        SupportRefundEvent.Visibility.PUBLIC
        if refund.status in ("completed", "pending", "failed")
        else SupportRefundEvent.Visibility.INTERNAL
    )
    event = SupportRefundEvent.objects.create(
        refund_request=req,
        actor=request.identity,
        actor_role=SupportRefundEvent.ActorRole.FINANCE,
        event_type=event_type,
        visibility=visibility,
        from_status=before,
        to_status=req.status,
        evidence=payload["evidence"],
        submission_key=payload["submission_key"],
        request_fingerprint=payload["fingerprint"],
    )
    if visibility == SupportRefundEvent.Visibility.PUBLIC:
        _enqueue_refund_event(req, event)
    _record_audit(request, "retry", req, before_status=before)
    return FinanceResult(req, 200)


def _decide_refund_request(request) -> FinanceResult:
    payload = _validate_decision_payload(request.data)
    if payload is None:
        return FinanceResult(None, 400, "invalid_payload")

    try:
        with transaction.atomic():
            ref = (
                SupportRefundRequest.objects.filter(pk=payload["request_uuid"])
                .values("pk", "order_id", "case_id")
                .first()
            )
            if ref is None:
                return FinanceResult(None, 404, "not_found")

            order = Order.objects.select_for_update(of=("self",)).get(pk=ref["order_id"])
            req = (
                SupportRefundRequest.objects.select_for_update(of=("self",))
                .select_related(
                    "case", "order", "requested_by", "decided_by", "refund", "cash_reimbursement"
                )
                .get(pk=ref["pk"])
            )

            replay_event = SupportRefundEvent.objects.filter(
                refund_request=req, submission_key=payload["submission_key"]
            ).first()
            if replay_event is not None:
                if replay_event.request_fingerprint != payload["fingerprint"]:
                    return FinanceResult(None, 409, "conflict")
                return FinanceResult(req, 200, replayed=True)

            if req.revision != payload["revision"]:
                return FinanceResult(None, 409, "conflict")

            if payload["amount_decimal"] is not None and payload["amount_decimal"] != req.amount:
                return FinanceResult(None, 409, "amount_mismatch")

            action = payload["action"]
            now = timezone.now()

            if action == "reconcile":
                if req.payment_method != "cash_on_delivery" and req.refund_id is not None:
                    enabled = "electronic" in available_payment_methods(
                        order.currency, native=False
                    )
                    if enabled and req.refund.status == "pending":
                        recheck_refunds(order)
                        req.refund.refresh_from_db()
                before = req.status
                changed = _sync_locked_request(
                    req,
                    actor=request.identity,
                    submission_key=payload["submission_key"],
                    fingerprint=payload["fingerprint"],
                    evidence=payload["evidence"],
                    force_event=True,
                    request=request,
                )
                if not changed:
                    _record_audit(request, "reconcile", req, before_status=before)
                order.save(update_fields=["updated_at"])
                return FinanceResult(req, 200)

            if action == "reject":
                if req.status != SupportRefundRequest.Status.REQUESTED:
                    return FinanceResult(None, 409, "invalid_transition")
                if _detect_ledger_drift(req):
                    return FinanceResult(None, 409, "conflict")
                before = req.status
                req.status = SupportRefundRequest.Status.REJECTED
                req.decided_by = request.identity
                req.decided_at = now
                req.decision_evidence = payload["evidence"]
                req.revision += 1
                req.save(
                    update_fields=[
                        "status",
                        "decided_by",
                        "decided_at",
                        "decision_evidence",
                        "revision",
                        "updated_at",
                    ]
                )
                order.save(update_fields=["updated_at"])
                event = SupportRefundEvent.objects.create(
                    refund_request=req,
                    actor=request.identity,
                    actor_role=SupportRefundEvent.ActorRole.FINANCE,
                    event_type=SupportRefundEvent.EventType.REJECTED,
                    visibility=SupportRefundEvent.Visibility.PUBLIC,
                    from_status=before,
                    to_status=req.status,
                    evidence=payload["evidence"],
                    submission_key=payload["submission_key"],
                    request_fingerprint=payload["fingerprint"],
                )
                _enqueue_refund_event(req, event)
                _record_audit(request, "reject", req, before_status=before)
                return FinanceResult(req, 200)

            if action == "approve":
                if req.payment_method == "cash_on_delivery":
                    return _apply_cash_approve(request, order, req, payload, now)
                return _apply_electronic_approve(request, order, req, payload, now)

            if action == "retry" and req.payment_method != "cash_on_delivery":
                return _apply_electronic_retry(request, order, req, payload, now)

            if action in ("complete", "fail", "retry"):
                return _apply_cash_transition(request, order, req, payload, now)

            return FinanceResult(None, 400, "invalid_payload")
    except IntegrityError:
        return FinanceResult(None, 409, "conflict")
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) not in ("40001", "40P01"):
            raise
        return FinanceResult(None, 409, "conflict")


def _filtered_requests(request):
    ok_ref, raw_ref = _parse_single_query(request, "reference")
    ok_order, raw_order = _parse_single_query(request, "order")
    ok_status, raw_status = _parse_single_query(request, "status")
    ok_claim, raw_claim = _parse_single_query(request, "claim")
    if not (ok_ref and ok_order and ok_status and ok_claim):
        return None, "invalid_payload"

    qs = SupportRefundRequest.objects.select_related(
        "case", "order", "requested_by", "decided_by", "refund", "cash_reimbursement"
    ).order_by("-updated_at", "-created_at", "-id")
    if raw_ref:
        ref = parse_case_reference(raw_ref)
        if ref is None:
            return None, "invalid_payload"
        qs = qs.filter(case__reference=ref)
    if raw_order:
        order_ref = raw_order.strip().upper()
        if not _ORDER_REF_RE.match(order_ref):
            return None, "invalid_payload"
        qs = qs.filter(order__reference=order_ref)
    if raw_status:
        if raw_status not in _VALID_STATUSES:
            return None, "invalid_payload"
        qs = qs.filter(status=raw_status)
    if raw_claim:
        claim = raw_claim.strip().upper()
        if not _CLAIM_RE.match(claim):
            return None, "invalid_payload"
        qs = qs.filter(claim=claim)
    return qs, None


def _decorate_request(req: SupportRefundRequest, idx: int):
    req.status_label = _STATUS_LABELS.get(req.status, (req.status, req.status))[idx]
    req.state = refundable_state(req.order)
    req.event_rows = list(req.events.select_related("actor").order_by("created_at", "id"))
    for event in req.event_rows:
        event.label = _EVENT_LABELS.get(event.event_type, (event.event_type, event.event_type))[idx]
    return req


@core.endpoint(method="GET", access="customer")
def customer_case_refunds(request):
    """Return customer-safe finance state strictly for the authenticated owner's case."""
    ok_ref, raw_ref = _parse_single_query(request, "reference")
    if not ok_ref or not raw_ref:
        return core.error("invalid_payload", 400)
    reference = parse_case_reference(raw_ref)
    if reference is None:
        return core.error("case_not_found", 404)

    with transaction.atomic():
        if not require_active_customer(request):
            return core.error("unauthorized", 401)
        case = (
            SupportCase.objects.select_related("order")
            .filter(customer=request.identity, reference=reference)
            .first()
        )
        if case is None:
            return core.error("case_not_found", 404)

    req_ids = list(
        SupportRefundRequest.objects.filter(case_id=case.pk).values_list("pk", flat=True)
    )
    _sync_if_drifted(req_ids)
    case = SupportCase.objects.select_related("order").get(pk=case.pk)
    return JsonResponse(serialize_customer_refunds(case))


@core.endpoint(method=("GET", "POST"), access="platform")
def staff_refunds(request):
    """Support/finance read endpoint and support-only refund request submission endpoint."""
    if request.method == "POST":
        try:
            with transaction.atomic():
                denial = console_denial(request, "support")
                if denial is not None:
                    return denial
                result = _submit_refund_request(request)
        except IntegrityError:
            return core.error("conflict", 409)
        except OperationalError as exc:
            if getattr(exc.__cause__, "sqlstate", None) not in ("40001", "40P01"):
                raise
            return core.error("conflict", 409)
        if result.error_code is not None:
            return core.error(result.error_code, result.status_code)
        return JsonResponse(
            serialize_staff_request(result.request_obj, replayed=result.replayed),
            status=result.status_code,
        )

    if console_denial(request, "support") is not None and console_denial(
        request, "finance"
    ) is not None:
        return core.error("forbidden", 403)
    qs, err = _filtered_requests(request)
    if err is not None:
        return core.error(err, 400)
    rows = list(qs[:100])
    _sync_if_drifted([row.pk for row in rows])
    refreshed = list(
        SupportRefundRequest.objects.select_related(
            "case", "order", "requested_by", "decided_by", "refund", "cash_reimbursement"
        )
        .filter(pk__in=[row.pk for row in rows])
        .order_by("-updated_at", "-created_at", "-id")
    )
    return JsonResponse({"requests": [serialize_staff_request(row) for row in refreshed]})


@core.endpoint(method="POST", access="platform")
def staff_refund_decision(request):
    """Finance-only endpoint to approve, reject, retry, complete, fail, or reconcile."""
    try:
        with transaction.atomic():
            denial = console_denial(request, "finance")
            if denial is not None:
                return denial
            result = _decide_refund_request(request)
    except IntegrityError:
        return core.error("conflict", 409)
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) not in ("40001", "40P01"):
            raise
        return core.error("conflict", 409)
    if result.error_code is not None:
        return core.error(result.error_code, result.status_code)
    return JsonResponse(
        serialize_staff_request(result.request_obj, replayed=result.replayed),
        status=result.status_code,
    )


@core.endpoint(method=("GET", "POST"), access="platform")
def support_refunds_console(request):
    """Staff HTML console for support agents to submit and track finance refund requests."""
    idx = 0 if request.identity.language == "en" else 1
    status = 200
    message = None
    error_message = None

    if request.method == "POST":
        try:
            with transaction.atomic():
                denial = console_denial(request, "support")
                if denial is not None:
                    return denial
                result = _submit_refund_request(request)
        except IntegrityError:
            status = 409
            error_message = _ERRORS["conflict"][idx]
        except OperationalError as exc:
            if getattr(exc.__cause__, "sqlstate", None) not in ("40001", "40P01"):
                raise
            status = 409
            error_message = _ERRORS["conflict"][idx]
        else:
            status = result.status_code
            if result.error_code is not None:
                error_message = _ERRORS.get(result.error_code, _ERRORS["invalid_payload"])[idx]
            else:
                message = _SUCCESS_MESSAGES["submit"][idx]
    else:
        denial = console_denial(request, "support")
        if denial is not None:
            return denial

    selected_ref = parse_case_reference(
        (request.data.get("reference") if request.method == "POST" else None)
        or request.GET.get("reference", "")
    )
    qs, _ = _filtered_requests(request)
    if qs is None:
        qs = SupportRefundRequest.objects.none()
    if selected_ref:
        qs = qs.filter(case__reference=selected_ref)
    rows = list(qs[:100])
    _sync_if_drifted([row.pk for row in rows])
    refreshed = list(
        SupportRefundRequest.objects.select_related(
            "case", "order", "requested_by", "decided_by", "refund", "cash_reimbursement"
        )
        .filter(pk__in=[row.pk for row in rows])
        .order_by("-updated_at", "-created_at", "-id")
    )
    page = Paginator(refreshed, 25).get_page(request.GET.get("page"))
    for row in page:
        _decorate_request(row, idx)

    cases = list(
        SupportCase.objects.select_related("order").order_by("-updated_at", "-id")[:50]
    )
    for case in cases:
        case.refund_state = refundable_state(case.order)

    return render_console(
        request,
        "support/finance_requests.html",
        {
            "page": page,
            "cases": cases,
            "selected_reference": selected_ref or "",
            "submission_key": f"supref-{uuid4().hex}",
            "message": message,
            "error_message": error_message,
        },
        status=status,
    )


@core.endpoint(method=("GET", "POST"), access="platform")
def finance_refunds_console(request):
    """Finance-only HTML console to review, approve, reject, retry, confirm, and reconcile."""
    idx = 0 if request.identity.language == "en" else 1
    status = 200
    message = None
    error_message = None

    if request.method == "POST":
        try:
            with transaction.atomic():
                denial = console_denial(request, "finance")
                if denial is not None:
                    return denial
                result = _decide_refund_request(request)
        except IntegrityError:
            status = 409
            error_message = _ERRORS["conflict"][idx]
        except OperationalError as exc:
            if getattr(exc.__cause__, "sqlstate", None) not in ("40001", "40P01"):
                raise
            status = 409
            error_message = _ERRORS["conflict"][idx]
        else:
            status = result.status_code
            action = str(request.data.get("action") or "")
            if result.error_code is not None:
                error_message = _ERRORS.get(result.error_code, _ERRORS["invalid_payload"])[idx]
            else:
                message = _SUCCESS_MESSAGES.get(action, _SUCCESS_MESSAGES["reconcile"])[idx]
    else:
        denial = console_denial(request, "finance")
        if denial is not None:
            return denial

    status_filter = request.GET.get("status", "")
    qs, _ = _filtered_requests(request)
    if qs is None:
        qs = SupportRefundRequest.objects.none()
        status_filter = ""
    rows = list(qs[:100])
    _sync_if_drifted([row.pk for row in rows])
    refreshed = list(
        SupportRefundRequest.objects.select_related(
            "case", "order", "requested_by", "decided_by", "refund", "cash_reimbursement"
        )
        .filter(pk__in=[row.pk for row in rows])
        .order_by("-updated_at", "-created_at", "-id")
    )
    page = Paginator(refreshed, 25).get_page(request.GET.get("page"))
    for row in page:
        _decorate_request(row, idx)
        row.action_key = f"finact-{uuid4().hex}"

    return render_console(
        request,
        "support/finance_review.html",
        {
            "page": page,
            "status_filter": status_filter,
            "statuses": [(key, labels[idx]) for key, labels in _STATUS_LABELS.items()],
            "message": message,
            "error_message": error_message,
        },
        status=status,
    )
