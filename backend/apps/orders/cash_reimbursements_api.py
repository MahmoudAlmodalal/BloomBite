"""Browser-only JSON API for finance cash reimbursements and eligibility verification."""

import math
from decimal import Decimal

from django.core.exceptions import ObjectDoesNotExist
from django.db import IntegrityError, transaction
from django.db.models import Count, Q, Sum
from django.http import JsonResponse
from django.urls import path

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.finance.ledger import LedgerEntry
from apps.finance.refund_allocations import (
    RefundLineAllocation,
    line_breakdown,
    reserved_line_amounts,
)

from .cash import submit_cash_action
from .cash_models import CashReimbursement
from .models import Order

DEFAULT_PAGE_SIZE = 25
MAX_PAGE_SIZE = 50
MAX_PAGE = 10_000
MAX_QUERY_LENGTH = 120
ZERO = Decimal("0.00")

_ALLOWED_LIST_PARAMS = frozenset({"q", "status", "reference", "claim", "page", "page_size"})
_ALLOWED_STATUSES = frozenset({"", "pending", "failed", "completed"})
_APPROVE_KEYS = frozenset(
    {"grant_id", "action", "reference", "claim", "amount", "reason", "evidence", "line_allocations"}
)
_TRANSITION_KEYS = frozenset({"grant_id", "action", "claim", "revision", "evidence"})
_TRANSITION_ACTIONS = frozenset({"complete", "fail", "retry"})
_ALLOWED_ACTIONS = {
    "pending": ["complete", "fail"],
    "failed": ["retry"],
    "completed": [],
}
_STATUS_LABELS = {
    "pending": ("Pending", "قيد الانتظار"),
    "failed": ("Failed", "تعذّر الدفع"),
    "completed": ("Completed", "مكتمل"),
}


def _money(value: Decimal | None) -> str | None:
    if value is None:
        return None
    return format(Decimal(value).quantize(ZERO), ".2f")


def _status_label(status: str, en: bool) -> str:
    pair = _STATUS_LABELS.get(status, (status, status))
    return pair[0] if en else pair[1]


def _private_json(payload: dict, status: int = 200) -> JsonResponse:
    response = JsonResponse(payload, status=status)
    response["Cache-Control"] = "private, no-store"
    return response


def _parse_int(raw: str, *, default: int, minimum: int, maximum: int) -> int | None:
    if raw == "":
        return default
    if not raw.isascii() or not raw.isdigit() or len(raw) > 9:
        return None
    value = int(raw)
    if value < minimum or value > maximum:
        return None
    return value


def _get_proof(order: Order):
    try:
        return order.trip.proof
    except ObjectDoesNotExist:
        return None


def _order_summary(order: Order, reserved: Decimal) -> dict:
    proof = _get_proof(order)
    collected = proof.cash_collected if proof is not None else None
    if collected is not None and proof.currency == order.currency:
        available = max(ZERO, collected - reserved)
    else:
        available = None
    promotion = order.promotion or {}
    return {
        "id": str(order.pk),
        "reference": order.reference,
        "currency": order.currency,
        "payment_method": order.payment_method,
        "payment_status": order.payment_status,
        "order_status": order.order_status,
        "total": _money(order.total),
        "cash_collected": _money(collected),
        "reserved_amount": _money(reserved),
        "available_amount": _money(available),
        "has_promotion": bool(promotion),
        "promotion_code": promotion.get("code") if isinstance(promotion, dict) and promotion else None,
        "line_count": len(order.lines or []),
    }


def _eligibility_reason(order: Order, reserved: Decimal) -> str | None:
    if order.payment_method != "cash_on_delivery":
        return "not_cash_on_delivery"
    if order.payment_status != "paid":
        return "not_paid"
    proof = _get_proof(order)
    if proof is None or proof.cash_collected is None or proof.cash_collected <= ZERO:
        return "no_cash_collected"
    if proof.currency != order.currency:
        return "currency_mismatch"
    if proof.cash_collected - reserved <= ZERO:
        return "no_available_cash"
    return None


def _ledger_ref_for(item: CashReimbursement) -> str:
    return f"order:{item.order_id}:cash_reimbursement:{item.pk}"


def _serialize_item(
    item: CashReimbursement,
    *,
    en: bool,
    reserved: Decimal,
    line_allocations: list[dict],
    has_ledger_entry: bool,
) -> dict:
    order = item.order
    ledger_ref = _ledger_ref_for(item) if has_ledger_entry else None
    return {
        "id": item.pk,
        "claim": item.claim,
        "amount": _money(item.amount),
        "currency": order.currency,
        "reason": item.reason,
        "status": item.status,
        "status_label": _status_label(item.status, en),
        "revision": item.revision,
        "created_at": item.created_at.isoformat(),
        "order": _order_summary(order, reserved),
        "events": [
            {
                "id": event.pk,
                "status": event.status,
                "status_label": _status_label(event.status, en),
                "actor_id": event.actor_id,
                "actor_email": event.actor.email,
                "evidence": event.evidence,
                "created_at": event.created_at.isoformat(),
            }
            for event in item.events.all()
        ],
        "allowed_actions": list(_ALLOWED_ACTIONS.get(item.status, ())),
        "line_allocations": line_allocations,
        "ledger_entry_reference": ledger_ref,
        "no_transfer_notice": True,
    }


def _load_item_context(items: list[CashReimbursement]):
    if not items:
        return {}, {}, set()
    order_ids = {item.order_id for item in items}
    item_ids = [item.pk for item in items]
    reserved_by_order = {
        row["order_id"]: row["total"] or ZERO
        for row in CashReimbursement.objects.filter(order_id__in=order_ids)
        .values("order_id")
        .annotate(total=Sum("amount"))
    }
    alloc_by_item = {
        row.cash_reimbursement_id: list(row.lines or [])
        for row in RefundLineAllocation.objects.filter(cash_reimbursement_id__in=item_ids)
    }
    candidate_refs = [_ledger_ref_for(item) for item in items if item.status == "completed"]
    posted_refs = (
        set(LedgerEntry.objects.filter(reference__in=candidate_refs).values_list("reference", flat=True))
        if candidate_refs
        else set()
    )
    return reserved_by_order, alloc_by_item, posted_refs


@core.endpoint(method="GET", access="platform")
def list_cash_reimbursements(request):
    """Return bounded, filtered, server-paginated cash reimbursements with actor history."""
    denial = console_denial(request, "finance")
    if denial is not None:
        return denial

    if set(request.GET) - _ALLOWED_LIST_PARAMS:
        return core.error("invalid_query", 400)
    for key in request.GET:
        if len(request.GET.getlist(key)) != 1:
            return core.error("invalid_query", 400)

    raw_q = request.GET.get("q", "")
    if len(raw_q) > MAX_QUERY_LENGTH:
        return core.error("invalid_query", 400)
    query_text = raw_q.strip()

    status_filter = request.GET.get("status", "")
    if status_filter not in _ALLOWED_STATUSES:
        return core.error("invalid_status", 400)

    raw_ref = request.GET.get("reference", "")
    if len(raw_ref) > 24:
        return core.error("invalid_reference", 400)
    ref_filter = raw_ref.strip().upper()

    raw_claim = request.GET.get("claim", "")
    if len(raw_claim) > 64:
        return core.error("invalid_claim", 400)
    claim_filter = raw_claim.strip().upper()

    page = _parse_int(request.GET.get("page", ""), default=1, minimum=1, maximum=MAX_PAGE)
    if page is None:
        return core.error("invalid_page", 400)

    page_size = _parse_int(
        request.GET.get("page_size", ""),
        default=DEFAULT_PAGE_SIZE,
        minimum=1,
        maximum=MAX_PAGE_SIZE,
    )
    if page_size is None:
        return core.error("invalid_page_size", 400)

    qs = CashReimbursement.objects.select_related("order__trip__proof").prefetch_related(
        "events__actor"
    )
    if status_filter:
        qs = qs.filter(status=status_filter)
    if ref_filter:
        qs = qs.filter(order__reference=ref_filter)
    if claim_filter:
        qs = qs.filter(claim=claim_filter)
    if query_text:
        qs = qs.filter(
            Q(claim__icontains=query_text)
            | Q(order__reference__icontains=query_text)
            | Q(reason__icontains=query_text)
        )

    qs = qs.order_by("-created_at", "-pk")
    total_count = qs.count()
    total_pages = math.ceil(total_count / page_size) if total_count > 0 else 0
    offset = (page - 1) * page_size
    rows = list(qs[offset : offset + page_size]) if offset < total_count else []

    reserved_by_order, alloc_by_item, posted_refs = _load_item_context(rows)
    counts = CashReimbursement.objects.aggregate(
        total=Count("pk"),
        pending=Count("pk", filter=Q(status="pending")),
        failed=Count("pk", filter=Q(status="failed")),
        completed=Count("pk", filter=Q(status="completed")),
    )
    en = request.identity.language == "en"
    items = [
        _serialize_item(
            item,
            en=en,
            reserved=reserved_by_order.get(item.order_id, ZERO),
            line_allocations=alloc_by_item.get(item.pk, []),
            has_ledger_entry=_ledger_ref_for(item) in posted_refs,
        )
        for item in rows
    ]
    return _private_json(
        {
            "items": items,
            "page": page,
            "page_size": page_size,
            "total_count": total_count,
            "total_pages": total_pages,
            "has_next": page < total_pages,
            "has_previous": page > 1 and total_pages > 0,
            "summary": {
                "total": counts["total"] or 0,
                "pending": counts["pending"] or 0,
                "failed": counts["failed"] or 0,
                "completed": counts["completed"] or 0,
            },
            "filters": {
                "q": query_text,
                "status": status_filter,
                "reference": ref_filter,
                "claim": claim_filter,
            },
        }
    )


@core.endpoint(method="GET", access="platform")
def cash_reimbursement_eligibility(request):
    """Return read-only cash reimbursement eligibility and balance caps for one order reference."""
    denial = console_denial(request, "finance")
    if denial is not None:
        return denial

    if set(request.GET) != {"reference"} or len(request.GET.getlist("reference")) != 1:
        return core.error("invalid_query", 400)

    raw_ref = request.GET.get("reference", "")
    ref = raw_ref.strip().upper()
    if not ref or len(ref) > 24 or "\x00" in ref:
        return core.error("invalid_reference", 400)

    order = Order.objects.select_related("trip__proof").filter(reference=ref).first()
    if order is None:
        return core.error("order_not_found", 404)

    existing = list(
        CashReimbursement.objects.filter(order=order)
        .annotate(event_count=Count("events"))
        .order_by("-created_at", "-pk")
    )
    reserved = sum((item.amount for item in existing), ZERO)
    reason_code = _eligibility_reason(order, reserved)

    promotion_lines = []
    if order.promotion:
        line_rows, fee_info = line_breakdown(order)
        reserved_lines = reserved_line_amounts(order)
        for row in line_rows:
            idx = row["index"]
            paid = row["paid"]
            already = reserved_lines.get(idx, ZERO)
            promotion_lines.append(
                {
                    "index": idx,
                    "paid": _money(paid),
                    "already_reserved": _money(already),
                    "remaining": _money(max(ZERO, paid - already)),
                }
            )
        if fee_info is not None:
            paid = fee_info["paid"]
            already = reserved_lines.get("fee", ZERO)
            promotion_lines.append(
                {
                    "index": "fee",
                    "paid": _money(paid),
                    "already_reserved": _money(already),
                    "remaining": _money(max(ZERO, paid - already)),
                }
            )

    en = request.identity.language == "en"
    return _private_json(
        {
            "eligible": reason_code is None,
            "reason_code": reason_code,
            "order": _order_summary(order, reserved),
            "existing_reimbursements": [
                {
                    "id": item.pk,
                    "claim": item.claim,
                    "amount": _money(item.amount),
                    "status": item.status,
                    "status_label": _status_label(item.status, en),
                    "revision": item.revision,
                    "reason": item.reason,
                    "created_at": item.created_at.isoformat(),
                    "event_count": item.event_count,
                }
                for item in existing
            ],
            "promotion_lines": promotion_lines,
        }
    )


def _normalize_action_payload(data: dict) -> tuple[dict | None, str | None, str | None]:
    action = data.get("action")
    if not isinstance(action, str):
        return None, None, "invalid_action"
    action = action.strip()
    if action == "approve":
        if set(data) - _APPROVE_KEYS or not (
            {"grant_id", "action", "reference", "claim", "amount", "reason", "evidence"}
            <= set(data)
        ):
            return None, None, "invalid_payload"
        for field in ("reference", "claim", "amount", "reason", "evidence"):
            if not isinstance(data.get(field), str):
                return None, None, "invalid_payload"
        line_allocations = data.get("line_allocations")
        if line_allocations is not None and not isinstance(line_allocations, str):
            return None, None, "invalid_payload"
        claim = data["claim"].strip().upper()
        payload = {
            "grant_id": data["grant_id"],
            "action": "approve",
            "reference": data["reference"].strip().upper(),
            "claim": claim,
            "amount": data["amount"].strip(),
            "reason": data["reason"],
            "evidence": data["evidence"],
        }
        if line_allocations is not None:
            payload["line_allocations"] = line_allocations
        return payload, claim, None

    if action in _TRANSITION_ACTIONS:
        if set(data) != _TRANSITION_KEYS:
            return None, None, "invalid_payload"
        if not isinstance(data.get("claim"), str) or not isinstance(data.get("evidence"), str):
            return None, None, "invalid_payload"
        revision = data.get("revision")
        if isinstance(revision, bool) or not isinstance(revision, int) or revision < 1:
            return None, None, "invalid_payload"
        claim = data["claim"].strip().upper()
        return (
            {
                "grant_id": data["grant_id"],
                "action": action,
                "claim": claim,
                "revision": str(revision),
                "evidence": data["evidence"],
            },
            claim,
            None,
        )

    return None, None, "invalid_action"


@core.endpoint(method="POST", access="platform")
@transaction.atomic
def submit_cash_reimbursement_action(request):
    """Apply an authorized finance cash reimbursement action via the existing domain service."""
    denial = console_denial(request, "finance")
    if denial is not None:
        return denial

    if request.content_type != "application/json":
        return core.error("invalid_payload", 400)

    payload, claim, err = _normalize_action_payload(request.data)
    if err is not None:
        return core.error(err, 400)

    try:
        with transaction.atomic():
            status = submit_cash_action(payload, request.identity)
    except IntegrityError:
        status = 409

    if status == 400:
        return core.error("invalid", 400)
    if status == 409:
        return core.error("conflict", 409)

    item = (
        CashReimbursement.objects.select_related("order__trip__proof")
        .prefetch_related("events__actor")
        .get(claim=claim)
    )
    reserved_by_order, alloc_by_item, posted_refs = _load_item_context([item])
    en = request.identity.language == "en"
    return _private_json(
        {
            "item": _serialize_item(
                item,
                en=en,
                reserved=reserved_by_order.get(item.order_id, ZERO),
                line_allocations=alloc_by_item.get(item.pk, []),
                has_ledger_entry=_ledger_ref_for(item) in posted_refs,
            ),
            "action": payload["action"],
            "message_code": "recorded",
            "no_transfer_notice": True,
        }
    )


urlpatterns = [
    path("staff/cash-reimbursements", list_cash_reimbursements),
    path("staff/cash-reimbursements/eligibility", cash_reimbursement_eligibility),
    path("staff/cash-reimbursements/actions", submit_cash_reimbursement_action),
]
