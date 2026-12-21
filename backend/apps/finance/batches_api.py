"""Browser-only settlement contracts backed by the existing reservation service."""

from functools import wraps

from django.db import IntegrityError, transaction
from django.http import JsonResponse
from django.urls import path

from apps.accounts import core
from apps.accounts.console import console_denial

from . import batches


def settlement_endpoint(view):
    """Preserve the platform session, CSRF and grant checks on both JSON surfaces."""
    @core.endpoint(method=("GET", "POST"), access="platform")
    def dispatch(request):
        if request.login_session.native:
            return core.error("forbidden", 403)
        if request.method == "POST" and (request.GET or request.content_type != "application/json"):
            return core.error("invalid")
        return view(request)

    @wraps(dispatch)
    def handle(request):
        response = dispatch(request)
        if response.status_code == 403 and not response["Content-Type"].startswith("application/json"):
            response = core.error("csrf_failed", 403)
        response["Cache-Control"] = "private, no-store"
        response["X-Content-Type-Options"] = "nosniff"
        return response

    return handle


@settlement_endpoint
def staff_batches(request):
    denial = batches._check_view_access(request)
    if denial is not None:
        return denial
    if request.method == "GET":
        if "format" in request.GET or "grant_id" in request.GET:
            return core.error("invalid")
        filters, error = batches._parse_filters(request.GET)
        if error:
            return core.error(error)
        filters["format"] = "json"
        return batches._render_response(request, filters)

    action = request.data.get("action")
    if not isinstance(action, str) or action not in batches._ACTIONS:
        return core.error("invalid")
    allowed = {"action", "grant_id"}
    if action == "prepare":
        allowed.update(("currency", "beneficiary_type", "beneficiary_id", "start", "end", "entry_ids", "notes"))
        if not isinstance(request.data.get("entry_ids"), list):
            return core.error("invalid")
    else:
        allowed.update(("batch_id", "revision", "reason"))
    if set(request.data) - allowed:
        return core.error("invalid")

    permission, command, _ = batches._ACTIONS[action]
    try:
        with transaction.atomic():
            denial = console_denial(request, permission)
            if denial is not None:
                return denial
            batch, status, error, extra = command(request)
            if error:
                return JsonResponse({"error": error, **(extra or {})}, status=status)
            detail = batches._serialize_batch(batch, include_detail=True)
            return JsonResponse({"batch": detail, **(extra or {})}, status=status)
    except IntegrityError:
        return core.error("conflict", 409)


urlpatterns = [path("staff/batches", staff_batches)]
