import json
import re
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from threading import Barrier
from unittest.mock import patch

import pytest
from django.db import close_old_connections
from django.test import Client
from django.utils import timezone

from apps.accounts.models import LoginSession, SavedAddress, User
from apps.accounts.tests import test_addresses
from apps.accounts.tests.test_addresses import create, post
from apps.cart.models import Cart
from apps.catalog.models import MenuItem, OrderingPause, Restaurant, ServiceHours, SoldOut
from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.test_choices import extras
from apps.delivery.models import DeliveryOption
from apps.delivery.tests.test_coverage import area
from apps.rollout.models import PilotRevision
from apps.rollout.policy import area_for

devices = test_addresses.devices
seeded = catalog_conftest.seeded

CART = "/api/v1/account/cart"
QUOTE = "/api/v1/account/quote"
REVIEW = "/api/v1/account/quote/review"
ORDERS = "/api/v1/account/orders"


def _restaurant_payload(client):
    response = client.get("/api/v1/restaurants/samboro-ramen")
    assert response.status_code == 200
    return response.json()


def _bearer_client(user_email, password):
    client = Client()
    response = post(client, "/api/v1/auth/native-login", email=user_email, password=password)
    assert response.status_code == 200
    token = response.json()["token"]
    return client, {"HTTP_AUTHORIZATION": f"Bearer {token}"}


@pytest.fixture
def checkout(devices, seeded):
    web, _ = devices
    (home,) = create(web)
    option = area(seeded, fee="5.00")
    payload = _restaurant_payload(web)
    item_id = payload["sections"][0]["items"][0]["id"]
    group = extras()
    item = MenuItem.objects.get(pk=item_id)
    item.groups = [group]
    item.save()
    line = {
        "item_id": item_id,
        "restaurant_id": str(seeded.pk),
        "quantity": 2,
        "selections": [{"group_id": group["id"], "choice_id": group["choices"][0]["id"]}],
    }
    assert post(web, CART, revision=0, mutation_id="two", lines=[line]).status_code == 200
    reference = {"revision": 1, "address_id": home["id"], "address_revision": home["revision"]}
    quote_resp = post(web, QUOTE, **reference)
    assert quote_resp.status_code == 200
    review_resp = post(web, REVIEW, quote_id=quote_resp.json()["quote_id"])
    assert review_resp.status_code == 200
    return review_resp.json(), item, option, home


def test_cash_gate_preserves_cart_and_does_not_block_receipt_replay(devices, checkout, settings):
    web, _ = devices
    payload = {
        "quote_id": checkout[0]["quote_id"],
        "payment_method": "cash_on_delivery",
        "submission_key": "cash-gate",
    }
    settings.CASH_ON_DELIVERY_ENABLED = False
    cart = web.get(CART).json()
    denied = post(web, ORDERS, **payload)
    assert denied.status_code == 409
    assert denied.json()["error"] == "cash_unavailable"
    assert web.get(CART).json() == cart
    assert web.get(ORDERS).json()["orders"] == []

    settings.CASH_ON_DELIVERY_ENABLED = True
    placed = post(web, ORDERS, **payload)
    assert placed.status_code == 201
    settings.CASH_ON_DELIVERY_ENABLED = False
    replay = post(web, ORDERS, **payload)
    assert replay.status_code == 200
    assert replay.json()["reference"] == placed.json()["reference"]


def test_cod_placement_happy_path_creates_order_event_and_clears_cart(devices, checkout):
    from apps.orders.models import Order, OrderEvent

    web, _ = devices
    quote, item, _option, home = checkout
    before = timezone.now()

    response = post(
        web,
        ORDERS,
        quote_id=quote["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="cod-order-1",
        notes="Ring bell twice",
    )

    assert response.status_code == 201
    assert "no-store" in response["Cache-Control"]
    body = response.json()
    assert body["replayed"] is False
    assert re.fullmatch(r"BB-[0-9A-F]{8}", body["reference"])
    assert body["payment_method"] == "cash_on_delivery"
    assert body["order_status"] == "awaiting_acceptance"
    assert body["delivery_status"] == "pending"
    assert body["payment_status"] == "cash_due"
    assert body["notes"] == "Ring bell twice"
    assert body["restaurant_slug"] == "samboro-ramen"
    assert body["restaurant_name"] == {
        "en": item.section.restaurant.name_en,
        "ar": item.section.restaurant.name_ar,
    }
    assert body["fulfillment_mode"] == "merchant"
    assert body["subtotal"] == "102.50"
    assert body["fee"] == "5.00"
    assert body["discount"] == "0.00"
    assert body["total"] == "107.50"
    assert body["minimum_subtotal"] == "30.00"
    assert body["currency"] == "ILS"
    assert body["destination"]["address_id"] == home["id"]
    assert body["destination"]["name"] == home["name"]
    assert body["destination"]["address"] == home["address"]
    assert body["lines"] == quote["lines"]
    deadline = body["acceptance_deadline_at"]
    assert deadline is not None
    assert timezone.datetime.fromisoformat(deadline) > before + timedelta(seconds=500)
    assert len(body["timeline"]) == 1
    assert body["timeline"][0]["event_type"] == "placed"
    assert body["timeline"][0]["from_status"] == ""
    assert body["timeline"][0]["to_status"] == "awaiting_acceptance"
    assert body["timeline"][0]["actor_role"] == "customer"

    order = Order.objects.get(pk=body["id"])
    assert order.reference == body["reference"]
    assert OrderEvent.objects.filter(order=order).count() == 1
    assert web.get(CART).json() == {"revision": 2, "lines": []}


@pytest.fixture
def simulator(settings):
    settings.DJANGO_ENV = "test"
    settings.PAYMENT_PROVIDER = "simulator"
    settings.PAYMENT_CURRENCY = "ILS"
    settings.PAYMENT_CREDENTIALS = "test-only"
    settings.PAYMENT_SANDBOX_APPROVED = True
    settings.APPLE_PAY_ROUTES = ["web", "ios"]


def assert_unavailable(client, quote, method):
    from apps.orders.models import DeliveryProof, Order, OrderEvent

    cart = client.get(CART).json()
    denied = post(
        client, ORDERS, quote_id=quote["quote_id"], payment_method=method, submission_key="blocked"
    )
    assert denied.status_code == 409
    assert denied.json()["error"] == (
        "cash_unavailable" if method == "cash_on_delivery" else "payment_unavailable"
    )
    assert client.get(CART).json() == cart
    assert not Order.objects.exists()
    assert not OrderEvent.objects.exists()
    assert not DeliveryProof.objects.exists()


def test_direct_submission_cannot_bypass_cash_only_or_empty_review(devices, checkout, settings):
    web, phone = devices
    quote = checkout[0]
    assert quote["payment_methods"] == ["cash_on_delivery"]
    assert_unavailable(web, quote, "electronic")
    assert_unavailable(phone, quote, "apple_pay")
    settings.CASH_ON_DELIVERY_ENABLED = False
    empty = post(web, REVIEW, quote_id=quote["quote_id"], apple_pay_route="web").json()
    assert empty["payment_methods"] == []
    assert_unavailable(web, empty, "cash_on_delivery")
    settings.CASH_ON_DELIVERY_ENABLED = True
    assert_unavailable(web, empty, "cash_on_delivery")


@pytest.mark.parametrize(
    ("key", "value"),
    [
        ("DJANGO_ENV", "production"),
        ("PAYMENT_PROVIDER", "unregistered"),
        ("PAYMENT_CURRENCY", "USD"),
        ("PAYMENT_CREDENTIALS", " "),
        ("PAYMENT_SANDBOX_APPROVED", False),
    ],
)
def test_recheck_provider_config_at_placement(
    devices, checkout, simulator, settings, key, value, tmp_path
):
    web, _ = devices
    quote = post(web, REVIEW, quote_id=checkout[0]["quote_id"], apple_pay_route="web").json()
    assert quote["payment_methods"] == ["cash_on_delivery", "electronic", "apple_pay"]
    assert settings.PAYMENT_CREDENTIALS not in str(quote)
    if key == "DJANGO_ENV":
        # Keep this test about provider eligibility. A deployment without an
        # approved delivery scope rejects the quote before evaluating payment.
        settings.DELIVERY_ACCESS_FILE = tmp_path / "access.json"
        home = checkout[3]
        settings.DELIVERY_ACCESS_FILE.write_text(
            json.dumps([[home["latitude"], home["longitude"]]])
        )
        settings.PILOT_APPROVED = True
        PilotRevision.objects.create(
            revision=1,
            actor_id=1,
            grant_id=1,
            orders=True,
            payments=True,
            customers=[User.objects.get(email="sam@example.test").pk],
            areas=[area_for(checkout[2])],
            reason="Isolated provider eligibility check",
        )
    setattr(settings, key, value)
    assert_unavailable(web, quote, "electronic")
    assert_unavailable(web, quote, "apple_pay")
    updated = post(web, REVIEW, quote_id=quote["quote_id"], apple_pay_route="web").json()
    assert updated["payment_methods"] == ["cash_on_delivery"]


@pytest.mark.parametrize("route", ["web", "ios"])
def test_apple_pay_requires_matching_configured_route(
    devices, checkout, simulator, settings, route
):
    web, phone = devices
    client, other = (web, phone) if route == "web" else (phone, web)
    token = checkout[0]["quote_id"]
    settings.CASH_ON_DELIVERY_ENABLED = False
    for review in (
        post(client, REVIEW, quote_id=token),
        post(other, REVIEW, quote_id=token, apple_pay_route=route),
    ):
        assert review.json()["payment_methods"] == ["electronic"]
        assert_unavailable(client, review.json(), "apple_pay")

    quote = post(client, REVIEW, quote_id=token, apple_pay_route=route).json()
    assert quote["payment_methods"] == ["electronic", "apple_pay"]
    assert_unavailable(other, quote, "apple_pay")
    settings.APPLE_PAY_ROUTES = []
    assert_unavailable(client, quote, "apple_pay")
    assert post(client, REVIEW, quote_id=token, apple_pay_route=route).json()[
        "payment_methods"
    ] == ["electronic"]

    settings.APPLE_PAY_ROUTES = [route]
    payload = {
        "quote_id": quote["quote_id"],
        "payment_method": "apple_pay",
        "submission_key": "wallet",
    }
    placed = post(client, ORDERS, **payload)
    assert placed.status_code == 201
    assert placed.json()["payment_method"] == "apple_pay"
    assert placed.json()["payment_status"] == "pending_payment"
    settings.APPLE_PAY_ROUTES = []
    assert post(client, ORDERS, **payload).json()["replayed"] is True


def test_electronic_placement_is_gated_awaiting_payment(devices, checkout, simulator):
    from apps.orders.models import Trip

    web, _ = devices
    quote = post(web, REVIEW, quote_id=checkout[0]["quote_id"]).json()
    assert quote["payment_methods"] == ["cash_on_delivery", "electronic"]

    response = post(
        web,
        ORDERS,
        quote_id=quote["quote_id"],
        payment_method="electronic",
        submission_key="elec-order-1",
    )

    assert response.status_code == 201
    body = response.json()
    assert body["payment_method"] == "electronic"
    assert body["order_status"] == "awaiting_payment"
    assert not Trip.objects.exists()
    assert body["payment_status"] == "pending_payment"
    assert body["delivery_status"] == "pending"
    assert body["acceptance_deadline_at"] is None
    assert body["notes"] == ""
    assert body["timeline"][0]["to_status"] == "awaiting_payment"


def test_get_orders_returns_customer_orders_list(devices):
    web, _ = devices
    response = web.get(ORDERS)
    assert response.status_code == 200
    assert response.json() == {"orders": [], "scope": "all"}


def test_lost_response_retry_replays_identical_order_after_cart_cleared(devices, checkout):
    from apps.orders.models import Order

    web, phone = devices
    quote, _item, _option, _home = checkout
    payload = {
        "quote_id": quote["quote_id"],
        "payment_method": "cash_on_delivery",
        "submission_key": "retry-key-1",
        "notes": "No utensils",
    }

    first = post(web, ORDERS, **payload)
    assert first.status_code == 201
    assert phone.get(CART).json()["lines"] == []

    replay = post(phone, ORDERS, **payload)
    assert replay.status_code == 200
    assert replay.json()["replayed"] is True
    assert replay.json()["id"] == first.json()["id"]
    assert replay.json()["reference"] == first.json()["reference"]
    assert replay.json()["total"] == first.json()["total"]
    assert Order.objects.count() == 1


def test_idempotency_conflict_and_quote_consumed(devices, checkout):
    web, _ = devices
    quote, _item, _option, home = checkout

    first = post(
        web,
        ORDERS,
        quote_id=quote["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="same-key",
        notes="First note",
    )
    assert first.status_code == 201

    # Reusing same submission_key with different notes -> 409 idempotency_conflict
    conflict_notes = post(
        web,
        ORDERS,
        quote_id=quote["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="same-key",
        notes="Changed note",
    )
    assert conflict_notes.status_code == 409
    assert conflict_notes.json() == {"error": "idempotency_conflict"}

    # Reusing same submission_key with different payment method -> 409 idempotency_conflict
    conflict_method = post(
        web,
        ORDERS,
        quote_id=quote["quote_id"],
        payment_method="electronic",
        submission_key="same-key",
        notes="First note",
    )
    assert conflict_method.status_code == 409
    assert conflict_method.json() == {"error": "idempotency_conflict"}

    # Reusing same quote_id with a new submission_key -> 409 quote_consumed
    consumed = post(
        web,
        ORDERS,
        quote_id=quote["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="new-key",
        notes="First note",
    )
    assert consumed.status_code == 409
    assert consumed.json() == {"error": "quote_consumed"}

    # Verify unrelated cart rebuild produces new quote token that cannot reuse old submission_key
    new_line = {
        "restaurant_id": quote["restaurant_id"],
        "item_id": quote["lines"][0]["item_id"],
        "quantity": 1,
        "selections": quote["lines"][0]["selections"],
    }
    assert post(web, CART, revision=2, mutation_id="rebuild", lines=[new_line]).status_code == 200
    new_quote = post(
        web, QUOTE, revision=3, address_id=home["id"], address_revision=home["revision"]
    ).json()
    conflict_quote = post(
        web,
        ORDERS,
        quote_id=new_quote["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="same-key",
        notes="First note",
    )
    assert conflict_quote.status_code == 409
    assert conflict_quote.json() == {"error": "idempotency_conflict"}


def test_stale_paused_closed_sold_out_expired_and_minimum_reject_preserving_cart(devices, checkout):
    from apps.orders.models import Order

    web, _ = devices
    quote, item, option, home = checkout
    original_cart = web.get(CART).json()

    # Expired quote
    future = timezone.now() + timedelta(minutes=11)
    with patch("apps.orders.placement.timezone.now", return_value=future):
        exp = post(
            web,
            ORDERS,
            quote_id=quote["quote_id"],
            payment_method="cash_on_delivery",
            submission_key="exp-key",
        )
    assert exp.status_code == 409
    assert exp.json() == {"error": "quote_expired", "reasons": ["expired"]}
    assert web.get(CART).json() == original_cart

    # Paused restaurant
    paused = OrderingPause.objects.create(restaurant=item.section.restaurant)
    pause_resp = post(
        web,
        ORDERS,
        quote_id=quote["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="pause-key",
    )
    paused.delete()
    assert pause_resp.status_code == 409
    assert pause_resp.json() == {"error": "quote_stale", "reasons": ["restaurant_unavailable"]}
    assert web.get(CART).json() == original_cart

    # Closed hours
    hours = ServiceHours.objects.create(
        restaurant=item.section.restaurant, timezone="UTC", weekly=[None] * 7
    )
    closed_resp = post(
        web,
        ORDERS,
        quote_id=quote["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="closed-key",
    )
    hours.delete()
    assert closed_resp.status_code == 409
    assert closed_resp.json() == {"error": "quote_stale", "reasons": ["restaurant_unavailable"]}
    assert web.get(CART).json() == original_cart

    # Sold out item
    sold = SoldOut.objects.create(item=item)
    sold_resp = post(
        web,
        ORDERS,
        quote_id=quote["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="sold-key",
    )
    sold.delete()
    assert sold_resp.status_code == 409
    assert sold_resp.json() == {"error": "quote_stale", "reasons": ["stock_changed"]}
    assert web.get(CART).json() == original_cart

    # Price changed -> stale total
    orig_price = item.price_amount
    MenuItem.objects.filter(pk=item.pk).update(price_amount=Decimal("60.00"))
    price_resp = post(
        web,
        ORDERS,
        quote_id=quote["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="price-key",
    )
    MenuItem.objects.filter(pk=item.pk).update(price_amount=orig_price)
    assert price_resp.status_code == 409
    assert price_resp.json()["error"] == "quote_stale"
    assert "price_changed" in price_resp.json()["reasons"]
    assert web.get(CART).json() == original_cart

    # Below minimum subtotal on a fresh reviewed quote -> 409 minimum_not_met
    DeliveryOption.objects.filter(pk=option.pk).update(minimum_subtotal=Decimal("200.00"))
    min_quote = post(
        web, QUOTE, revision=1, address_id=home["id"], address_revision=home["revision"]
    ).json()
    min_review = post(web, REVIEW, quote_id=min_quote["quote_id"])
    assert min_review.status_code == 409
    assert min_review.json()["error"] == "minimum_not_met"
    min_resp = post(
        web,
        ORDERS,
        quote_id=min_quote["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="min-key",
    )
    assert min_resp.status_code == 409
    assert min_resp.json()["error"] == "quote_not_reviewed"
    assert web.get(CART).json() == original_cart
    assert Order.objects.count() == 0


def test_unauthorized_other_customer_and_invalid_payloads_rejected(devices, checkout):
    from apps.orders.models import Order

    web, _ = devices
    quote, _item, _option, _home = checkout

    assert (
        Client()
        .post(
            ORDERS,
            {
                "quote_id": quote["quote_id"],
                "payment_method": "cash_on_delivery",
                "submission_key": "anon",
            },
            content_type="application/json",
        )
        .status_code
        == 401
    )

    # Other customer cannot use first customer's quote
    creds = {"email": "other-order@example.test", "password": "private sample"}
    User.objects.create_user(**creds, is_verified=True).grants.create(role="customer")
    other = Client()
    assert post(other, "/api/v1/auth/login", **creds).status_code == 200
    cross = post(
        other,
        ORDERS,
        quote_id=quote["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="cross-user",
    )
    assert cross.status_code == 400
    assert cross.json() == {"error": "invalid_quote"}

    # Invalid payloads
    bad_payloads = [
        {"payment_method": "cash_on_delivery", "submission_key": "k"},
        {"quote_id": quote["quote_id"], "payment_method": "crypto", "submission_key": "k"},
        {"quote_id": quote["quote_id"], "payment_method": "cash_on_delivery", "submission_key": ""},
        {
            "quote_id": quote["quote_id"],
            "payment_method": "cash_on_delivery",
            "submission_key": "bad key with spaces",
        },
        {
            "quote_id": quote["quote_id"],
            "payment_method": "cash_on_delivery",
            "submission_key": "k",
            "notes": "x" * 501,
        },
        {
            "quote_id": quote["quote_id"],
            "payment_method": "cash_on_delivery",
            "submission_key": "k",
            "total": "0.01",
        },
    ]
    for bad in bad_payloads:
        assert post(web, ORDERS, **bad).status_code == 400, bad

    # Mid-request session revocation returns 401
    from apps.cart import services as cart_services

    real_check = cart_services.require_active_customer

    def revoke_then_check(request):
        LoginSession.objects.filter(pk=request.login_session.pk).update(revoked_at=timezone.now())
        return real_check(request)

    with patch("apps.orders.placement.require_active_customer", side_effect=revoke_then_check):
        revoked = post(
            web,
            ORDERS,
            quote_id=quote["quote_id"],
            payment_method="cash_on_delivery",
            submission_key="revoked-key",
        )
    assert revoked.status_code == 401
    assert Order.objects.count() == 0


def test_order_snapshot_persists_after_menu_and_address_edits(devices, checkout):
    web, _ = devices
    quote, item, _option, home = checkout

    placed = post(
        web,
        ORDERS,
        quote_id=quote["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="snap-key",
    )
    assert placed.status_code == 201
    original = placed.json()

    MenuItem.objects.filter(pk=item.pk).update(
        name_en="New Dish Name", name_ar="اسم جديد", price_amount=Decimal("99.00")
    )
    Restaurant.objects.filter(pk=item.section.restaurant_id).update(
        name_en="Renamed Kitchen", name_ar="مطبخ جديد"
    )
    SavedAddress.objects.filter(pk=home["id"]).update(name="Moved", address="999 New St")

    replay = post(
        web,
        ORDERS,
        quote_id=quote["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="snap-key",
    )
    assert replay.status_code == 200
    replayed = replay.json()
    assert replayed["replayed"] is True
    assert replayed["restaurant_name"] == original["restaurant_name"]
    assert replayed["lines"] == original["lines"]
    assert replayed["total"] == original["total"]
    assert replayed["destination"] == original["destination"]


def test_clear_submitted_lines_supports_partial_quantities_and_extra_lines():
    from apps.orders.placement import clear_submitted_lines

    cart_lines = [
        {
            "restaurant_id": "r1",
            "item_id": "i1",
            "quantity": 3,
            "selections": [{"group_id": "g1", "choice_id": "c1"}],
            "amount": "150.00",
            "currency": "ILS",
        },
        {
            "restaurant_id": "r1",
            "item_id": "i2",
            "quantity": 1,
            "selections": [],
            "amount": "20.00",
            "currency": "ILS",
        },
    ]
    submitted = [
        {
            "restaurant_id": "r1",
            "item_id": "i1",
            "quantity": 2,
            "selections": [{"group_id": "g1", "choice_id": "c1"}],
            "amount": "100.00",
            "currency": "ILS",
        }
    ]
    remaining = clear_submitted_lines(cart_lines, submitted)
    assert len(remaining) == 2
    assert remaining[0]["item_id"] == "i1"
    assert remaining[0]["quantity"] == 1
    assert remaining[0]["amount"] == "50.00"
    assert remaining[1]["item_id"] == "i2"
    assert remaining[1]["quantity"] == 1

    assert clear_submitted_lines(submitted, submitted) == []


@pytest.mark.django_db(transaction=True)
def test_concurrent_double_submit_creates_single_order_and_replays(devices, checkout):
    from apps.orders.models import Order

    quote, _item, _option, _home = checkout
    _, auth = _bearer_client("sam@example.test", "private sample")
    payload = {
        "quote_id": quote["quote_id"],
        "payment_method": "cash_on_delivery",
        "submission_key": "concurrent-same-key",
        "notes": "Leave at door",
    }
    barrier = Barrier(2)

    def submit(_):
        close_old_connections()
        try:
            client = Client()
            barrier.wait(timeout=5)
            resp = client.post(ORDERS, payload, content_type="application/json", **auth)
            return resp.status_code, resp.json()
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(submit, range(2)))

    statuses = sorted(status for status, _ in results)
    assert statuses == [200, 201], results
    refs = {body["reference"] for _, body in results}
    assert len(refs) == 1
    assert {body["replayed"] for _, body in results} == {False, True}
    assert Order.objects.count() == 1
    assert Cart.objects.get().lines == []


@pytest.mark.django_db(transaction=True)
def test_concurrent_same_quote_different_keys_allows_only_one(devices, checkout):
    from apps.orders.models import Order

    quote, _item, _option, _home = checkout
    _, auth = _bearer_client("sam@example.test", "private sample")
    barrier = Barrier(2)

    def submit(key):
        close_old_connections()
        try:
            client = Client()
            barrier.wait(timeout=5)
            resp = client.post(
                ORDERS,
                {
                    "quote_id": quote["quote_id"],
                    "payment_method": "cash_on_delivery",
                    "submission_key": key,
                },
                content_type="application/json",
                **auth,
            )
            return resp.status_code, resp.json()
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(submit, ("key-a", "key-b")))

    statuses = sorted(status for status, _ in results)
    assert statuses == [201, 409], results
    conflict = next(body for status, body in results if status == 409)
    assert conflict["error"] == "quote_consumed"
    assert Order.objects.count() == 1


def test_unreviewed_quote_rejected_with_409_preserving_cart(devices, checkout):
    from apps.orders.models import Order

    web, _ = devices
    _reviewed_quote, _item, _option, home = checkout
    cart_before = web.get(CART).json()
    unreviewed = post(
        web,
        QUOTE,
        revision=cart_before["revision"],
        address_id=home["id"],
        address_revision=home["revision"],
    )
    assert unreviewed.status_code == 200
    assert unreviewed.json()["reviewed"] is False

    rejected = post(
        web,
        ORDERS,
        quote_id=unreviewed.json()["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="unreviewed-attempt-1",
    )
    assert rejected.status_code == 409
    assert rejected.json()["error"] == "quote_not_reviewed"
    assert Order.objects.count() == 0
    assert web.get(CART).json() == cart_before

    # Reviewing the quote issues a new reviewed token accepted idempotently by review_quote.
    reviewed = post(web, REVIEW, quote_id=unreviewed.json()["quote_id"])
    assert reviewed.status_code == 200
    assert reviewed.json()["reviewed"] is True
    assert reviewed.json()["quote_id"] != unreviewed.json()["quote_id"]
    rereviewed = post(web, REVIEW, quote_id=reviewed.json()["quote_id"])
    assert rereviewed.status_code == 200
    assert rereviewed.json()["quote_id"] == reviewed.json()["quote_id"]

    placed = post(
        web,
        ORDERS,
        quote_id=reviewed.json()["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="reviewed-attempt-1",
    )
    assert placed.status_code == 201
    assert Order.objects.count() == 1
