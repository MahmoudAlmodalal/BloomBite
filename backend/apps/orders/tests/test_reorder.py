from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

import pytest
from django.db import OperationalError
from django.test import Client
from django.urls import include, path
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_exempt

from apps.accounts.models import LoginSession, User
from apps.accounts.tests import test_addresses
from apps.accounts.tests.test_addresses import create, post
from apps.cart.models import Cart
from apps.catalog.models import (
    MenuItem,
    MenuSection,
    OrderingPause,
    Restaurant,
    ServiceHours,
    SoldOut,
)
from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.test_choices import choice, extras
from apps.delivery.tests.test_coverage import area
from apps.orders import customer_views, reorder
from apps.orders.models import Order
from apps.orders.placement import place_order

devices = test_addresses.devices
seeded = catalog_conftest.seeded

CART = "/api/v1/account/cart"
QUOTE = "/api/v1/account/quote"
ORDERS = "/api/v1/account/orders"


@csrf_exempt
@never_cache
def _orders_collection(request):
    if request.method == "POST":
        return place_order(request)
    return customer_views.list_orders(request)


urlpatterns = [
    path("api/v1/", include("apps.catalog.urls.public")),
    path("api/v1/", include("apps.accounts.menu")),
    path("api/v1/", include("apps.accounts.dish_photos")),
    path("api/v1/", include("apps.accounts.operations")),
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/", include("apps.delivery.urls")),
    path("api/v1/", include("apps.cart.urls")),
    path("api/v1/", include("apps.cart.quotes")),
    path("api/v1/account/orders", _orders_collection),
    path("api/v1/account/orders/<uuid:order_id>", customer_views.order_detail),
    path("api/v1/account/orders/<uuid:order_id>/reorder", reorder.reorder_order),
]

pytestmark = pytest.mark.urls(__name__)


def _restaurant_payload(client, slug="samboro-ramen"):
    response = client.get(f"/api/v1/restaurants/{slug}")
    assert response.status_code == 200
    return response.json()


def _bearer_client(email, password):
    client = Client()
    response = post(client, "/api/v1/auth/native-login", email=email, password=password)
    assert response.status_code == 200
    token = response.json()["token"]
    return client, {"HTTP_AUTHORIZATION": f"Bearer {token}"}


def _reorder_url(order_id):
    return f"{ORDERS}/{order_id}/reorder"


def _place_order_with_lines(web, home, lines, submission_key):
    current_rev = web.get(CART).json()["revision"]
    cart_resp = post(web, CART, revision=current_rev, mutation_id=f"mut-{submission_key}", lines=lines)
    assert cart_resp.status_code == 200, cart_resp.json()
    rev = cart_resp.json()["revision"]
    quote_resp = post(
        web, QUOTE, revision=rev, address_id=home["id"], address_revision=home["revision"]
    )
    assert quote_resp.status_code == 200, quote_resp.json()
    review_resp = post(web, "/api/v1/account/quote/review", quote_id=quote_resp.json()["quote_id"])
    assert review_resp.status_code == 200, review_resp.json()
    order_resp = post(
        web,
        ORDERS,
        quote_id=review_resp.json()["quote_id"],
        payment_method="cash_on_delivery",
        submission_key=submission_key,
    )
    assert order_resp.status_code == 201, order_resp.json()
    return order_resp.json()


def _create_second_restaurant():
    rest = Restaurant.objects.create(
        slug="second-bistro",
        name_en="Second Bistro",
        name_ar="المطعم الثاني",
        description_en="Second restaurant",
        description_ar="وصف المطعم الثاني",
        is_visible=True,
        sort_order=2,
    )
    section = MenuSection.objects.create(
        restaurant=rest,
        name_en="Mains",
        name_ar="أطباق رئيسية",
        is_visible=True,
        sort_order=1,
    )
    item = MenuItem.objects.create(
        section=section,
        name_en="Falafel Plate",
        name_ar="طبق فلافل",
        description_en="Fresh falafel",
        description_ar="فلافل طازجة",
        price_amount=Decimal("25.00"),
        currency="ILS",
        is_visible=True,
        sort_order=1,
        groups=[],
    )
    return rest, item


@pytest.fixture
def reorder_setup(devices, seeded):
    web, _ = devices
    (home,) = create(web)
    area(seeded, fee="5.00")
    payload = _restaurant_payload(web)
    raw_items = payload["sections"][0]["items"]
    item_a = MenuItem.objects.get(pk=raw_items[0]["id"])
    item_b = MenuItem.objects.get(pk=raw_items[1]["id"])
    group = extras()
    item_a.groups = [group]
    item_a.save()
    return web, seeded, item_a, item_b, group, home


def test_reorder_reprices_at_live_price_and_creates_no_new_order(reorder_setup):
    web, seeded, item_a, _, group, home = reorder_setup
    egg = group["choices"][0]
    original_order = _place_order_with_lines(
        web,
        home,
        [
            {
                "restaurant_id": str(seeded.pk),
                "item_id": str(item_a.pk),
                "quantity": 2,
                "selections": [{"group_id": group["id"], "choice_id": egg["id"]}],
            }
        ],
        submission_key="reord-price-1",
    )
    previous_amount = original_order["lines"][0]["amount"]
    assert Order.objects.count() == 1

    # Edit live menu price after order placement
    item_a.price_amount = Decimal("60.00")
    item_a.save()
    expected_new_amount = format((Decimal("60.00") + Decimal(egg["delta"])) * 2, ".2f")
    assert expected_new_amount != previous_amount

    resp = post(web, _reorder_url(original_order["id"]))
    assert resp.status_code == 200, resp.json()
    assert "no-store" in resp["Cache-Control"]
    body = resp.json()

    # No new order or charge created
    assert Order.objects.count() == 1

    # Cart populated at today's price, NEVER historical price
    assert len(body["cart"]["lines"]) == 1
    assert body["cart"]["lines"][0]["amount"] == expected_new_amount
    assert body["cart"]["lines"][0]["amount"] != previous_amount
    assert body["added"][0]["amount"] == expected_new_amount
    assert body["skipped"] == []
    assert body["repriced"] == [
        {
            "item_id": str(item_a.pk),
            "name": {"en": item_a.name_en, "ar": item_a.name_ar},
            "previous_amount": previous_amount,
            "current_amount": expected_new_amount,
            "currency": item_a.currency,
        }
    ]

    # Persisted cart matches response
    cart = Cart.objects.get(owner_id=original_order["customer_id"])
    assert cart.revision == body["cart"]["revision"]
    assert cart.lines == body["cart"]["lines"]


def test_reorder_skips_hidden_sold_out_and_removed_option_without_substitution(reorder_setup):
    web, seeded, item_a, item_b, group, home = reorder_setup
    egg = group["choices"][0]

    # Add two more items in the same section so we test all skip reasons together
    section = item_a.section
    hidden_item = MenuItem.objects.create(
        section=section,
        name_en="Hidden Dish",
        name_ar="طبق مخفي",
        description_en="Will be hidden",
        description_ar="سيخفى",
        price_amount=Decimal("18.00"),
        currency="ILS",
        is_visible=True,
        sort_order=10,
        groups=[],
    )
    sold_out_item = MenuItem.objects.create(
        section=section,
        name_en="Limited Dish",
        name_ar="طبق محدود",
        description_en="Will sell out",
        description_ar="سينفد",
        price_amount=Decimal("22.00"),
        currency="ILS",
        is_visible=True,
        sort_order=11,
        groups=[],
    )

    order = _place_order_with_lines(
        web,
        home,
        [
            {
                "restaurant_id": str(seeded.pk),
                "item_id": str(item_a.pk),
                "quantity": 1,
                "selections": [{"group_id": group["id"], "choice_id": egg["id"]}],
            },
            {
                "restaurant_id": str(seeded.pk),
                "item_id": str(item_b.pk),
                "quantity": 1,
                "selections": [],
            },
            {
                "restaurant_id": str(seeded.pk),
                "item_id": str(hidden_item.pk),
                "quantity": 1,
                "selections": [],
            },
            {
                "restaurant_id": str(seeded.pk),
                "item_id": str(sold_out_item.pk),
                "quantity": 1,
                "selections": [],
            },
        ],
        submission_key="reord-skip-1",
    )

    # Mutate catalog: remove selected option from item_a, hide hidden_item, mark sold_out_item sold out
    item_a.groups = [
        {
            **group,
            "choices": [choice("Other", "آخر", "1.00")],
        }
    ]
    item_a.save()
    hidden_item.is_visible = False
    hidden_item.save()
    SoldOut.objects.create(item=sold_out_item)

    resp = post(web, _reorder_url(order["id"]))
    assert resp.status_code == 200, resp.json()
    body = resp.json()

    # Only item_b is added; NO auto-substitution occurred for item_a, hidden_item, or sold_out_item
    assert [line["item_id"] for line in body["cart"]["lines"]] == [str(item_b.pk)]
    assert [line["item_id"] for line in body["added"]] == [str(item_b.pk)]
    skipped_by_id = {entry["item_id"]: entry["reason"] for entry in body["skipped"]}
    assert skipped_by_id == {
        str(item_a.pk): "option_unavailable",
        str(hidden_item.pk): "item_unavailable",
        str(sold_out_item.pk): "sold_out",
    }
    assert Order.objects.count() == 1


def test_reorder_single_restaurant_conflict_and_replace_cart(reorder_setup):
    web, seeded, item_a, _, group, home = reorder_setup
    egg = group["choices"][0]
    order_a = _place_order_with_lines(
        web,
        home,
        [
            {
                "restaurant_id": str(seeded.pk),
                "item_id": str(item_a.pk),
                "quantity": 1,
                "selections": [{"group_id": group["id"], "choice_id": egg["id"]}],
            }
        ],
        submission_key="reord-conflict-1",
    )

    rest_b, item_b = _create_second_restaurant()
    area(rest_b, fee="4.00")
    rev = web.get(CART).json()["revision"]
    b_cart = post(
        web,
        CART,
        revision=rev,
        mutation_id="mut-rest-b",
        lines=[
            {
                "restaurant_id": str(rest_b.pk),
                "item_id": str(item_b.pk),
                "quantity": 1,
                "selections": [],
            }
        ],
    )
    assert b_cart.status_code == 200
    original_cart = b_cart.json()

    # Without replace_cart -> 409 cart_restaurant_conflict, cart untouched
    conflict = post(web, _reorder_url(order_a["id"]))
    assert conflict.status_code == 409
    assert conflict.json() == {
        "error": "cart_restaurant_conflict",
        "current_restaurant_id": str(rest_b.pk),
        "order_restaurant_id": str(seeded.pk),
    }
    assert web.get(CART).json() == original_cart

    # With replace_cart=True -> replaces cart with restaurant A's available lines
    replaced = post(web, _reorder_url(order_a["id"]), replace_cart=True)
    assert replaced.status_code == 200, replaced.json()
    assert [line["restaurant_id"] for line in replaced.json()["cart"]["lines"]] == [str(seeded.pk)]
    assert [line["item_id"] for line in replaced.json()["cart"]["lines"]] == [str(item_a.pk)]
    assert Order.objects.count() == 1


def test_reorder_merges_with_same_restaurant_cart(reorder_setup):
    web, seeded, item_a, item_b, group, home = reorder_setup
    egg = group["choices"][0]
    order = _place_order_with_lines(
        web,
        home,
        [
            {
                "restaurant_id": str(seeded.pk),
                "item_id": str(item_a.pk),
                "quantity": 1,
                "selections": [{"group_id": group["id"], "choice_id": egg["id"]}],
            }
        ],
        submission_key="reord-merge-1",
    )

    rev = web.get(CART).json()["revision"]
    seed_cart = post(
        web,
        CART,
        revision=rev,
        mutation_id="mut-seed-same",
        lines=[
            {
                "restaurant_id": str(seeded.pk),
                "item_id": str(item_a.pk),
                "quantity": 2,
                "selections": [{"group_id": group["id"], "choice_id": egg["id"]}],
            },
            {
                "restaurant_id": str(seeded.pk),
                "item_id": str(item_b.pk),
                "quantity": 1,
                "selections": [],
            },
        ],
    )
    assert seed_cart.status_code == 200

    resp = post(web, _reorder_url(order["id"]))
    assert resp.status_code == 200, resp.json()
    lines_by_item = {line["item_id"]: line for line in resp.json()["cart"]["lines"]}
    assert lines_by_item[str(item_a.pk)]["quantity"] == 3
    assert lines_by_item[str(item_b.pk)]["quantity"] == 1


def test_reorder_restaurant_paused_closed_or_hidden_returns_409_leaving_cart_untouched(
    reorder_setup,
):
    web, seeded, item_a, item_b, group, home = reorder_setup
    egg = group["choices"][0]
    order = _place_order_with_lines(
        web,
        home,
        [
            {
                "restaurant_id": str(seeded.pk),
                "item_id": str(item_a.pk),
                "quantity": 1,
                "selections": [{"group_id": group["id"], "choice_id": egg["id"]}],
            }
        ],
        submission_key="reord-rest-unavail",
    )

    # Seed an existing cart item from the same restaurant to confirm cart stays untouched
    rev = web.get(CART).json()["revision"]
    existing = post(
        web,
        CART,
        revision=rev,
        mutation_id="mut-existing-1",
        lines=[
            {
                "restaurant_id": str(seeded.pk),
                "item_id": str(item_b.pk),
                "quantity": 1,
                "selections": [],
            }
        ],
    )
    assert existing.status_code == 200
    snapshot_before = existing.json()

    # 1. Paused
    pause = OrderingPause.objects.create(restaurant=seeded)
    r_paused = post(web, _reorder_url(order["id"]))
    assert r_paused.status_code == 409
    assert r_paused.json()["error"] == "restaurant_unavailable"
    assert r_paused.json()["added"] == []
    assert r_paused.json()["repriced"] == []
    assert r_paused.json()["skipped"][0]["reason"] == "restaurant_unavailable"
    assert web.get(CART).json() == snapshot_before
    pause.delete()

    # 2. Closed via service hours
    hours = ServiceHours.objects.create(
        restaurant=seeded,
        timezone="UTC",
        weekly=[None] * 7,
        exceptions={},
    )
    r_closed = post(web, _reorder_url(order["id"]))
    assert r_closed.status_code == 409
    assert r_closed.json()["error"] == "restaurant_unavailable"
    assert web.get(CART).json() == snapshot_before
    hours.delete()

    # 3. Hidden restaurant
    seeded.is_visible = False
    seeded.save()
    r_hidden = post(web, _reorder_url(order["id"]))
    assert r_hidden.status_code == 409
    assert r_hidden.json()["error"] == "restaurant_unavailable"
    assert web.get(CART).json() == snapshot_before


def test_reorder_payload_validation_cross_customer_and_auth(reorder_setup):
    web, seeded, item_a, _, group, home = reorder_setup
    egg = group["choices"][0]
    order = _place_order_with_lines(
        web,
        home,
        [
            {
                "restaurant_id": str(seeded.pk),
                "item_id": str(item_a.pk),
                "quantity": 1,
                "selections": [{"group_id": group["id"], "choice_id": egg["id"]}],
            }
        ],
        submission_key="reord-auth-1",
    )

    # Strict payload validation
    bad_key = post(web, _reorder_url(order["id"]), replace_cart=False, extra="nope")
    assert bad_key.status_code == 400
    assert bad_key.json() == {"error": "invalid_payload"}

    bad_type = post(web, _reorder_url(order["id"]), replace_cart="yes")
    assert bad_type.status_code == 400
    assert bad_type.json() == {"error": "invalid_payload"}

    # Missing order -> 404
    assert post(web, _reorder_url(uuid4())).status_code == 404

    # Cross-customer -> 404
    creds = {"email": "bob@example.org", "password": "strong-password-123"}
    User.objects.create_user(**creds, is_verified=True).grants.create(role="customer")
    bob, bob_headers = _bearer_client(creds["email"], creds["password"])
    cross = bob.post(
        _reorder_url(order["id"]),
        data="{}",
        content_type="application/json",
        **bob_headers,
    )
    assert cross.status_code == 404
    assert cross.json() == {"error": "order_not_found"}

    # Unauthenticated -> 401
    anon = Client()
    unauth = anon.post(_reorder_url(order["id"]), data="{}", content_type="application/json")
    assert unauth.status_code == 401

    # Expired/revoked session -> 401
    LoginSession.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
    assert post(web, _reorder_url(order["id"])).status_code == 401


@pytest.mark.parametrize("sqlstate", ["40001", "40P01"])
def test_reorder_maps_serialization_and_deadlock_errors_to_409_conflict(reorder_setup, sqlstate):
    web, seeded, item_a, _, group, home = reorder_setup
    egg = group["choices"][0]
    order = _place_order_with_lines(
        web,
        home,
        [
            {
                "restaurant_id": str(seeded.pk),
                "item_id": str(item_a.pk),
                "quantity": 1,
                "selections": [{"group_id": group["id"], "choice_id": egg["id"]}],
            }
        ],
        submission_key=f"reord-pg-{sqlstate}",
    )

    cause = Exception(f"pg error {sqlstate}")
    cause.sqlstate = sqlstate
    err = OperationalError("conflict")
    err.__cause__ = cause

    with patch("apps.orders.reorder.lock_cart", side_effect=err):
        resp = post(web, _reorder_url(order["id"]))

    assert resp.status_code == 409
    assert resp.json() == {"error": "conflict"}
