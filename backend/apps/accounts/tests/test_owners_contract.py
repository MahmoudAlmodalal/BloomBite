"""OpenAPI contract, CSRF, scope, conflict, revocation, and audit tests for /api/v1/staff/restaurants/owners."""

import json
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch

import pytest
from django.db import connections
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import Grant, LoginSession, OperatorEvent, User
from apps.catalog.models import Restaurant, RestaurantApplication
from apps.catalog.tests.api.helpers import SPEC

OWNERS_URL = "/api/v1/staff/restaurants/owners"
PASSWORD = "Sample-Password-84215!"


def _check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema},
        format_checker=FormatChecker(),
    ).validate(payload)


def validate_owners_post(response, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    assert response.get("X-Content-Type-Options") == "nosniff"
    definition = SPEC["paths"]["/staff/restaurants/owners"]["post"]["responses"][str(status)]
    data = response.json()
    _check_schema(data, definition["content"]["application/json"]["schema"])
    return data


def _session_client(
    user,
    grant,
    *,
    mfa_verified=True,
    native=False,
    active=True,
    enforce_csrf=False,
):
    if not active:
        grant.active = False
        grant.save(update_fields=["active"])
    token = f"ow-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:8]}"
    LoginSession.objects.create(
        user=user,
        grant=grant,
        mfa_verified=mfa_verified,
        native=native,
        token_digest=_digest(token),
        expires_at=timezone.now() + timedelta(hours=1),
    )
    if native:
        return Client(
            HTTP_AUTHORIZATION=f"Bearer {token}",
            enforce_csrf_checks=enforce_csrf,
        )
    client = Client(enforce_csrf_checks=enforce_csrf)
    client.cookies["bb_session"] = token
    return client


def _csrf_token(client):
    resp = client.get("/api/v1/auth/csrf")
    assert resp.status_code == 200
    return resp.json()["csrfToken"]


def _post_json(client, payload, *, csrf_token=None, **headers):
    extra = dict(headers)
    if csrf_token is not None:
        extra["HTTP_X_CSRFTOKEN"] = csrf_token
    return client.post(
        OWNERS_URL,
        data=json.dumps(payload),
        content_type="application/json",
        **extra,
    )


def _make_restaurant(slug):
    restaurant = Restaurant.objects.create(
        slug=slug,
        name_en=f"Public {slug}",
        name_ar=f"عام {slug}",
        description_en=f"Public desc {slug}",
        description_ar=f"وصف عام {slug}",
    )
    RestaurantApplication.objects.create(
        restaurant=restaurant,
        state="draft",
        name_en=f"App {slug}",
        name_ar=f"تطبيق {slug}",
        description_en=f"App desc {slug}",
        description_ar=f"وصف تطبيق {slug}",
        email=f"{slug}@example.test",
        phone="+970599123456",
    )
    return restaurant


def _make_operator(email, *, language="en", can_manage=True, operations=False, support=False):
    user = User.objects.create_user(email, PASSWORD, is_verified=True, language=language)
    grant = Grant.objects.create(
        user=user,
        role="platform",
        can_manage=can_manage,
        operations=operations,
        support=support,
    )
    return user, grant


def _make_member(email, restaurant, member_role="owner"):
    user = User.objects.create_user(email, PASSWORD, is_verified=True)
    grant = Grant.objects.create(
        user=user,
        role="restaurant",
        restaurant=restaurant,
        member_role=member_role,
    )
    return user, grant


def test_owners_request_schemas():
    _check_schema(
        {
            "grant_id": 1,
            "restaurant_id": str(uuid.uuid4()),
            "action": "invite_owner",
            "email": "new-owner@example.test",
        },
        SPEC["components"]["schemas"]["StaffRestaurantOwnersRequest"],
    )
    _check_schema(
        {
            "grant_id": 1,
            "restaurant_id": str(uuid.uuid4()),
            "action": "remove_owner",
            "member_id": 42,
            "member_revision": 1,
        },
        SPEC["components"]["schemas"]["StaffRestaurantOwnersRequest"],
    )


@pytest.mark.django_db
def test_owners_endpoint_enforces_auth_mfa_role_csrf_scope_and_method():
    listing = _make_restaurant("owners-gate")
    _, owner_grant = _make_member("gate-owner@example.test", listing, "owner")
    invite_body = {
        "grant_id": 1,
        "restaurant_id": str(listing.pk),
        "action": "invite_owner",
        "email": "invitee@example.test",
    }

    anon = Client()
    assert validate_owners_post(_post_json(anon, invite_body), 401) == {"error": "unauthorized"}

    customer = User.objects.create_user("ow-cust@example.test", PASSWORD, is_verified=True)
    cust_grant = Grant.objects.create(user=customer, role="customer")
    cust_client = _session_client(customer, cust_grant)
    assert validate_owners_post(
        _post_json(cust_client, {**invite_body, "grant_id": cust_grant.pk}), 403
    ) == {"error": "forbidden"}

    support, sup_grant = _make_operator("ow-sup@example.test", can_manage=False, support=True)
    sup_client = _session_client(support, sup_grant)
    assert validate_owners_post(
        _post_json(sup_client, {**invite_body, "grant_id": sup_grant.pk}), 403
    ) == {"error": "forbidden"}

    # Unverified MFA platform session -> 403.
    op, op_grant = _make_operator("ow-mfa@example.test", can_manage=False, operations=True)
    no_mfa_client = _session_client(op, op_grant, mfa_verified=False)
    assert validate_owners_post(
        _post_json(no_mfa_client, {**invite_body, "grant_id": op_grant.pk}), 403
    ) == {"error": "forbidden"}

    # Native bearer session -> 403 (browser-only staff endpoint).
    native_client = _session_client(op, op_grant, native=True)
    assert validate_owners_post(
        _post_json(native_client, {**invite_body, "grant_id": op_grant.pk}), 403
    ) == {"error": "forbidden"}

    # Mismatched X-Identity-ID -> 401.
    valid_client = _session_client(op, op_grant)
    assert validate_owners_post(
        _post_json(
            valid_client,
            {**invite_body, "grant_id": op_grant.pk},
            HTTP_X_IDENTITY_ID=str(support.pk),
        ),
        401,
    ) == {"error": "unauthorized"}

    # Mismatched grant_id -> 403.
    assert validate_owners_post(
        _post_json(valid_client, {**invite_body, "grant_id": owner_grant.pk}), 403
    ) == {"error": "forbidden"}

    # Missing CSRF token on browser cookie POST -> 403.
    csrf_client = _session_client(op, op_grant, enforce_csrf=True)
    csrf_denied = _post_json(csrf_client, {**invite_body, "grant_id": op_grant.pk})
    assert csrf_denied.status_code == 403

    # Unsupported methods -> 405.
    assert validate_owners_post(valid_client.get(OWNERS_URL), 405) == {
        "error": "method_not_allowed"
    }
    assert validate_owners_post(valid_client.delete(OWNERS_URL), 405) == {
        "error": "method_not_allowed"
    }

    # Missing / invalid restaurant_id -> 404.
    assert validate_owners_post(
        _post_json(
            valid_client,
            {**invite_body, "grant_id": op_grant.pk, "restaurant_id": "not-a-uuid"},
        ),
        404,
    ) == {"error": "not_found"}
    assert validate_owners_post(
        _post_json(
            valid_client,
            {**invite_body, "grant_id": op_grant.pk, "restaurant_id": str(uuid.uuid4())},
        ),
        404,
    ) == {"error": "not_found"}

    # Valid CSRF succeeds.
    csrf_token = _csrf_token(csrf_client)
    data = validate_owners_post(
        _post_json(csrf_client, {**invite_body, "grant_id": op_grant.pk}, csrf_token=csrf_token),
        200,
    )
    assert data["id"] == str(listing.pk)


@pytest.mark.django_db
def test_invite_accept_duplicate_upgrade_delivery_failure_and_audit_redaction(mailoutbox):
    listing = _make_restaurant("owners-invite")
    existing_owner, _ = _make_member("owner1@example.test", listing, "owner")
    kitchen_user, kitchen_grant = _make_member("cook1@example.test", listing, "kitchen")
    op, op_grant = _make_operator("ow-inviter@example.test", can_manage=True)
    client = _session_client(op, op_grant)

    # Query params or extra keys -> 400.
    bad_query = client.post(
        f"{OWNERS_URL}?extra=1",
        data=json.dumps(
            {
                "grant_id": op_grant.pk,
                "restaurant_id": str(listing.pk),
                "action": "invite_owner",
                "email": "new@example.test",
            }
        ),
        content_type="application/json",
    )
    assert validate_owners_post(bad_query, 400)["error"] == "invalid"

    # Invalid email -> 400 with field_errors.email.
    bad_email = validate_owners_post(
        _post_json(
            client,
            {
                "grant_id": op_grant.pk,
                "restaurant_id": str(listing.pk),
                "action": "invite_owner",
                "email": "not-an-email",
            },
        ),
        400,
    )
    assert bad_email["error"] in ("invalid", "invalid_email")
    assert "email" in bad_email["field_errors"]

    # Duplicate active owner -> 409 already_member.
    dup = validate_owners_post(
        _post_json(
            client,
            {
                "grant_id": op_grant.pk,
                "restaurant_id": str(listing.pk),
                "action": "invite_owner",
                "email": existing_owner.email,
            },
        ),
        409,
    )
    assert dup["error"] == "already_member"
    assert dup["message"]

    # Existing kitchen staff may be invited to accept ownership and upgraded in place.
    detail = validate_owners_post(
        _post_json(
            client,
            {
                "grant_id": op_grant.pk,
                "restaurant_id": str(listing.pk),
                "action": "invite_owner",
                "email": kitchen_user.email,
            },
        ),
        200,
    )
    assert [o["email"] for o in detail["owners"]] == [existing_owner.email]
    token = mailoutbox[-1].body.splitlines()[-1]

    kitchen_client = _session_client(kitchen_user, kitchen_grant)
    accept = kitchen_client.post(
        "/api/v1/auth/invite/accept",
        data=json.dumps({"token": token}),
        content_type="application/json",
    )
    assert accept.status_code == 200
    assert accept.json() == {"reauthenticate": True}
    kitchen_grant.refresh_from_db()
    assert kitchen_grant.member_role == "owner"

    # Mail delivery failure -> 503 delivery_failed.
    with patch("apps.accounts.team.send_mail", side_effect=OSError("smtp down")):
        failed = validate_owners_post(
            _post_json(
                client,
                {
                    "grant_id": op_grant.pk,
                    "restaurant_id": str(listing.pk),
                    "action": "invite_owner",
                    "email": "down@example.test",
                },
            ),
            503,
        )
    assert failed["error"] == "delivery_failed"
    assert failed["message"]

    # Audit events must not persist email addresses.
    events = list(OperatorEvent.objects.filter(restaurant_id=listing.pk, action="invite_member"))
    assert events
    for event in events:
        serialized = json.dumps({"before": event.before, "after": event.after, "reason": event.reason})
        assert "cook1@example.test" not in serialized
        assert "down@example.test" not in serialized
        assert "owner1@example.test" not in serialized


@pytest.mark.django_db
def test_remove_owner_revokes_access_preserves_unrelated_grants_and_audit_and_supports_arabic():
    listing = _make_restaurant("owners-remove")
    other = _make_restaurant("owners-other")
    _, first_grant = _make_member("first@example.test", listing, "owner")
    second_owner, second_grant = _make_member("second@example.test", listing, "owner")
    customer_grant = Grant.objects.create(user=second_owner, role="customer")
    other_grant = Grant.objects.create(
        user=second_owner, role="restaurant", restaurant=other, member_role="owner"
    )
    _, cross_grant = _make_member("cross@example.test", other, "owner")

    op_ar, op_ar_grant = _make_operator("ow-ar@example.test", language="ar", can_manage=True)
    op_client = _session_client(op_ar, op_ar_grant)
    second_client = _session_client(second_owner, second_grant)
    assert second_client.get("/api/v1/workspace").status_code == 200

    # Cross-restaurant owner member_id -> 403.
    assert validate_owners_post(
        _post_json(
            op_client,
            {
                "grant_id": op_ar_grant.pk,
                "restaurant_id": str(listing.pk),
                "action": "remove_owner",
                "member_id": cross_grant.pk,
                "member_revision": cross_grant.revision,
            },
        ),
        403,
    ) == {"error": "forbidden"}

    # Invalid member_revision type -> 400.
    bad_rev = validate_owners_post(
        _post_json(
            op_client,
            {
                "grant_id": op_ar_grant.pk,
                "restaurant_id": str(listing.pk),
                "action": "remove_owner",
                "member_id": second_grant.pk,
                "member_revision": "bad",
            },
        ),
        400,
    )
    assert bad_rev["error"] == "invalid"

    # Stale revision -> 409 with Arabic message.
    stale = validate_owners_post(
        _post_json(
            op_client,
            {
                "grant_id": op_ar_grant.pk,
                "restaurant_id": str(listing.pk),
                "action": "remove_owner",
                "member_id": second_grant.pk,
                "member_revision": second_grant.revision + 5,
            },
        ),
        409,
    )
    assert stale["error"] == "stale_revision"
    assert stale["message"] == "راجع آخر التغييرات قبل إعادة المحاولة."

    # Valid removal succeeds and immediately revokes removed owner's workspace session.
    detail = validate_owners_post(
        _post_json(
            op_client,
            {
                "grant_id": op_ar_grant.pk,
                "restaurant_id": str(listing.pk),
                "action": "remove_owner",
                "member_id": second_grant.pk,
                "member_revision": second_grant.revision,
            },
        ),
        200,
    )
    assert [o["id"] for o in detail["owners"]] == [first_grant.pk]
    assert second_client.get("/api/v1/workspace").status_code == 401

    # Unrelated memberships stay intact.
    customer_grant.refresh_from_db()
    other_grant.refresh_from_db()
    assert customer_grant.active is True
    assert other_grant.active is True

    # Removing the last remaining owner -> 409 last_owner with Arabic message.
    last = validate_owners_post(
        _post_json(
            op_client,
            {
                "grant_id": op_ar_grant.pk,
                "restaurant_id": str(listing.pk),
                "action": "remove_owner",
                "member_id": first_grant.pk,
                "member_revision": first_grant.revision,
            },
        ),
        409,
    )
    assert last["error"] == "last_owner"
    assert last["message"] == "يجب أن ينضم مالك آخر أولًا."

    # Audit event recorded without leaking email.
    event = OperatorEvent.objects.get(restaurant_id=listing.pk, action="remove_member")
    assert event.target_user_id == second_owner.pk
    assert event.before == {"member_role": "owner", "active": True}
    assert event.after == {"active": False}
    assert second_owner.email not in json.dumps(event.before)


@pytest.mark.django_db(transaction=True)
def test_concurrent_owner_removals_leave_one_active_owner():
    listing = _make_restaurant("owners-race")
    _, grant_a = _make_member("race-a@example.test", listing, "owner")
    _, grant_b = _make_member("race-b@example.test", listing, "owner")
    op_a, op_grant_a = _make_operator("race-op-a@example.test", can_manage=True)
    op_b, op_grant_b = _make_operator("race-op-b@example.test", can_manage=True)
    client_a = _session_client(op_a, op_grant_a)
    client_b = _session_client(op_b, op_grant_b)
    start = Barrier(2)

    def remove_one(args):
        client, op_grant, target = args
        try:
            start.wait(timeout=5)
            return _post_json(
                client,
                {
                    "grant_id": op_grant.pk,
                    "restaurant_id": str(listing.pk),
                    "action": "remove_owner",
                    "member_id": target.pk,
                    "member_revision": target.revision,
                },
            ).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = sorted(
            pool.map(
                remove_one,
                [(client_a, op_grant_a, grant_a), (client_b, op_grant_b, grant_b)],
            )
        )
    assert results == [200, 409]
    assert Grant.objects.active_members().filter(restaurant=listing, member_role="owner").count() == 1


@pytest.mark.django_db
def test_rollout_fallback_redirects_and_legacy_post_returns_410():
    listing = _make_restaurant("owners-fallback")
    op, op_grant = _make_operator("ow-fb@example.test", can_manage=True)
    client = _session_client(op, op_grant)
    path = "/api/v1/staff/console"
    response = client.get(path, {"restaurant_id": listing.pk, "legacy": "1"})
    assert response.status_code == 302
    assert response["Location"] == f"/admin/restaurants/{listing.pk}"
    assert "no-store" in response["Cache-Control"]
    response = client.post(path, {
        "restaurant_id": listing.pk, "grant_id": op_grant.pk,
        "action": "invite_owner", "email": "legacy-owner@example.test",
    })
    assert response.status_code == 410
    assert response.json() == {"error": "legacy_html_retired"}
    assert "no-store" in response["Cache-Control"]
    assert "Location" not in response
