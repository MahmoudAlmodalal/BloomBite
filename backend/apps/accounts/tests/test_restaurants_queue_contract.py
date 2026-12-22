"""OpenAPI contract, pagination, filter validation, and auth tests for /api/v1/staff/restaurants."""

import re
import uuid
from datetime import timedelta

import pytest
from django.http import HttpResponse
from django.test import Client
from django.utils import timezone

from apps.accounts.core import _digest
from apps.accounts.models import Grant, LoginSession, User
from apps.catalog.models import Restaurant, RestaurantApplication
from apps.catalog.tests.api.helpers import SPEC, check_schema

QUEUE = "/api/v1/staff/restaurants"


def validate_staff_get(response, url, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    path = url.split("?", 1)[0].removeprefix("/api/v1")
    if path not in SPEC["paths"] and re.fullmatch(r"/staff/restaurants/[0-9a-f-]+", path):
        path = "/staff/restaurants/{restaurant_id}"
    definition = SPEC["paths"][path]["get"]["responses"][str(status)]
    data = response.json()
    check_schema(data, definition["content"]["application/json"]["schema"])
    return data


def _session_client(user, grant, *, mfa_verified=True, native=False, active=True):
    if not active:
        grant.active = False
        grant.save(update_fields=["active"])
    token = f"rq-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:6]}"
    LoginSession.objects.create(
        user=user,
        grant=grant,
        mfa_verified=mfa_verified,
        native=native,
        token_digest=_digest(token),
        expires_at=timezone.now() + timedelta(hours=1),
    )
    if native:
        return Client(HTTP_AUTHORIZATION=f"Bearer {token}")
    client = Client()
    client.cookies["bb_session"] = token
    return client


def _make_restaurant(slug, *, state="draft", visible=False, suspended=False, email="", phone=""):
    restaurant = Restaurant.objects.create(
        slug=slug,
        name_en=f"Name {slug}",
        name_ar=f"اسم {slug}",
        description_en=f"Desc {slug}",
        description_ar=f"وصف {slug}",
        is_visible=visible,
        suspended=suspended,
    )
    RestaurantApplication.objects.create(
        restaurant=restaurant,
        state=state,
        name_en=f"App {slug}",
        name_ar=f"تطبيق {slug}",
        description_en=f"App desc {slug}",
        description_ar=f"وصف تطبيق {slug}",
        email=email or f"{slug}@example.test",
        phone=phone or "+97055512345",
        reason="Reviewed note" if state in ("approved", "returned") else "",
    )
    return restaurant


@pytest.mark.django_db
def test_queue_and_detail_enforce_auth_mfa_role_and_get_only():
    target = _make_restaurant("gate-check", state="submitted")
    detail_url = f"{QUEUE}/{target.pk}"

    anon = Client()
    assert validate_staff_get(anon.get(QUEUE), QUEUE, 401) == {"error": "unauthorized"}
    assert validate_staff_get(anon.get(detail_url), detail_url, 401) == {"error": "unauthorized"}

    customer = User.objects.create_user("rq-cust@example.test", "Sample-Password!", is_verified=True)
    cust_grant = Grant.objects.create(user=customer, role="customer")
    cust_client = _session_client(customer, cust_grant)
    assert validate_staff_get(cust_client.get(QUEUE), QUEUE, 403) == {"error": "forbidden"}
    assert validate_staff_get(cust_client.get(detail_url), detail_url, 403) == {"error": "forbidden"}

    # Support-only reviewer is restricted (operations capability required).
    support = User.objects.create_user("rq-sup@example.test", "Sample-Password!", is_verified=True)
    sup_grant = Grant.objects.create(user=support, role="platform", support=True)
    sup_client = _session_client(support, sup_grant)
    assert validate_staff_get(sup_client.get(QUEUE), QUEUE, 403) == {"error": "forbidden"}
    assert validate_staff_get(sup_client.get(detail_url), detail_url, 403) == {"error": "forbidden"}

    # Finance-only reviewer is restricted.
    finance = User.objects.create_user("rq-fin@example.test", "Sample-Password!", is_verified=True)
    fin_grant = Grant.objects.create(user=finance, role="platform", finance=True)
    fin_client = _session_client(finance, fin_grant)
    assert validate_staff_get(fin_client.get(QUEUE), QUEUE, 403) == {"error": "forbidden"}

    # Unverified MFA platform grant -> 403.
    no_mfa = User.objects.create_user("rq-nomfa@example.test", "Sample-Password!", is_verified=True)
    no_mfa_grant = Grant.objects.create(user=no_mfa, role="platform", operations=True)
    no_mfa_client = _session_client(no_mfa, no_mfa_grant, mfa_verified=False)
    assert validate_staff_get(no_mfa_client.get(QUEUE), QUEUE, 403) == {"error": "forbidden"}

    # Native Bearer -> 403 (browser-only endpoint).
    native = User.objects.create_user("rq-native@example.test", "Sample-Password!", is_verified=True)
    native_grant = Grant.objects.create(user=native, role="platform", can_manage=True)
    native_client = _session_client(native, native_grant, native=True)
    assert validate_staff_get(native_client.get(QUEUE), QUEUE, 403) == {"error": "forbidden"}
    assert validate_staff_get(native_client.get(detail_url), detail_url, 403) == {"error": "forbidden"}

    # Revoked grant -> 401.
    revoked = User.objects.create_user("rq-rev@example.test", "Sample-Password!", is_verified=True)
    revoked_grant = Grant.objects.create(user=revoked, role="platform", operations=True)
    revoked_client = _session_client(revoked, revoked_grant, active=False)
    assert validate_staff_get(revoked_client.get(QUEUE), QUEUE, 401) == {"error": "unauthorized"}

    # Mismatched X-Identity-ID -> 401; POST -> 405.
    ops = User.objects.create_user("rq-ops@example.test", "Sample-Password!", is_verified=True)
    ops_grant = Grant.objects.create(user=ops, role="platform", operations=True)
    ops_client = _session_client(ops, ops_grant)
    assert validate_staff_get(
        ops_client.get(QUEUE, HTTP_X_IDENTITY_ID=str(ops.pk + 1)), QUEUE, 401
    ) == {"error": "unauthorized"}
    assert ops_client.post(QUEUE).status_code == 405
    assert ops_client.post(detail_url).status_code == 405


@pytest.mark.django_db
def test_queue_server_side_paging_filtering_ordering_empty_and_invalid_params():
    ops = User.objects.create_user(
        "rq-pager@example.test", "Sample-Password!", is_verified=True, language="en"
    )
    ops_grant = Grant.objects.create(user=ops, role="platform", operations=True)
    client = _session_client(ops, ops_grant)

    # Seed 34 restaurants across draft/submitted/approved (zero returned -> tests empty match).
    for idx in range(30):
        _make_restaurant(f"draft-{idx:02d}", state="draft")
    for idx in range(2):
        _make_restaurant(f"submitted-{idx:02d}", state="submitted")
    for idx in range(2):
        _make_restaurant(f"approved-{idx:02d}", state="approved", visible=True)

    page1 = validate_staff_get(client.get(QUEUE), QUEUE, 200)
    assert page1["page"] == 1
    assert page1["page_size"] == 30
    assert page1["total_count"] == 34
    assert page1["total_pages"] == 2
    assert page1["has_next"] is True
    assert page1["has_previous"] is False
    assert len(page1["items"]) == 30
    # Submitted applications are prioritized first (matches legacy console.py).
    assert [row["state"] for row in page1["items"][:2]] == ["submitted", "submitted"]

    # A create response can be lost when the new draft falls outside the first page.
    missing = next(f"draft-{n:02d}" for n in range(30)
                   if all(row["slug"] != f"draft-{n:02d}" for row in page1["items"]))
    matched = validate_staff_get(client.get(QUEUE, {"slug": missing}), QUEUE, 200)
    assert [row["slug"] for row in matched["items"]] == [missing]
    assert matched["total_count"] == 1
    assert validate_staff_get(client.get(QUEUE, {"slug": "draft"}), QUEUE, 200)["items"] == []
    for query in ("slug=", "slug=wrong!", "slug=draft&slug=draft"):
        assert validate_staff_get(client.get(f"{QUEUE}?{query}"), QUEUE, 400)["error"] == "invalid_query"

    page2 = validate_staff_get(client.get(f"{QUEUE}?page=2"), f"{QUEUE}?page=2", 200)
    assert page2["page"] == 2
    assert len(page2["items"]) == 4
    assert page2["has_next"] is False
    assert page2["has_previous"] is True
    assert not ({r["id"] for r in page1["items"]} & {r["id"] for r in page2["items"]})

    # Bounded custom page_size works.
    small = validate_staff_get(
        client.get(f"{QUEUE}?state=draft&page=2&page_size=10"),
        f"{QUEUE}?state=draft&page=2&page_size=10",
        200,
    )
    assert small["total_count"] == 30
    assert small["total_pages"] == 3
    assert len(small["items"]) == 10
    assert all(row["state"] == "draft" for row in small["items"])

    # Empty match for state with zero rows.
    empty = validate_staff_get(client.get(f"{QUEUE}?state=returned"), f"{QUEUE}?state=returned", 200)
    assert empty["items"] == []
    assert empty["total_count"] == 0
    assert empty["total_pages"] == 0
    assert empty["has_next"] is False
    assert empty["has_previous"] is False

    # Out-of-range valid page returns empty items cleanly.
    beyond = validate_staff_get(client.get(f"{QUEUE}?page=9"), f"{QUEUE}?page=9", 200)
    assert beyond["items"] == []
    assert beyond["has_next"] is False
    assert beyond["has_previous"] is True

    # Invalid filters & oversized page_size rejected cleanly.
    assert validate_staff_get(client.get(f"{QUEUE}?state=bogus"), QUEUE, 400) == {
        "error": "invalid_state"
    }
    assert validate_staff_get(client.get(f"{QUEUE}?page=0"), QUEUE, 400) == {
        "error": "invalid_page"
    }
    assert validate_staff_get(client.get(f"{QUEUE}?page=abc"), QUEUE, 400) == {
        "error": "invalid_page"
    }
    assert validate_staff_get(client.get(f"{QUEUE}?page_size=51"), QUEUE, 400) == {
        "error": "invalid_page_size"
    }
    assert validate_staff_get(client.get(f"{QUEUE}?email=leak@example.test"), QUEUE, 400) == {
        "error": "invalid_query"
    }
    assert validate_staff_get(client.get(f"{QUEUE}?state=draft&state=approved"), QUEUE, 400) == {
        "error": "invalid_query"
    }


@pytest.mark.django_db
def test_detail_returns_authorized_fields_omits_private_secrets_and_404s_missing():
    ops = User.objects.create_user(
        "rq-detail@example.test", "Sample-Password!", is_verified=True, language="ar"
    )
    ops_grant = Grant.objects.create(user=ops, role="platform", can_manage=True)
    client = _session_client(ops, ops_grant)

    restaurant = _make_restaurant(
        "olive-house",
        state="returned",
        email="olive@example.test",
        phone="+970599000111",
    )
    owner_user = User.objects.create_user(
        "olive-owner@example.test", "TopSecret-Password!", is_verified=True, phone="+970599999999"
    )
    Grant.objects.create(user=owner_user, role="restaurant", restaurant=restaurant, member_role="owner")

    detail_url = f"{QUEUE}/{restaurant.pk}"
    data = validate_staff_get(client.get(detail_url), detail_url, 200)
    assert data["slug"] == "olive-house"
    assert data["state"] == "returned"
    assert data["state_label"] == "معادة للتعديل"
    assert data["email"] == "olive@example.test"
    assert data["phone"] == "+970599000111"
    assert data["owners"] == [
        {"id": data["owners"][0]["id"], "revision": 1, "email": "olive-owner@example.test"}
    ]
    # Owner user secrets/unrelated fields are never exposed.
    owner_json = data["owners"][0]
    assert set(owner_json) == {"id", "revision", "email"}
    assert "TopSecret" not in str(data)
    assert "+970599999999" not in str(data)

    # Unexpected query param -> 400; missing restaurant -> 404.
    assert validate_staff_get(client.get(f"{detail_url}?grant_id=1"), detail_url, 400) == {
        "error": "invalid_query"
    }
    missing_url = f"{QUEUE}/{uuid.uuid4()}"
    assert validate_staff_get(client.get(missing_url), missing_url, 404) == {"error": "not_found"}


def test_html_substitution_rejected():
    with pytest.raises(AssertionError, match="text/html"):
        validate_staff_get(HttpResponse("<html>Queue</html>"), QUEUE, 200)
