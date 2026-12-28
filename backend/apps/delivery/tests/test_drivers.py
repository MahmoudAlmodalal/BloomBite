from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.db import connections
from django.test import Client

from apps.accounts.models import OperatorEvent
from apps.accounts.tests.test_lifecycle import PASSWORD, admin_login, employee, login, post
from apps.catalog.models import Restaurant

from ..models import Driver

pytestmark = pytest.mark.django_db
ROSTER = "/api/v1/staff/drivers"
LEGACY_ROSTER = "/api/v1/staff/console/drivers"
SHIFT = "/api/v1/delivery/driver"


@pytest.fixture
def admin(client):
    user = admin_login(client)
    user.language = "en"
    user.save()
    return user.grants.get().pk


@pytest.fixture
def driver():
    return employee(role="driver").grants.get()


@pytest.fixture
def cafe():
    return Restaurant.objects.create(slug="cafe", is_visible=False)


def action(admin, driver, fleet="platform", action="approve"):
    driver.refresh_from_db()
    return {
        "grant_id": admin,
        "driver_id": driver.pk,
        "revision": driver.revision,
        "fleet": str(fleet),
        "action": action,
    }


def _roster_post(client, payload):
    return client.post(ROSTER, payload, content_type="application/json")


def sign_in(device, driver):
    return post(
        device, "auth/login", email=driver.user.email, password=PASSWORD, workspace="driver"
    )


def test_pending_role_and_unauthorized_operators(client, driver, cafe):
    assert sign_in(client, driver).status_code == 403
    assert client.get(ROSTER).status_code == 401
    assert client.get(SHIFT).status_code == 401
    login(client, driver.user.email)
    assert post(client, "workspace/select", grant_id=driver.pk).status_code == 403
    assert client.get(SHIFT, {"grant_id": driver.pk}).status_code == 403
    assert post(client, "delivery/driver", grant_id=driver.pk, available=True).status_code == 403
    assert _roster_post(client, action(driver.pk, driver)).status_code == 403

    owner = employee("owner@example.org", "restaurant", restaurant=cafe, member_role="owner")
    grant = login(client, owner.email)["grants"][0]
    post(client, "workspace/select", grant_id=grant["id"])
    assert _roster_post(client, action(grant["id"], driver, cafe.pk)).status_code == 403
    staff = admin_login(client, can_manage=False).grants.get()
    assert client.get(ROSTER).status_code == 403
    assert client.get(LEGACY_ROSTER).status_code == 403
    assert _roster_post(client, action(staff.pk, driver)).status_code == 403
    assert not Driver.objects.exists()


def test_roster_permissions_scope_and_conflicts(client, admin, driver, cafe):
    legacy = client.get(LEGACY_ROSTER, {"fleet": "pending"})
    assert legacy.status_code == 302
    assert legacy["Location"] == "/admin/drivers?fleet=pending"
    retired = client.post(LEGACY_ROSTER, action(admin, driver, cafe.pk))
    assert retired.status_code == 410
    assert retired.json() == {"error": "legacy_html_retired"}
    assert "no-store" in retired.headers["Cache-Control"]

    assert driver.user.email in client.get(ROSTER, {"fleet": "pending"}).content.decode()
    change = action(admin, driver, cafe.pk)
    assert _roster_post(client, {**change, "grant_id": driver.pk}).status_code == 403
    assert _roster_post(client, {**change, "driver_id": admin}).status_code == 400
    assert _roster_post(client, {**change, "fleet": "invalid"}).status_code == 400
    assert _roster_post(client, {**change, "available": True}).status_code == 400
    assert _roster_post(client, change).status_code == 200
    assert _roster_post(client, change).status_code == 409
    assert driver.user.email not in client.get(ROSTER, {"fleet": "platform"}).content.decode()
    cafe_roster = client.get(ROSTER, {"fleet": str(cafe.pk)}).json()
    assert [item["email"] for item in cafe_roster["items"]] == [driver.user.email]
    assert cafe_roster["items"][0]["approved"] is True
    assert cafe_roster["items"][0]["available"] is False
    event = OperatorEvent.objects.get(action="driver_approve")
    assert event.restaurant_id == cafe.pk and event.target_user_id == driver.user_id
    assert event.before == {"state": "pending"}


@pytest.mark.parametrize("merchant", [False, True])
def test_availability_reconnect_switches_and_suspension(
    client, admin, driver, cafe, settings, merchant
):
    fleet = cafe.pk if merchant else "platform"
    assert _roster_post(client, action(admin, driver, fleet)).status_code == 200
    device = Client()
    assert sign_in(device, driver).json()["grant_id"] == driver.pk
    scope = {"grant_id": driver.pk}
    assert device.get(SHIFT, scope).json()["available"] is False
    assert post(device, "delivery/driver", grant_id=admin, available=True).status_code == 403
    assert post(device, "delivery/driver", **scope, available=1).status_code == 400
    assert (
        post(device, "delivery/driver", **scope, available=True, mode="platform").status_code == 400
    )
    settings.MERCHANT_DRIVERS_ENABLED = not merchant
    settings.PLATFORM_DRIVERS_ENABLED = merchant
    saved = post(device, "delivery/driver", **scope, available=True).json()
    assert saved["available"] and not saved["eligible"] and not saved["enabled"]
    settings.MERCHANT_DRIVERS_ENABLED = settings.PLATFORM_DRIVERS_ENABLED = True
    native = Client()
    token = post(
        native, "auth/native-login", email=driver.user.email, password=PASSWORD, workspace="driver"
    ).json()["token"]
    native.defaults["HTTP_AUTHORIZATION"] = f"Bearer {token}"
    current = native.get(SHIFT, scope).json()
    assert current["available"] and current["eligible"] and current["enabled"]
    assert current["restaurant_id"] == (str(cafe.pk) if merchant else None)
    assert Driver.objects.eligible_for("platform", cafe.pk).exists() is not merchant
    assert Driver.objects.eligible_for("merchant", cafe.pk).exists() is merchant
    other = Restaurant.objects.create(slug="other", is_visible=False)
    assert not Driver.objects.eligible_for("merchant", other.pk).exists()
    assert not Driver.objects.eligible_for("merchant", None).exists()
    assert not Driver.objects.eligible_for("unknown", cafe.pk).exists()
    assert not post(native, "delivery/driver", **scope, available=False).json()["eligible"]
    assert not device.get(SHIFT, scope).json()["available"]
    assert post(device, "delivery/driver", **scope, available=True).json()["eligible"]

    assert _roster_post(client, action(admin, driver, fleet, "suspend")).status_code == 200
    assert not Driver.objects.eligible_for(current["mode"], cafe.pk).exists()
    assert device.get(SHIFT, scope).status_code == 401
    assert post(native, "delivery/driver", **scope, available=True).status_code == 401
    assert sign_in(Client(), driver).status_code == 403
    login(device, driver.user.email)
    assert post(device, "workspace/select", grant_id=driver.pk).status_code == 403
    assert _roster_post(client, action(admin, driver, fleet)).status_code == 200
    assert native.get(SHIFT, scope).status_code == 401
    assert sign_in(device, driver).status_code == 200
    assert not device.get(SHIFT, scope).json()["available"]


def test_reassignment_revokes_driver_only(client, admin, driver, cafe, settings):
    settings.PLATFORM_DRIVERS_ENABLED = settings.MERCHANT_DRIVERS_ENABLED = True
    driver.user.grants.create(role="customer")
    customer = Client()
    login(customer, driver.user.email)
    assert customer.get(SHIFT, {"grant_id": driver.pk}).status_code == 403
    assert _roster_post(client, action(admin, driver)).status_code == 200
    device = Client()
    sign_in(device, driver)
    assert post(device, "delivery/driver", grant_id=driver.pk, available=True).json()["eligible"]
    assert _roster_post(client, action(admin, driver, cafe.pk)).status_code == 200
    assert device.get(SHIFT, {"grant_id": driver.pk}).status_code == 401
    assert customer.get("/api/v1/auth/session").status_code == 200
    assert not Driver.objects.eligible_for("platform", cafe.pk).exists()
    assert not Driver.objects.eligible_for("merchant", cafe.pk).exists()


@pytest.mark.django_db(transaction=True)
def test_suspension_cannot_be_undone_by_in_flight_availability(client, admin, driver, settings):
    settings.PLATFORM_DRIVERS_ENABLED = True
    assert _roster_post(client, action(admin, driver)).status_code == 200
    device = Client()
    assert sign_in(device, driver).status_code == 200
    suspend = action(admin, driver, action="suspend")
    start = Barrier(2)

    def change(suspending):
        try:
            start.wait(timeout=10)
            if suspending:
                return _roster_post(client, suspend).status_code
            return post(device, "delivery/driver", grant_id=driver.pk, available=True).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        suspension, availability = pool.map(change, (True, False))
    assert availability in (200, 401, 403, 409)
    # A serialization conflict requires a fresh transaction before claiming success.
    if suspension == 409:
        suspension = _roster_post(client, suspend).status_code
    assert suspension == 200
    assert not Driver.objects.eligible_for("platform", None).exists()
    assert not Driver.objects.get(grant=driver).available
    assert device.get(SHIFT, {"grant_id": driver.pk}).status_code == 401
