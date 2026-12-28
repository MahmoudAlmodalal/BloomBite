from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier

import pytest
from django.core.management import call_command
from django.db import connections
from django.test import Client
from django.utils import timezone

from apps.accounts.tests.test_addresses import create, post
from apps.cart.tests import test_coupons as coupons
from apps.orders.models import Order
from apps.orders.tests import test_placement
from apps.promotions.tests.support import login, make_user, workspace_client

devices = coupons.devices
checkout = coupons.checkout
seeded = coupons.seeded
simulator = test_placement.simulator
ORDERS = "/api/v1/account/orders"
KITCHEN = "/api/v1/workspace/orders"


def test_expiry_sweep_releases_campaign_budget_once(devices, checkout, settings):
    settings.PROMOTIONS_ENABLED = True
    settings.CASH_ON_DELIVERY_ENABLED = True
    web, _ = devices
    reference, item, _, customer = checkout
    restaurant = item.section.restaurant
    kitchen, _, grant = workspace_client(restaurant=restaurant)
    coupons._make_campaign(restaurant, customer, budget="10.00")
    quote = post(web, coupons.QUOTE, **reference, coupon_code="SAVE10").json()
    token = post(web, coupons.REVIEW, quote_id=quote["quote_id"]).json()["quote_id"]
    order = post(
        web, ORDERS, quote_id=token, payment_method="cash_on_delivery", submission_key="expires"
    ).json()

    def report():
        return kitchen.get("/api/v1/workspace/promotions/usage", {"grant_id": grant.pk}).json()[
            "campaigns"
        ][0]

    assert report()["remaining_budget"] == "0.00"
    Order.objects.filter(pk=order["id"]).update(
        acceptance_deadline_at=timezone.now() - timedelta(seconds=1)
    )
    for _ in range(2):
        call_command("expire_orders")
        assert report()["remaining_budget"] == "10.00"
        assert report()["reserved_count"] == 0
    assert web.get(f"{ORDERS}/{order['id']}").json()["order_status"] == "expired"


def test_payment_decline_releases_hold_and_retry_reserves_again(
    devices, checkout, settings, simulator
):
    settings.PROMOTIONS_ENABLED = True
    settings.CASH_ON_DELIVERY_ENABLED = True
    web, _ = devices
    reference, item, _, customer = checkout
    restaurant = item.section.restaurant
    kitchen, _, grant = workspace_client(restaurant=restaurant)
    coupons._make_campaign(restaurant, customer, max_uses=1)
    quote = post(web, coupons.QUOTE, **reference, coupon_code="SAVE10").json()
    token = post(web, coupons.REVIEW, quote_id=quote["quote_id"]).json()["quote_id"]
    order = post(
        web, ORDERS, quote_id=token, payment_method="electronic", submission_key="pay"
    ).json()

    def held():
        return kitchen.get("/api/v1/workspace/promotions/usage", {"grant_id": grant.pk}).json()[
            "campaigns"
        ][0]["reserved_count"]

    assert held() == 1
    assert (
        Client().post(
            order["payment_url"] + "/session",
            {"action": "decline"},
            content_type="application/json",
        ).status_code
        == 200
    )
    assert held() == 0
    payment = f"{ORDERS}/{order['id']}/payment"
    assert (
        post(web, payment, payment_method="cash_on_delivery", submission_key="switch").status_code
        == 200
    )
    assert held() == 1


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("limits", [{"max_uses": 1}, {"budget": "10.00"}])
def test_last_reservation_is_exclusive_then_reusable_after_decline(
    devices, checkout, settings, limits
):
    settings.PROMOTIONS_ENABLED = True
    settings.CASH_ON_DELIVERY_ENABLED = True
    first, _ = devices
    reference, item, _, _ = checkout
    restaurant = item.section.restaurant
    kitchen, owner, grant = workspace_client(restaurant=restaurant)
    coupons._make_campaign(restaurant, owner, **limits)
    second = Client()
    buyer = make_user("second@example.test")
    buyer.grants.create(role="customer")
    login(second, buyer.email)
    (address,) = create(second)
    line = {
        "restaurant_id": str(restaurant.pk),
        "item_id": str(item.pk),
        "quantity": 1,
        "selections": [],
    }
    assert (
        post(second, coupons.CART, revision=0, mutation_id="start", lines=[line]).status_code == 200
    )
    other = {"revision": 1, "address_id": address["id"], "address_revision": address["revision"]}

    def reviewed(client, ref):
        quote = post(client, coupons.QUOTE, **ref, coupon_code="SAVE10").json()
        assert quote["discount"] == "10.00"
        return post(client, coupons.REVIEW, quote_id=quote["quote_id"]).json()["quote_id"]

    def usage():
        report = kitchen.get("/api/v1/workspace/promotions/usage", {"grant_id": grant.pk})
        return report.json()["campaigns"][0]

    barrier = Barrier(2, timeout=10)
    shoppers = [(first, reference), (second, other)]
    tokens = [reviewed(*shopper) for shopper in shoppers]

    def submit(i):
        try:
            barrier.wait()
            return post(
                shoppers[i][0],
                ORDERS,
                quote_id=tokens[i],
                submission_key="race",
                payment_method="cash_on_delivery",
            )
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(submit, (0, 1)))
    statuses = [result.status_code for result in results]
    assert sorted(statuses) == [201, 409]
    lost = statuses.index(409)
    replacement = results[lost].json()["replacement"]
    assert replacement["coupon_error"] == "usage"
    assert replacement["total"] == "55.00"
    assert replacement["reviewed"] is False
    assert usage()["reserved_amount"] == "10.00"
    winner = results[1 - lost].json()["id"]
    decline = f"{KITCHEN}/{winner}/decline"
    assert post(kitchen, decline, grant_id=grant.pk, reason="Closed").status_code == 200
    assert post(kitchen, decline, grant_id=grant.pk, reason="Closed").status_code == 409
    assert usage()["reserved_count"] == 0
    client, ref = shoppers[lost]
    retry = post(
        client,
        ORDERS,
        quote_id=reviewed(client, ref),
        payment_method="cash_on_delivery",
        submission_key="retry",
    )
    assert retry.status_code == 201
    accept = f"{KITCHEN}/{retry.json()['id']}/accept"
    assert post(kitchen, accept, grant_id=grant.pk, prep_time_minutes=15).status_code == 200
    assert post(kitchen, accept, grant_id=grant.pk, prep_time_minutes=15).status_code == 409
    report = usage()
    assert report["reserved_count"] == 0
    assert report["consumed_count"] == 1
    assert report["consumed_amount"] == "10.00"
