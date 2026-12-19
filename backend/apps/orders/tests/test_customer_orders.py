from datetime import timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from django.test import Client
from django.urls import include, path
from django.utils import timezone
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import csrf_exempt

from apps.accounts.models import LoginSession, User
from apps.accounts.tests import test_addresses
from apps.accounts.tests.test_addresses import create, post
from apps.catalog.models import MenuItem
from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.test_choices import extras
from apps.delivery.tests.test_coverage import area
from apps.orders import customer_views
from apps.orders.models import Order, OrderEvent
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
]

pytestmark = pytest.mark.urls(__name__)


def _restaurant_payload(client):
    response = client.get("/api/v1/restaurants/samboro-ramen")
    assert response.status_code == 200
    return response.json()


def _bearer_client(email, password):
    client = Client()
    response = post(client, "/api/v1/auth/native-login", email=email, password=password)
    assert response.status_code == 200
    token = response.json()["token"]
    return client, {"HTTP_AUTHORIZATION": f"Bearer {token}"}


def _place_live_order(web, seeded, home, *, item, group, submission_key, notes=""):
    line = {
        "item_id": str(item.pk),
        "restaurant_id": str(seeded.pk),
        "quantity": 1,
        "selections": [{"group_id": group["id"], "choice_id": group["choices"][0]["id"]}],
    }
    cart_resp = post(web, CART, revision=0, mutation_id=f"mut-{submission_key}", lines=[line])
    if cart_resp.status_code != 200:
        current_rev = web.get(CART).json()["revision"]
        cart_resp = post(
            web, CART, revision=current_rev, mutation_id=f"mut-{submission_key}", lines=[line]
        )
    assert cart_resp.status_code == 200
    rev = cart_resp.json()["revision"]
    quote_resp = post(
        web, QUOTE, revision=rev, address_id=home["id"], address_revision=home["revision"]
    )
    assert quote_resp.status_code == 200
    review_resp = post(web, "/api/v1/account/quote/review", quote_id=quote_resp.json()["quote_id"])
    assert review_resp.status_code == 200
    order_resp = post(
        web,
        ORDERS,
        quote_id=review_resp.json()["quote_id"],
        payment_method="cash_on_delivery",
        submission_key=submission_key,
        notes=notes,
    )
    assert order_resp.status_code == 201
    return order_resp.json()


@pytest.fixture
def order_setup(devices, seeded):
    web, _ = devices
    (home,) = create(web)
    area(seeded, fee="5.00")
    payload = _restaurant_payload(web)
    item = MenuItem.objects.get(pk=payload["sections"][0]["items"][0]["id"])
    group = extras()
    item.groups = [group]
    item.save()
    return web, seeded, item, group, home


def test_list_orders_filters_current_past_all_and_rejects_invalid_scope(order_setup):
    web, seeded, item, group, home = order_setup

    o1 = _place_live_order(web, seeded, home, item=item, group=group, submission_key="ord-cur-1")
    o2 = _place_live_order(web, seeded, home, item=item, group=group, submission_key="ord-past-1")
    o3 = _place_live_order(web, seeded, home, item=item, group=group, submission_key="ord-past-2")

    Order.objects.filter(pk=o1["id"]).update(order_status="preparing")
    Order.objects.filter(pk=o2["id"]).update(
        order_status="delivered", delivery_status="delivered", payment_status="paid"
    )
    Order.objects.filter(pk=o3["id"]).update(order_status="cancelled", delivery_status="cancelled")

    all_resp = web.get(ORDERS)
    assert all_resp.status_code == 200
    assert "no-store" in all_resp["Cache-Control"]
    all_body = all_resp.json()
    assert all_body["scope"] == "all"
    assert [row["id"] for row in all_body["orders"]] == [o3["id"], o2["id"], o1["id"]]
    assert all("timeline" not in row for row in all_body["orders"])

    cur_resp = web.get(f"{ORDERS}?scope=current")
    assert cur_resp.status_code == 200
    assert "no-store" in cur_resp["Cache-Control"]
    assert cur_resp.json()["scope"] == "current"
    assert [row["id"] for row in cur_resp.json()["orders"]] == [o1["id"]]

    past_resp = web.get(f"{ORDERS}?scope=past")
    assert past_resp.status_code == 200
    assert "no-store" in past_resp["Cache-Control"]
    assert past_resp.json()["scope"] == "past"
    assert [row["id"] for row in past_resp.json()["orders"]] == [o3["id"], o2["id"]]

    bad_resp = web.get(f"{ORDERS}?scope=invalid")
    assert bad_resp.status_code == 400
    assert bad_resp.json() == {"error": "invalid_scope"}
    assert "no-store" in bad_resp["Cache-Control"]


def test_bilingual_snapshot_remains_stable_after_catalog_edits(order_setup):
    web, seeded, item, group, home = order_setup
    created = _place_live_order(
        web, seeded, home, item=item, group=group, submission_key="ord-snap-1", notes="No onions"
    )
    original_rest_name = created["restaurant_name"]
    original_line_name = created["lines"][0]["name"]
    original_amount = created["lines"][0]["amount"]
    original_total = created["total"]

    # Mutate live restaurant and menu item after placement
    seeded.name_en = "Renamed Bistro"
    seeded.name_ar = "مطعم جديد"
    seeded.save()
    item.name_en = "Renamed Dish"
    item.name_ar = "طبق جديد"
    item.price = Decimal("999.00")
    item.save()

    detail_resp = web.get(f"{ORDERS}/{created['id']}")
    assert detail_resp.status_code == 200
    assert "no-store" in detail_resp["Cache-Control"]
    detail = detail_resp.json()
    assert detail["restaurant_name"] == original_rest_name
    assert detail["lines"][0]["name"] == original_line_name
    assert detail["lines"][0]["amount"] == original_amount
    assert detail["total"] == original_total
    assert detail["notes"] == "No onions"
    assert len(detail["timeline"]) == 1


def test_live_status_refresh_reflects_server_status_and_prep_time(order_setup):
    web, seeded, item, group, home = order_setup
    created = _place_live_order(
        web, seeded, home, item=item, group=group, submission_key="ord-refresh-1"
    )

    order = Order.objects.get(pk=created["id"])
    order.order_status = "preparing"
    order.delivery_status = "assigned"
    order.prep_time_minutes = 25
    order.save(update_fields=["order_status", "delivery_status", "prep_time_minutes"])
    OrderEvent.objects.create(
        order=order,
        event_type="accepted",
        from_status="awaiting_acceptance",
        to_status="accepted",
        actor=None,
        actor_role="restaurant",
        reason="",
        metadata={"prep_time_minutes": 25},
    )
    OrderEvent.objects.create(
        order=order,
        event_type="preparing",
        from_status="accepted",
        to_status="preparing",
        actor=None,
        actor_role="restaurant",
        reason="",
        metadata={},
    )

    refreshed = web.get(f"{ORDERS}/{created['id']}")
    assert refreshed.status_code == 200
    body = refreshed.json()
    assert body["order_status"] == "preparing"
    assert body["delivery_status"] == "assigned"
    assert body["payment_status"] == "cash_due"
    assert body["prep_time_minutes"] == 25
    assert [e["to_status"] for e in body["timeline"]] == [
        "awaiting_acceptance",
        "accepted",
        "preparing",
    ]


def test_cross_customer_list_isolation_and_detail_404(order_setup):
    web, seeded, item, group, home = order_setup
    alice_order = _place_live_order(
        web, seeded, home, item=item, group=group, submission_key="ord-alice-1"
    )

    creds = {"email": "bob@example.org", "password": "strong-password-123"}
    User.objects.create_user(**creds, is_verified=True).grants.create(role="customer")
    bob_client, bob_headers = _bearer_client(creds["email"], creds["password"])

    bob_list = bob_client.get(ORDERS, **bob_headers)
    assert bob_list.status_code == 200
    assert bob_list.json() == {"orders": [], "scope": "all"}

    bob_detail = bob_client.get(f"{ORDERS}/{alice_order['id']}", **bob_headers)
    assert bob_detail.status_code == 404
    assert bob_detail.json() == {"error": "order_not_found"}
    assert "no-store" in bob_detail["Cache-Control"]

    missing_detail = web.get(f"{ORDERS}/{uuid4()}")
    assert missing_detail.status_code == 404
    assert missing_detail.json() == {"error": "order_not_found"}


def test_unauthenticated_and_revoked_requests_return_401(order_setup):
    web, seeded, item, group, home = order_setup
    created = _place_live_order(
        web, seeded, home, item=item, group=group, submission_key="ord-auth-1"
    )

    anon = Client()
    list_resp = anon.get(ORDERS)
    assert list_resp.status_code == 401
    assert "no-store" in list_resp["Cache-Control"]

    detail_resp = anon.get(f"{ORDERS}/{created['id']}")
    assert detail_resp.status_code == 401
    assert "no-store" in detail_resp["Cache-Control"]

    LoginSession.objects.update(expires_at=timezone.now() - timedelta(seconds=1))
    assert web.get(ORDERS).status_code == 401
    assert web.get(f"{ORDERS}/{created['id']}").status_code == 401
