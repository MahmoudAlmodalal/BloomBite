from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.db import connections
from django.test import Client

from apps.catalog.models import Restaurant

from .test_lifecycle import admin_login, employee, login, post

pytestmark = pytest.mark.django_db


def restaurant(slug):
    return Restaurant.objects.create(
        slug=slug, name_ar="اسم", name_en=slug, description_ar="وصف", description_en="Sample"
    )


def test_legacy_assignment_is_kitchen_only(client):
    user = employee(role="restaurant", restaurant=restaurant("local"))
    grant = login(client, user.email)["grants"][0]
    assert grant["member_role"] == "kitchen"
    assert not any(grant[key] for key in ("operations", "support", "finance"))


def test_same_user_switch_invalidates_stale_tabs(client):
    user = employee(role="restaurant", restaurant=restaurant("first"), member_role="owner")
    first = user.grants.get()
    second = user.grants.create(
        role="restaurant", restaurant=restaurant("second"), member_role="owner"
    )
    login(client, user.email)
    for grant in (first, second):
        assert post(client, "workspace/select", grant_id=grant.pk).status_code == 200
    url = "/api/v1/workspace/team"
    assert client.get("/api/v1/workspace", {"grant_id": first.pk}).status_code == 403
    assert client.get("/api/v1/workspace", {"grant_id": second.pk}).status_code == 200
    assert client.get(url, {"grant_id": first.pk}).status_code == 403
    assert client.get(url, {"grant_id": second.pk}).status_code == 200
    path = "workspace/profile"
    current = client.get("/api/v1/" + path, {"grant_id": second.pk}).json()
    fields = {"revision": current["revision"], "name_en": "Stale tab"}
    assert post(client, path, grant_id=first.pk, **fields).status_code == 403
    assert (
        post(
            client, path + f"?restaurant_id={first.restaurant_id}", grant_id=second.pk, **fields
        ).status_code
        == 400
    )
    assert client.get("/api/v1/" + path, {"grant_id": second.pk}).json() == current


def test_owner_saves_private_revision_and_manager_only_reads(client):
    listing = restaurant("local")
    user = employee(role="restaurant", restaurant=listing, member_role="owner")
    owner = login(client, user.email)["grants"][0]["id"]
    post(client, "workspace/select", grant_id=owner)
    path = "workspace/profile"
    initial = client.get("/api/v1/" + path, {"grant_id": owner})
    assert initial.status_code == 200
    revision = initial.json()["revision"]
    assert (
        post(
            client, path, grant_id=owner, revision=revision, restaurant_id=str(listing.pk)
        ).status_code
        == 400
    )
    saved = post(client, path, grant_id=owner, revision=revision, name_en="Private update")
    assert saved.status_code == 200
    assert saved.json()["name_en"] == "Private update"
    assert (
        post(client, path, grant_id=owner, revision=revision, name_en="Old tab").status_code == 409
    )
    manager = employee(
        "manager2@example.com", role="restaurant", restaurant=listing, member_role="manager"
    )
    grant = login(client, manager.email)["grants"][0]["id"]
    post(client, "workspace/select", grant_id=grant)
    progress = client.get("/api/v1/" + path, {"grant_id": grant})
    assert progress.json()["state"] == "draft"
    assert "email" not in progress.json()
    assert (
        post(
            client, "workspace/submit", grant_id=grant, revision=saved.json()["revision"]
        ).status_code
        == 403
    )


@pytest.mark.django_db(transaction=True)
def test_concurrent_review_has_one_winner(client):
    import pyotp

    listing = restaurant("review")
    user = employee(role="restaurant", restaurant=listing, member_role="owner")
    owner = login(client, user.email)["grants"][0]["id"]
    post(client, "workspace/select", grant_id=owner)
    path = "workspace/profile"
    initial = client.get("/api/v1/" + path, {"grant_id": owner}).json()
    saved = post(
        client,
        path,
        grant_id=owner,
        revision=initial["revision"],
        email="contact@example.org",
        phone="+123456789",
    ).json()
    submitted = post(client, "workspace/submit", grant_id=owner, revision=saved["revision"]).json()
    assert submitted["state"] == "submitted"

    first, second = Client(), Client()
    admin = admin_login(first)
    reviewer = employee("reviewer@example.test", "platform", operations=True)
    second_id = login(second, reviewer.email)["grants"][0]["id"]
    secret = post(second, "auth/mfa/enroll").json()["secret"]
    post(second, "auth/mfa/verify", code=pyotp.TOTP(secret).now())
    assert post(second, "workspace/select", grant_id=second_id).status_code == 200
    start = Barrier(2)

    def review(params):
        browser, grant, action = params
        try:
            start.wait(timeout=5)
            return browser.post(
                "/api/v1/staff/restaurants/review",
                {
                    "action": action,
                    "grant_id": grant,
                    "restaurant_id": str(listing.pk),
                    "revision": submitted["revision"],
                    "reason": "Review decision",
                },
                content_type="application/json",
            ).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(
            pool.map(
                review, [(first, admin.grants.get().pk, "return"), (second, second_id, "approve")]
            )
        )
    assert sorted(outcomes) == [200, 409]
    result = client.get("/api/v1/" + path, {"grant_id": owner}).json()
    assert result["state"] == ("returned" if outcomes[0] == 200 else "approved")
    assert client.get("/api/v1/restaurants/review").status_code == 404


def test_edit_history_records_changed_fields_and_redacts_private_data(client):
    admin = admin_login(client)
    listing = restaurant("private")
    form = {"grant_id": admin.grants.get().pk, "restaurant_id": str(listing.pk)}
    assert (
        client.post(
            "/api/v1/staff/restaurants/drafts/save",
            {
                **form,
                "revision": 1,
                "email": "case@example.org",
                "phone": "+123456789",
            },
            content_type="application/json",
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/v1/staff/restaurants/visibility",
            {
                **form,
                "action": "suspend",
                "revision": 2,
                "reason": "Verify case@example.org or +123456789",
            },
            content_type="application/json",
        ).status_code
        == 200
    )
    history = client.get("/api/v1/staff/audit").content.decode()
    assert "email" in history and "phone" in history and "Verify" in history
    assert "case@example.org" not in history and "123456789" not in history
