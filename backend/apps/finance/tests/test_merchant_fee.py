import pytest

from apps.catalog.tests import conftest
from apps.delivery.tests.test_coverage import area

from .fixtures import (
    TERMS_SETTLEMENT_CHECK_URL,
    approve_terms_via_http,
    finance_staff_client,
    place_order_via_http,
)
from .test_93 import _customer_with_address, _make_priced_item

seeded = conftest.seeded


@pytest.mark.django_db
def test_merchant_keeps_delivery_fee_when_responsible_for_delivery(seeded):
    finance, _, grant = finance_staff_client()
    customer, home = _customer_with_address()
    area(seeded, fee="4.50")
    approve_terms_via_http(
        finance,
        grant,
        seeded,
        delivery_responsibility="fulfillment_mode",
        fee_allocation="delivery_owner",
    )
    placed = place_order_via_http(customer, seeded, _make_priced_item(seeded), address=home)
    assert placed.status_code == 201, placed.content
    snapshot = finance.get(TERMS_SETTLEMENT_CHECK_URL, {"order_id": placed.json()["id"]}).json()[
        "snapshot"
    ]
    assert snapshot["total"] == "104.50"
    assert snapshot["platform_net_amount"] == "10.00"
    assert snapshot["restaurant_net_amount"] == "94.50"
