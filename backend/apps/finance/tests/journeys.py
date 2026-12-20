"""Reusable PostgreSQL HTTP journey factory for delivered orders in finance tests."""

from decimal import Decimal
from uuid import uuid4

from django.test import Client

from apps.accounts.tests.test_addresses import create as create_address
from apps.delivery.models import DeliveryOption, DeliveryZone, Driver
from apps.finance.tests.fixtures import (
    CART_URL,
    ORDERS_URL,
    QUOTE_URL,
    REVIEW_URL,
    post_json,
    staff_cookie_client,
)

DISPATCH_MERCHANT_URL = "/api/v1/workspace/dispatch"
DISPATCH_PLATFORM_URL = "/api/v1/staff/console/dispatch"
KITCHEN_ORDERS_URL = "/api/v1/workspace/orders"
DRIVER_INBOX_URL = "/api/v1/delivery/driver"
DRIVER_OFFERS_URL = "/api/v1/delivery/offers"
DRIVER_PICKUP_URL = "/api/v1/delivery/pickup"
DRIVER_COMPLETE_URL = "/api/v1/delivery/complete"
DRIVER_CASES_URL = "/api/v1/delivery/cases"
LEDGER_CONSOLE_URL = "/api/v1/staff/console/ledger"


def use_fast_hasher(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


def enable_payment_simulator(settings, *, currency="ILS"):
    settings.DJANGO_ENV = "test"
    settings.PAYMENT_PROVIDER = "simulator"
    settings.PAYMENT_CURRENCY = currency
    settings.PAYMENT_CREDENTIALS = "test-only"
    settings.PAYMENT_SANDBOX_APPROVED = True
    settings.APPLE_PAY_ROUTES = ["web", "ios"]


def setup_delivery_and_item(
    restaurant,
    *,
    item=None,
    price="100.00",
    fee="0.00",
    mode="merchant",
    currency="ILS",
):
    """Configure a covering delivery zone/option for `mode` and set an item's exact price."""
    zone, _ = DeliveryZone.objects.update_or_create(
        restaurant=restaurant,
        priority=1,
        defaults={
            "name": "Centre",
            "south": Decimal("31.512345"),
            "west": Decimal("34.423456"),
            "north": Decimal("31.600000"),
            "east": Decimal("34.500000"),
            "enabled": True,
            "selected_mode": mode,
        },
    )
    option, _ = DeliveryOption.objects.update_or_create(
        zone=zone,
        mode=mode,
        defaults={
            "enabled": True,
            "fee": Decimal(fee),
            "minimum_subtotal": Decimal("0.00"),
            "currency": currency,
        },
    )
    if item is None:
        item = restaurant.sections.first().items.first()
    item.price_amount = Decimal(price)
    item.currency = currency
    item.groups = []
    item.save(update_fields=["price_amount", "currency", "groups"])
    return option, item


def make_customer(email=None, *, language="en"):
    client, user, _ = staff_cookie_client(
        email or f"buyer-{uuid4().hex[:8]}@example.test",
        role="customer",
        language=language,
    )
    (address,) = create_address(client)
    return client, user, address


def make_driver(restaurant=None, *, email=None, name="rider"):
    user_email = email or f"driver-{uuid4().hex[:8]}@example.test"
    password = "secret password"
    from apps.accounts.models import User

    user = User.objects.create_user(
        email=user_email, password=password, is_verified=True, name=name
    )
    grant = user.grants.create(role="driver")
    rider = Driver.objects.create(grant=grant, approved=True, available=True, restaurant=restaurant)
    login = post_json(
        Client(),
        "/api/v1/auth/native-login",
        {"email": user_email, "password": password, "workspace": "driver"},
    )
    assert login.status_code == 200, login.content
    return rider, Client(HTTP_AUTHORIZATION=f"Bearer {login.json()['token']}")


def place_order_http(
    customer_client,
    restaurant,
    item,
    *,
    address,
    quantity=1,
    payment_method="cash_on_delivery",
    apple_pay_route=None,
    submission_key=None,
    coupon_code=None,
):
    cart = customer_client.get(CART_URL).json()
    updated = post_json(
        customer_client,
        CART_URL,
        {
            "revision": cart["revision"],
            "mutation_id": f"m-{uuid4().hex[:12]}",
            "lines": [
                {
                    "restaurant_id": str(restaurant.pk),
                    "item_id": str(item.pk),
                    "quantity": quantity,
                    "selections": [],
                }
            ],
        },
    )
    assert updated.status_code == 200, updated.content
    quote = post_json(
        customer_client,
        QUOTE_URL,
        {
            "revision": updated.json()["revision"],
            "address_id": address["id"],
            "address_revision": address["revision"],
            **({"coupon_code": coupon_code} if coupon_code else {}),
        },
    )
    assert quote.status_code == 200, quote.content
    review_payload = {"quote_id": quote.json()["quote_id"]}
    if apple_pay_route is not None:
        review_payload["apple_pay_route"] = apple_pay_route
    reviewed = post_json(customer_client, REVIEW_URL, review_payload)
    assert reviewed.status_code == 200, reviewed.content
    placed = post_json(
        customer_client,
        ORDERS_URL,
        {
            "quote_id": reviewed.json()["quote_id"],
            "payment_method": payment_method,
            "submission_key": submission_key or f"ord-{uuid4().hex[:12]}",
        },
    )
    assert placed.status_code == 201, placed.content
    return placed.json()


def deliver_order_via_http(
    settings,
    restaurant,
    *,
    item=None,
    customer=None,
    kitchen=None,
    dispatcher=None,
    driver_device=None,
    payment_method="cash_on_delivery",
    mode="merchant",
    price="100.00",
    fee="0.00",
    quantity=1,
    currency="ILS",
    cash_collected=None,
    apple_pay_route="web",
    submission_key=None,
    complete=True,
    coupon_code=None,
):
    """Run an order through the full PostgreSQL HTTP lifecycle up to pickup or delivery."""
    use_fast_hasher(settings)
    settings.CASH_ON_DELIVERY_ENABLED = True
    settings.MERCHANT_DRIVERS_ENABLED = True
    settings.PLATFORM_DRIVERS_ENABLED = True
    if payment_method in ("electronic", "apple_pay"):
        enable_payment_simulator(settings, currency=currency)

    _, item = setup_delivery_and_item(
        restaurant, item=item, price=price, fee=fee, mode=mode, currency=currency
    )
    if customer is None:
        customer_client, customer_user, address = make_customer()
    else:
        customer_client, customer_user, address = customer

    if kitchen is None:
        kitchen_client, _, kitchen_grant = staff_cookie_client(
            f"kitchen-{uuid4().hex[:8]}@example.test",
            role="restaurant",
            restaurant=restaurant,
            member_role="kitchen",
        )
    else:
        kitchen_client, kitchen_grant = kitchen

    if dispatcher is None:
        if mode == "platform":
            disp_client, _, disp_grant = staff_cookie_client(
                f"ops-{uuid4().hex[:8]}@example.test", role="platform", operations=True
            )
        else:
            disp_client, _, disp_grant = staff_cookie_client(
                f"mgr-{uuid4().hex[:8]}@example.test",
                role="restaurant",
                restaurant=restaurant,
                member_role="manager",
            )
    else:
        disp_client, disp_grant = dispatcher

    if driver_device is None:
        driver_device = make_driver(None if mode == "platform" else restaurant)
    rider, driver_client = driver_device

    order = place_order_http(
        customer_client,
        restaurant,
        item,
        address=address,
        quantity=quantity,
        payment_method=payment_method,
        apple_pay_route=apple_pay_route if payment_method == "apple_pay" else None,
        submission_key=submission_key,
        coupon_code=coupon_code,
    )
    if payment_method in ("electronic", "apple_pay"):
        paid = Client().post(order["payment_url"], {"action": "approve"})
        assert paid.status_code == 200, paid.content

    accepted = post_json(
        kitchen_client,
        f"{KITCHEN_ORDERS_URL}/{order['id']}/accept",
        {"grant_id": kitchen_grant.pk, "prep_time_minutes": 15},
    )
    assert accepted.status_code == 200, accepted.content

    dispatch_url = DISPATCH_PLATFORM_URL if mode == "platform" else DISPATCH_MERCHANT_URL
    trips = (
        disp_client.get(dispatch_url)
        if mode == "platform"
        else disp_client.get(dispatch_url, {"grant_id": disp_grant.pk})
    )
    assert trips.status_code == 200, trips.content
    if mode == "platform":
        panel = trips.content.decode().split(order["reference"], 1)[1]
        trip_id = panel.split('name="trip_id" value="', 1)[1].split('"', 1)[0]
    else:
        trip_id = next(
            row["id"] for row in trips.json()["trips"] if row["reference"] == order["reference"]
        )

    offered = post_json(
        disp_client,
        dispatch_url,
        {
            "grant_id": disp_grant.pk,
            "trip_id": trip_id,
            "action": "offer",
            "driver_id": rider.pk,
        },
    )
    assert offered.status_code == 200, offered.content

    inbox = driver_client.get(DRIVER_INBOX_URL, {"grant_id": rider.grant_id}).json()["trips"]
    offer_id = next(row["offer_id"] for row in inbox if row["reference"] == order["reference"])
    offer_accepted = post_json(
        driver_client,
        DRIVER_OFFERS_URL,
        {"grant_id": rider.grant_id, "offer_id": offer_id, "action": "accept"},
    )
    assert offer_accepted.status_code == 200, offer_accepted.content

    stage_url = f"{KITCHEN_ORDERS_URL}/{order['id']}/stage"
    assert (
        post_json(
            kitchen_client, stage_url, {"grant_id": kitchen_grant.pk, "status": "preparing"}
        ).status_code
        == 200
    )
    ready = post_json(kitchen_client, stage_url, {"grant_id": kitchen_grant.pk, "status": "ready"})
    assert ready.status_code == 200, ready.content
    pickup_code = ready.json()["pickup_code"]

    picked = post_json(
        driver_client,
        DRIVER_PICKUP_URL,
        {"grant_id": rider.grant_id, "offer_id": offer_id, "code": pickup_code},
    )
    assert picked.status_code == 200, picked.content

    receipt_url = f"{ORDERS_URL}/{order['id']}"
    receipt = customer_client.get(receipt_url).json()
    delivery_code = receipt["delivery_code"]

    deliver_resp = None
    if complete:
        payload = {"grant_id": rider.grant_id, "offer_id": offer_id, "code": delivery_code}
        if payment_method == "cash_on_delivery":
            payload["cash_collected"] = (
                cash_collected if cash_collected is not None else order["total"]
            )
        deliver_resp = post_json(driver_client, DRIVER_COMPLETE_URL, payload)
        assert deliver_resp.status_code == 200, deliver_resp.content
        receipt = customer_client.get(receipt_url).json()

    return {
        "order": order,
        "receipt": receipt,
        "trip_id": trip_id,
        "offer_id": offer_id,
        "driver": rider,
        "driver_client": driver_client,
        "customer_client": customer_client,
        "customer_user": customer_user,
        "address": address,
        "kitchen_client": kitchen_client,
        "kitchen_grant": kitchen_grant,
        "dispatcher_client": disp_client,
        "dispatcher_grant": disp_grant,
        "delivery_code": delivery_code,
        "deliver_response": deliver_resp,
    }
