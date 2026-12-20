"""Affected-line refund allocations and support/finance promotion audit endpoint."""

import json
import re
from decimal import Decimal
from uuid import UUID

from django.core.exceptions import ObjectDoesNotExist
from django.db import models
from django.http import JsonResponse
from django.urls import path

from apps.accounts import core
from apps.accounts.console import console_denial
from apps.orders.models import Order

from .terms import TWO_PLACES, ZERO, round_money

_AMOUNT_RE = re.compile(r"^\d{1,8}(?:\.\d{1,2})?$")


class RefundLineAllocation(models.Model):
    """Stores affected order line amounts for a refund or cash reimbursement."""

    order = models.ForeignKey(
        "orders.Order",
        on_delete=models.PROTECT,
        related_name="refund_line_allocations",
    )
    refund = models.OneToOneField(
        "orders.Refund",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="line_allocation",
    )
    cash_reimbursement = models.OneToOneField(
        "orders.CashReimbursement",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="line_allocation",
    )
    lines = models.JSONField(default=list)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = (
            models.CheckConstraint(
                condition=(
                    models.Q(refund__isnull=False, cash_reimbursement__isnull=True)
                    | models.Q(refund__isnull=True, cash_reimbursement__isnull=False)
                ),
                name="refund_line_alloc_one_target",
            ),
        )

    def __str__(self):
        return f"RefundLineAllocation(order={self.order_id})"


def _money_str(value: Decimal) -> str:
    return format(value.quantize(TWO_PLACES), ".2f")


def _to_cents(value: Decimal) -> int:
    return int(value.quantize(TWO_PLACES) * 100)


def _apportion_cents(total_cents: int, weights: list[int]) -> list[int]:
    weight_sum = sum(weights)
    if total_cents == 0 or weight_sum <= 0:
        return [0] * len(weights)
    sign = -1 if total_cents < 0 else 1
    abs_total = abs(total_cents)
    quotients = []
    remainders = []
    for idx, weight in enumerate(weights):
        q, r = divmod(abs_total * weight, weight_sum)
        quotients.append(q)
        remainders.append((r, -idx, idx))
    shortfall = abs_total - sum(quotients)
    remainders.sort(reverse=True)
    for _, _, idx in remainders[:shortfall]:
        quotients[idx] += 1
    return [sign * q for q in quotients]


def line_breakdown(order, snapshot=None):
    """Return frozen per-line gross, discount, net paid, and party shares."""
    lines = order.lines or []
    promo_allocs = (order.promotion or {}).get("allocations") or []
    has_promo = len(promo_allocs) == len(lines)

    raw = []
    for idx, line in enumerate(lines):
        gross = Decimal(str(line["amount"])).quantize(TWO_PLACES)
        if has_promo:
            alloc = promo_allocs[idx]
            disc = Decimal(str(alloc["discount"])).quantize(TWO_PLACES)
            disc_plat = Decimal(str(alloc["platform"])).quantize(TWO_PLACES)
            disc_rest = Decimal(str(alloc["restaurant"])).quantize(TWO_PLACES)
        else:
            disc = disc_plat = disc_rest = ZERO
        raw.append((idx, gross, disc, disc_plat, disc_rest))

    if snapshot is None:
        try:
            snapshot = order.terms_snapshot
        except ObjectDoesNotExist:
            snapshot = None

    if snapshot is not None and snapshot.settlement_eligible:
        basis = snapshot.commission_basis
        fee = snapshot.fee or ZERO
        comm_total_cents = _to_cents(snapshot.platform_commission or ZERO)
        if basis == "net_merchandise":
            weights = [max(0, _to_cents(gross - dr)) for _, gross, _, _, dr in raw]
            comm_cents = _apportion_cents(comm_total_cents, weights)
            fee_comm = ZERO
        elif basis == "subtotal_plus_fee":
            weights = [_to_cents(gross) for _, gross, _, _, _ in raw] + [_to_cents(fee)]
            apportioned = _apportion_cents(comm_total_cents, weights)
            comm_cents = apportioned[:-1]
            fee_comm = Decimal(apportioned[-1]) / Decimal(100)
        else:
            weights = [_to_cents(gross) for _, gross, _, _, _ in raw]
            comm_cents = _apportion_cents(comm_total_cents, weights)
            fee_comm = ZERO
        fee_info = {
            "paid": fee.quantize(TWO_PLACES),
            "restaurant": ((snapshot.fee_restaurant_amount or ZERO) - fee_comm).quantize(
                TWO_PLACES
            ),
            "platform": ((snapshot.fee_platform_amount or ZERO) + fee_comm).quantize(TWO_PLACES),
            "driver_amount": (snapshot.fee_driver_amount or ZERO).quantize(TWO_PLACES),
            "commission": fee_comm.quantize(TWO_PLACES),
        }
    else:
        comm_cents = [0] * len(raw)
        fee_info = None

    result = []
    for (idx, gross, disc, disc_plat, disc_rest), c_cents in zip(raw, comm_cents, strict=True):
        comm = (Decimal(c_cents) / Decimal(100)).quantize(TWO_PLACES)
        paid = (gross - disc).quantize(TWO_PLACES)
        plat = (comm - disc_plat).quantize(TWO_PLACES)
        rest = (gross - disc_rest - comm).quantize(TWO_PLACES)
        result.append(
            {
                "index": idx,
                "gross": gross,
                "discount": disc,
                "discount_platform": disc_plat,
                "discount_restaurant": disc_rest,
                "paid": paid,
                "commission": comm,
                "platform": plat,
                "restaurant": rest,
                "driver_amount": ZERO,
            }
        )
    return result, fee_info


def _parse_amount(raw):
    if not isinstance(raw, str):
        return None
    text = raw.strip()
    if not _AMOUNT_RE.fullmatch(text):
        return None
    value = Decimal(text).quantize(TWO_PLACES)
    return value if value > ZERO else None


def reserved_line_amounts(order, *, exclude_refund_id=None, exclude_cash_id=None):
    """Return cumulative amount already reserved per line index (including 'fee')."""
    qs = RefundLineAllocation.objects.filter(order=order)
    if exclude_refund_id is not None:
        qs = qs.exclude(refund_id=exclude_refund_id)
    if exclude_cash_id is not None:
        qs = qs.exclude(cash_reimbursement_id=exclude_cash_id)
    totals = {}
    for row in qs:
        for item in row.lines or []:
            key = item["index"]
            totals[key] = totals.get(key, ZERO) + Decimal(str(item["amount"])).quantize(TWO_PLACES)
    return totals


def parse_line_allocations(raw, order, total_amount, *, retry=None):
    """Parse and validate optional line_allocations JSON string against order line net caps.

    Returns ``(normalized_list_or_None, error_code_or_None)``.
    """
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        if order.promotion and total_amount != order.total:
            return None, "invalid_line_allocations"
        return None, None
    if not isinstance(raw, str) or len(raw) > 2000 or not order.promotion:
        return None, "invalid_line_allocations"
    text = raw.strip()
    try:
        parsed = json.loads(text)
    except (ValueError, RecursionError):
        return None, "invalid_line_allocations"
    if not isinstance(parsed, list) or not parsed:
        return None, "invalid_line_allocations"

    line_rows, fee_info = line_breakdown(order)
    reserved = reserved_line_amounts(order, exclude_refund_id=retry)
    seen = set()
    normalized = []
    running_total = ZERO

    for item in parsed:
        if not isinstance(item, dict) or set(item) != {"index", "amount"}:
            return None, "invalid_line_allocations"
        idx = item["index"]
        amount = _parse_amount(item["amount"])
        if amount is None:
            return None, "invalid_line_allocations"
        if idx == "fee" and fee_info is not None:
            cap = fee_info["paid"]
        elif isinstance(idx, int) and not isinstance(idx, bool) and 0 <= idx < len(line_rows):
            cap = line_rows[idx]["paid"]
        else:
            return None, "invalid_line_allocations"
        if idx in seen:
            return None, "invalid_line_allocations"
        seen.add(idx)
        if reserved.get(idx, ZERO) + amount > cap:
            return None, "excess_line_refund"
        running_total += amount
        normalized.append({"index": idx, "amount": _money_str(amount)})

    if running_total != Decimal(total_amount).quantize(TWO_PLACES):
        return None, "line_allocation_mismatch"
    return normalized, None


def _cumulative_target(info, amt, rounding_policy):
    paid = info["paid"]
    if amt <= ZERO:
        return ZERO, ZERO, ZERO, ZERO
    if amt >= paid:
        return info["restaurant"], info["platform"], info["driver_amount"], info["commission"]
    t_comm = round_money(info["commission"] * amt / paid, rounding_policy)
    t_drv = round_money(info["driver_amount"] * amt / paid, rounding_policy)
    if "discount_platform" in info:
        t_plat = t_comm - round_money(info["discount_platform"] * amt / paid, rounding_policy)
    else:
        t_plat = round_money(info["platform"] * amt / paid, rounding_policy)
    t_rest = amt - t_plat - t_drv
    return t_rest, t_plat, t_drv, t_comm


def compute_line_refund_delta(order, snapshot, target_lines, *, prior_lines_list, rounding_policy):
    """Compute exact (restaurant, platform, driver, commission) reversal deltas for affected lines."""
    line_rows, fee_info = line_breakdown(order, snapshot=snapshot)
    info_by_key = {row["index"]: row for row in line_rows}
    if fee_info is not None:
        info_by_key["fee"] = fee_info

    prev_by_key = {}
    for prev_lines in prior_lines_list:
        for item in prev_lines or []:
            key = item["index"]
            prev_by_key[key] = prev_by_key.get(key, ZERO) + Decimal(str(item["amount"])).quantize(
                TWO_PLACES
            )

    delta_rest = ZERO
    delta_plat = ZERO
    delta_drv = ZERO
    delta_comm = ZERO
    for item in target_lines:
        key = item["index"]
        amt = Decimal(str(item["amount"])).quantize(TWO_PLACES)
        info = info_by_key[key]
        prev_amt = prev_by_key.get(key, ZERO)
        p_rest, p_plat, p_drv, p_comm = _cumulative_target(info, prev_amt, rounding_policy)
        n_rest, n_plat, n_drv, n_comm = _cumulative_target(info, prev_amt + amt, rounding_policy)
        delta_rest += n_rest - p_rest
        delta_plat += n_plat - p_plat
        delta_drv += n_drv - p_drv
        delta_comm += n_comm - p_comm
    return delta_rest, delta_plat, delta_drv, delta_comm


def _serialize_refund_allocation(alloc):
    target_kind = "electronic" if alloc.refund_id is not None else "cash"
    target_id = str(alloc.refund_id or alloc.cash_reimbursement_id)
    return {
        "kind": target_kind,
        "target_id": target_id,
        "lines": alloc.lines,
        "created_at": alloc.created_at.isoformat(),
    }


@core.endpoint(method="GET", access="platform")
def promotion_order_detail(request):
    """Read-only order promotion and allocation lookup for authorized support and finance staff."""
    denial = console_denial(request, "finance")
    if denial is not None and console_denial(request, "support") is not None:
        return denial

    raw_order_id = request.GET.get("order_id", "").strip()
    raw_ref = request.GET.get("reference", "").strip().upper()
    if raw_order_id:
        try:
            order_id = UUID(raw_order_id)
        except ValueError:
            return core.error("invalid_order_id", 400)
        order = Order.objects.select_related("terms_snapshot").filter(pk=order_id).first()
    elif raw_ref:
        if len(raw_ref) > 24 or "\x00" in raw_ref:
            return core.error("invalid_reference", 400)
        order = Order.objects.select_related("terms_snapshot").filter(reference=raw_ref).first()
    else:
        return core.error("invalid", 400)

    if order is None:
        return core.error("order_not_found", 404)

    try:
        snapshot = order.terms_snapshot
    except ObjectDoesNotExist:
        snapshot = None

    promotion = order.promotion or {}
    promo_allocs = promotion.get("allocations") or []
    lines_out = []
    for idx, line in enumerate(order.lines or []):
        entry = {
            "index": idx,
            "restaurant_id": line.get("restaurant_id"),
            "item_id": line.get("item_id"),
            "quantity": line.get("quantity"),
            "amount": line.get("amount"),
        }
        if idx < len(promo_allocs):
            entry["allocation"] = promo_allocs[idx]
        lines_out.append(entry)

    allocs = RefundLineAllocation.objects.filter(order=order).order_by("created_at", "pk")
    return JsonResponse(
        {
            "order_id": str(order.pk),
            "reference": order.reference,
            "restaurant_id": str(order.restaurant_id),
            "currency": order.currency,
            "subtotal": _money_str(order.subtotal),
            "fee": _money_str(order.fee),
            "discount": _money_str(order.discount),
            "total": _money_str(order.total),
            "promotion_code": promotion.get("code") if promotion else None,
            "promotion": promotion,
            "discount_funding": snapshot.discount_funding if snapshot else None,
            "discount_platform_share_percent": (
                format(snapshot.discount_platform_share_percent, ".4f")
                if snapshot and snapshot.discount_platform_share_percent is not None
                else None
            ),
            "discount_platform_amount": (
                _money_str(snapshot.discount_platform_amount)
                if snapshot and snapshot.discount_platform_amount is not None
                else None
            ),
            "discount_restaurant_amount": (
                _money_str(snapshot.discount_restaurant_amount)
                if snapshot and snapshot.discount_restaurant_amount is not None
                else None
            ),
            "lines": lines_out,
            "refund_allocations": [_serialize_refund_allocation(a) for a in allocs],
        }
    )


urlpatterns = [path("staff/console/promotions/orders", promotion_order_detail)]
