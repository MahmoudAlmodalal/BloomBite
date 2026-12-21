"""Private option lists for staff forms; all writes use the existing workflow."""

from django.http import JsonResponse

from apps.accounts import core
from apps.accounts.console import console_denial

from .finance import refundable_state
from .models import SupportCase
from .services import parse_case_reference
from .workflow import eligible_support_agents


@core.endpoint(method="GET", access="platform")
def agents(request):
    denial = console_denial(request, "support")
    if denial is not None:
        return denial
    raw = request.GET.get("page", "1")
    if (
        set(request.GET) - {"page"}
        or len(request.GET.getlist("page")) > 1
        or not raw.isascii()
        or not raw.isdigit()
        or len(raw) > 6
        or int(raw) < 1
    ):
        return core.error("invalid_query", 400)
    offset = (int(raw) - 1) * 50
    rows = list(eligible_support_agents().values_list("pk", "email")[offset : offset + 51])
    return JsonResponse({
        "agents": [{"id": pk, "label": email} for pk, email in rows[:50]],
        "has_next": len(rows) > 50,
    })


@core.endpoint(method="GET", access="platform")
def refund_options(request):
    denial = console_denial(request, "support")
    if denial is not None:
        return denial
    if set(request.GET) - {"reference"} or len(request.GET.getlist("reference")) > 1:
        return core.error("invalid_query", 400)
    cases = SupportCase.objects.select_related("order").order_by("-updated_at", "-id")
    if "reference" in request.GET:
        reference = parse_case_reference(request.GET["reference"])
        if not reference:
            return core.error("invalid_query", 400)
        cases = cases.filter(reference=reference)
    items = []
    for case in cases[:50]:
        state = refundable_state(case.order)
        items.append({
            "reference": case.reference,
            "order_reference": case.order.reference,
            "status": case.status,
            "currency": case.order.currency,
            "remaining": format(state.remaining, ".2f"),
            "eligible": state.eligible,
            "order_total": format(case.order.total, ".2f"),
            "payment_status": case.order.payment_status,
            "payment_method": case.order.payment_method,
        })
    return JsonResponse({"cases": items})
