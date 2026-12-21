"""HTTP endpoints for visitor review reports and MFA-verified moderation console."""

from django.core.paginator import Paginator
from django.db import transaction
from django.http import JsonResponse

from apps.accounts.console import console_denial, render_console
from apps.accounts.rollout import maybe_redirect_console
from apps.accounts.core import endpoint, error

from .models import ModerationDecision, ReviewReport
from .services import (
    DECISION_LABELS,
    REASON_LABELS,
    STATUS_LABELS,
    create_report,
    record_decision,
    serialize_report_receipt,
)

_CONSOLE_ERRORS = {
    "report_not_found": ("Report not found.", "البلاغ غير موجود."),
    "invalid_decision": ("Choose retain or hide.", "اختر الإبقاء أو الإخفاء."),
    "invalid_rationale": (
        "Enter a rationale of up to 500 characters.",
        "أدخل مبرر القرار بما لا يزيد عن 500 حرف.",
    ),
    "already_decided": (
        "This report has already been decided. Review the latest audit history below.",
        "تم البت في هذا البلاغ بالفعل. راجع سجل التدقيق أدناه.",
    ),
    "invalid": ("Check the submitted moderation details.", "تحقق من تفاصيل القرار المرسلة."),
}


def _single(data, key):
    if hasattr(data, "getlist"):
        values = data.getlist(key)
        if len(values) > 1:
            return None, False
        return (values[0] if values else None), True
    return data.get(key), True


@endpoint("POST", access="public")
def submit_review_report(request):
    report, err = create_report(request)
    if err is not None:
        code, status = err
        return error(code, status)
    return JsonResponse({"report": serialize_report_receipt(report)}, status=201)


@endpoint(("GET", "POST"), access="platform")
@transaction.atomic
def moderation_console(request):
    denial = console_denial(request, "support")
    if denial is not None:
        return denial

    redirect = maybe_redirect_console(request, "reports", "/admin/reports", ("status", "page"))
    if redirect is not None:
        return redirect
    locale = 0 if request.identity.language == "en" else 1
    context = {}
    status_code = 200

    if request.method == "POST":
        report_id, ok_id = _single(request.data, "report_id")
        action, ok_action = _single(request.data, "decision")
        rationale, ok_rationale = _single(request.data, "rationale")
        if not (ok_id and ok_action and ok_rationale):
            context["error"] = _CONSOLE_ERRORS["invalid"][locale]
            status_code = 400
        else:
            decision_record, err = record_decision(request, report_id, action, rationale)
            if err is not None:
                code, status_code = err
                context["error"] = _CONSOLE_ERRORS.get(code, _CONSOLE_ERRORS["invalid"])[locale]
            else:
                context["completed"] = decision_record.decision

    filter_values = request.GET.getlist("status")
    status_filter = filter_values[0] if len(filter_values) == 1 else "open"
    if status_filter not in ("open", "resolved", "all"):
        status_filter = "open"

    reports_qs = (
        ReviewReport.objects.select_related("review", "review__restaurant")
        .only(
            "id",
            "review_id",
            "reporter_id",
            "reason",
            "details",
            "status",
            "resolution",
            "resolved_by_id",
            "resolved_at",
            "rationale",
            "created_at",
            "review__id",
            "review__rating",
            "review__text",
            "review__status",
            "review__restaurant__slug",
            "review__restaurant__name_en",
            "review__restaurant__name_ar",
        )
        .order_by("-created_at", "-id")
    )
    if status_filter != "all":
        reports_qs = reports_qs.filter(status=status_filter)

    page = Paginator(reports_qs, 30).get_page(request.GET.get("page"))
    for item in page:
        rest = item.review.restaurant
        item.restaurant_name = rest.name_en if locale == 0 else rest.name_ar
        item.reason_label = REASON_LABELS[item.reason][locale]
        item.status_label = STATUS_LABELS[item.status][locale]
        item.resolution_label = DECISION_LABELS[item.resolution][locale] if item.resolution else ""
        item.review_status_label = STATUS_LABELS.get(
            item.review.status, (item.review.status, item.review.status)
        )[locale]

    decisions = list(
        ModerationDecision.objects.only(
            "id",
            "review_id",
            "report_id",
            "actor_id",
            "decision",
            "previous_status",
            "resulting_status",
            "rationale",
            "created_at",
        ).order_by("-created_at", "-id")[:50]
    )
    for row in decisions:
        row.decision_label = DECISION_LABELS[row.decision][locale]
        row.previous_label = STATUS_LABELS.get(
            row.previous_status, (row.previous_status, row.previous_status)
        )[locale]
        row.resulting_label = STATUS_LABELS.get(
            row.resulting_status, (row.resulting_status, row.resulting_status)
        )[locale]

    context.update(
        reports=page,
        status_filter=status_filter,
        decisions=decisions,
    )
    return render_console(request, "reports/console.html", context, status=status_code)
