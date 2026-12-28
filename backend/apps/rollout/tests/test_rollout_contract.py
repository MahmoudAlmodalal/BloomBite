import json

import pytest
from django.test import Client

from apps.accounts.models import User
from apps.accounts.tests.test_addresses import CONFIRM, ENTRY, post
from apps.delivery.tests.test_coverage import area
from apps.orders.tests import test_hosted, test_offers, test_placement
from apps.orders.tests.test_dispatch import MERCHANT
from apps.orders.tests.test_expiry_and_console import _platform_cookie_client
from apps.promotions.tests.test_discovery import _make_campaign

CONTROL = "/api/v1/staff/rollout"
devices = test_placement.devices
seeded = test_placement.seeded
checkout = test_placement.checkout
dispatch = test_offers.dispatch
payment = test_hosted.payment
simulator = test_hosted.simulator


@pytest.fixture
def operator(db, settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    return _platform_cookie_client("pilot@example.test", can_manage=True)


def change(operator, **changes):
    client, _, grant = operator
    before = client.get(CONTROL).json()
    body = {
        key: before[key]
        for key in (
            "revision",
            "orders",
            "payments",
            "promotions",
            "dispatch",
            "customers",
            "areas",
        )
    }
    body.update(grant_id=grant.pk, reason="Pilot rehearsal")
    body.update(changes)
    return post(client, CONTROL, **body)


def test_admin_only_audited_switches_and_stale_writes(operator, settings):
    admin, user, grant = operator
    assert Client().get(CONTROL).status_code == 401
    support, _, role = _platform_cookie_client("support@example.test", support=True)
    assert support.get(CONTROL).status_code == 403
    assert post(support, CONTROL, grant_id=role.pk).status_code == 403
    csrf = Client(enforce_csrf_checks=True)
    csrf.cookies = admin.cookies
    denied = post(csrf, CONTROL, grant_id=grant.pk)
    assert denied.status_code == 403
    assert denied.json() == {"error": "csrf_failed"}
    assert "no-store" in denied["Cache-Control"]
    settings.DJANGO_ENV = "production"
    assert not admin.get(CONTROL).json()["approved"]
    assert change(operator, orders=True).status_code == 403
    settings.PILOT_APPROVED = True
    first = admin.get(CONTROL)
    assert "no-store" in first["Cache-Control"]
    assert first.json()["revision"] == 0
    assert change(operator, payments="false").status_code == 400
    assert change(operator, grant_id=role.pk).status_code == 403
    saved = change(operator, payments=True)
    assert saved.status_code == 200
    state = saved.json()
    assert state["actor_id"] == user.pk
    assert state["changed_at"] and state["reason"] == "Pilot rehearsal"
    assert state["revision"] == 1 and state["payments"] and not state["orders"]
    assert change(operator, revision=0, payments=False).status_code == 409
    assert admin.get(CONTROL).json() == state


def test_pilot_requires_explicit_approval_and_preserves_cart(devices, checkout, settings, tmp_path):
    web, _ = devices
    quote, _, _, _ = checkout
    cart = web.get(test_placement.CART).json()
    settings.DJANGO_ENV = "staging"
    settings.DELIVERY_ACCESS_FILE = tmp_path / "access.json"
    settings.DELIVERY_ACCESS_FILE.write_text(json.dumps([[ENTRY["latitude"], ENTRY["longitude"]]]))
    payload = {
        "quote_id": quote["quote_id"],
        "payment_method": "cash_on_delivery",
        "submission_key": "closed",
    }
    assert post(web, test_placement.ORDERS, **payload).status_code == 409
    assert web.get(test_placement.CART).json() == cart
    assert web.get(test_placement.ORDERS).json()["orders"] == []


def approve(operator, option, **overrides):
    return change(
        operator,
        **{
            "orders": True,
            "payments": True,
            "customers": [User.objects.get(email="sam@example.test").pk],
            "areas": [
                {
                    "restaurant_id": str(option.zone.restaurant_id),
                    "zone_id": option.zone_id,
                    "mode": option.mode,
                    "revision": option.zone.revision,
                }
            ],
            **overrides,
        },
    )


def test_pilot_scope_and_pauses_recheck_existing_quotes_but_allow_receipt_replay(
    operator, devices, checkout, settings
):
    web, native = devices
    quote, _, option, home = checkout
    settings.PILOT_APPROVED = True
    order = {
        "quote_id": quote["quote_id"],
        "payment_method": "cash_on_delivery",
        "submission_key": "pilot",
    }
    address = {"revision": 1, "address_id": home["id"], "address_revision": home["revision"]}
    assert post(web, test_placement.QUOTE, **address).status_code == 409
    assert approve(operator, option, customers=[]).status_code == 200
    assert post(native, test_placement.ORDERS, **order).status_code == 409
    assert approve(operator, option, areas=[]).status_code == 200
    assert post(web, test_placement.REVIEW, quote_id=quote["quote_id"]).status_code == 409
    assert approve(operator, option, customers=[True]).status_code == 400
    assert approve(operator, option).status_code == 200
    assert post(native, test_placement.QUOTE, **address).status_code == 200
    area = operator[0].get(CONTROL).json()["areas"][0]
    assert change(operator, areas=[{**area, "mode": "platform"}]).status_code == 400
    assert change(operator, areas=[{**area, "revision": 999}]).status_code == 400
    assert change(operator, orders=False).status_code == 200
    assert post(web, test_placement.ORDERS, **order).status_code == 409
    assert change(operator, orders=True, payments=False).status_code == 200
    assert post(web, test_placement.ORDERS, **order).json()["error"] == "cash_unavailable"
    assert change(operator, payments=True).status_code == 200
    created = post(web, test_placement.ORDERS, **order)
    assert created.status_code == 201
    assert (
        change(operator, orders=False, payments=False, promotions=False, dispatch=False).status_code
        == 200
    )
    replay = post(web, test_placement.ORDERS, **order).json()
    assert replay["replayed"] and replay["id"] == created.json()["id"]
    assert len(native.get(test_placement.ORDERS).json()["orders"]) == 1


def test_dispatch_pause_blocks_offers_and_accepts_but_preserves_assignments(
    operator, dispatch, settings
):
    trip, manager, scope = dispatch
    rider = test_offers.driver(trip.order.restaurant)
    settings.PILOT_APPROVED = True
    assert (
        post(manager, MERCHANT, **scope, action="offer", driver_id=rider[0].pk).status_code == 409
    )
    assert change(operator, dispatch=True).status_code == 200
    offer = test_offers.offer(dispatch, rider)
    assert change(operator, dispatch=False).status_code == 200
    assert test_offers.inbox(rider) == []
    assert test_offers.answer(rider, offer).status_code == 409
    assert change(operator, dispatch=True).status_code == 200
    assert test_offers.answer(rider, offer).status_code == 200
    assert change(operator, dispatch=False).status_code == 200
    assert test_offers.inbox(rider)[0]["reference"] == trip.order.reference
    assert post(manager, MERCHANT, **scope, action="release", offer_id=offer).status_code == 200


def test_promotions_pause_stops_public_offers_and_reprices_at_checkout(
    operator, devices, checkout, seeded, settings
):
    web, _ = devices
    _, _, option, home = checkout
    settings.PILOT_APPROVED = settings.PROMOTIONS_ENABLED = True
    _make_campaign(seeded, operator[1])
    assert approve(operator, option, promotions=True).status_code == 200
    coupons = "/api/v1/promotions/coupons"
    assert web.get(coupons).json()["coupons"]
    body = {
        "revision": 1,
        "address_id": home["id"],
        "address_revision": home["revision"],
        "coupon_code": "SAVE10",
    }
    quote = post(web, test_placement.QUOTE, **body).json()
    assert quote["discount"] == "10.00"
    assert change(operator, promotions=False).status_code == 200
    assert web.get(coupons).json()["coupons"] == []
    refreshed = post(web, test_placement.REVIEW, quote_id=quote["quote_id"])
    assert refreshed.status_code == 409
    assert post(web, test_placement.QUOTE, **body).json()["coupon_error"] == "disabled"
    assert change(operator, promotions=True).status_code == 200
    assert post(web, test_placement.QUOTE, **body).json()["discount"] == "10.00"


def test_active_capture_and_refund_reconcile_while_all_intake_paused(
    operator, devices, payment, settings
):
    web, phone = devices
    placed = post(web, test_placement.ORDERS, **payment).json()
    url = placed["payment_url"]
    receipt = f"{test_placement.ORDERS}/{placed['id']}"
    assert Client().post(url + "/session", {"action": "delay"}, content_type="application/json").status_code == 200
    settings.PILOT_APPROVED = True
    assert change(operator).status_code == 200
    assert Client().post(url + "/session", {"action": "approve"}, content_type="application/json").status_code == 404
    assert test_hosted.callback(url).status_code == 200
    assert phone.get(receipt).json()["payment_status"] == "paid"
    settings.SIMULATOR_REFUND_OUTCOME = "timeout"
    assert post(web, receipt + "/cancel").status_code == 200
    settings.SIMULATOR_REFUND_OUTCOME = "completed"
    staff, _, grant = operator
    reconcile = "/api/v1/staff/payments/reconcile"
    body = {
        "grant_id": grant.pk,
        "reference": placed["reference"],
        "evidence": "Provider ticket",
        "resolution": "Check delayed reversal",
    }
    assert post(staff, reconcile, **body).json()["resolved"]
    assert post(staff, reconcile, **body).status_code == 409
    assert len(phone.get(receipt).json()["returns"]) == 1


def test_coverage_cannot_expand_beyond_reviewed_zone(operator, devices, checkout, settings):
    web, _ = devices
    _, _, option, home = checkout
    settings.PILOT_APPROVED = True
    body = {
        "restaurant_id": str(option.zone.restaurant_id),
        "address_id": home["id"],
        "revision": home["revision"],
    }
    saved = "/api/v1/account/coverage"
    temporary = "/api/v1/delivery/coverage"
    guest = {
        "restaurant_id": body["restaurant_id"],
        "destination": post(web, CONFIRM, **ENTRY).json()["destination"],
    }
    assert post(web, saved, **body).json() == {"eligible": False}
    assert post(Client(), temporary, **guest).json() == {"eligible": False}
    assert approve(operator, option).status_code == 200
    assert post(web, saved, **body).json()["eligible"]
    assert post(Client(), temporary, **guest).json()["eligible"]
    option.zone.revision += 1
    option.zone.save()
    assert not post(web, saved, **body).json()["eligible"]
    assert not post(Client(), temporary, **guest).json()["eligible"]
    assert approve(operator, option).status_code == 200
    assert post(web, saved, **body).json()["eligible"]


def test_discovery_matches_checkout_zone_priority_and_approved_mode(
    operator, checkout, seeded, settings
):
    _, _, option, _ = checkout
    settings.PILOT_APPROVED = True
    guest = Client()
    route = "/api/v1/discovery/search"
    params = {"q": seeded.name_en, "latitude": ENTRY["latitude"], "longitude": ENTRY["longitude"]}
    assert guest.get(route, {"q": seeded.name_en}).json()["total"] > 0
    assert guest.get(route, params).json()["total"] == 0
    assert approve(operator, option).status_code == 200
    assert guest.get(route, params).json()["total"] > 0
    # Checkout picks the highest-priority matching zone before testing approval.
    overlapping = area(seeded, priority=2)
    assert guest.get(route, params).json()["total"] == 0
    assert approve(operator, overlapping).status_code == 200
    assert guest.get(route, params).json()["total"] > 0
    overlapping.zone.revision += 1
    overlapping.zone.save()
    assert guest.get(route, params).json()["total"] == 0
    assert approve(operator, overlapping).status_code == 200
    overlapping.zone.options.create(
        mode="platform", enabled=True, fee="4.50", minimum_subtotal="30.00", currency="ILS"
    )
    overlapping.zone.selected_mode = "platform"
    overlapping.zone.save()
    assert guest.get(route, params).json()["total"] == 0


def test_destination_favorites_require_active_customer_admission(
    operator, devices, checkout, seeded, settings
):
    _, dish, option, _ = checkout
    web, native = devices
    route = "/api/v1/account/favorites"
    for kind, target in (("restaurant", seeded), ("product", dish)):
        saved = post(web, route, action="save", target_type=kind, target_id=str(target.pk))
        assert saved.status_code == 200
    settings.PILOT_APPROVED = True
    coords = {"latitude": ENTRY["latitude"], "longitude": ENTRY["longitude"]}
    assert approve(operator, option, customers=[]).status_code == 200
    assert Client().get(route, coords).status_code == 401
    hidden = native.get(route, coords).json()["favorites"]
    assert len(hidden) == 2
    assert all(not item["available"] and item["target"] is None for item in hidden)
    assert approve(operator, option).status_code == 200
    assert all(item["available"] for item in web.get(route, coords).json()["favorites"])
    assert change(operator, orders=False).status_code == 200
    assert not any(item["available"] for item in web.get(route, coords).json()["favorites"])
    assert all(item["available"] for item in web.get(route).json()["favorites"])


def test_public_admission_is_production_only_and_bound_to_active_approval(
    operator, devices, checkout, settings, tmp_path, monkeypatch
):
    web, native = devices
    quote, _, option, home = checkout
    settings.DELIVERY_ACCESS_FILE = tmp_path / "access.json"
    settings.DELIVERY_ACCESS_FILE.write_text(json.dumps([[home["latitude"], home["longitude"]]]))
    settings.DJANGO_ENV = "production"
    settings.PILOT_APPROVED = True
    monkeypatch.delenv("PUBLIC_ROLLOUT_APPROVAL", raising=False)
    scope = {
        "restaurant_id": str(option.zone.restaurant_id),
        "address_id": home["id"],
        "revision": home["revision"],
    }
    route = "/api/v1/account/coverage"
    assert approve(operator, option, customers=[]).status_code == 200
    state = operator[0].get(CONTROL).json()
    approval = f"{state['revision']}@{state['changed_at']}"
    assert state["approved"] and not post(web, route, **scope).json()["eligible"]
    for invalid in ("true", str(state["revision"]), approval + " ", f"0@{state['changed_at']}"):
        monkeypatch.setenv("PUBLIC_ROLLOUT_APPROVAL", invalid)
        assert not post(web, route, **scope).json()["eligible"]
    monkeypatch.setenv("PUBLIC_ROLLOUT_APPROVAL", approval)
    settings.DJANGO_ENV = "staging"
    assert not post(web, route, **scope).json()["eligible"]
    settings.DJANGO_ENV = "production"
    settings.PILOT_APPROVED = False
    assert not post(web, route, **scope).json()["eligible"]
    settings.PILOT_APPROVED = True
    assert post(Client(), route, **scope).status_code == 401
    assert post(web, route, **scope).json()["eligible"]
    assert post(native, test_placement.REVIEW, quote_id=quote["quote_id"]).status_code == 200
    # Any edit, even with unchanged areas and switches, returns to the pilot list.
    assert change(operator, reason="Scope recheck").status_code == 200
    assert not post(web, route, **scope).json()["eligible"]
    assert post(native, test_placement.REVIEW, quote_id=quote["quote_id"]).status_code == 409
    assert approve(operator, option).status_code == 200
    assert post(web, route, **scope).json()["eligible"]


def test_public_admission_preserves_zone_revision_and_payment_and_order_pauses(
    operator, devices, checkout, settings, tmp_path, monkeypatch
):
    web, _ = devices
    quote, _, option, home = checkout
    settings.DELIVERY_ACCESS_FILE = tmp_path / "access.json"
    settings.DELIVERY_ACCESS_FILE.write_text(json.dumps([[home["latitude"], home["longitude"]]]))
    settings.DJANGO_ENV = "production"
    settings.PILOT_APPROVED = True
    order = {
        "quote_id": quote["quote_id"],
        "payment_method": "cash_on_delivery",
        "submission_key": "expanded",
    }

    def bind(**switches):
        response = approve(operator, option, customers=[], **switches)
        assert response.status_code == 200
        state = response.json()
        monkeypatch.setenv("PUBLIC_ROLLOUT_APPROVAL", f"{state['revision']}@{state['changed_at']}")

    bind(orders=False)
    assert post(web, test_placement.ORDERS, **order).status_code == 409
    bind(areas=[])
    assert post(web, test_placement.ORDERS, **order).status_code == 409
    bind(payments=False)
    assert post(web, test_placement.ORDERS, **order).json()["error"] == "cash_unavailable"
    bind()
    option.zone.revision += 1
    option.zone.save()
    address = {"revision": 1, "address_id": home["id"], "address_revision": home["revision"]}
    assert post(web, test_placement.QUOTE, **address).status_code == 409
    bind()
    assert post(web, test_placement.ORDERS, **order).status_code == 409
    fresh = post(web, test_placement.QUOTE, **address).json()
    reviewed = post(web, test_placement.REVIEW, quote_id=fresh["quote_id"]).json()
    order["quote_id"] = reviewed["quote_id"]
    created = post(web, test_placement.ORDERS, **order)
    assert created.status_code == 201
    monkeypatch.delenv("PUBLIC_ROLLOUT_APPROVAL")
    replay = post(web, test_placement.ORDERS, **order).json()
    assert replay["replayed"] and replay["id"] == created.json()["id"]
