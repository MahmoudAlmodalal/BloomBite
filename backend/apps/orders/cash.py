import re

from django.core.paginator import Paginator
from django.db import IntegrityError, transaction
from django.db.models import Sum

from apps.accounts import core
from apps.accounts.console import console_denial, render_console

from .cash_models import CashReimbursement
from .delivery import parse_cash
from .models import Order

_TRANSITIONS = {
    "complete": ("pending", "completed"),
    "fail": ("pending", "failed"),
    "retry": ("failed", "pending"),
}


def cash_returns(order):
    return [
        {
            "kind": "cash",
            "status": item.status,
            "amount": format(item.amount, ".2f"),
            "currency": order.currency,
            "created_at": item.created_at.isoformat(),
        }
        for item in order.cash_reimbursements.all()
    ]


def _text(data, key):
    value = data.get(key)
    return value.strip() if isinstance(value, str) and len(value) <= 500 else ""


def _approve(data, claim, actor, evidence):
    amount = parse_cash(data.get("amount"))
    reason = _text(data, "reason")
    reference = _text(data, "reference")
    if not amount or not reason or not reference:
        return 400
    order = (
        Order.objects.select_for_update(of=("self",))
        .select_related("trip__proof")
        .filter(
            reference=reference,
            payment_method="cash_on_delivery",
            payment_status="paid",
            trip__proof__cash_collected__gt=0,
        )
        .first()
    )
    if not order or order.trip.proof.currency != order.currency:
        return 409
    # A failed payout reserves its balance until retried under the same claim.
    reserved = order.cash_reimbursements.aggregate(total=Sum("amount"))["total"] or 0
    if amount + reserved > order.trip.proof.cash_collected:
        return 409
    line_allocations = None
    raw_lines = data.get("line_allocations")
    if isinstance(raw_lines, str) and raw_lines.strip():
        from apps.finance.refund_allocations import parse_line_allocations

        line_allocations, err = parse_line_allocations(raw_lines, order, amount)
        if err is not None:
            return 400 if err == "invalid_line_allocations" else 409
    item = order.cash_reimbursements.create(claim=claim, amount=amount, reason=reason)
    if line_allocations:
        from apps.finance.refund_allocations import RefundLineAllocation

        RefundLineAllocation.objects.create(
            order=order, cash_reimbursement=item, lines=line_allocations
        )
    item.events.create(actor=actor, status=item.status, evidence=evidence)
    # Invalidate concurrent approvals with an older repeatable-read snapshot.
    order.save(update_fields=["updated_at"])
    return 200


def submit_cash_action(data, actor):
    """Apply an authorized finance action inside the caller’s transaction."""
    if hasattr(data, "getlist") and any(len(data.getlist(key)) != 1 for key in data):
        return 400
    claim = _text(data, "claim").upper()
    evidence = _text(data, "evidence")
    if not re.fullmatch(r"[A-Z0-9][A-Z0-9._-]{0,63}", claim) or not evidence:
        return 400
    action = _text(data, "action")
    if action == "approve":
        return _approve(data, claim, actor, evidence)
    if action not in _TRANSITIONS:
        return 400
    previous, outcome = _TRANSITIONS[action]
    item = CashReimbursement.objects.select_for_update().filter(claim=claim).first()
    if not item or item.status != previous or str(item.revision) != str(data.get("revision")):
        return 409
    order = (
        Order.objects.select_for_update().get(pk=item.order_id) if outcome == "completed" else None
    )
    item.status = outcome
    item.revision += 1
    item.save(update_fields=["status", "revision"])
    event = item.events.create(actor=actor, status=outcome, evidence=evidence)
    if outcome == "completed":
        from apps.finance.adjustments import record_cash_reimbursement

        record_cash_reimbursement(
            order, item, actor=actor, evidence=evidence, posted_at=event.created_at
        )
        order.save(update_fields=["updated_at"])
    return 200


@core.endpoint(("GET", "POST"), access="platform")
@transaction.atomic
def cash_console(request):
    denial = console_denial(request, "finance")
    if denial is not None:
        return denial
    status = 200
    if request.method == "POST":
        try:
            with transaction.atomic():
                status = submit_cash_action(request.data, request.identity)
        except IntegrityError:
            status = 409
    history = (
        CashReimbursement.objects.select_related("order")
        .prefetch_related("events__actor")
        .order_by("-created_at", "-pk")
    )
    return render_console(
        request,
        "orders/cash_reimbursements.html",
        {
            "page": Paginator(history, 25).get_page(request.GET.get("page")),
            "result": status if request.method == "POST" else None,
        },
        status=status,
    )
