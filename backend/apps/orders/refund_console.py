"""Retired legacy HTML refund console. Redirects to the Next.js refunds ops page."""

from django.http import JsonResponse

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.accounts.rollout import maybe_redirect_console


def _legacy_html_retired():
    response = JsonResponse({"error": "legacy_html_retired"}, status=410)
    response["Cache-Control"] = "no-store"
    return response


@core.endpoint(("GET", "POST"), access="platform")
def refund_console(request):
    denial = console_denial(request, "finance")
    if denial is not None:
        return denial
    if request.method == "POST":
        return _legacy_html_retired()
    redirect = maybe_redirect_console(
        request, "payments_ops", "/admin/refunds", ("reference", "page")
    )
    if redirect is not None:
        return redirect
    return _legacy_html_retired()
