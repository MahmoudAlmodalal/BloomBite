"""Staff-only HTML console views for investigating and resolving customer support cases."""

from uuid import uuid4

from django.core.paginator import Paginator
from django.db import transaction

from apps.accounts import audit, core
from apps.accounts.console import console_denial, render_console
from apps.accounts.rollout import maybe_redirect_console

from .models import SupportCase, SupportCaseEvent, SupportMessage
from .notifications import OUTCOME_LABELS, STATUS_LABELS
from .services import parse_case_reference
from .workflow import eligible_support_agents, run_staff_action

_TOPIC_LABELS = {
    SupportCase.Topic.MISSING_ITEM: ("Missing item", "صنف مفقود"),
    SupportCase.Topic.WRONG_ORDER: ("Wrong order", "طلب غير مطابق"),
    SupportCase.Topic.QUALITY: ("Food quality", "جودة الطعام"),
    SupportCase.Topic.DELIVERY_ISSUE: ("Delivery issue", "مشكلة في التوصيل"),
    SupportCase.Topic.PAYMENT_REFUND: ("Payment or refund", "الدفع أو الاسترداد"),
    SupportCase.Topic.OTHER: ("Other", "أخرى"),
}

_ESCALATION_LABELS = {
    SupportCase.EscalationTarget.SENIOR_SUPPORT: ("Senior support", "الدعم الأعلى"),
    SupportCase.EscalationTarget.OPERATIONS: ("Operations", "العمليات"),
    SupportCase.EscalationTarget.FINANCE: ("Finance", "المالية"),
}

_EVENT_LABELS = {
    SupportCaseEvent.EventType.CREATED: ("Case opened", "فتح الطلب"),
    SupportCaseEvent.EventType.ASSIGNED: ("Assigned", "إسناد الطلب"),
    SupportCaseEvent.EventType.REASSIGNED: ("Reassigned", "إعادة إسناد"),
    SupportCaseEvent.EventType.INVESTIGATING: ("Investigation started", "بدء التحقيق"),
    SupportCaseEvent.EventType.STATUS_CHANGED: ("Status changed", "تغيير الحالة"),
    SupportCaseEvent.EventType.ESCALATED: ("Escalated", "تصعيد الطلب"),
    SupportCaseEvent.EventType.PUBLIC_REPLY: ("Public reply", "رد عام للعميل"),
    SupportCaseEvent.EventType.CUSTOMER_REPLY: ("Customer reply", "رد العميل"),
    SupportCaseEvent.EventType.INTERNAL_NOTE: ("Internal note", "ملاحظة داخلية"),
    SupportCaseEvent.EventType.RESOLVED: ("Resolved", "تم الحل"),
    SupportCaseEvent.EventType.REOPENED: ("Reopened", "إعادة فتح"),
    SupportCaseEvent.EventType.CLOSED: ("Closed", "مغلق"),
}

_ERRORS = {
    "conflict": (
        "This case was updated by another request. Review the latest details and retry.",
        "تم تحديث هذا الطلب بواسطة عملية أخرى. راجع آخر التفاصيل وحاول مرة أخرى.",
    ),
    "already_assigned": (
        "This case is already assigned. Use Reassign to transfer ownership.",
        "هذا الطلب مُسند بالفعل. استخدم إعادة الإسناد لنقل المسؤولية.",
    ),
    "unchanged": (
        "Select a different support agent.",
        "اختر موظف دعم مختلفًا.",
    ),
    "invalid_assignee": (
        "Select an active platform support agent.",
        "اختر موظف دعم نشطًا على المنصة.",
    ),
    "invalid_transition": (
        "That action is not available in the current case status.",
        "هذا الإجراء غير متاح في حالة الطلب الحالية.",
    ),
    "case_closed": (
        "This case is closed and cannot be modified.",
        "هذا الطلب مغلق ولا يمكن تعديله.",
    ),
    "invalid_payload": (
        "Check the required fields and try again.",
        "تحقق من الحقول المطلوبة وحاول مرة أخرى.",
    ),
}

_COMPLETED = {
    "assign": ("Case assigned.", "تم إسناد الطلب."),
    "reassign": ("Case reassigned.", "تمت إعادة إسناد الطلب."),
    "investigate": ("Investigation started.", "بدأ التحقيق في الطلب."),
    "status": ("Case status updated.", "تم تحديث حالة الطلب."),
    "escalate": ("Case escalated.", "تم تصعيد الطلب."),
    "reply": ("Public reply sent to customer.", "تم إرسال الرد العام للعميل."),
    "note": ("Internal note saved (staff only).", "تم حفظ الملاحظة الداخلية للموظفين فقط."),
    "resolve": ("Case resolved with recorded outcome.", "تم حل الطلب وتسجيل النتيجة."),
}


def _locale_index(request):
    return 0 if request.identity.language == "en" else 1


def _parse_revision(raw):
    if isinstance(raw, str) and raw.isascii() and raw.isdigit() and 0 < int(raw) < 2**63:
        return int(raw)
    return None


def _decorate_case(case, idx):
    case.status_label = STATUS_LABELS.get(case.status, (case.status, case.status))[idx]
    case.topic_label = _TOPIC_LABELS.get(case.topic, (case.topic, case.topic))[idx]
    case.escalated_label = (
        _ESCALATION_LABELS.get(case.escalated_to, (case.escalated_to, case.escalated_to))[idx]
        if case.escalated_to
        else ""
    )
    case.outcome_label = (
        OUTCOME_LABELS.get(
            case.resolution_outcome, (case.resolution_outcome, case.resolution_outcome)
        )[idx]
        if case.resolution_outcome
        else ""
    )
    return case


@core.endpoint(method="GET", access="platform")
def case_queue_console(request):
    denial = console_denial(request, "support")
    if denial is not None:
        return denial

    redirect = maybe_redirect_console(
        request, "support", "/admin/support",
        ("status", "assignment", "topic", "escalated", "page", "q"),
    )
    if redirect is not None:
        return redirect
    idx = _locale_index(request)
    qs = SupportCase.objects.select_related("order", "assigned_to").order_by("-updated_at", "-id")
    status_filter = request.GET.get("status", "").strip()
    assignment = request.GET.get("assignment", "all").strip()
    topic_filter = request.GET.get("topic", "").strip()
    escalated_filter = request.GET.get("escalated", "").strip()
    query = request.GET.get("q", "").strip()

    if status_filter in STATUS_LABELS:
        qs = qs.filter(status=status_filter)
    else:
        status_filter = ""

    if assignment == "mine":
        qs = qs.filter(assigned_to=request.identity)
    elif assignment == "unassigned":
        qs = qs.filter(assigned_to__isnull=True)
    else:
        assignment = "all"

    if topic_filter in _TOPIC_LABELS:
        qs = qs.filter(topic=topic_filter)
    else:
        topic_filter = ""

    if escalated_filter == "1":
        qs = qs.exclude(escalated_to="")
    else:
        escalated_filter = ""

    if query:
        parsed_ref = parse_case_reference(query)
        qs = qs.filter(reference=parsed_ref) if parsed_ref else qs.none()

    page = Paginator(qs, 25).get_page(request.GET.get("page"))
    for item in page:
        _decorate_case(item, idx)

    return render_console(
        request,
        "support/case_queue.html",
        {
            "page": page,
            "status_filter": status_filter,
            "assignment": assignment,
            "topic_filter": topic_filter,
            "escalated_filter": escalated_filter,
            "query": query,
            "statuses": [(key, labels[idx]) for key, labels in STATUS_LABELS.items()],
            "topics": [(key, labels[idx]) for key, labels in _TOPIC_LABELS.items()],
        },
    )


def _render_detail(request, case, *, status=200, error_msg=None, completed_msg=None):
    idx = _locale_index(request)
    _decorate_case(case, idx)
    messages = list(case.messages.select_related("author").order_by("created_at", "id"))
    public_messages = [m for m in messages if m.visibility == SupportMessage.Visibility.PUBLIC]
    internal_notes = [m for m in messages if m.visibility == SupportMessage.Visibility.INTERNAL]
    events = list(
        case.events.select_related("actor", "assignee", "previous_assignee").order_by(
            "created_at", "id"
        )
    )
    for ev in events:
        ev.label = _EVENT_LABELS.get(ev.event_type, (ev.event_type, ev.event_type))[idx]
        ev.from_label = STATUS_LABELS.get(ev.from_status, (ev.from_status, ev.from_status))[idx] if ev.from_status else ""
        ev.to_label = STATUS_LABELS.get(ev.to_status, (ev.to_status, ev.to_status))[idx] if ev.to_status else ""
        ev.outcome_label = (
            OUTCOME_LABELS.get(ev.resolution_outcome, (ev.resolution_outcome, ev.resolution_outcome))[idx]
            if ev.resolution_outcome
            else ""
        )
        ev.escalated_label = (
            _ESCALATION_LABELS.get(ev.escalated_to, (ev.escalated_to, ev.escalated_to))[idx]
            if ev.escalated_to
            else ""
        )

    is_active = case.status not in (SupportCase.Status.RESOLVED, SupportCase.Status.CLOSED)
    return render_console(
        request,
        "support/case_detail.html",
        {
            "case": case,
            "current_user_id": request.identity.pk,
            "is_active": is_active,
            "public_messages": public_messages,
            "internal_notes": internal_notes,
            "events": events,
            "agents": list(eligible_support_agents()),
            "escalation_targets": [(k, v[idx]) for k, v in _ESCALATION_LABELS.items()],
            "outcomes": [(k, v[idx]) for k, v in OUTCOME_LABELS.items()],
            "wait_statuses": [
                (SupportCase.Status.WAITING_CUSTOMER, STATUS_LABELS[SupportCase.Status.WAITING_CUSTOMER][idx]),
                (SupportCase.Status.WAITING_SUPPORT, STATUS_LABELS[SupportCase.Status.WAITING_SUPPORT][idx]),
            ],
            "error_msg": error_msg,
            "completed_msg": completed_msg,
            "keys": {
                name: f"sc_{uuid4().hex}"
                for name in ("assign", "reassign", "investigate", "status", "escalate", "reply", "note", "resolve")
            },
        },
        status=status,
    )


@core.endpoint(method=("GET", "POST"), access="platform")
def case_detail_console(request):
    idx = _locale_index(request)
    if request.method == "POST":
        data = request.data
        raw_ref = data.get("reference", "")
        action = data.get("action", "")
        expected_revision = _parse_revision(data.get("revision"))
        with transaction.atomic():
            denial = console_denial(request, "support")
            if denial is not None:
                return denial
            result = run_staff_action(
                actor=request.identity,
                case_ref=raw_ref if isinstance(raw_ref, str) else "",
                action=action if isinstance(action, str) else "",
                data=data,
                expected_revision=expected_revision,
            )
            if result.error_code == "case_not_found":
                return core.error("case_not_found", 404)
            if result.error_code == "invalid_payload" and parse_case_reference(raw_ref) is None:
                return core.error("invalid_payload", 400)
            if result.error_code is None and result.case is not None and not result.replayed:
                audit.record(
                    request,
                    f"support_case_{action}",
                    target_user_id=result.case.customer_id,
                    before=result.audit_before,
                    after=result.audit_after,
                    reason=result.audit_reason,
                    status=result.status_code,
                )
        parsed_ref = parse_case_reference(raw_ref)
        case = (
            SupportCase.objects.select_related("order", "assigned_to", "resolved_by")
            .filter(reference=parsed_ref)
            .first()
        )
        if case is None:
            return core.error("case_not_found", 404)
        if result.error_code is not None:
            msg = _ERRORS.get(result.error_code, _ERRORS["invalid_payload"])[idx]
            return _render_detail(request, case, status=result.status_code, error_msg=msg)
        completed = _COMPLETED.get(action, ("Updated.", "تم التحديث."))[idx]
        return _render_detail(request, case, status=200, completed_msg=completed)

    denial = console_denial(request, "support")
    if denial is not None:
        return denial
    parsed_ref = parse_case_reference(request.GET.get("reference", ""))
    if parsed_ref is None:
        return core.error("case_not_found", 404)
    case = (
        SupportCase.objects.select_related("order", "assigned_to", "resolved_by")
        .filter(reference=parsed_ref)
        .first()
    )
    if case is None:
        return core.error("case_not_found", 404)
    redirect = maybe_redirect_console(
        request, "support", f"/admin/support/detail?reference={case.reference}"
    )
    if redirect is not None:
        return redirect
    return _render_detail(request, case)
