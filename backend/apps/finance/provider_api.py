"""Browser-only JSON API for prepaid provider reconciliation and discrepancy review."""

from django.core.paginator import Paginator
from django.db import IntegrityError, OperationalError, transaction
from django.db.models import Q
from django.http import JsonResponse
from django.urls import path

from apps.accounts import core
from apps.accounts.console import console_denial

from .provider import (
    _CONFLICT_SQLSTATES,
    _compute_totals,
    _do_import,
    _do_resolve,
    _parse_filters,
    _parse_import_payload,
    _serialize_record,
    _serialize_report,
    _unreported_expected,
)
from .provider_models import (
    ProviderMatchStatus,
    ProviderRecord,
    ProviderReport,
    ProviderResolutionChoice,
)

LEGACY_PROVIDER_URL = "/api/v1/staff/console/provider"
PAGE_SIZE = 25
_MAX_REPORTS = 20
_ALLOWED_QUERY_KEYS = frozenset(
    {"start", "end", "currency", "status", "record_type", "reference", "report_id", "page"}
)
_ALLOWED_IMPORT_KEYS = frozenset(
    {"grant_id", "start", "end", "currency", "report_key", "provider_name", "records"}
)
_ALLOWED_RESOLVE_KEYS = frozenset(
    {"grant_id", "record_id", "revision", "decision", "evidence", "reason"}
)


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _private_error(code: str, status: int = 400) -> JsonResponse:
    return _private_json({"error": code}, status=status)


def _mask_links(links: dict | None, *, can_view_ledger: bool) -> dict | None:
    if links is None:
        return None
    if can_view_ledger:
        return links
    return {
        "order_timeline": links["order_timeline"],
        "payment_timeline": links["payment_timeline"],
        "ledger_order": None,
    }


def _build_payload(
    filters: dict,
    *,
    can_view_ledger: bool,
    extra: dict | None = None,
) -> dict:
    reports_qs = ProviderReport.objects.order_by("-imported_at", "id")
    records_qs = (
        ProviderRecord.objects.select_related(
            "report", "order", "order__clearance", "order__terms_snapshot", "resolved_by"
        )
        .prefetch_related("decisions")
        .order_by("report__imported_at", "line_number", "id")
    )
    if filters["report_uuid"] is not None:
        reports_qs = reports_qs.filter(pk=filters["report_uuid"])
        records_qs = records_qs.filter(report_id=filters["report_uuid"])
    if filters["currency"]:
        reports_qs = reports_qs.filter(currency=filters["currency"])
        records_qs = records_qs.filter(currency=filters["currency"])
    if filters["start_dt"] is not None:
        reports_qs = reports_qs.filter(period_end__gt=filters["start_dt"])
        records_qs = records_qs.filter(report__period_end__gt=filters["start_dt"])
    if filters["end_dt"] is not None:
        reports_qs = reports_qs.filter(period_start__lt=filters["end_dt"])
        records_qs = records_qs.filter(report__period_start__lt=filters["end_dt"])

    totals = _compute_totals(list(records_qs))

    filtered_records_qs = records_qs
    if filters["record_type"]:
        filtered_records_qs = filtered_records_qs.filter(record_type=filters["record_type"])
    if filters["reference"]:
        ref = filters["reference"]
        filtered_records_qs = filtered_records_qs.filter(
            Q(provider_reference__iexact=ref) | Q(order__reference=ref.upper())
        )
    if filters["status"] == "unresolved":
        filtered_records_qs = filtered_records_qs.filter(
            Q(resolved_at__isnull=True)
            & (~Q(status=ProviderMatchStatus.MATCHED) | Q(resolution=ProviderResolutionChoice.HOLD))
        )
    elif filters["status"] == "resolved":
        filtered_records_qs = filtered_records_qs.filter(resolved_at__isnull=False)
    elif filters["status"]:
        filtered_records_qs = filtered_records_qs.filter(status=filters["status"])

    paginator = Paginator(filtered_records_qs, PAGE_SIZE)
    page = paginator.get_page(filters["page_num"])
    serialized_records = []
    for rec in page.object_list:
        item = _serialize_record(rec)
        item["links"] = _mask_links(item["links"], can_view_ledger=can_view_ledger)
        serialized_records.append(item)

    unreported = []
    for item in _unreported_expected(filters):
        item["links"] = _mask_links(item["links"], can_view_ledger=can_view_ledger)
        unreported.append(item)

    body = {
        "filters": {
            key: filters[key]
            for key in (
                "start",
                "end",
                "currency",
                "status",
                "record_type",
                "reference",
                "report_id",
            )
        },
        "reports": [_serialize_report(rep) for rep in reports_qs[:_MAX_REPORTS]],
        "records": serialized_records,
        "unreported_expected": unreported,
        "totals_by_currency": totals,
        "page": page.number,
        "total_count": paginator.count,
        "total_pages": paginator.num_pages,
        "has_next": page.has_next(),
        "has_previous": page.has_previous(),
        "can_view_ledger": can_view_ledger,
        "legacy_url": LEGACY_PROVIDER_URL,
    }
    if extra:
        body.update(extra)
    return body


def _read_filters(request):
    if set(request.GET) - _ALLOWED_QUERY_KEYS:
        return None, "invalid_query"
    for key in request.GET:
        if len(request.GET.getlist(key)) != 1:
            return None, "invalid_query"
    return _parse_filters(request.GET)


def _ensure_json_object(request) -> bool:
    return (
        request.content_type == "application/json"
        and isinstance(request.data, dict)
        and not hasattr(request.data, "getlist")
    )


def _with_private_cache(response):
    response["Cache-Control"] = "private, no-store"
    return response


@core.endpoint(method="GET", access="platform")
def staff_provider_reconciliation(request):
    """Return filtered provider reports, match records, unreported expected items, and totals."""
    denial = console_denial(request, "provider_reconcile")
    if denial is not None:
        return _with_private_cache(denial)
    filters, err = _read_filters(request)
    if err is not None:
        return _private_error(err, 400)
    can_view_ledger = bool(request.login_session.grant.finance)
    with transaction.atomic():
        return _private_json(_build_payload(filters, can_view_ledger=can_view_ledger))


@core.endpoint(method="POST", access="platform")
def staff_provider_import(request):
    """Import a provider settlement report JSON payload idempotently."""
    filters, f_err = _read_filters(request)
    if f_err is not None:
        with transaction.atomic():
            denial = console_denial(request, "provider_reconcile")
            if denial is not None:
                return _with_private_cache(denial)
        return _private_error(f_err, 400)

    if not _ensure_json_object(request) or (set(request.data) - _ALLOWED_IMPORT_KEYS):
        with transaction.atomic():
            denial = console_denial(request, "provider_reconcile")
            if denial is not None:
                return _with_private_cache(denial)
        return _private_error("invalid", 400)

    for attempt in range(3):
        try:
            with transaction.atomic():
                denial = console_denial(request, "provider_reconcile")
                if denial is not None:
                    return _with_private_cache(denial)
                payload, p_err = _parse_import_payload(request.data)
                if p_err is not None:
                    return _private_error(p_err, 400)
                report, reprocessed, status, r_err = _do_import(request, payload)
                if r_err is not None:
                    return _private_error(r_err, status)
                can_view_ledger = bool(request.login_session.grant.finance)
                report_filters = {
                    **filters,
                    "report_id": str(report.id),
                    "report_uuid": report.id,
                    "page": "1",
                    "page_num": 1,
                }
                body = _build_payload(
                    report_filters,
                    can_view_ledger=can_view_ledger,
                    extra={
                        "report": _serialize_report(report),
                        "reprocessed": reprocessed,
                        "notice": "reprocessed" if reprocessed else "imported",
                    },
                )
            return _private_json(body, status=status)
        except IntegrityError:
            if attempt < 2:
                continue
            return _private_error("conflict", 409)
        except OperationalError as exc:
            if getattr(exc.__cause__, "sqlstate", None) not in _CONFLICT_SQLSTATES:
                raise
            if attempt < 2:
                continue
            return _private_error("retry", 409)


@core.endpoint(method="POST", access="platform")
def staff_provider_resolve(request):
    """Record a release, dismiss, or hold decision for a provider discrepancy record."""
    filters, f_err = _read_filters(request)
    if f_err is not None:
        with transaction.atomic():
            denial = console_denial(request, "provider_reconcile")
            if denial is not None:
                return _with_private_cache(denial)
        return _private_error(f_err, 400)

    if not _ensure_json_object(request) or (set(request.data) - _ALLOWED_RESOLVE_KEYS):
        with transaction.atomic():
            denial = console_denial(request, "provider_reconcile")
            if denial is not None:
                return _with_private_cache(denial)
        return _private_error("invalid", 400)

    try:
        with transaction.atomic():
            denial = console_denial(request, "provider_reconcile")
            if denial is not None:
                return _with_private_cache(denial)
            record, status, r_err = _do_resolve(request)
            if r_err is not None:
                return _private_error(r_err, status)
            can_view_ledger = bool(request.login_session.grant.finance)
            hydrated = (
                ProviderRecord.objects.select_related(
                    "report", "order", "order__clearance", "order__terms_snapshot", "resolved_by"
                )
                .prefetch_related("decisions")
                .get(pk=record.pk)
            )
            serialized = _serialize_record(hydrated)
            serialized["links"] = _mask_links(serialized["links"], can_view_ledger=can_view_ledger)
            body = _build_payload(
                filters,
                can_view_ledger=can_view_ledger,
                extra={"record": serialized, "notice": "resolved"},
            )
        return _private_json(body, status=200)
    except IntegrityError:
        return _private_error("conflict", 409)
    except OperationalError as exc:
        if getattr(exc.__cause__, "sqlstate", None) not in _CONFLICT_SQLSTATES:
            raise
        return _private_error("retry", 409)


urlpatterns = [
    path("staff/provider-reconciliation", staff_provider_reconciliation),
    path("staff/provider-reconciliation/import", staff_provider_import),
    path("staff/provider-reconciliation/resolve", staff_provider_resolve),
]
