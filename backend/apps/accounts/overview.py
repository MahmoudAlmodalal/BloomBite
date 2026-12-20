"""Permission-aware platform admin overview endpoint (JSON-only, browser-only)."""

from django.http import JsonResponse
from django.urls import path

from apps.delivery.models import fleet_enabled

from . import core
from .rollout import active_rollout_groups


def _sections_for_grant(grant, *, operations: bool, platform_dispatch: bool) -> list[dict[str, str]]:
    """Return authorized platform sections in canonical navigation order."""
    can_manage = bool(grant.can_manage)
    support = bool(grant.support)
    finance = bool(grant.finance)

    candidates = (
        (
            operations,
            "restaurants",
            "onboarding",
            "/admin/restaurants",
            "/api/v1/staff/console",
        ),
        (
            operations,
            "orders",
            "orders",
            "/admin/orders",
            "/api/v1/staff/console/orders",
        ),
        (
            operations,
            "drivers",
            "delivery",
            "/admin/drivers",
            "/api/v1/staff/console/drivers",
        ),
        (
            platform_dispatch,
            "dispatch",
            "delivery",
            "/admin/delivery",
            "/api/v1/staff/console/dispatch",
        ),
        (
            operations,
            "promotions",
            "promotions",
            "/admin/promotions",
            "/api/v1/staff/console/promotions",
        ),
        (
            operations,
            "banners",
            "promotions",
            "/admin/banners",
            "/api/v1/staff/console/banners",
        ),
        (
            support or operations,
            "payments",
            "payments_ops",
            "/admin/payments",
            "/api/v1/staff/console/payments",
        ),
        (
            finance,
            "adjustments",
            "finance_core",
            "/admin/finance/adjustments",
            "/api/v1/staff/console/adjustments",
        ),
        (
            finance,
            "terms",
            "finance_core",
            "/admin/finance/terms",
            "/api/v1/staff/console/terms",
        ),
        (
            finance,
            "ledger",
            "finance_core",
            "/admin/finance/ledger",
            "/api/v1/staff/console/ledger",
        ),
        (
            finance or bool(grant.provider_reconcile),
            "finance_history",
            "finance_core",
            "/admin/finance/history",
            "/api/v1/staff/console/finance-history",
        ),
        (
            finance,
            "refunds",
            "payments_ops",
            "/admin/refunds",
            "/api/v1/staff/console/refunds",
        ),
        (
            finance,
            "cash_reimbursements",
            "payments_ops",
            "/admin/cash-reimbursements",
            "/api/v1/staff/console/cash-reimbursements",
        ),
        (
            finance,
            "finance_refunds",
            "support",
            "/admin/support/finance-refunds",
            "/api/v1/staff/console/finance-refunds",
        ),
        (
            bool(grant.cashier),
            "handovers",
            "finance_reconcile",
            "/admin/finance/reconcile/handovers",
            "/api/v1/staff/console/handovers",
        ),
        (
            bool(grant.provider_reconcile),
            "provider",
            "finance_reconcile",
            "/admin/finance/reconcile/provider",
            "/api/v1/staff/console/provider",
        ),
        (
            bool(grant.settlement_prepare or grant.settlement_review),
            "batches",
            "finance_settlement",
            "/admin/finance/settlements/batches",
            "/api/v1/staff/console/batches",
        ),
        (
            bool(grant.payout_record or grant.payout_reconcile),
            "payouts",
            "finance_settlement",
            "/admin/finance/settlements/payouts",
            "/api/v1/staff/console/payouts",
        ),
        (
            can_manage,
            "staff",
            "platform_admin",
            "/admin/staff",
            "/api/v1/staff/console/admin",
        ),
        (
            can_manage,
            "audit",
            "platform_admin",
            "/admin/audit",
            "/api/v1/staff/console/audit",
        ),
        (
            can_manage,
            "performance",
            "finance_reports",
            "/admin/finance/reports",
            "/api/v1/staff/console/performance",
        ),
        (
            support,
            "customers",
            "platform_admin",
            "/admin/customers",
            "/api/v1/staff/console/support",
        ),
        (
            support,
            "cases",
            "support",
            "/admin/support",
            "/api/v1/staff/console/cases",
        ),
        (
            support,
            "review_reports",
            "reports",
            "/admin/reports",
            "/api/v1/staff/console/review-reports",
        ),
        (
            support,
            "support_refunds",
            "support",
            "/admin/support/refunds",
            "/api/v1/staff/console/support-refunds",
        ),
    )

    return [
        {
            "key": key,
            "group": group,
            "href": href,
            "legacy_href": legacy_href,
        }
        for allowed, key, group, href, legacy_href in candidates
        if allowed
    ]


@core.endpoint(method="GET", access="platform")
def staff_overview(request):
    """Return authorized platform sections, capabilities, and active rollout groups."""
    session = request.login_session
    if session.native or not session.mfa_verified:
        return core.error("forbidden", 403)
    grant = session.grant
    can_manage = bool(grant.can_manage)
    operations = bool(grant.can_manage or grant.operations)
    support = bool(grant.support)
    finance = bool(grant.finance)
    platform_dispatch_enabled = bool(fleet_enabled("platform"))
    platform_dispatch = operations and platform_dispatch_enabled

    response = JsonResponse(
        {
            "rollout_groups": sorted(active_rollout_groups()),
            "platform_dispatch_enabled": platform_dispatch_enabled,
            "capabilities": {
                "can_manage": can_manage,
                "operations": operations,
                "support": support,
                "finance": finance,
                "platform_dispatch": platform_dispatch,
            },
            "sections": _sections_for_grant(
                grant,
                operations=operations,
                platform_dispatch=platform_dispatch,
            ),
        }
    )
    response["Cache-Control"] = "private, no-store"
    return response


urlpatterns = [
    path("staff/overview", staff_overview),
]
