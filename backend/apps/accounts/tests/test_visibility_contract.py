"""OpenAPI contract, auth/MFA/CSRF, transition, discovery, and audit tests for /staff/restaurants/visibility."""

import json
import uuid
from datetime import timedelta

import pytest
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import Grant, LoginSession, OperatorEvent, User
from apps.catalog.models import MenuItem, MenuSection, Restaurant, RestaurantApplication
from apps.catalog.services.onboarding import ordering_eligible
from apps.catalog.tests.api.helpers import SPEC

VISIBILITY_URL = "/api/v1/staff/restaurants/visibility"
RESTAURANTS_LIST = "/api/v1/restaurants"
DISCOVERY_SEARCH = "/api/v1/discovery/search"
SESSION_URL = "/api/v1/auth/session"


def _check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema},
        format_checker=FormatChecker(),
    ).validate(payload)


def _validate_request(payload):
    schema = SPEC["paths"]["/staff/restaurants/visibility"]["post"]["requestBody"]["content"][
        "application/json"
    ]["schema"]
    _check_schema(payload, schema)


def _validate_response(response, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    assert response.get("X-Content-Type-Options") == "nosniff"
    definition = SPEC["paths"]["/staff/restaurants/visibility"]["post"]["responses"][str(status)]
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
    token = f"vis-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:8]}"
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


def _post_json(client, payload, *, csrf_token=None, url=VISIBILITY_URL, **headers):
    extra = dict(headers)
    if csrf_token is not None:
        extra["HTTP_X_CSRFTOKEN"] = csrf_token
    return client.post(url, data=json.dumps(payload), content_type="application/json", **extra)


def _make_restaurant(
    slug,
    *,
    state="approved",
    visible=False,
    suspended=False,
    pending_publication=True,
    revision=2,
):
    restaurant = Restaurant.objects.create(
        slug=slug,
        name_en=f"Kitchen {slug}",
        name_ar=f"مطبخ {slug}",
        description_en=f"Fresh meals from {slug}.",
        description_ar=f"وجبات طازجة من {slug}.",
        is_visible=visible,
        suspended=suspended,
    )
    RestaurantApplication.objects.create(
        restaurant=restaurant,
        state=state,
        revision=revision,
        pending_publication=pending_publication,
        name_en=restaurant.name_en,
        name_ar=restaurant.name_ar,
        description_en=restaurant.description_en,
        description_ar=restaurant.description_ar,
        email=f"owner-{slug}@example.test",
        phone="+970591234567",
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
def test_visibility_enforces_auth_mfa_role_native_grant_and_methods():
    restaurant = _make_restaurant("vis-auth-gate")
    anon = Client()
    assert _validate_response(_post_json(anon, {}), 401) == {"error": "unauthorized"}

    customer = User.objects.create_user("vis-cust@example.test", "Sample-Password!", is_verified=True)
    cust_grant = Grant.objects.create(user=customer, role="customer")
    assert _validate_response(
        _post_json(_session_client(customer, cust_grant), {}), 403
    ) == {"error": "forbidden"}

    for flag in ("support", "finance"):
        user = User.objects.create_user(f"vis-{flag}@example.test", "Sample-Password!", is_verified=True)
        grant = Grant.objects.create(user=user, role="platform", **{flag: True})
        payload = {
            "grant_id": grant.pk,
            "restaurant_id": str(restaurant.pk),
            "revision": 2,
            "action": "publish",
        }
        assert _validate_response(_post_json(_session_client(user, grant), payload), 403) == {
            "error": "forbidden"
        }

    # Unverified MFA platform admin -> 403.
    no_mfa = User.objects.create_user("vis-nomfa@example.test", "Sample-Password!", is_verified=True)
    no_mfa_grant = Grant.objects.create(user=no_mfa, role="platform", can_manage=True)
    assert _validate_response(
        _post_json(
            _session_client(no_mfa, no_mfa_grant, mfa_verified=False),
            {
                "grant_id": no_mfa_grant.pk,
                "restaurant_id": str(restaurant.pk),
                "revision": 2,
                "action": "publish",
            },
        ),
        403,
    ) == {"error": "forbidden"}

    # Native Bearer admin -> 403 while existing native /auth/session stays 200 (Flutter compat).
    native = User.objects.create_user("vis-native@example.test", "Sample-Password!", is_verified=True)
    native_grant = Grant.objects.create(user=native, role="platform", can_manage=True)
    native_client = _session_client(native, native_grant, native=True)
    assert _validate_response(
        _post_json(
            native_client,
            {
                "grant_id": native_grant.pk,
                "restaurant_id": str(restaurant.pk),
                "revision": 2,
                "action": "publish",
            },
        ),
        403,
    ) == {"error": "forbidden"}
    assert native_client.get(SESSION_URL).status_code == 200

    # Revoked grant -> 401.
    revoked = User.objects.create_user("vis-rev@example.test", "Sample-Password!", is_verified=True)
    revoked_grant = Grant.objects.create(user=revoked, role="platform", can_manage=True)
    assert _validate_response(
        _post_json(_session_client(revoked, revoked_grant, active=False), {}), 401
    ) == {"error": "unauthorized"}

    # Mismatched X-Identity-ID -> 401; wrong grant_id -> 403; non-POST -> 405.
    ops = User.objects.create_user("vis-ops@example.test", "Sample-Password!", is_verified=True)
    ops_grant = Grant.objects.create(user=ops, role="platform", operations=True)
    ops_client = _session_client(ops, ops_grant)
    assert _validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(restaurant.pk),
                "revision": 2,
                "action": "publish",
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
                "action": "publish",
            },
        ),
        403,
    ) == {"error": "forbidden"}
    for method in ("get", "put", "patch", "delete"):
        assert _validate_response(getattr(ops_client, method)(VISIBILITY_URL), 405) == {
            "error": "method_not_allowed"
        }


@pytest.mark.django_db
def test_visibility_enforces_csrf_on_browser_sessions():
    restaurant = _make_restaurant("vis-csrf-gate")
    ops = User.objects.create_user("vis-csrf@example.test", "Sample-Password!", is_verified=True)
    ops_grant = Grant.objects.create(user=ops, role="platform", operations=True)
    client = _session_client(ops, ops_grant, enforce_csrf=True)

    payload = {
        "grant_id": ops_grant.pk,
        "restaurant_id": str(restaurant.pk),
        "revision": 2,
        "action": "publish",
    }
    _validate_request(payload)

    missing = _post_json(client, payload)
    assert missing.status_code == 403
    assert {"private", "no-store"} <= set(missing["Cache-Control"].split(", "))
    restaurant.refresh_from_db()
    assert not restaurant.is_visible

    bad = _post_json(client, payload, csrf_token="invalid-token")
    assert bad.status_code == 403
    restaurant.refresh_from_db()
    assert not restaurant.is_visible

    csrf_token = client.get("/api/v1/auth/csrf").json()["csrfToken"]
    ok = _post_json(client, payload, csrf_token=csrf_token)
    data = _validate_response(ok, 200)
    assert data["published"] is True
    assert data["revision"] == 3


@pytest.mark.django_db
def test_visibility_lifecycle_checks_discovery_direct_links_ordering_and_audit():
    restaurant = _make_restaurant("vis-lifecycle")
    ops = User.objects.create_user("vis-life@example.test", "Sample-Password!", is_verified=True)
    ops_grant = Grant.objects.create(user=ops, role="platform", can_manage=True)
    ops_client = _session_client(ops, ops_grant)
    anon = Client()

    # Initially unpublished -> hidden everywhere.
    assert _customer_sees_slug(anon, restaurant.slug) == (False, False, False)
    assert ordering_eligible(restaurant) is False

    # 1. Publish.
    pub_payload = {
        "grant_id": ops_grant.pk,
        "restaurant_id": str(restaurant.pk),
        "revision": 2,
        "action": "publish",
    }
    _validate_request(pub_payload)
    published = _validate_response(_post_json(ops_client, pub_payload), 200)
    assert published["published"] is True
    assert published["suspended"] is False
    assert published["pending_publication"] is False
    assert published["revision"] == 3
    assert _customer_sees_slug(anon, restaurant.slug) == (True, True, True)
    assert ordering_eligible(restaurant) is True

    # 2. Suspend (with PII in reason to verify audit redaction).
    sus_payload = {
        "grant_id": ops_grant.pk,
        "restaurant_id": str(restaurant.pk),
        "revision": 3,
        "action": "suspend",
        "reason": "Safety hold reported by qa@example.test +970591112233",
    }
    _validate_request(sus_payload)
    suspended = _validate_response(_post_json(ops_client, sus_payload), 200)
    assert suspended["published"] is True
    assert suspended["suspended"] is True
    assert suspended["revision"] == 4
    assert _customer_sees_slug(anon, restaurant.slug) == (False, False, False)
    assert ordering_eligible(restaurant) is False

    # 3. Restore -> prior published=True makes listing visible again.
    res_payload = {
        "grant_id": ops_grant.pk,
        "restaurant_id": str(restaurant.pk),
        "revision": 4,
        "action": "restore",
        "reason": "Safety hold cleared",
    }
    _validate_request(res_payload)
    restored = _validate_response(_post_json(ops_client, res_payload), 200)
    assert restored["published"] is True
    assert restored["suspended"] is False
    assert restored["revision"] == 5
    assert _customer_sees_slug(anon, restaurant.slug) == (True, True, True)
    assert ordering_eligible(restaurant) is True

    # 4. Unpublish -> hidden everywhere, pending_publication restored since state == approved.
    unpub_payload = {
        "grant_id": ops_grant.pk,
        "restaurant_id": str(restaurant.pk),
        "revision": 5,
        "action": "unpublish",
        "reason": "Menu refresh",
    }
    _validate_request(unpub_payload)
    unpublished = _validate_response(_post_json(ops_client, unpub_payload), 200)
    assert unpublished["published"] is False
    assert unpublished["pending_publication"] is True
    assert unpublished["revision"] == 6
    assert _customer_sees_slug(anon, restaurant.slug) == (False, False, False)
    assert ordering_eligible(restaurant) is False

    # 5. Suspend while unpublished, then restore -> stays private.
    sus2 = _validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(restaurant.pk),
                "revision": 6,
                "action": "suspend",
                "reason": "Compliance pause",
            },
        ),
        200,
    )
    assert sus2["suspended"] is True and sus2["published"] is False
    res2 = _validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(restaurant.pk),
                "revision": 7,
                "action": "restore",
                "reason": "Compliance cleared",
            },
        ),
        200,
    )
    assert res2["suspended"] is False and res2["published"] is False
    assert _customer_sees_slug(anon, restaurant.slug) == (False, False, False)
    assert ordering_eligible(restaurant) is False

    events = list(
        OperatorEvent.objects.filter(restaurant_id=restaurant.pk).order_by("id")
    )
    assert [e.action for e in events] == [
        "publish",
        "suspend",
        "restore",
        "unpublish",
        "suspend",
        "restore",
    ]
    assert events[0].before["published"] is False and events[0].after["published"] is True
    assert events[1].before["suspended"] is False and events[1].after["suspended"] is True
    assert "qa@example.test" not in events[1].reason
    assert "970591112233" not in events[1].reason
    assert "[redacted]" in events[1].reason


@pytest.mark.django_db
def test_visibility_rejects_invalid_transitions_conflicts_reasons_and_disallowed_actions():
    draft = _make_restaurant(
        "vis-invalid-draft", state="draft", visible=False, suspended=False, pending_publication=False
    )
    published = _make_restaurant(
        "vis-invalid-pub", state="approved", visible=True, suspended=False, pending_publication=False
    )
    ops = User.objects.create_user(
        "vis-ar@example.test", "Sample-Password!", is_verified=True, language="ar"
    )
    ops_grant = Grant.objects.create(user=ops, role="platform", operations=True)
    client = _session_client(ops, ops_grant)

    # Disallowed action and query params -> 400 invalid.
    assert (
        _validate_response(
            _post_json(
                client,
                {
                    "grant_id": ops_grant.pk,
                    "restaurant_id": str(draft.pk),
                    "revision": 2,
                    "action": "approve",
                    "reason": "wrong endpoint",
                },
            ),
            400,
        )["error"]
        == "invalid"
    )
    assert (
        _validate_response(
            _post_json(
                client,
                {
                    "grant_id": ops_grant.pk,
                    "restaurant_id": str(draft.pk),
                    "revision": 2,
                    "action": "publish",
                },
                url=f"{VISIBILITY_URL}?extra=1",
            ),
            400,
        )["error"]
        == "invalid"
    )
    # Publish rejects reason field and extra keys.
    assert (
        _validate_response(
            _post_json(
                client,
                {
                    "grant_id": ops_grant.pk,
                    "restaurant_id": str(draft.pk),
                    "revision": 2,
                    "action": "publish",
                    "reason": "not allowed",
                },
            ),
            400,
        )["error"]
        == "invalid"
    )
    # Unknown/invalid restaurant -> 404.
    assert _validate_response(
        _post_json(
            client,
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(uuid.uuid4()),
                "revision": 2,
                "action": "publish",
            },
        ),
        404,
    ) == {"error": "not_found"}
    assert _validate_response(
        _post_json(
            client,
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": "not-a-uuid",
                "revision": 2,
                "action": "publish",
            },
        ),
        404,
    ) == {"error": "not_found"}

    # Missing / blank / overly long reasons -> 400.
    missing_reason = _validate_response(
        _post_json(
            client,
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(published.pk),
                "revision": 2,
                "action": "unpublish",
                "reason": "   ",
            },
        ),
        400,
    )
    assert missing_reason["error"] == "reason_required"
    assert missing_reason["message"] == "أدخل السبب."
    assert (
        _validate_response(
            _post_json(
                client,
                {
                    "grant_id": ops_grant.pk,
                    "restaurant_id": str(published.pk),
                    "revision": 2,
                    "action": "suspend",
                    "reason": "x" * 501,
                },
            ),
            400,
        )["error"]
        == "invalid_reason"
    )

    # Invalid transitions -> 409 invalid_transition.
    for target, action, extra in (
        (draft, "publish", {}),
        (draft, "unpublish", {"reason": "already private"}),
        (draft, "restore", {"reason": "not suspended"}),
        (published, "publish", {}),
    ):
        err = _validate_response(
            _post_json(
                client,
                {
                    "grant_id": ops_grant.pk,
                    "restaurant_id": str(target.pk),
                    "revision": 2,
                    "action": action,
                    **extra,
                },
            ),
            409,
        )
        assert err["error"] == "invalid_transition"

    # Stale revision -> 409 stale_revision; DB and audit untouched.
    stale = _validate_response(
        _post_json(
            client,
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(published.pk),
                "revision": 1,
                "action": "suspend",
                "reason": "old version",
            },
        ),
        409,
    )
    assert stale["error"] == "stale_revision"
    published.refresh_from_db()
    assert published.suspended is False
    assert OperatorEvent.objects.filter(restaurant_id__in=[draft.pk, published.pk]).count() == 0
