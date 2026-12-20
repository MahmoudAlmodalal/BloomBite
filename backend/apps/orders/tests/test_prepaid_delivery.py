import pytest

from apps.orders.tests import test_delivery
from apps.orders.tests.test_delivery import collect, deliver, inbox

assigned = test_delivery.assigned
dispatch = test_delivery.dispatch
ready = test_delivery.ready
receipt = test_delivery.receipt


@pytest.mark.django_db
@pytest.mark.parametrize("status", ["partially_refunded", "refunded"])
def test_delivery_preserves_refunds(dispatch, assigned, ready, receipt, status):
    order = dispatch[0].order
    order.payment_method = "electronic"
    order.payment_status = status
    order.save(update_fields=["payment_method", "payment_status"])
    assert collect(*assigned, ready[2]).status_code == 200
    assert inbox(assigned[0])[0]["prepaid"]
    assert deliver(*assigned, receipt()["delivery_code"]).status_code == 200
    assert receipt()["payment_status"] == status
