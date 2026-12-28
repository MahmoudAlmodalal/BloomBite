"""HTTP endpoints for visitor review reports and retired moderation console redirect."""

from django.http import JsonResponse

from apps.accounts.console import console_denial
from apps.accounts.core import endpoint, error
from apps.accounts.rollout import maybe_redirect_console

from .services import create_report, serialize_report_receipt


def _legacy_html_retired():
    response = JsonResponse({"error": "legacy_html_retired"}, status=410)
    response["Cache-Control"] = "no-store"
    return response


@endpoint("POST", access="public")
def submit_review_report(request):
    report, err = create_report(request)
    if err is not None:
        code, status = err
        return error(code, status)
    return JsonResponse({"report": serialize_report_receipt(report)}, status=201)


@endpoint(("GET", "POST"), access="platform")
def moderation_console(request):
    denial = console_denial(request, "support")
    if denial is not None:
        return denial
    if request.method == "POST":
        return _legacy_html_retired()
    redirect = maybe_redirect_console(request, "reports", "/admin/reports", ("status", "page"))
    if redirect is not None:
        return redirect
    return _legacy_html_retired()
