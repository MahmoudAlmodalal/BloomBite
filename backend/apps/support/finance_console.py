"""Retired legacy HTML views for support and finance refund reviewers."""

from django.http import JsonResponse

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.accounts.rollout import maybe_redirect_console


def _legacy_html_retired():
    response = JsonResponse({"error": "legacy_html_retired"}, status=410)
    response["Cache-Control"] = "no-store"
    return response


def _console_action(request, capability):
    denial = console_denial(request, capability)
    if denial is not None:
        return denial
    if request.method == "POST":
        return _legacy_html_retired()
    target = "refunds" if capability == "support" else "finance-refunds"
    redirect = maybe_redirect_console(
        request,
        "support",
        f"/admin/support/{target}",
        ("reference", "order", "claim", "status", "page"),
    )
    if redirect is not None:
        return redirect
    return _legacy_html_retired()


@core.endpoint(method=("GET", "POST"), access="platform")
def support_refunds_console(request):
    """Redirect support agents to the Next.js support refunds page."""
    return _console_action(request, "support")


@core.endpoint(method=("GET", "POST"), access="platform")
def finance_refunds_console(request):
    """Redirect finance reviewers to the Next.js finance refunds page."""
    return _console_action(request, "finance")
