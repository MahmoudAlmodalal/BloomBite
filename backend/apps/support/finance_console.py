"""Bilingual HTML views for support and finance reviewers."""

from uuid import uuid4

from django.db import IntegrityError, OperationalError, transaction

from apps.accounts import core
from apps.accounts.console import console_denial, render_console
from apps.accounts.rollout import maybe_redirect_console

from .finance import (
    _decide_refund_request,
    _filtered_requests,
    _request_page,
    _submit_refund_request,
    refundable_state,
)
from .finance_models import SupportRefundEvent, SupportRefundRequest
from .models import SupportCase
from .services import parse_case_reference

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


def _decorate_request(req: SupportRefundRequest, idx: int):
    req.status_label = _STATUS_LABELS.get(req.status, (req.status, req.status))[idx]
    req.state = refundable_state(req.order)
    req.event_rows = list(req.events.select_related("actor").order_by("created_at", "id"))
    for event in req.event_rows:
        event.label = _EVENT_LABELS.get(event.event_type, (event.event_type, event.event_type))[idx]
    return req


def _console_action(request, capability, operation, idx):
    """Check the role under the same lock as the requested mutation."""
    if request.method == "GET":
        denial = console_denial(request, capability)
        if denial is not None:
            return denial, denial.status_code, None, None
        target = "refunds" if capability == "support" else "finance-refunds"
        redirect = maybe_redirect_console(
            request, "support", f"/admin/support/{target}",
            ("reference", "order", "claim", "status", "page"),
        )
        return redirect, 200, None, None
    try:
        with transaction.atomic():
            denial = console_denial(request, capability)
            if denial is not None:
                return denial, denial.status_code, None, None
            result = operation(request)
    except (IntegrityError, OperationalError) as exc:
        if isinstance(exc, OperationalError) and getattr(exc.__cause__, "sqlstate", None) not in (
            "40001", "40P01"
        ):
            raise
        return None, 409, None, _ERRORS["conflict"][idx]
    if result.error_code is not None:
        error = _ERRORS.get(result.error_code, _ERRORS["invalid_payload"])[idx]
        return None, result.status_code, None, error
    action = "submit" if capability == "support" else request.data.get("action")
    return None, result.status_code, _SUCCESS_MESSAGES[action][idx], None


@core.endpoint(method=("GET", "POST"), access="platform")
def support_refunds_console(request):
    """Staff HTML console for support agents to submit and track finance refund requests."""
    idx = 0 if request.identity.language == "en" else 1
    denial, status, message, error_message = _console_action(
        request, "support", _submit_refund_request, idx
    )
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
    page = _request_page(qs, request)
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
    denial, status, message, error_message = _console_action(
        request, "finance", _decide_refund_request, idx
    )
    if denial is not None:
        return denial

    status_filter = request.GET.get("status", "")
    qs, _ = _filtered_requests(request)
    if qs is None:
        qs = SupportRefundRequest.objects.none()
        status_filter = ""
    page = _request_page(qs, request)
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
