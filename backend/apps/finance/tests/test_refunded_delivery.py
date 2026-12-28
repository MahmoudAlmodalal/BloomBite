import pytest

from apps.catalog.tests import conftest

from .fixtures import approve_terms_via_http, finance_staff_client, post_json
from .journeys import (
    DRIVER_COMPLETE_URL,
    LEDGER_CONSOLE_URL,
    deliver_order_via_http,
    use_fast_hasher,
)

seeded = conftest.seeded


@pytest.mark.django_db
def test_prepaid_partial_refund_before_handoff_reduces_earnings_only_at_delivery(settings, seeded):
    use_fast_hasher(settings)
    finance, _, grant = finance_staff_client()
    approve_terms_via_http(finance, grant, seeded)
    trip = deliver_order_via_http(settings, seeded, payment_method="electronic", complete=False)
    query = {"reference": trip["order"]["reference"], "format": "json"}
    result = post_json(
        finance,
        "/api/v1/staff/refunds/issue",
        {
            "grant_id": grant.pk,
            "reference": query["reference"],
            "claim": "EARLY-1",
            "amount": "20.00",
            "reason": "Missing item",
            "evidence": "Ticket-123",
        },
    )
    assert result.status_code == 200
    assert finance.get(LEDGER_CONSOLE_URL, query).json()["entries"] == []
    for _ in range(2):
        response = post_json(
            trip["driver_client"],
            DRIVER_COMPLETE_URL,
            {
                "grant_id": trip["driver"].grant_id,
                "offer_id": trip["offer_id"],
                "code": trip["delivery_code"],
            },
        )
        assert response.status_code == 200
    ledger = finance.get(LEDGER_CONSOLE_URL, query).json()
    assert [e["kind"] for e in ledger["entries"]] == ["sale", "refund"]
    totals = ledger["totals_by_currency"]["ILS"]
    assert totals["processor"] == "80.00"
    assert totals["restaurant"] == "72.00"
    assert totals["platform"] == "8.00"
