from apps.accounts.tests.test_addresses import post
from apps.orders.tests import test_hosted
from apps.orders.tests.test_placement import CART, ORDERS

devices = test_hosted.devices
seeded = test_hosted.seeded
checkout = test_hosted.checkout
simulator = test_hosted.simulator
payment = test_hosted.payment


def test_unresolved_checkout_cannot_be_reordered(devices, payment):
    web, phone = devices
    order = post(web, ORDERS, **payment).json()
    assert post(phone, f"{ORDERS}/{order['id']}/reorder").status_code == 409
    assert phone.get(CART).json()["lines"] == []
