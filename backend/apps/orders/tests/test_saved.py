from django.test import Client

from apps.accounts.tests.test_addresses import create, post
from apps.orders.tests import test_hosted
from apps.orders.tests.test_kitchen_queue import _make_user, _native_session
from apps.orders.tests.test_placement import CART, ORDERS, QUOTE, REVIEW

devices = test_hosted.devices
seeded = test_hosted.seeded
checkout = test_hosted.checkout
simulator = test_hosted.simulator
payment = test_hosted.payment
METHODS = "/api/v1/account/payment-methods"


def test_saving_unavailable_by_default(devices):
    assert devices[0].get(METHODS).json() == {"supported": False, "methods": []}


def test_no_saved_instruments_when_currency_is_unconfigured(devices, simulator, settings):
    settings.PAYMENT_CURRENCY = ""
    assert devices[0].get(METHODS).json() == {"supported": False, "methods": []}


def test_save_after_success_then_remove_across_devices(devices, payment):
    web, phone = devices
    phone.handler.enforce_csrf_checks = True
    assert phone.get(METHODS).json() == {"supported": True, "methods": []}
    order = post(web, ORDERS, save_method=True, **payment).json()
    assert not phone.get(METHODS).json()["methods"]
    assert (
        Client().post(order["payment_url"] + "/session", {"action": "approve"}, content_type="application/json").status_code
        == 200
    )
    (method,) = phone.get(METHODS).json()["methods"]
    assert method == {"id": method["id"], "masked_reference": "•••• 4242"}
    browser = Client(enforce_csrf_checks=True)
    browser.cookies = web.cookies
    assert browser.delete(f"{METHODS}/{method['id']}").status_code == 403
    endpoint = f"{ORDERS}/{order['id']}/payment"
    assert post(browser, endpoint).status_code == 403
    assert post(phone, endpoint).status_code == 200
    assert phone.delete(f"{METHODS}/{method['id']}").status_code == 204
    assert not web.get(METHODS).json()["methods"]


def test_only_owner_may_reuse_or_delete_a_current_reference(devices, checkout, payment):
    web, phone = devices
    first = post(web, ORDERS, save_method=True, **payment).json()
    Client().post(first["payment_url"] + "/session", {"action": "approve"}, content_type="application/json")
    (method,) = phone.get(METHODS).json()["methods"]
    key = method["id"]
    other = _make_user("other@example.test")
    grant = other.grants.create(role="customer")
    client, auth = _native_session(other, grant)
    assert client.get(METHODS, **auth).json()["methods"] == []
    assert client.delete(f"{METHODS}/{key}", **auth).status_code == 404
    assert client.get(f"{ORDERS}/{first['id']}", **auth).status_code == 404
    assert client.post(f"{ORDERS}/{first['id']}/payment", {}, **auth).status_code == 404

    quote, _, _, home = checkout
    line = {
        "restaurant_id": quote["restaurant_id"],
        "item_id": quote["lines"][0]["item_id"],
        "quantity": 1,
        "selections": quote["lines"][0]["selections"],
    }
    client.defaults.update(auth)
    (address,) = create(client)
    assert post(client, CART, revision=0, mutation_id="first", lines=[line]).status_code == 200
    foreign_quote = post(
        client, QUOTE, revision=1, address_id=address["id"], address_revision=address["revision"]
    ).json()
    reviewed = post(client, REVIEW, quote_id=foreign_quote["quote_id"]).json()
    denied = post(
        client,
        ORDERS,
        quote_id=reviewed["quote_id"],
        payment_method="electronic",
        submission_key="not-mine",
        saved_method_id=key,
    )
    assert denied.status_code == 409
    assert client.get(ORDERS).json()["orders"] == []
    assert post(web, CART, revision=2, mutation_id="again", lines=[line]).status_code == 200
    next_quote = post(
        web, QUOTE, revision=3, address_id=home["id"], address_revision=home["revision"]
    ).json()
    review = post(web, REVIEW, quote_id=next_quote["quote_id"]).json()
    second = post(
        web,
        ORDERS,
        quote_id=review["quote_id"],
        payment_method="electronic",
        submission_key="subsequent",
        saved_method_id=key,
    ).json()
    url = second["payment_url"]
    assert Client().get(url + "/session").json()["masked_reference"] == "•••• 4242"
    retry = f"{ORDERS}/{second['id']}/payment"
    assert web.delete(f"{METHODS}/{key}").status_code == 204
    assert post(web, retry).json()["order"]["payment_status"] == "failed"
    assert Client().post(url + "/session", {"action": "approve"}, content_type="application/json").status_code == 409
    result = post(
        phone, retry, payment_method="electronic", submission_key="old", saved_method_id=key
    )
    assert result.status_code in (400, 409)
    assert post(web, retry).json()["order"]["payment_status"] == "failed"
