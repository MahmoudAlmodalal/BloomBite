import pytest
from django.db import IntegrityError, transaction
from django.test import Client

from apps.accounts.tests.test_addresses import post
from apps.orders.models import Order, Trip
from apps.orders.tests import test_placement
from apps.orders.tests.test_expiry_and_console import (
    KITCHEN_ORDERS_URL,
    ORDERS_CONSOLE_URL,
    _make_order,
    _make_restaurant,
    _make_user,
    _platform_cookie_client,
)

devices = test_placement.devices
seeded = test_placement.seeded
checkout = test_placement.checkout
PLATFORM = "/api/v1/staff/console/dispatch"
MERCHANT = "/api/v1/workspace/dispatch"


@pytest.fixture(autouse=True)
def dispatch_settings(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    settings.PLATFORM_DRIVERS_ENABLED = True
    settings.MERCHANT_DRIVERS_ENABLED = True


def workspace(restaurant, role):
    user = _make_user(f"{role}-{restaurant.slug}@example.test")
    grant = user.grants.create(role="restaurant", restaurant=restaurant, member_role=role)
    client = Client()
    login = post(client, "/api/v1/auth/login", email=user.email, password="secret password")
    assert login.status_code == 200
    assert post(client, "/api/v1/workspace/select", grant_id=grant.pk).status_code == 200
    return client, grant.pk


def accept(kitchen, grant_id, order):
    result = post(
        kitchen, f"{KITCHEN_ORDERS_URL}/{order.pk}/accept", grant_id=grant_id, prep_time_minutes=20
    )
    assert result.status_code == 200


def test_checkout_mode_survives_coverage_edits_and_independent_rollout(
    devices, seeded, checkout, settings
):
    customer, _ = devices
    quote, _, option, _ = checkout
    placed = post(
        customer,
        test_placement.ORDERS,
        quote_id=quote["quote_id"],
        payment_method="cash_on_delivery",
        submission_key="dispatch",
    )
    assert placed.status_code == 201
    merchant = Order.objects.get(pk=placed.json()["id"])
    assert merchant.fulfillment_mode == "merchant"
    assert not Trip.objects.exists()

    # Coverage changes after checkout, before the restaurant accepts.
    option.mode = "platform"
    option.save()
    option.zone.selected_mode = "platform"
    option.zone.save()
    platform = _make_order(merchant.customer, seeded)
    platform.fulfillment_mode = "platform"
    platform.save()

    kitchen, cook_id = workspace(seeded, "kitchen")
    manager, grant_id = workspace(seeded, "manager")
    ops, _, _ = _platform_cookie_client("ops@example.test", operations=True)
    settings.MERCHANT_DRIVERS_ENABLED = False
    accept(kitchen, cook_id, merchant)
    accept(kitchen, cook_id, platform)
    assert manager.get(MERCHANT, {"grant_id": grant_id}).status_code == 403
    queue = ops.get(PLATFORM)
    assert queue.status_code == 200
    assert "no-store" in queue["Cache-Control"]
    assert 'href="/api/v1/staff/console/drivers"' in queue.content.decode()
    assert 'href="/api/v1/staff/console/dispatch"' in queue.content.decode()
    assert platform.reference in queue.content.decode()
    assert merchant.reference not in queue.content.decode()
    assert "12 Market St" not in queue.content.decode()

    settings.MERCHANT_DRIVERS_ENABLED = True
    settings.PLATFORM_DRIVERS_ENABLED = False
    assert ops.get(PLATFORM).status_code == 403
    console = ops.get("/api/v1/staff/console").content.decode()
    assert 'href="/api/v1/staff/console/drivers"' in console
    assert 'href="/api/v1/staff/console/dispatch"' not in console
    trips = manager.get(MERCHANT, {"grant_id": grant_id}).json()["trips"]
    assert [trip["reference"] for trip in trips] == [merchant.reference]
    with pytest.raises(IntegrityError), transaction.atomic():
        Trip.objects.create(order_id=merchant.pk)


@pytest.mark.django_db
def test_queues_follow_kitchen_stages_and_operations_cancellation():
    restaurant = _make_restaurant()
    customer = _make_user("customer@example.test")
    merchant = _make_order(customer, restaurant)
    platform = _make_order(customer, restaurant)
    platform.fulfillment_mode = "platform"
    platform.save()
    kitchen, cook_id = workspace(restaurant, "kitchen")
    manager, grant_id = workspace(restaurant, "manager")
    ops, _, ops_grant = _platform_cookie_client("ops@example.test", operations=True)
    for order in (merchant, platform):
        accept(kitchen, cook_id, order)

    for stage, label in (
        ("accepted", "Accepted"),
        ("preparing", "Preparing"),
        ("ready", "Ready for pickup"),
    ):
        if stage != "accepted":
            for order in (merchant, platform):
                response = post(
                    kitchen,
                    f"{KITCHEN_ORDERS_URL}/{order.pk}/stage",
                    grant_id=cook_id,
                    status=stage,
                )
                assert response.status_code == 200
        assert label in ops.get(PLATFORM).content.decode()
        queue = manager.get(MERCHANT, {"grant_id": grant_id})
        assert queue.status_code == 200
        assert "no-store" in queue["Cache-Control"]
        assert queue.json()["trips"] == [
            {
                "id": str(merchant.trip.pk),
                "reference": merchant.reference,
                "order_status": stage,
                "prep_time_minutes": 20,
            }
        ]

    for order in (merchant, platform):
        cancelled = ops.post(
            ORDERS_CONSOLE_URL,
            {
                "action": "cancel",
                "reason": "Restaurant closed",
                "grant_id": ops_grant.pk,
                "order_id": str(order.pk),
            },
        )
        assert cancelled.status_code == 200
        assert Trip.objects.get(order=order).status == Trip.Status.CANCELLED
    assert manager.get(MERCHANT, {"grant_id": grant_id}).json() == {"trips": []}
    assert platform.reference not in ops.get(PLATFORM).content.decode()


@pytest.mark.django_db
def test_dispatch_rejects_foreign_scopes_and_unprivileged_sessions():
    restaurant = _make_restaurant()
    order = _make_order(_make_user("customer@example.test"), restaurant)
    kitchen, cook_id = workspace(restaurant, "kitchen")
    owner, grant_id = workspace(restaurant, "owner")
    other, other_id = workspace(_make_restaurant("other"), "owner")
    ops, _, _ = _platform_cookie_client("ops@example.test", operations=True)
    support, _, _ = _platform_cookie_client("support@example.test", support=True)
    accept(kitchen, cook_id, order)
    assert (
        owner.get(MERCHANT, {"grant_id": grant_id}).json()["trips"][0]["reference"]
        == order.reference
    )
    assert other.get(MERCHANT, {"grant_id": other_id}).json() == {"trips": []}
    assert other.get(MERCHANT, {"grant_id": grant_id}).status_code == 403
    assert kitchen.get(MERCHANT, {"grant_id": cook_id}).status_code == 403
    assert owner.get(MERCHANT).status_code == 403
    assert owner.get(PLATFORM).status_code == 403
    assert ops.get(MERCHANT, {"grant_id": grant_id}).status_code == 403
    assert support.get(PLATFORM).status_code == 403
    assert ops.get(PLATFORM, {"mode": "merchant"}).status_code == 400
    assert owner.get(MERCHANT, {"grant_id": grant_id, "mode": "platform"}).status_code == 400
    assert (
        other.get(MERCHANT, {"grant_id": other_id, "restaurant_id": restaurant.pk}).status_code
        == 400
    )
