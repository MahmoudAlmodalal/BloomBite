import time

import pytest
from django.test import Client

from apps.delivery.models import Driver

from ..models import User

BOOK = "/api/v1/account/addresses"
CONFIRM = "/api/v1/delivery/confirm"
ENTRY = {
    "address": "12 Market Road",
    "instructions": "Side door by the orange tree",
    "latitude": "31.521111",
    "longitude": "34.451234",
}


def post(device, path=BOOK, **data):
    return device.post(path, data, content_type="application/json")


@pytest.fixture
def devices(db, settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
    credentials = {"email": "sam@example.test", "password": "private sample"}
    user = User.objects.create_user(**credentials, is_verified=True)
    user.grants.create(role="customer")
    Driver.objects.create(grant=user.grants.create(role="driver"), approved=True)
    web = Client()
    assert post(web, "/api/v1/auth/login", **credentials).status_code == 200
    token = post(Client(), "/api/v1/auth/native-login", **credentials).json()["token"]
    return web, Client(HTTP_AUTHORIZATION="Bearer " + token)


def create(device, name="Home", **changes):
    destination = post(device, CONFIRM, **{**ENTRY, **changes}).json()["destination"]
    response = post(device, action="create", name=name, destination=destination)
    assert response.status_code == 200
    return response.json()["addresses"]


def test_customer_can_save_and_reopen_a_confirmed_destination_across_devices(devices, caplog):
    web, native = devices
    (saved,) = create(web)
    assert saved == dict(ENTRY, name="Home", id=saved["id"], is_default=True, revision=1)
    response = native.get(BOOK)
    assert response.json() == {"addresses": [saved]}
    assert "no-store" in response["Cache-Control"]
    for value in ENTRY.values():
        assert value not in caplog.text


def reference(saved):
    return {"id": saved["id"], "revision": saved["revision"]}


def test_move_and_rename_only_after_reconfirmation_and_reject_stale_changes(devices):
    web, native = devices
    (home,) = create(web)
    edit = dict(action="update", name="Office", **reference(home))
    changed = {**ENTRY, "latitude": "31.511111", "instructions": "Ring twice"}
    destination = post(native, CONFIRM, **changed).json()["destination"]
    for invalid in (
        changed,
        {**destination, "latitude": "31.511212"},
        {**destination, "instructions": "Back"},
    ):
        result = post(native, **edit, destination=invalid)
        assert result.status_code == 400
        assert result.json() == {"error": "unconfirmed_destination"}
    assert web.get(BOOK).json() == {"addresses": [home]}
    expected = dict(home, **changed, name="Office", revision=2)
    result = post(native, **edit, destination=destination)
    assert result.json() == {"addresses": [expected]}
    stale = post(web, **edit, destination=destination)
    assert stale.status_code == 409
    assert stale.json() == {"error": "address_changed"}
    assert web.get(BOOK).json() == {"addresses": [expected]}


def test_one_default_survives_switches_and_removals(devices):
    web, native = devices
    create(web)
    home, work = create(native, "Work", address="1 Palm Lane")
    assert home["is_default"] and not work["is_default"]
    result = post(web, action="default", **reference(work))
    expected = [dict(home, is_default=False), dict(work, is_default=True)]
    assert result.json() == {"addresses": expected}
    assert native.get(BOOK).json() == {"addresses": expected}
    assert post(native, action="remove", **reference(work)).json() == {"addresses": [home]}
    assert post(web, action="default", **reference(work)).status_code == 404
    assert post(web, action="remove", **reference(home)).json() == {"addresses": []}
    assert native.get(BOOK).json() == {"addresses": []}


def test_guests_and_other_customers_cannot_access_a_destination(devices):
    web, native = devices
    (saved,) = create(web)
    guest = Client()
    assert guest.get(BOOK).status_code == 401
    destination = post(guest, CONFIRM, **ENTRY).json()["destination"]
    payload = {"name": "Test", "destination": destination}
    assert post(guest, action="create", **payload).status_code == 401
    credentials = {"email": "other@example.test", "password": "another example"}
    user = User.objects.create_user(**credentials, is_verified=True)
    user.grants.create(role="customer")
    other = Client()
    assert post(other, "/api/v1/auth/login", **credentials).status_code == 200
    assert other.get(BOOK).json() == {"addresses": []}
    assert other.get(BOOK, {"id": saved["id"]}).status_code == 400
    for action in ("update", "default", "remove"):
        data = payload if action == "update" else {}
        response = post(other, action=action, **reference(saved), **data)
        assert response.status_code == 404
        assert response.json() == {"error": "address_not_found"}
    assert other.get(BOOK).json() == {"addresses": []}
    assert native.get(BOOK).json() == {"addresses": [saved]}


def test_expired_and_forged_confirmations_do_not_create_saved_addresses(devices, monkeypatch):
    web, native = devices
    destination = post(web, CONFIRM, **ENTRY).json()["destination"]
    forged = {**destination, "confirmation": "forged"}
    response = post(native, action="create", name="Work", destination=forged)
    assert response.status_code == 400
    assert response.json() == {"error": "unconfirmed_destination"}
    later = time.time() + 1801
    monkeypatch.setattr(time, "time", lambda: later)
    response = post(native, action="create", name="Work", destination=destination)
    assert response.status_code == 400
    assert response.json() == {"error": "unconfirmed_destination"}
    assert web.get(BOOK).json() == {"addresses": []}


def test_operational_workspace_cannot_read_or_remove_saved_addresses(devices):
    web, native = devices
    (saved,) = create(native)
    grants = web.get("/api/v1/auth/session").json()["grants"]
    driver = next(g for g in grants if g["role"] == "driver")
    assert post(web, "/api/v1/workspace/select", grant_id=driver["id"]).status_code == 200
    assert web.get(BOOK).status_code == 403
    assert post(web, action="remove", **reference(saved)).status_code == 403
    assert native.get(BOOK).json() == {"addresses": [saved]}


@pytest.mark.django_db(transaction=True)
def test_concurrent_first_saves_leave_one_default(devices):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import connections

    start = Barrier(2)
    destination = post(devices[0], CONFIRM, **ENTRY).json()["destination"]

    def save(device, name):
        try:
            start.wait(timeout=10)
            response = post(device, action="create", name=name, destination=destination)
            if response.status_code == 409:
                assert response.json() == {"error": "retry"}
                response = post(device, action="create", name=name, destination=destination)
            assert response.status_code == 200
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        list(pool.map(save, devices, ("Home", "Work")))
    saved = devices[0].get(BOOK).json()["addresses"]
    assert {item["name"] for item in saved} == {"Home", "Work"}
    assert sum(item["is_default"] for item in saved) == 1
