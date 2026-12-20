"""Finance-only console for approved electronic refund claims."""

from django.db import IntegrityError, OperationalError, transaction

from apps.accounts import core
from apps.accounts.console import console_denial, render_console

from .delivery import parse_cash
from .models import Order
from .refund_models import Refund
from .refunds import issue_refund


def _submit(request):
    data = request.data
    limits = {"reference": 24, "claim": 64, "evidence": 500, "reason": 500, "amount": 11}
    fields = {*limits, "grant_id"}
    if set(data) - {"csrfmiddlewaretoken"} != fields or (
        hasattr(data, "getlist") and any(len(data.getlist(key)) != 1 for key in fields)
    ):
        return 400
    for key, limit in limits.items():
        if not isinstance(data[key], str) or not 1 <= len(data[key].strip()) <= limit:
            return 400
    amount = parse_cash(data["amount"])
    claim = data["claim"].strip()
    if not amount or claim.startswith("auto:"):
        return 400
    order = Order.objects.select_for_update().filter(reference=data["reference"].strip()).first()
    if order is None or order.payment_method == "cash_on_delivery":
        return 409
    accepted = issue_refund(
        order, request.identity, claim, amount, data["reason"].strip(), data["evidence"].strip()
    )
    return 200 if accepted else 409


@core.endpoint(("GET", "POST"), access="platform")
def refund_console(request):
    try:
        with transaction.atomic():
            denial = console_denial(request, "finance")
            if denial is not None:
                return denial
            status = _submit(request) if request.method == "POST" else 200
    except IntegrityError:
        return core.error("conflict", 409)
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) not in ("40001", "40P01"):
            raise
        return core.error("conflict", 409)
    return render_console(
        request,
        "orders/refunds.html",
        {
            "status": status,
            "refunds": Refund.objects.select_related("attempt__order", "actor").order_by(
                "-updated_at"
            ),
        },
        status=status,
    )
