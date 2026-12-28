from pathlib import Path

import pytest
import yaml
from django.conf import settings
from django.test import Client, override_settings
from jsonschema import Draft202012Validator

from .support import make_restaurant, offer, reviewer_client, workspace_client

pytestmark = pytest.mark.django_db
OWNER = "/api/v1/workspace/promotions/board"
STAFF = "/api/v1/staff/promotions"
BANNERS = "/api/v1/staff/banners"
SPEC = yaml.safe_load((Path(settings.BASE_DIR).parent / "docs/backend/openapi.yaml").read_text())


def response_data(response, path, method):
    assert response.status_code == 200, response.content
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    expected = SPEC["paths"][path.removeprefix("/api/v1")][method]["responses"]["200"]
    schema = expected["content"]["application/json"]["schema"]
    Draft202012Validator({"components": SPEC["components"], **schema}).validate(response.json())
    return response.json()


def post(client, path, grant, **fields):
    response = client.post(path, {"grant_id": grant.pk, **fields}, content_type="application/json")
    if response.status_code == 200:
        response_data(response, path, "post")
    return response


def test_campaign_review_is_scoped_and_revision_checked():
    cafe = make_restaurant("cafe")
    owner, _, grant = workspace_client(restaurant=cafe)
    other, _, other_grant = workspace_client(restaurant=make_restaurant("other"))
    reviewer, _, staff = reviewer_client()
    first = owner.get(OWNER, {"grant_id": grant.pk})
    assert response_data(first, OWNER, "get")["values"]["eligible_restaurant_ids"] == [str(cafe.pk)]
    created = post(owner, OWNER, grant, action="create", **offer()).json()["selected"]
    assert created["status"] == "draft"
    query = {"grant_id": other_grant.pk, "campaign_id": created["id"]}
    assert other.get(OWNER, query).status_code == 404
    assert other.get(STAFF, query).status_code == 403
    submitted = post(
        owner,
        OWNER,
        grant,
        action="submit",
        campaign_id=created["id"],
        revision=created["revision"],
    ).json()["selected"]
    assert submitted["status"] == "submitted"
    review = {"campaign_id": created["id"], "revision": submitted["revision"]}
    assert (
        post(
            reviewer, STAFF, staff, action="approve", campaign_id=created["id"], revision="9" * 4500
        ).status_code
        == 400
    )
    assert post(reviewer, STAFF, staff, **review, action="reject").status_code == 400
    approved = post(reviewer, STAFF, staff, **review, action="approve").json()["selected"]
    assert approved["status"] == "approved"
    assert approved["versions"][0]["terms_ar"] == "خصم ١٠ على الطلبات فوق ٥٠"
    assert len(approved["events"]) == 3
    assert post(reviewer, STAFF, staff, **review, action="approve").status_code == 409
    result = reviewer.get(STAFF, {"grant_id": staff.pk, "view": "usage"})
    usage = response_data(result, STAFF, "get")["usage"]
    assert usage[0]["remaining_budget"] == "500.00"


def test_banner_management_requires_operations_and_visible_destinations():
    cafe = make_restaurant("cafe")
    cafe.is_visible = True
    cafe.save()
    owner, _, grant = workspace_client(restaurant=cafe)
    reviewer, _, staff = reviewer_client()
    assert owner.get(BANNERS, {"grant_id": grant.pk}).status_code == 403
    assert reviewer.get(BANNERS, {"grant_id": grant.pk}).status_code == 403
    response_data(reviewer.get(BANNERS, {"grant_id": staff.pk}), BANNERS, "get")
    draft = post(owner, OWNER, grant, action="create", **offer()).json()["selected"]
    submitted = post(
        owner, OWNER, grant, action="submit", campaign_id=draft["id"], revision=draft["revision"]
    ).json()["selected"]
    post(
        reviewer,
        STAFF,
        staff,
        action="approve",
        campaign_id=draft["id"],
        revision=submitted["revision"],
    )
    data = offer()
    fields = {
        "campaign_id": draft["id"],
        "restaurant_id": str(cafe.pk),
        "title_ar": "عرض",
        "title_en": "Sale",
        "starts_at": data["active_from"],
        "ends_at": data["active_until"],
        "image_url_ar": "https://cdn.example.test/ar.jpg",
        "image_url_en": "https://cdn.example.test/en.jpg",
        "is_active": True,
    }
    created = post(reviewer, BANNERS, staff, action="create", **fields).json()["banners"][0]
    assert created["is_active"]
    toggle = {
        "action": "toggle",
        "banner_id": created["banner_id"],
        "updated_at": created["updated_at"],
    }
    assert not post(reviewer, BANNERS, staff, **toggle).json()["banners"][0]["is_active"]
    assert post(reviewer, BANNERS, staff, **toggle).status_code == 409
    fields["image_url_en"] = "http://cdn.example.test/media"
    assert post(reviewer, BANNERS, staff, action="create", **fields).status_code == 400


@override_settings(DASHBOARD_ROLLOUT_GROUPS="promotions")
def test_rollout_preserves_legacy_fallback_without_redirecting_actions():
    owner, _, grant = workspace_client(restaurant=make_restaurant("cafe"))
    reviewer, _, staff = reviewer_client()
    for client, active, source, destination in [
        (owner, grant, "workspace/promotions/dashboard", "/workspace/promotions"),
        (owner, grant, "workspace/promotions/monitor", "/workspace/promotions?view=usage"),
        (reviewer, staff, "staff/console/promotions", "/admin/promotions"),
        (reviewer, staff, "staff/console/promotions/usage", "/admin/promotions?view=usage"),
        (reviewer, staff, "staff/console/banners", "/admin/banners"),
    ]:
        path = f"/api/v1/{source}"
        params = {"grant_id": active.pk}
        redirect = client.get(path, params)
        assert redirect.status_code == 302
        assert redirect["Location"] == destination
        assert "no-store" in redirect["Cache-Control"]
        legacy = client.get(path, {**params, "legacy": "1"})
        assert legacy.status_code == 302
        assert legacy["Location"] == destination
        assert "no-store" in legacy["Cache-Control"]
    create = owner.post(
        "/api/v1/workspace/promotions/dashboard",
        {"grant_id": grant.pk, "action": "create", **offer()},
    )
    assert create.status_code == 410
    assert create.json() == {"error": "legacy_html_retired"}
    assert "no-store" in create["Cache-Control"]


@pytest.mark.parametrize("path", [OWNER, STAFF, BANNERS])
def test_private_grant_and_csrf_checks(path):
    assert Client().get(path).status_code == 401
    client, _, grant = (
        workspace_client(restaurant=make_restaurant("cafe")) if path == OWNER else reviewer_client()
    )
    assert client.get(path, {"grant_id": grant.pk + 1}).status_code == 403
    assert client.get(path, {"grant_id": grant.pk}, HTTP_X_IDENTITY_ID="0").status_code == 401
    protected = Client(enforce_csrf_checks=True)
    protected.cookies = client.cookies
    denied = post(protected, path, grant, action="create")
    assert denied.status_code == 403
    assert denied.json() == {"error": "csrf_failed"}
    assert "no-store" in denied["Cache-Control"]
