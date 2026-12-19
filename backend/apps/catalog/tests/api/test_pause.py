from django.test import Client

from apps.accounts.tests.test_lifecycle import post

from .test_hours import HOURS
from .test_operations import STOCK
from .test_workspace_menu import LIVE, chicken, partner

PAUSE = "workspace/pause"


def test_pause_and_resume_are_independent_of_closure_stock_and_publication(client, seeded, cafe):
    owner = partner(client, seeded, "owner")
    manager = Client()
    manager_id = partner(manager, seeded)
    outsider = Client()
    other = partner(outsider, cafe, "owner")
    guest = Client()
    menu = guest.get(LIVE).json()
    item = chicken(menu)["id"]
    url = f"/api/v1/restaurants/{seeded.pk}"

    assert post(manager, PAUSE, grant_id=manager_id, paused=True).status_code == 403
    assert post(outsider, PAUSE, grant_id=owner, paused=True).status_code == 403
    assert (
        post(outsider, PAUSE, grant_id=other, restaurant_id=str(seeded.pk), paused=True).status_code
        == 400
    )
    assert post(client, PAUSE, grant_id=owner, paused=1).status_code == 400
    for opened in (True, False):
        if not opened:
            assert (
                post(client, STOCK, grant_id=owner, item_id=item, in_stock=False).status_code == 200
            )
            assert (
                post(
                    client,
                    HOURS,
                    grant_id=owner,
                    revision=0,
                    timezone="UTC",
                    weekly=[None] * 7,
                    exceptions={},
                ).status_code
                == 200
            )
        for paused in (True, False):
            assert post(client, PAUSE, grant_id=owner, paused=paused).status_code == 200
            assert client.get("/api/v1/" + PAUSE, {"grant_id": owner}).json() == {"paused": paused}
            assert guest.get(url + "/availability").json() == {
                "open": opened,
                "paused": paused,
                "sold_out": [] if opened else [item],
            }
            assert guest.get(url + "/products/" + item).json()["availability"] == {
                "open": opened,
                "paused": paused,
                "in_stock": opened,
            }
            assert guest.get(LIVE).json() == menu
