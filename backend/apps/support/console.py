"""Retired legacy HTML support console views. Redirect to Next.js support routes."""

from django.http import JsonResponse

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.accounts.rollout import maybe_redirect_console

from .models import SupportCase
from .services import parse_case_reference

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


def _legacy_html_retired():
    response = JsonResponse({"error": "legacy_html_retired"}, status=410)
    response["Cache-Control"] = "no-store"
    return response


@core.endpoint(method="GET", access="platform")
def case_queue_console(request):
    denial = console_denial(request, "support")
    if denial is not None:
        return denial
    redirect = maybe_redirect_console(
        request,
        "support",
        "/admin/support",
        ("status", "assignment", "topic", "escalated", "page", "q"),
    )
    if redirect is not None:
        return redirect
    return _legacy_html_retired()


@core.endpoint(method=("GET", "POST"), access="platform")
def case_detail_console(request):
    denial = console_denial(request, "support")
    if denial is not None:
        return denial
    if request.method == "POST":
        return _legacy_html_retired()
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
    return _legacy_html_retired()
