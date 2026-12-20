"""Finance-only console for approved electronic refund claims."""

from django.db import IntegrityError, OperationalError, transaction

from apps.accounts import core
from apps.accounts.console import console_denial, render_console

from .delivery import parse_cash
from .models import Order
from .payments import valid_payment_form
from .refund_models import Refund
from .refunds import issue_refund


def _submit(request):
    data = request.data
    limits = {"reference": 24, "claim": 64, "evidence": 500, "reason": 500, "amount": 11}
    raw_lines = None
    if "line_allocations" in data:
        if hasattr(data, "getlist") and any(len(data.getlist(k)) != 1 for k in data):
            return 400
        raw_lines = data["line_allocations"]
        base_data = {k: v for k, v in data.items() if k != "line_allocations"}
    else:
        base_data = data
    if not valid_payment_form(base_data, limits):
        return 400
    amount = parse_cash(data["amount"])
    claim = data["claim"].strip()
    if not amount or claim.startswith("auto:"):
        return 400
    order = Order.objects.select_for_update().filter(reference=data["reference"].strip()).first()
    if order is None or order.payment_method == "cash_on_delivery":
        return 409
    line_allocations = None
    if raw_lines is not None and isinstance(raw_lines, str) and raw_lines.strip():
        existing = Refund.objects.filter(claim=claim).first()
        if existing is None:
            from apps.finance.refund_allocations import parse_line_allocations

            line_allocations, err = parse_line_allocations(raw_lines, order, amount)
            if err is not None:
                return 400 if err == "invalid_line_allocations" else 409
        else:
            import json

            try:
                line_allocations = json.loads(raw_lines)
            except ValueError:
                return 400
    accepted = issue_refund(
        order,
        request.identity,
        claim,
        amount,
        data["reason"].strip(),
        data["evidence"].strip(),
        line_allocations=line_allocations,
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
