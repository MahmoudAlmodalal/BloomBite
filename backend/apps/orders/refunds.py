"""Electronic returns. Every write serializes on the original order row."""

from decimal import Decimal

from django.conf import settings
from django.db.models import Sum

from .refund_models import Refund


def _sum(refunds):
    return refunds.aggregate(amount=Sum("amount"))["amount"] or Decimal("0.00")


def net_amount(attempt):
    """The simulator's net capture, including refunds whose response was lost."""
    if attempt.provider_status != "paid":
        return Decimal("0.00")
    return attempt.amount - _sum(attempt.refunds.filter(provider_status="completed"))


def electronic_returns(order):
    return [
        {
            "kind": "electronic",
            "status": "partial"
            if refund.status == "completed" and order.payment_status == "partially_refunded"
            else refund.status,
            "amount": format(refund.amount, ".2f"),
            "currency": order.currency,
            "created_at": refund.created_at.isoformat(),
        }
        for attempt in order.payment_attempts.all()
        if attempt.status == "paid"
        for refund in attempt.refunds.all()
    ]


def _record(order, refund):
    refund.save()
    attempt = refund.attempt
    attempt.events.create(
        kind="refund",
        refund=refund,
        outcome=refund.status,
        needs_review=refund.status != "completed",
    )
    if refund.status == "completed":
        total = _sum(attempt.refunds.filter(status="completed"))
        order.payment_status = "refunded" if total == attempt.amount else "partially_refunded"
        attempt.events.filter(refund=refund).update(needs_review=False)
    # Invalidate concurrent REPEATABLE READ snapshots even when only pending.
    order.save(update_fields=["payment_status", "updated_at"])
    from apps.finance.adjustments import record_electronic_refund

    record_electronic_refund(order, refund)


def _send(order, refund, *, line_allocations=None):
    # The only supported provider captures immediately, so reversals are refunds.
    # A simulated timeout loses the acknowledgement after the processor commits.
    outcome = "failed"
    if settings.DJANGO_ENV == "test" and settings.PAYMENT_PROVIDER == "simulator":
        outcome = getattr(settings, "SIMULATOR_REFUND_OUTCOME", "completed")
    refund.provider_status = "completed" if outcome in ("completed", "timeout") else "failed"
    refund.status = "pending" if outcome == "timeout" else refund.provider_status
    if line_allocations and refund._state.adding:
        refund.save()
        from apps.finance.refund_allocations import RefundLineAllocation

        RefundLineAllocation.objects.create(order=order, refund=refund, lines=line_allocations)
    _record(order, refund)


def _remaining(attempt):
    # Reserve failed claims too, so a reviewed retry cannot overpay.
    return attempt.amount - _sum(attempt.refunds.all())


def auto_reverse(order):
    if order.payment_method == "cash_on_delivery" or order.payment_status not in (
        "paid",
        "partially_refunded",
    ):
        return
    attempt = order.payment_attempts.filter(status="paid").first()
    if attempt is None:
        return
    remaining = _remaining(attempt)
    if remaining > 0:
        _send(
            order,
            Refund(
                attempt=attempt,
                claim=f"auto:{order.pk}",
                amount=remaining,
                reason=order.order_status,
                evidence=f"Payment {attempt.masked_reference}",
            ),
        )


def _retry(order, refund):
    if refund.status == "pending":
        refund.status = refund.provider_status
        _record(order, refund)
    elif refund.status == "failed":
        _send(order, refund)


def recheck_refunds(order):
    """Resolve unknown results without resubmitting a successful reversal."""
    outstanding = Refund.objects.filter(attempt__order=order).exclude(status="completed")
    for refund in outstanding:
        if refund.status == "pending" or refund.actor_id is None:
            _retry(order, refund)
    return not outstanding.all().exists()


def issue_refund(order, actor, claim, amount, reason, evidence, *, line_allocations=None):
    """Issue one approved finance claim against the locked order."""
    attempt = order.payment_attempts.filter(status="paid", provider_status="paid").first()
    if not attempt or attempt.amount != order.total or attempt.currency != order.currency:
        return False
    existing = Refund.objects.filter(claim=claim).first()
    if existing:
        if not (
            existing.attempt_id == attempt.pk
            and existing.actor_id == actor.pk
            and existing.amount == amount
            and existing.reason == reason
            and existing.evidence == evidence
        ):
            return False
        from apps.finance.refund_allocations import RefundLineAllocation

        saved_alloc = RefundLineAllocation.objects.filter(refund=existing).first()
        saved_lines = saved_alloc.lines if saved_alloc is not None else None
        if (saved_lines or None) != (line_allocations or None):
            return False
        _retry(order, existing)
        return True
    if amount > _remaining(attempt):
        return False
    _send(
        order,
        Refund(
            attempt=attempt,
            actor=actor,
            claim=claim,
            amount=amount,
            reason=reason,
            evidence=evidence,
        ),
        line_allocations=line_allocations,
    )
    return True
