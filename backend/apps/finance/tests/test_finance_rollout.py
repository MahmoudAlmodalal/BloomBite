"""Authorized financial bookmarks retain context through cutover and rollback."""

import pytest
from django.test import Client

from apps.catalog.tests import conftest
from apps.finance.tests.fixtures import (
    approve_terms_via_http,
    finance_staff_client,
    staff_cookie_client,
)
from apps.finance.tests.journeys import deliver_order_via_http, use_fast_hasher

pytestmark = pytest.mark.django_db
seeded = conftest.seeded
ROOT = "/api/v1/staff/console/"


def test_terms_bookmark_keeps_the_order_filter_without_forwarding_grant(settings):
    use_fast_hasher(settings)
    client, _, grant = finance_staff_client()
    settings.DASHBOARD_ROLLOUT_GROUPS = "finance_core"
    response = client.get(ROOT + "terms", {"reference": "BB-12AB34CD", "grant_id": grant.pk})
    assert response.status_code == 302
    assert response["Location"] == "/admin/finance/terms?reference=BB-12AB34CD"


@pytest.mark.parametrize(
    "group,permission,route,destination,query",
    [
        ("payments_ops", "operations", "payments", "payments", "reference=BB-12AB34CD&page=2"),
        ("finance_core", "finance", "terms", "finance/terms", "reference=BB-12AB34CD"),
        ("finance_core", "finance", "ledger", "finance/ledger", "currency=ILS"),
        ("finance_core", "finance", "adjustments", "finance/adjustments", "currency=ILS"),
        (
            "finance_reconcile",
            "cashier",
            "handovers",
            "finance/reconcile/handovers",
            "currency=ILS",
        ),
        (
            "finance_reconcile",
            "provider_reconcile",
            "provider",
            "finance/reconcile/provider",
            "currency=ILS",
        ),
        ("finance_reports", "can_manage", "performance", "finance/reports", "currency=ILS"),
    ],
)
def test_legacy_financial_bookmarks(settings, group, permission, route, destination, query):
    use_fast_hasher(settings)
    settings.DASHBOARD_ROLLOUT_GROUPS = group
    client, _, _ = staff_cookie_client("reviewer@example.test", **{permission: True})
    url = f"{ROOT}{route}?{query}"
    assert Client().get(url).status_code == 401
    redirect = client.get(url)
    assert redirect.status_code == 302
    assert redirect["Location"] == f"/admin/{destination}?{query}"
    assert "no-store" in redirect["Cache-Control"]
    fallback = client.get(url + "&legacy=1")
    assert fallback.status_code == 302
    assert fallback["Location"] == f"/admin/{destination}?{query}"
    assert "no-store" in fallback["Cache-Control"]
    retired = client.post(url, {})
    assert retired.status_code in (400, 403, 405, 410)
    if retired.status_code == 410:
        assert retired.json() == {"error": "legacy_html_retired"}
        assert "no-store" in retired["Cache-Control"]
    if route not in ("payments", "terms"):
        data = client.get(url + "&format=json")
        assert data.status_code == 200
        assert data["Content-Type"] == "application/json"
    settings.DASHBOARD_ROLLOUT_GROUPS = ""
    disabled = client.get(url)
    assert disabled.status_code == 302
    assert disabled["Location"] == f"/admin/{destination}?{query}"


def test_history_uses_the_same_order_on_cutover_and_fallback(settings, seeded):
    use_fast_hasher(settings)
    settings.DASHBOARD_ROLLOUT_GROUPS = "finance_core"
    client, _, grant = finance_staff_client()
    approve_terms_via_http(client, grant, seeded)
    order = deliver_order_via_http(settings, seeded)["order"]
    query = {"order": order["id"]}
    url = ROOT + "finance-history"
    assert Client().get(url, query).status_code == 401
    assert client.get(url, query)["Location"] == f"/admin/finance/history?order={order['id']}"
    fallback = client.get(url, {**query, "legacy": "1"})
    assert fallback.status_code == 302
    assert fallback["Location"] == f"/admin/finance/history?order={order['id']}"
    assert "no-store" in fallback["Cache-Control"]
    data = client.get("/api/v1/staff/finance-history", query)
    assert data.status_code == 200
    assert order["reference"] in data.content.decode()
    assert client.post(url, query).status_code == 405
