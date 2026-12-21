"""Approved settlement lookup and evidence recording for the web dashboard."""

from django.db import IntegrityError
from django.urls import path

from apps.accounts import core
from apps.accounts.console import console_denial

from . import payouts
from .batches import _parse_pos_int, _parse_uuid
from .batches_api import settlement_endpoint


@settlement_endpoint
def staff_payouts(request):
    if request.method == "POST":
        try:
            return payouts._submit(request)
        except IntegrityError as exc:
            if getattr(exc.__cause__, "sqlstate", None) == "23505":
                return core.error("payout_conflict", 409)
            raise

    if all(console_denial(request, role) is not None for role in ("payout_record", "payout_reconcile")):
        return core.error("forbidden", 403)
    if set(request.GET) - {"page", "batch_id"} or any(
        len(request.GET.getlist(key)) != 1 for key in request.GET
    ):
        return core.error("invalid")
    if "page" in request.GET and _parse_pos_int(request.GET["page"]) is None:
        return core.error("invalid")
    selected = _parse_uuid(request.GET.get("batch_id"))
    if "batch_id" in request.GET and selected is None:
        return core.error("invalid")
    request.GET = request.GET.copy()
    request.GET["format"] = "json"
    return payouts._listing(request, selected=selected)


urlpatterns = [path("staff/payouts", staff_payouts)]
