"""Finance-only staff ledger console (HTML + JSON via ?format=json)."""

import re
from urllib.parse import urlencode
from uuid import UUID

from django.core.exceptions import ObjectDoesNotExist
from django.core.paginator import Paginator
from django.db import transaction
from django.db.models import Sum
from django.http import JsonResponse

from apps.accounts import core
from apps.accounts.console import console_denial, render_console
from apps.orders.models import Order
from apps.orders.payment_models import PaymentEvent

from .ledger import LedgerEntry, LedgerEntryKind, serialize_entry, serialize_held_order
from .terms import ZERO

_CURRENCY_RE = re.compile(r"^[A-Z]{3}$")

_HOLD_LABELS = {
    "not_delivered": ("Not delivered", "لم يتم التسليم"),
    "missing_snapshot": ("Terms snapshot missing", "لقطة الشروط مفقودة"),
    "no_approved_terms": ("No approved terms", "لا توجد شروط معتمدة"),
    "payout_evidence_missing": ("Payout evidence missing", "إثبات التحويل مفقود"),
    "clearance_missing": ("Clearance missing", "سجل التحقق مفقود"),
    "disputed": ("Disputed", "متنازع عليه"),
    "cash_unverified": ("Cash unverified", "النقد غير متحقق"),
    "provider_unverified": ("Provider unverified", "الدفع الإلكتروني غير متحقق"),
    "ledger_unposted": ("Ledger entry unposted", "قيد الدفتر غير مرحّل"),
}

_KIND_LABELS = {
    LedgerEntryKind.SALE: ("Sale", "بيع"),
    LedgerEntryKind.REFUND: ("Refund", "استرداد"),
    LedgerEntryKind.ADJUSTMENT: ("Adjustment", "تسوية"),
}


def _single(params, key):
    values = params.getlist(key)
    if len(values) > 1:
        return None, False
    return (values[0] if values else ""), True


def _parse_uuid(raw):
    try:
        return UUID(raw.strip())
    except ValueError:
        return None


def _parse_filters(params):
    parsed = {}
    for key in ("reference", "order_id", "restaurant_id", "currency", "kind", "format", "page"):
        value, ok = _single(params, key)
        if not ok or "\x00" in value:
            return None, "invalid"
        parsed[key] = value.strip()

    if len(parsed["reference"]) > 24:
        return None, "invalid"
    parsed["reference"] = parsed["reference"].upper()

    if parsed["format"] not in ("", "html", "json"):
        return None, "invalid"

    if parsed["order_id"]:
        parsed["order_uuid"] = _parse_uuid(parsed["order_id"])
        if parsed["order_uuid"] is None:
            return None, "invalid"
    else:
        parsed["order_uuid"] = None

    if parsed["restaurant_id"]:
        parsed["restaurant_uuid"] = _parse_uuid(parsed["restaurant_id"])
        if parsed["restaurant_uuid"] is None:
            return None, "invalid"
    else:
        parsed["restaurant_uuid"] = None

    if parsed["currency"] and not _CURRENCY_RE.fullmatch(parsed["currency"]):
        return None, "invalid"

    if parsed["kind"] and parsed["kind"] not in LedgerEntryKind.values:
        return None, "invalid"

    return parsed, None


def _totals_by_currency(entries_qs):
    rows = (
        entries_qs.values("currency")
        .order_by("currency")
        .annotate(
            cash=Sum("cash"),
            processor=Sum("processor"),
            restaurant=Sum("restaurant"),
            platform=Sum("platform"),
            driver_amount=Sum("driver_amount"),
            commission=Sum("commission"),
        )
    )
    totals = {}
    for row in rows:
        totals[row["currency"]] = {
            field: format(row[field] if row[field] is not None else ZERO, ".2f")
            for field in (
                "cash",
                "processor",
                "restaurant",
                "platform",
                "driver_amount",
                "commission",
            )
        }
    return totals


def _page_query(filters, **overrides):
    data = {
        key: filters[key]
        for key in ("reference", "order_id", "restaurant_id", "currency", "kind")
        if filters[key]
    }
    data.update({key: value for key, value in overrides.items() if value not in (None, "")})
    return urlencode(data)


@core.endpoint(method="GET", access="platform")
@transaction.atomic
def ledger_console(request):
    denial = console_denial(request, "finance")
    if denial is not None:
        return denial

    filters, err = _parse_filters(request.GET)
    if err is not None:
        return core.error(err, 400)

    entries_qs = LedgerEntry.objects.select_related(
        "order", "order__terms_snapshot", "order__clearance", "driver", "actor"
    ).order_by("posted_at", "id")
    if filters["reference"]:
        entries_qs = entries_qs.filter(order__reference=filters["reference"])
    if filters["order_uuid"]:
        entries_qs = entries_qs.filter(order_id=filters["order_uuid"])
    if filters["restaurant_uuid"]:
        entries_qs = entries_qs.filter(order__restaurant_id=filters["restaurant_uuid"])
    if filters["currency"]:
        entries_qs = entries_qs.filter(currency=filters["currency"])
    if filters["kind"]:
        entries_qs = entries_qs.filter(kind=filters["kind"])

    totals = _totals_by_currency(entries_qs)
    page = Paginator(entries_qs, 25).get_page(filters["page"] or 1)
    page_entries = list(page.object_list)

    sale_by_order = {
        entry.order_id: entry for entry in page_entries if entry.kind == LedgerEntryKind.SALE
    }
    missing_sale_ids = [
        entry.order_id for entry in page_entries if entry.order_id not in sale_by_order
    ]
    if missing_sale_ids:
        for sale in LedgerEntry.objects.filter(
            order_id__in=missing_sale_ids, kind=LedgerEntryKind.SALE
        ):
            sale_by_order[sale.order_id] = sale

    serialized_entries = []
    for entry in page_entries:
        try:
            clearance = entry.order.clearance
        except ObjectDoesNotExist:
            clearance = None
        serialized_entries.append(
            serialize_entry(
                entry,
                clearance=clearance,
                sale_entry=sale_by_order.get(entry.order_id),
            )
        )

    held_orders = []
    if not filters["kind"] or filters["kind"] == LedgerEntryKind.SALE:
        held_qs = (
            Order.objects.filter(order_status="delivered")
            .exclude(ledger_entries__kind=LedgerEntryKind.SALE)
            .select_related("terms_snapshot", "clearance", "trip__proof")
            .order_by("-updated_at", "id")
        )
        if filters["reference"]:
            held_qs = held_qs.filter(reference=filters["reference"])
        if filters["order_uuid"]:
            held_qs = held_qs.filter(pk=filters["order_uuid"])
        if filters["restaurant_uuid"]:
            held_qs = held_qs.filter(restaurant_id=filters["restaurant_uuid"])
        if filters["currency"]:
            held_qs = held_qs.filter(currency=filters["currency"])
        held_orders = [serialize_held_order(order) for order in held_qs[:50]]

    if filters["format"] == "json":
        return JsonResponse(
            {
                "entries": serialized_entries,
                "held_orders": held_orders,
                "totals_by_currency": totals,
                "page": page.number,
                "has_next": page.has_next(),
                "has_previous": page.has_previous(),
            }
        )

    locale = 0 if request.identity.language == "en" else 1
    for item in serialized_entries:
        item["kind_label"] = _KIND_LABELS[item["kind"]][locale]
        item["hold_label"] = (
            _HOLD_LABELS.get(item["hold_reason"], (item["hold_reason"], item["hold_reason"]))[
                locale
            ]
            if item["hold_reason"]
            else ""
        )
    for item in held_orders:
        item["hold_label"] = _HOLD_LABELS.get(
            item["hold_reason"], (item["hold_reason"], item["hold_reason"])
        )[locale]

    totals_rows = [{"currency": currency, **amounts} for currency, amounts in totals.items()]
    return render_console(
        request,
        "finance/ledger.html",
        {
            "filters": filters,
            "entries": serialized_entries,
            "held_orders": held_orders,
            "totals_rows": totals_rows,
            "page": page,
            "json_query": _page_query(filters, format="json"),
            "prev_query": _page_query(filters, page=page.previous_page_number())
            if page.has_previous()
            else "",
            "next_query": _page_query(filters, page=page.next_page_number())
            if page.has_next()
            else "",
            "kind_options": [(kind, labels[locale]) for kind, labels in _KIND_LABELS.items()],
        },
    )


@core.endpoint(method="GET", access="platform")
@transaction.atomic
def history(request):
    # The operations timeline includes actor emails and private case notes.
    denial = console_denial(request, "finance")
    if denial is not None and console_denial(request, "provider_reconcile") is not None:
        return denial
    try:
        key = UUID(request.GET.get("order", ""))
    except ValueError:
        return core.error("invalid")
    order = Order.objects.filter(pk=key).first()
    if order is None:
        return core.error("order_not_found", 404)
    payments = PaymentEvent.objects.filter(attempt__order=order).select_related("attempt", "refund")
    return render_console(
        request,
        "finance/history.html",
        {
            "order": order,
            "events": order.events.order_by("created_at", "pk"),
            "payments": payments.order_by("created_at", "pk"),
        },
    )
