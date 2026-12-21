"""OpenAPI contract, auth/MFA/CSRF, transition, concurrency, and publication-separation tests for /staff/restaurants/review."""

import json
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier

import pytest
from django.db import connections
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import Grant, LoginSession, OperatorEvent, User
from apps.catalog.models import MenuItem, MenuSection, Restaurant, RestaurantApplication
from apps.catalog.services.onboarding import ordering_eligible
from apps.catalog.tests.api.helpers import SPEC

REVIEW_URL = "/api/v1/staff/restaurants/review"
WORKSPACE_PROFILE_URL = "/api/v1/workspace/profile"
WORKSPACE_SUBMIT_URL = "/api/v1/workspace/submit"
RESTAURANTS_LIST = "/api/v1/restaurants"
DISCOVERY_SEARCH = "/api/v1/discovery/search"
SESSION_URL = "/api/v1/auth/session"


def _check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema},
        format_checker=FormatChecker(),
    ).validate(payload)


def _validate_request(payload):
    schema = SPEC["paths"]["/staff/restaurants/review"]["post"]["requestBody"]["content"][
        "application/json"
    ]["schema"]
    _check_schema(payload, schema)


def _validate_response(response, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    assert response.get("X-Content-Type-Options") == "nosniff"
    definition = SPEC["paths"]["/staff/restaurants/review"]["post"]["responses"][str(status)]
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
    token = f"rev-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:8]}"
    LoginSession.objects.create(
        user=user,
        grant=grant,
        mfa_verified=mfa_verified,
        native=native,
        token_digest=_digest(token),
        expires_at=timezone.now() + timedelta(hours=1),
    )
    if native:
        return Client(HTTP_AUTHORIZATION=f"Bearer {token}", enforce_csrf_checks=enforce_csrf)
    client = Client(enforce_csrf_checks=enforce_csrf)
    client.cookies["bb_session"] = token
    return client


def _post_json(client, payload, *, csrf_token=None, url=REVIEW_URL, **headers):
    extra = dict(headers)
    if csrf_token is not None:
        extra["HTTP_X_CSRFTOKEN"] = csrf_token
    return client.post(url, data=json.dumps(payload), content_type="application/json", **extra)


def _make_restaurant(
    slug,
    *,
    state="draft",
    complete=True,
    visible=False,
    suspended=False,
    pending_publication=False,
    revision=1,
    reason="",
):
    restaurant = Restaurant.objects.create(
        slug=slug,
        name_en=f"Kitchen {slug}" if complete else "",
        name_ar=f"مطبخ {slug}" if complete else "",
        description_en=f"Fresh meals from {slug}." if complete else "",
        description_ar=f"وجبات طازجة من {slug}." if complete else "",
        is_visible=visible,
        suspended=suspended,
    )
    RestaurantApplication.objects.create(
        restaurant=restaurant,
        state=state,
        revision=revision,
        reason=reason,
        pending_publication=pending_publication,
        name_en=restaurant.name_en,
        name_ar=restaurant.name_ar,
        description_en=restaurant.description_en,
        description_ar=restaurant.description_ar,
        email=f"owner-{slug}@example.test" if complete else "",
        phone="+970591234567" if complete else "",
    )
    section = MenuSection.objects.create(
        restaurant=restaurant,
        name_en="Mains",
        name_ar="الأطباق الرئيسية",
        is_visible=True,
    )
    MenuItem.objects.create(
        section=section,
        name_en=f"Dish {slug}",
        name_ar=f"طبق {slug}",
        description_en="Tasty dish.",
        description_ar="طبق لذيذ.",
        price_amount="15.00",
        currency="USD",
        is_visible=True,
    )
    return restaurant


def _customer_sees_slug(client, slug):
    list_resp = client.get(RESTAURANTS_LIST)
    assert list_resp.status_code == 200
    in_list = any(item["slug"] == slug for item in list_resp.json()["items"])

    direct_resp = client.get(f"{RESTAURANTS_LIST}/{slug}")
    assert direct_resp.status_code in (200, 404)
    in_direct = direct_resp.status_code == 200

    search_resp = client.get(DISCOVERY_SEARCH, {"q": slug})
    assert search_resp.status_code == 200
    in_discovery = any(item["slug"] == slug for item in search_resp.json()["items"])
    return in_list, in_direct, in_discovery


@pytest.mark.django_db
def test_review_enforces_auth_mfa_role_native_grant_and_methods():
    restaurant = _make_restaurant("rev-auth-gate", state="submitted", revision=2)
    anon = Client()
    assert _validate_response(_post_json(anon, {}), 401) == {"error": "unauthorized"}

    customer = User.objects.create_user("rev-cust@example.test", "Sample-Password!", is_verified=True)
    cust_grant = Grant.objects.create(user=customer, role="customer")
    assert _validate_response(_post_json(_session_client(customer, cust_grant), {}), 403) == {
        "error": "forbidden"
    }

    owner = User.objects.create_user("rev-owner-deny@example.test", "Sample-Password!", is_verified=True)
    owner_grant = Grant.objects.create(
        user=owner, role="restaurant", restaurant=restaurant, member_role="owner"
    )
    assert _validate_response(_post_json(_session_client(owner, owner_grant), {}), 403) == {
        "error": "forbidden"
    }

    for flag in ("support", "finance"):
        user = User.objects.create_user(
            f"rev-{flag}@example.test", "Sample-Password!", is_verified=True
        )
        grant = Grant.objects.create(user=user, role="platform", **{flag: True})
        payload = {
            "grant_id": grant.pk,
            "restaurant_id": str(restaurant.pk),
            "revision": 2,
            "action": "approve",
            "reason": "Blocked role",
        }
        assert _validate_response(_post_json(_session_client(user, grant), payload), 403) == {
            "error": "forbidden"
        }

    # Unverified MFA platform admin -> 403.
    no_mfa = User.objects.create_user("rev-nomfa@example.test", "Sample-Password!", is_verified=True)
    no_mfa_grant = Grant.objects.create(user=no_mfa, role="platform", can_manage=True)
    assert _validate_response(
        _post_json(
            _session_client(no_mfa, no_mfa_grant, mfa_verified=False),
            {
                "grant_id": no_mfa_grant.pk,
                "restaurant_id": str(restaurant.pk),
                "revision": 2,
                "action": "approve",
                "reason": "No MFA",
            },
        ),
        403,
    ) == {"error": "forbidden"}

    # Native Bearer admin -> 403 while existing native /auth/session stays 200 (Flutter compat).
    native = User.objects.create_user("rev-native@example.test", "Sample-Password!", is_verified=True)
    native_grant = Grant.objects.create(user=native, role="platform", can_manage=True)
    native_client = _session_client(native, native_grant, native=True)
    assert _validate_response(
        _post_json(
            native_client,
            {
                "grant_id": native_grant.pk,
                "restaurant_id": str(restaurant.pk),
                "revision": 2,
                "action": "approve",
                "reason": "Native attempt",
            },
        ),
        403,
    ) == {"error": "forbidden"}
    assert native_client.get(SESSION_URL).status_code == 200

    # Revoked grant -> 401.
    revoked = User.objects.create_user("rev-rev@example.test", "Sample-Password!", is_verified=True)
    revoked_grant = Grant.objects.create(user=revoked, role="platform", can_manage=True)
    assert _validate_response(
        _post_json(_session_client(revoked, revoked_grant, active=False), {}), 401
    ) == {"error": "unauthorized"}

    # Mismatched X-Identity-ID -> 401; wrong grant_id -> 403; non-POST -> 405.
    ops = User.objects.create_user("rev-ops@example.test", "Sample-Password!", is_verified=True)
    ops_grant = Grant.objects.create(user=ops, role="platform", operations=True)
    ops_client = _session_client(ops, ops_grant)
    assert _validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(restaurant.pk),
                "revision": 2,
                "action": "approve",
                "reason": "Identity check",
            },
            HTTP_X_IDENTITY_ID=str(ops.pk + 1),
        ),
        401,
    ) == {"error": "unauthorized"}
    assert _validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk + 999,
                "restaurant_id": str(restaurant.pk),
                "revision": 2,
                "action": "approve",
                "reason": "Grant mismatch",
            },
        ),
        403,
    ) == {"error": "forbidden"}
    for method in ("get", "put", "patch", "delete"):
        assert _validate_response(getattr(ops_client, method)(REVIEW_URL), 405) == {
            "error": "method_not_allowed"
        }


@pytest.mark.django_db
def test_review_enforces_csrf_on_browser_sessions():
    restaurant = _make_restaurant("rev-csrf-gate", state="submitted", revision=2)
    ops = User.objects.create_user("rev-csrf@example.test", "Sample-Password!", is_verified=True)
    ops_grant = Grant.objects.create(user=ops, role="platform", operations=True)
    client = _session_client(ops, ops_grant, enforce_csrf=True)

    payload = {
        "grant_id": ops_grant.pk,
        "restaurant_id": str(restaurant.pk),
        "revision": 2,
        "action": "approve",
        "reason": "Verified details",
    }
    _validate_request(payload)

    missing = _post_json(client, payload)
    assert missing.status_code == 403
    assert {"private", "no-store"} <= set(missing["Cache-Control"].split(", "))
    restaurant.application.refresh_from_db()
    assert restaurant.application.state == "submitted"

    bad = _post_json(client, payload, csrf_token="invalid-token")
    assert bad.status_code == 403
    restaurant.application.refresh_from_db()
    assert restaurant.application.state == "submitted"

    csrf_token = client.get("/api/v1/auth/csrf").json()["csrfToken"]
    ok = _post_json(client, payload, csrf_token=csrf_token)
    data = _validate_response(ok, 200)
    assert data["state"] == "approved"
    assert data["pending_publication"] is True
    assert data["published"] is False
    assert data["revision"] == 3


@pytest.mark.django_db
def test_owner_submit_return_correct_resubmit_approve_keeps_listing_private_and_redacts_audit():
    restaurant = _make_restaurant("rev-lifecycle", state="draft", revision=1)
    owner = User.objects.create_user("rev-life-owner@example.test", "Sample-Password!", is_verified=True)
    owner_grant = Grant.objects.create(
        user=owner, role="restaurant", restaurant=restaurant, member_role="owner"
    )
    owner_client = _session_client(owner, owner_grant)

    admin = User.objects.create_user("rev-life-admin@example.test", "Sample-Password!", is_verified=True)
    admin_grant = Grant.objects.create(user=admin, role="platform", can_manage=True)
    admin_client = _session_client(admin, admin_grant)
    anon = Client()

    # 1. Owner submits complete draft via existing /workspace/submit.
    submitted = _post_json(
        owner_client,
        {"grant_id": owner_grant.pk, "revision": 1},
        url=WORKSPACE_SUBMIT_URL,
    )
    assert submitted.status_code == 200, submitted.content
    sub_data = submitted.json()
    assert sub_data["state"] == "submitted"
    assert sub_data["reason"] == ""
    assert _customer_sees_slug(anon, restaurant.slug) == (False, False, False)

    # 2. Reviewer returns with reason (containing PII to verify audit redaction).
    ret_payload = {
        "grant_id": admin_grant.pk,
        "restaurant_id": str(restaurant.pk),
        "revision": sub_data["revision"],
        "action": "return",
        "reason": "Clarify opening hours; contact ops@example.test +970591112233",
    }
    _validate_request(ret_payload)
    returned = _validate_response(_post_json(admin_client, ret_payload), 200)
    assert returned["state"] == "returned"
    assert returned["reason"] == ret_payload["reason"]
    assert returned["pending_publication"] is False
    assert returned["published"] is False

    # 3. Owner sees latest reason, saves correction, and resubmits.
    owner_view = owner_client.get(WORKSPACE_PROFILE_URL, {"grant_id": owner_grant.pk})
    assert owner_view.status_code == 200
    assert owner_view.json()["state"] == "returned"
    assert owner_view.json()["reason"] == ret_payload["reason"]

    saved = _post_json(
        owner_client,
        {
            "grant_id": owner_grant.pk,
            "revision": returned["revision"],
            "description_en": "Fresh meals served daily from 10:00 to 22:00.",
        },
        url=WORKSPACE_PROFILE_URL,
    )
    assert saved.status_code == 200, saved.content
    resubmitted = _post_json(
        owner_client,
        {"grant_id": owner_grant.pk, "revision": saved.json()["revision"]},
        url=WORKSPACE_SUBMIT_URL,
    )
    assert resubmitted.status_code == 200, resubmitted.content
    assert resubmitted.json()["state"] == "submitted"
    assert resubmitted.json()["reason"] == ""

    # 4. Reviewer approves with reason -> pending_publication=True, published remains False.
    approve_payload = {
        "grant_id": admin_grant.pk,
        "restaurant_id": str(restaurant.pk),
        "revision": resubmitted.json()["revision"],
        "action": "approve",
        "reason": "Verified updated profile details",
    }
    _validate_request(approve_payload)
    approved = _validate_response(_post_json(admin_client, approve_payload), 200)
    assert approved["state"] == "approved"
    assert approved["reason"] == "Verified updated profile details"
    assert approved["pending_publication"] is True
    assert approved["published"] is False

    # Separate publication controls enforced: still hidden from customers & ordering.
    assert _customer_sees_slug(anon, restaurant.slug) == (False, False, False)
    assert ordering_eligible(restaurant) is False

    events = list(OperatorEvent.objects.filter(restaurant_id=restaurant.pk).order_by("id"))
    assert [e.action for e in events] == ["submit", "return", "save", "submit", "approve"]
    assert events[1].before["state"] == "submitted" and events[1].after["state"] == "returned"
    assert "ops@example.test" not in events[1].reason
    assert "970591112233" not in events[1].reason
    assert "[redacted]" in events[1].reason
    assert events[4].before["state"] == "submitted" and events[4].after["state"] == "approved"
    assert events[4].after["pending_publication"] is True
    assert events[4].after["published"] is False


@pytest.mark.django_db
def test_review_staff_submit_and_invalid_transitions_reasons_and_inputs():
    draft = _make_restaurant("rev-draft-ok", state="draft", complete=True, revision=1)
    incomplete = _make_restaurant("rev-draft-inc", state="draft", complete=False, revision=1)
    returned = _make_restaurant(
        "rev-returned", state="returned", complete=True, revision=2, reason="Fix copy"
    )
    approved = _make_restaurant(
        "rev-approved",
        state="approved",
        complete=True,
        revision=3,
        pending_publication=True,
        reason="Approved",
    )
    ops = User.objects.create_user(
        "rev-ar@example.test", "Sample-Password!", is_verified=True, language="ar"
    )
    ops_grant = Grant.objects.create(user=ops, role="platform", operations=True)
    client = _session_client(ops, ops_grant)

    # Staff submit on complete draft succeeds.
    submit_payload = {
        "grant_id": ops_grant.pk,
        "restaurant_id": str(draft.pk),
        "revision": 1,
        "action": "submit",
    }
    _validate_request(submit_payload)
    submitted = _validate_response(_post_json(client, submit_payload), 200)
    assert submitted["state"] == "submitted"
    assert submitted["revision"] == 2

    # Submit on incomplete draft -> 400 incomplete_profile (localized AR).
    inc = _validate_response(
        _post_json(
            client,
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(incomplete.pk),
                "revision": 1,
                "action": "submit",
            },
        ),
        400,
    )
    assert inc["error"] == "incomplete_profile"
    assert inc["message"] == "أكمل اللغتين والهاتف والبريد الإلكتروني."

    # Disallowed actions, query params, extra keys, reason on submit -> 400 invalid.
    for payload, url in (
        (
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(draft.pk),
                "revision": 2,
                "action": "publish",
            },
            REVIEW_URL,
        ),
        (
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(returned.pk),
                "revision": 2,
                "action": "submit",
                "reason": "not allowed",
            },
            REVIEW_URL,
        ),
        (
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(returned.pk),
                "revision": 2,
                "action": "submit",
            },
            f"{REVIEW_URL}?extra=1",
        ),
    ):
        assert (
            _validate_response(_post_json(client, payload, url=url), 400)["error"] == "invalid"
        )

    # Unknown / invalid UUID -> 404.
    for raw_id in (str(uuid.uuid4()), "not-a-uuid"):
        assert _validate_response(
            _post_json(
                client,
                {
                    "grant_id": ops_grant.pk,
                    "restaurant_id": raw_id,
                    "revision": 1,
                    "action": "submit",
                },
            ),
            404,
        ) == {"error": "not_found"}

    # Missing/blank/too-long reason -> 400.
    blank_reason = _validate_response(
        _post_json(
            client,
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(draft.pk),
                "revision": 2,
                "action": "return",
                "reason": "   ",
            },
        ),
        400,
    )
    assert blank_reason["error"] == "reason_required"
    assert blank_reason["message"] == "أدخل السبب."
    assert (
        _validate_response(
            _post_json(
                client,
                {
                    "grant_id": ops_grant.pk,
                    "restaurant_id": str(draft.pk),
                    "revision": 2,
                    "action": "approve",
                    "reason": "x" * 501,
                },
            ),
            400,
        )["error"]
        == "invalid_reason"
    )

    # Invalid transitions -> 409 invalid_transition.
    for target, rev, action, extra in (
        (incomplete, 1, "approve", {"reason": "Not submitted"}),
        (incomplete, 1, "return", {"reason": "Not submitted"}),
        (draft, 2, "submit", {}),
        (returned, 2, "approve", {"reason": "Must resubmit"}),
        (returned, 2, "return", {"reason": "Already returned"}),
        (approved, 3, "submit", {}),
        (approved, 3, "approve", {"reason": "Already approved"}),
        (approved, 3, "return", {"reason": "Already approved"}),
    ):
        err = _validate_response(
            _post_json(
                client,
                {
                    "grant_id": ops_grant.pk,
                    "restaurant_id": str(target.pk),
                    "revision": rev,
                    "action": action,
                    **extra,
                },
            ),
            409,
        )
        assert err["error"] == "invalid_transition"

    # Stale revision -> 409 stale_revision.
    stale = _validate_response(
        _post_json(
            client,
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(draft.pk),
                "revision": 1,
                "action": "return",
                "reason": "Old revision",
            },
        ),
        409,
    )
    assert stale["error"] == "stale_revision"


@pytest.mark.django_db(transaction=True)
def test_concurrent_review_decisions_have_single_winner_and_stay_private():
    restaurant = _make_restaurant("rev-race", state="submitted", revision=2)
    first_user = User.objects.create_user(
        "rev-race-1@example.test", "Sample-Password!", is_verified=True
    )
    second_user = User.objects.create_user(
        "rev-race-2@example.test", "Sample-Password!", is_verified=True
    )
    first_grant = Grant.objects.create(user=first_user, role="platform", can_manage=True)
    second_grant = Grant.objects.create(user=second_user, role="platform", operations=True)
    first_client = _session_client(first_user, first_grant)
    second_client = _session_client(second_user, second_grant)
    start = Barrier(2)

    def decide(args):
        browser, grant_id, action = args
        try:
            start.wait(timeout=5)
            response = _post_json(
                browser,
                {
                    "grant_id": grant_id,
                    "restaurant_id": str(restaurant.pk),
                    "revision": 2,
                    "action": action,
                    "reason": f"Concurrent {action}",
                },
            )
            return response.status_code, response.json()
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(
            pool.map(
                decide,
                [(first_client, first_grant.pk, "return"), (second_client, second_grant.pk, "approve")],
            )
        )

    statuses = sorted(code for code, _ in results)
    assert statuses == [200, 409]
    loser_body = next(body for code, body in results if code == 409)
    assert loser_body["error"] in {"retry", "stale_revision"}

    restaurant.refresh_from_db()
    restaurant.application.refresh_from_db()
    assert restaurant.is_visible is False
    expected_state = "returned" if results[0][0] == 200 else "approved"
    assert restaurant.application.state == expected_state
    assert OperatorEvent.objects.filter(restaurant_id=restaurant.pk).count() == 1
