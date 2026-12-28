"""Record external payout evidence and independent bank-statement checks."""

import re
from decimal import Decimal
from uuid import UUID

from django.core.paginator import Paginator
from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.urls import path

from apps.accounts import audit, core
from apps.accounts.console import console_denial
from apps.accounts.rollout import redirect_product_page

from .batch_models import BatchStatus, SettlementBatch
from .batches import recheck_batch_eligibility
from .payout_models import Payout, PayoutCheck
from .terms import ZERO


def _record(request, batch, reference, evidence):
    previous = Payout.objects.filter(batch=batch).first()
    if previous:
        if previous.reference == reference and previous.evidence == evidence:
            return 200, ""
        return 409, "payout_already_recorded"
    if Payout.objects.filter(reference=reference).exists():
        return 409, "duplicate_reference"
    if batch.total_amount <= ZERO:
        return 409, "nonpositive_batch"
    checked = recheck_batch_eligibility(batch)
    if not checked["ok"]:
        return 409, checked["reason"]
    Payout.objects.create(
        batch=batch,
        amount=batch.total_amount,
        reference=reference,
        evidence=evidence,
        recorded_by=request.identity,
    )
    return 201, "recorded"


def _reconcile(request, batch, reference, evidence):
    raw = request.data.get("amount")
    if not isinstance(raw, str) or not re.fullmatch(r"[0-9]{1,10}(?:\.[0-9]{1,2})?", raw):
        return 400, "invalid_amount"
    amount = Decimal(raw)
    payout = Payout.objects.filter(batch=batch, reference=reference).first()
    if not payout:
        return 409, "payout_not_found"
    if payout.recorded_by_id == request.identity.pk:
        return 403, "independent_reviewer_required"
    latest = payout.checks.last()
    if latest:
        if latest.amount == amount and latest.evidence == evidence:
            return 200, ""
        if latest.amount == payout.amount:
            return 409, "already_reconciled"
    PayoutCheck.objects.create(
        payout=payout, amount=amount, evidence=evidence, actor=request.identity
    )
    return 200, "reconciled" if amount == payout.amount else "discrepancy"


@transaction.atomic
def _submit(request):
    data = request.data
    action = data.get("action")
    if action not in ("record", "reconcile"):
        return core.error("invalid")
    denial = console_denial(request, f"payout_{action}")
    if denial is not None:
        return denial
    if request.GET.get("format") != "json" and request.content_type != "application/json":
        response = JsonResponse({"error": "legacy_html_retired"}, status=410)
        response["Cache-Control"] = "no-store"
        return response
    allowed = {"grant_id", "batch_id", "action", "reference", "evidence", "csrfmiddlewaretoken"}
    if action == "reconcile":
        allowed.add("amount")
    if set(data) - allowed or any(
        not isinstance(data.get(k), str) or (hasattr(data, "getlist") and len(data.getlist(k)) != 1)
        for k in data
        if k != "grant_id"
    ):
        return core.error("invalid")
    try:
        key = UUID(data.get("batch_id", ""))
    except ValueError:
        return core.error("invalid")
    evidence = data.get("evidence", "").strip()
    reference = data.get("reference", "").strip().upper()
    if not re.fullmatch(r"[A-Z0-9][A-Z0-9./_-]{0,79}", reference) or not 1 <= len(evidence) <= 500:
        return core.error("invalid")
    batch = SettlementBatch.objects.select_for_update().filter(pk=key).first()
    if not batch or batch.status != BatchStatus.APPROVED:
        return core.error("approved_batch_required", 409)
    handler = _record if action == "record" else _reconcile
    status, outcome = handler(request, batch, reference, evidence)
    if status >= 400:
        transaction.set_rollback(True)
        return core.error(outcome, status)
    if outcome:
        # Force any racing writer with a stale repeatable-read snapshot to retry.
        batch.save(update_fields=["updated_at"])
        audit.record(
            request,
            f"payout_{action}",
            restaurant_id=batch.restaurant_id,
            after={"reference": str(batch.pk), "state": outcome},
            status=status,
        )
    return _listing(request, status=status, selected=key)


def _row(batch):
    payout = getattr(batch, "payout", None)
    checks = list(payout.checks.all()) if payout else []
    checked = bool(checks and checks[-1].amount == payout.amount)
    return {
        "batch_id": str(batch.pk),
        "beneficiary_type": batch.beneficiary_type,
        "beneficiary": batch.restaurant.name_en if batch.restaurant else str(batch.driver_id),
        "beneficiary_id": batch.beneficiary_id,
        "start": batch.period_start.date().isoformat(),
        "end": batch.period_end.date().isoformat(),
        "currency": batch.currency,
        "outstanding": format(ZERO if payout else batch.total_amount, ".2f"),
        "recorded": format(payout.amount if payout else ZERO, ".2f"),
        "reconciled": format(payout.amount if checked else ZERO, ".2f"),
        "reference": payout.reference if payout else "",
        "evidence": payout.evidence if payout else "",
        "recorded_by": payout.recorded_by_id if payout else None,
        "recorded_at": payout.recorded_at.isoformat() if payout else None,
        "discrepancy": bool(checks and not checked),
        "checked": checked,
        "checks": [
            {
                "amount": format(c.amount, ".2f"),
                "actor": c.actor_id,
                "evidence": c.evidence,
                "created_at": c.created_at.isoformat(),
            }
            for c in checks
        ],
    }


@transaction.atomic
def _listing(request, status=200, selected=None):
    batches = (
        SettlementBatch.objects.filter(status=BatchStatus.APPROVED)
        .select_related("restaurant", "payout")
        .prefetch_related("payout__checks")
    )
    if selected:
        batches = batches.filter(pk=selected)
    page = Paginator(batches, 25).get_page(request.GET.get("page"))
    rows = [_row(batch) for batch in page]
    if request.GET.get("format") == "json" or request.content_type == "application/json":
        return JsonResponse(
            {"batches": rows, "page": page.number, "has_next": page.has_next()}, status=status
        )
    redirect = redirect_product_page(request, "finance/payouts.html")
    if redirect is not None:
        return redirect
    response = JsonResponse({"error": "legacy_html_retired"}, status=410)
    response["Cache-Control"] = "no-store"
    return response


@core.endpoint(method=("GET", "POST"), access="platform")
def payouts_console(request):
    if request.method == "POST":
        try:
            return _submit(request)
        except IntegrityError as exc:
            if getattr(exc.__cause__, "sqlstate", None) == "23505":
                return core.error("payout_conflict", 409)
            raise
    if all(
        console_denial(request, permission) is not None
        for permission in ("payout_record", "payout_reconcile")
    ):
        return core.error("forbidden", 403)
    legacy_values = request.GET.getlist("legacy")
    if (
        set(request.GET) - {"format", "page", "legacy"}
        or (legacy_values and legacy_values != ["1"])
        or request.GET.get("format", "html") not in ("html", "json")
    ):
        return core.error("invalid")
    return _listing(request)


urlpatterns = [path("staff/console/payouts", payouts_console)]
