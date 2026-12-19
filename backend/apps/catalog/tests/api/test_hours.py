from datetime import datetime

from django.test import Client
from django.utils import timezone

from apps.accounts.tests.test_lifecycle import post

from .test_operations import STOCK
from .test_workspace_menu import LIVE, chicken, partner

HOURS = "workspace/hours"
NIGHT = {"start": "18:00", "end": "02:00"}


def test_local_overnight_hours_and_date_exceptions_preserve_stock(client, seeded, monkeypatch):
    grant = partner(client, seeded, "owner")
    guest = Client()
    menu = guest.get(LIVE).json()
    dish = chicken(menu)["id"]
    assert post(client, STOCK, grant_id=grant, item_id=dish, in_stock=False).status_code == 200
    hours = {
        "timezone": "Asia/Tokyo",
        "weekly": [NIGHT] * 5 + [None, None],
        "exceptions": {"2026-12-16": None, "2026-12-17": {"start": "10:00", "end": "12:00"}},
    }
    response = post(client, HOURS, grant_id=grant, revision=0, **hours)
    assert response.status_code == 200
    assert client.get("/api/v1/" + HOURS, {"grant_id": grant}).json() == {**hours, "revision": 1}
    url = f"/api/v1/restaurants/{seeded.pk}"
    for instant, opened in [
        ("2026-12-14T08:59Z", False),  # Monday 17:59 JST
        ("2026-12-14T09:00Z", True),
        ("2026-12-14T16:59Z", True),  # Tuesday 01:59 JST
        ("2026-12-14T17:00Z", False),
        ("2026-12-15T09:00Z", True),
        ("2026-12-15T15:00Z", False),  # Wednesday closure takes precedence at midnight
        ("2026-12-16T09:00Z", False),
        ("2026-12-17T01:00Z", True),  # Thursday special service
        ("2026-12-17T03:00Z", False),
        ("2026-12-17T09:00Z", False),
        ("2026-12-18T09:00Z", True),  # Friday regular opening
        ("2026-12-18T16:00Z", True),  # Saturday carry-over
        ("2026-12-19T09:00Z", False),
    ]:
        monkeypatch.setattr(
            timezone, "now", lambda instant=instant: datetime.fromisoformat(instant)
        )
        assert guest.get(url + "/availability").json() == {
            "open": opened,
            "paused": False,
            "sold_out": [dish],
        }
        assert guest.get(url + "/products/" + dish).json()["availability"] == {
            "open": opened,
            "paused": False,
            "in_stock": False,
        }
    assert guest.get(LIVE).json() == menu


def test_only_owner_can_set_valid_hours_for_their_selected_restaurant(client, seeded, cafe):
    grant = partner(client, seeded, "owner")
    outsider = Client()
    other = partner(outsider, cafe, "owner")
    manager = Client()
    manager_id = partner(manager, seeded)
    original = client.get("/api/v1/" + HOURS, {"grant_id": grant}).json()
    assert original["revision"] == 0
    assert manager.get("/api/v1/" + HOURS, {"grant_id": manager_id}).status_code == 403
    assert post(manager, HOURS, grant_id=manager_id, **original).status_code == 403
    assert post(outsider, HOURS, grant_id=grant, **original).status_code == 403
    assert (
        post(outsider, HOURS, grant_id=other, restaurant_id=str(seeded.pk), **original).status_code
        == 400
    )
    for bad in [
        {"timezone": "Fake/Zone"},
        {"timezone": "../etc"},
        {"weekly": [None] * 6},
        {"weekly": [{"start": "25:00", "end": "02:00"}] * 7},
        {"weekly": [{"start": "02:00", "end": "02:00"}] * 7},
        {"exceptions": {"2026-02-29": None}},
        {"exceptions": {"2026-02-28": {"start": "07:00"}}},
        {"exceptions": {"2026-02-28": {"start": [], "end": "14:00"}}},
    ]:
        assert post(client, HOURS, grant_id=grant, **(original | bad)).status_code == 400
    assert client.get("/api/v1/" + HOURS, {"grant_id": grant}).json() == original
    assert post(client, HOURS, grant_id=grant, **original).status_code == 200
    assert post(client, HOURS, grant_id=grant, **original).status_code == 409
    assert client.get(f"/api/v1/restaurants/{seeded.pk}/availability").json()["open"]
