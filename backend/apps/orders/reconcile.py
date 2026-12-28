"""Retired legacy HTML payment review console. Redirects to the Next.js payments ops page."""

from django.http import JsonResponse

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.accounts.rollout import maybe_redirect_console


def _legacy_html_retired():
    response = JsonResponse({"error": "legacy_html_retired"}, status=410)
    response["Cache-Control"] = "no-store"
    return response


@core.endpoint(("GET", "POST"), access="platform")
def payment_console(request):
    if request.method == "POST":
        denial = console_denial(request, "operations")
        if denial is not None:
            return denial
        return _legacy_html_retired()
    denial = console_denial(request, "operations")
    if denial is not None and console_denial(request, "support") is not None:
        return denial
    reference = request.GET.get("reference", "").strip().upper()
    if len(reference) > 24 or "\x00" in reference:
        return core.error("invalid")
    redirect = maybe_redirect_console(
        request, "payments_ops", "/admin/payments", ("reference", "page")
    )
    if redirect is not None:
        return redirect
    return _legacy_html_retired()
