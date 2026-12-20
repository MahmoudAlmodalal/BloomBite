"""Staff-only payment review. Provider session URLs must never appear here."""

from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Exists, F, OuterRef

from apps.accounts import audit, core
from apps.accounts.console import console_denial, render_console
from apps.accounts.models import OperatorEvent

from .hosted import recheck
from .models import Order
from .payment_models import PaymentEvent
from .payments import available_payment_methods
from .refunds import recheck_refunds


def _review(request, reference, *, status=200, result=None):
    events = PaymentEvent.objects.filter(attempt__order_id=OuterRef("pk"))
    orders = Order.objects.annotate(unresolved=Exists(events.filter(needs_review=True)))
    if reference:
        orders = orders.filter(Exists(events), reference=reference)
    else:
        orders = orders.filter(unresolved=True)
    page = Paginator(orders.order_by("created_at", "pk"), 25).get_page(request.GET.get("page"))
    by_id = {order.pk: order for order in page}
    timeline = (
        PaymentEvent.objects.filter(attempt__order_id__in=by_id)
        .select_related("attempt", "refund")
        .order_by("created_at", "pk")
    )
    for order in by_id.values():
        order.timeline = []
        order.checks = []
    for event in timeline:
        by_id[event.attempt.order_id].timeline.append(event)
    can_check = core.check_permission(request.login_session, "operations") is None
    if can_check:
        by_reference = {order.reference: order for order in page}
        checks = OperatorEvent.objects.filter(
            action="payment_recheck", after__reference__in=list(by_reference)
        ).order_by("created_at", "pk")
        for check in checks:
            by_reference[check.after["reference"]].checks.append(check)
    return render_console(
        request,
        "orders/reconcile.html",
        {"page": page, "reference": reference, "can_check": can_check, "result": result},
        status=status,
    )


def _reconcile(request):
    data = request.data
    fields = {"reference", "evidence", "resolution", "grant_id"}
    if set(data) - {"csrfmiddlewaretoken"} != fields or (
        hasattr(data, "getlist") and any(len(data.getlist(key)) != 1 for key in fields)
    ):
        return 400, "invalid"
    for field, limit in (("reference", 24), ("evidence", 200), ("resolution", 200)):
        value = data[field]
        if not isinstance(value, str) or not 1 <= len(value.strip()) <= limit:
            return 400, "invalid"
    order = Order.objects.select_for_update().filter(reference=data["reference"].strip()).first()
    open_events = PaymentEvent.objects.filter(attempt__order=order, needs_review=True)
    if not order or not open_events.exists():
        return 409, "conflict"

    before = order.payment_status
    enabled = "electronic" in available_payment_methods(order.currency, native=False)
    # Only retry a reversal that was outstanding when the operator reviewed it.
    if enabled and open_events.filter(kind="refund").exists():
        recheck_refunds(order)
    if enabled and recheck(order):
        # A conflicting callback may concern an earlier attempt. Only clear
        # conflicts whose own simulator ledger agrees with the settled receipt.
        open_events.exclude(kind="refund").filter(
            attempt__status__in=("paid", "failed"),
            attempt__provider_status=F("attempt__status"),
            attempt__amount=order.total,
            attempt__currency=order.currency,
        ).update(needs_review=False)
    resolved = not open_events.exists()
    audit.record(
        request,
        "payment_recheck",
        restaurant_id=order.restaurant_id,
        target_user_id=order.customer_id,
        before={"state": before},
        after={
            "reference": order.reference,
            "order_id": str(order.pk),
            "state": order.payment_status,
        },
        reason=f"Evidence: {data['evidence'].strip()} · Resolution: {data['resolution'].strip()}",
        status=200 if resolved else 202,
    )
    return 200, "resolved" if resolved else "open"


@core.endpoint(("GET", "POST"), access="platform")
def payment_console(request):
    if request.method == "POST":
        with transaction.atomic():
            denial = console_denial(request, "operations")
            if denial is not None:
                return denial
            status, result = _reconcile(request)
        return _review(request, "", status=status, result=result)
    denial = console_denial(request, "operations")
    if denial is not None and console_denial(request, "support") is not None:
        return denial
    reference = request.GET.get("reference", "").strip().upper()
    if len(reference) > 24 or "\x00" in reference:
        return core.error("invalid")
    return _review(request, reference)
