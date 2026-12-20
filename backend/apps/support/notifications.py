"""Localized, privacy-safe notification registration and enqueueing for support cases."""

from apps.notifications.registry import register_kind
from apps.notifications.services import enqueue_event

from .models import SupportCase, SupportCaseEvent

STATUS_LABELS = {
    SupportCase.Status.OPEN: ("Open", "مفتوح"),
    SupportCase.Status.INVESTIGATING: ("Under investigation", "قيد التحقيق"),
    SupportCase.Status.WAITING_CUSTOMER: ("Waiting for your reply", "بانتظار ردك"),
    SupportCase.Status.WAITING_SUPPORT: ("Waiting for support", "بانتظار فريق الدعم"),
    SupportCase.Status.ESCALATED: ("Escalated for review", "تم التصعيد للمراجعة"),
    SupportCase.Status.RESOLVED: ("Resolved", "تم الحل"),
    SupportCase.Status.CLOSED: ("Closed", "مغلق"),
}

OUTCOME_LABELS = {
    SupportCase.ResolutionOutcome.RESOLVED_WITH_INFO: (
        "Resolved with explanation",
        "تم الحل مع التوضيح",
    ),
    SupportCase.ResolutionOutcome.CUSTOMER_ACTION_NEEDED: (
        "Resolved with customer action",
        "تم الحل بإجراء من العميل",
    ),
    SupportCase.ResolutionOutcome.ORDER_ISSUE_CONFIRMED: (
        "Order issue confirmed",
        "تم تأكيد مشكلة الطلب",
    ),
    SupportCase.ResolutionOutcome.NO_FAULT_FOUND: (
        "No fault found",
        "لم يتم العثور على خطأ",
    ),
    SupportCase.ResolutionOutcome.DUPLICATE: ("Duplicate case", "طلب مكرر"),
    SupportCase.ResolutionOutcome.REFERRED_FINANCE: (
        "Referred for refund/credit review",
        "أُحيل لمراجعة الاسترداد أو الرصيد",
    ),
    SupportCase.ResolutionOutcome.OTHER: ("Resolved", "تم الحل"),
}

_REGISTERED = False


def _ref(payload: dict) -> str:
    return str(payload.get("case_reference") or "").strip()


def _render_reply(payload: dict) -> tuple[str, str]:
    ref = _ref(payload)
    return (
        f"Support replied to your case {ref}.",
        f"ردّ فريق الدعم على طلبك {ref}.",
    )


def _render_status_changed(payload: dict) -> tuple[str, str]:
    ref = _ref(payload)
    status = str(payload.get("status") or "").strip()
    label_en, label_ar = STATUS_LABELS.get(status, ("Updated", "محدّث"))
    return (
        f"Status updated for support case {ref}: {label_en}.",
        f"تم تحديث حالة طلب الدعم {ref}: {label_ar}.",
    )


def _render_escalated(payload: dict) -> tuple[str, str]:
    ref = _ref(payload)
    return (
        f"Your support case {ref} has been escalated for further review.",
        f"تم تصعيد طلب الدعم {ref} لمراجعة إضافية.",
    )


def _render_resolved(payload: dict) -> tuple[str, str]:
    ref = _ref(payload)
    outcome = str(payload.get("outcome") or "").strip()
    label_en, label_ar = OUTCOME_LABELS.get(outcome, ("Resolved", "تم الحل"))
    return (
        f"Your support case {ref} was resolved ({label_en}).",
        f"تم حل طلب الدعم {ref} ({label_ar}).",
    )


def _render_reopened(payload: dict) -> tuple[str, str]:
    ref = _ref(payload)
    return (
        f"Your support case {ref} has been reopened.",
        f"تمت إعادة فتح طلب الدعم {ref}.",
    )


def register_notification_kinds() -> None:
    """Register localized support-case notification renderers idempotently."""
    global _REGISTERED
    if _REGISTERED:
        return
    register_kind("support_case_reply", _render_reply)
    register_kind("support_case_status_changed", _render_status_changed)
    register_kind("support_case_escalated", _render_escalated)
    register_kind("support_case_resolved", _render_resolved)
    register_kind("support_case_reopened", _render_reopened)
    _REGISTERED = True


def _notification_spec(case: SupportCase, event: SupportCaseEvent) -> tuple[str, dict] | None:
    if event.visibility != SupportCaseEvent.Visibility.PUBLIC:
        return None
    base = {"case_reference": case.reference}
    etype = event.event_type
    if etype == SupportCaseEvent.EventType.PUBLIC_REPLY:
        return "support_case_reply", base
    if etype in (
        SupportCaseEvent.EventType.INVESTIGATING,
        SupportCaseEvent.EventType.STATUS_CHANGED,
    ):
        return "support_case_status_changed", {**base, "status": event.to_status}
    if etype == SupportCaseEvent.EventType.ESCALATED:
        return "support_case_escalated", base
    if etype == SupportCaseEvent.EventType.RESOLVED:
        return "support_case_resolved", {**base, "outcome": event.resolution_outcome}
    if etype == SupportCaseEvent.EventType.REOPENED:
        return "support_case_reopened", base
    return None


def enqueue_case_event(case: SupportCase, event: SupportCaseEvent):
    """Enqueue a deduplicated localized inbox update for a committed public case event.

    Internal notes, internal reasons, assignments, and actor contact details are never included.
    """
    spec = _notification_spec(case, event)
    if spec is None:
        return None
    register_notification_kinds()
    kind, payload = spec
    return enqueue_event(
        event_key=f"support_case:{case.pk}:event:{event.pk}",
        recipient_id=case.customer_id,
        kind=kind,
        order_id=None,
        case_reference=case.reference,
        payload=payload,
    )
