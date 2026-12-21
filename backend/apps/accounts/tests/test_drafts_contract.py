"""OpenAPI contract, CSRF, scope, conflict, and privacy tests for restaurant draft endpoints."""

import json
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path
from threading import Barrier

import pytest
import yaml
from django.conf import settings
from django.db import connections
from django.http import HttpResponse
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import Grant, LoginSession, OperatorEvent, User
from apps.catalog.models import Restaurant, RestaurantApplication

DOCS = Path(settings.BASE_DIR).parent / "docs" / "backend"
MERGED_SPEC = yaml.safe_load((DOCS / "openapi.yaml").read_text(encoding="utf-8"))

CREATE_URL = "/api/v1/staff/restaurants/drafts"
SAVE_URL = "/api/v1/staff/restaurants/drafts/save"
QUEUE_URL = "/api/v1/staff/restaurants"


def _check_schema(payload, schema):
    Draft202012Validator(
        {"components": MERGED_SPEC["components"], **schema},
        format_checker=FormatChecker(),
    ).validate(payload)


def validate_draft_post(response, url, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    assert response.get("X-Content-Type-Options") == "nosniff"
    spec_path = url.split("?", 1)[0].removeprefix("/api/v1")
    definition = MERGED_SPEC["paths"][spec_path]["post"]["responses"][str(status)]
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
    token = f"dr-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:8]}"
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


def _post_json(client, url, payload, *, csrf_token=None, **headers):
    extra = dict(headers)
    if csrf_token is not None:
        extra["HTTP_X_CSRFTOKEN"] = csrf_token
    return client.post(
        url,
        data=json.dumps(payload),
        content_type="application/json",
        **extra,
    )


def _make_restaurant(slug, *, state="draft", visible=False, suspended=False):
    restaurant = Restaurant.objects.create(
        slug=slug,
        name_en=f"Public {slug}",
        name_ar=f"عام {slug}",
        description_en=f"Public desc {slug}",
        description_ar=f"وصف عام {slug}",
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
        email=f"{slug}@example.test",
        phone="+970599123456",
        pending_publication=False,
    )
    return restaurant


def test_draft_request_schemas():
    # Request schemas must also accept valid payloads.
    _check_schema(
        {"grant_id": 1, "slug": "olive-cafe"},
        MERGED_SPEC["components"]["schemas"]["StaffRestaurantDraftCreateRequest"],
    )
    _check_schema(
        {
            "grant_id": 1,
            "restaurant_id": str(uuid.uuid4()),
            "revision": 1,
            "name_en": "Olive Cafe",
        },
        MERGED_SPEC["components"]["schemas"]["StaffRestaurantDraftSaveRequest"],
    )


@pytest.mark.django_db
def test_create_and_save_enforce_auth_mfa_role_csrf_grant_scope_and_method():
    listing = _make_restaurant("draft-gate", state="draft")
    create_body = {"grant_id": 1, "slug": "blocked-draft"}
    save_body = {
        "grant_id": 1,
        "restaurant_id": str(listing.pk),
        "revision": 1,
        "name_en": "Blocked Edit",
    }

    # Anonymous -> 401.
    anon = Client()
    assert validate_draft_post(_post_json(anon, CREATE_URL, create_body), CREATE_URL, 401) == {
        "error": "unauthorized"
    }
    assert validate_draft_post(_post_json(anon, SAVE_URL, save_body), SAVE_URL, 401) == {
        "error": "unauthorized"
    }

    # Customer -> 403.
    customer = User.objects.create_user("dr-cust@example.test", "Sample-Password!", is_verified=True)
    cust_grant = Grant.objects.create(user=customer, role="customer")
    cust_client = _session_client(customer, cust_grant)
    assert validate_draft_post(
        _post_json(cust_client, CREATE_URL, {**create_body, "grant_id": cust_grant.pk}),
        CREATE_URL,
        403,
    ) == {"error": "forbidden"}

    # Support-only reviewer -> 403.
    support = User.objects.create_user("dr-sup@example.test", "Sample-Password!", is_verified=True)
    sup_grant = Grant.objects.create(user=support, role="platform", support=True)
    sup_client = _session_client(support, sup_grant)
    assert validate_draft_post(
        _post_json(sup_client, CREATE_URL, {**create_body, "grant_id": sup_grant.pk}),
        CREATE_URL,
        403,
    ) == {"error": "forbidden"}
    assert validate_draft_post(
        _post_json(sup_client, SAVE_URL, {**save_body, "grant_id": sup_grant.pk}),
        SAVE_URL,
        403,
    ) == {"error": "forbidden"}

    # Finance-only reviewer -> 403.
    finance = User.objects.create_user("dr-fin@example.test", "Sample-Password!", is_verified=True)
    fin_grant = Grant.objects.create(user=finance, role="platform", finance=True)
    fin_client = _session_client(finance, fin_grant)
    assert validate_draft_post(
        _post_json(fin_client, CREATE_URL, {**create_body, "grant_id": fin_grant.pk}),
        CREATE_URL,
        403,
    ) == {"error": "forbidden"}

    # Unverified MFA -> 403.
    no_mfa = User.objects.create_user("dr-nomfa@example.test", "Sample-Password!", is_verified=True)
    no_mfa_grant = Grant.objects.create(user=no_mfa, role="platform", operations=True)
    no_mfa_client = _session_client(no_mfa, no_mfa_grant, mfa_verified=False)
    assert validate_draft_post(
        _post_json(no_mfa_client, CREATE_URL, {**create_body, "grant_id": no_mfa_grant.pk}),
        CREATE_URL,
        403,
    ) == {"error": "forbidden"}

    # Native Bearer -> 403.
    native = User.objects.create_user("dr-nat@example.test", "Sample-Password!", is_verified=True)
    native_grant = Grant.objects.create(user=native, role="platform", can_manage=True)
    native_client = _session_client(native, native_grant, native=True)
    assert validate_draft_post(
        _post_json(native_client, CREATE_URL, {**create_body, "grant_id": native_grant.pk}),
        CREATE_URL,
        403,
    ) == {"error": "forbidden"}
    assert validate_draft_post(
        _post_json(native_client, SAVE_URL, {**save_body, "grant_id": native_grant.pk}),
        SAVE_URL,
        403,
    ) == {"error": "forbidden"}

    # Revoked grant -> 401.
    revoked = User.objects.create_user("dr-rev@example.test", "Sample-Password!", is_verified=True)
    revoked_grant = Grant.objects.create(user=revoked, role="platform", operations=True)
    revoked_client = _session_client(revoked, revoked_grant, active=False)
    assert validate_draft_post(
        _post_json(revoked_client, CREATE_URL, {**create_body, "grant_id": revoked_grant.pk}),
        CREATE_URL,
        401,
    ) == {"error": "unauthorized"}

    # Authorized ops user: mismatched X-Identity-ID, wrong grant_id, CSRF checks, wrong HTTP method.
    ops = User.objects.create_user(
        "dr-ops@example.test", "Sample-Password!", is_verified=True, language="en"
    )
    ops_grant = Grant.objects.create(user=ops, role="platform", operations=True)
    csrf_client = _session_client(ops, ops_grant, enforce_csrf=True)
    csrf = _csrf_token(csrf_client)

    # Missing CSRF token -> 403; wrong CSRF token -> 403.
    assert _post_json(
        csrf_client,
        CREATE_URL,
        {"grant_id": ops_grant.pk, "slug": "csrf-missing"},
        HTTP_X_IDENTITY_ID=str(ops.pk),
    ).status_code == 403

    assert _post_json(
        csrf_client,
        CREATE_URL,
        {"grant_id": ops_grant.pk, "slug": "csrf-wrong"},
        csrf_token="wrong-token",
        HTTP_X_IDENTITY_ID=str(ops.pk),
    ).status_code == 403
    assert _post_json(
        csrf_client,
        SAVE_URL,
        {**save_body, "grant_id": ops_grant.pk},
        HTTP_X_IDENTITY_ID=str(ops.pk),
    ).status_code == 403
    assert not Restaurant.objects.filter(slug="csrf-missing").exists()
    assert not Restaurant.objects.filter(slug="csrf-wrong").exists()

    # Mismatched X-Identity-ID -> 401.
    assert validate_draft_post(
        _post_json(
            csrf_client,
            CREATE_URL,
            {"grant_id": ops_grant.pk, "slug": "wrong-id"},
            csrf_token=csrf,
            HTTP_X_IDENTITY_ID=str(ops.pk + 999),
        ),
        CREATE_URL,
        401,
    ) == {"error": "unauthorized"}

    # Wrong grant_id -> 403.
    assert validate_draft_post(
        _post_json(
            csrf_client,
            CREATE_URL,
            {"grant_id": ops_grant.pk + 1, "slug": "wrong-grant"},
            csrf_token=csrf,
            HTTP_X_IDENTITY_ID=str(ops.pk),
        ),
        CREATE_URL,
        403,
    ) == {"error": "forbidden"}

    # Unsupported methods -> 405.
    assert csrf_client.get(CREATE_URL).status_code == 405
    assert csrf_client.get(SAVE_URL).status_code == 405
    assert csrf_client.delete(CREATE_URL).status_code == 405
    assert csrf_client.put(SAVE_URL).status_code == 405

    # Valid CSRF + matching scope succeeds.
    created = validate_draft_post(
        _post_json(
            csrf_client,
            CREATE_URL,
            {"grant_id": ops_grant.pk, "slug": "csrf-ok"},
            csrf_token=csrf,
            HTTP_X_IDENTITY_ID=str(ops.pk),
        ),
        CREATE_URL,
        201,
    )
    assert created["slug"] == "csrf-ok"
    assert created["published"] is False


@pytest.mark.django_db
def test_create_private_draft_stays_hidden_and_rejects_duplicate_or_invalid_slug():
    ops = User.objects.create_user(
        "dr-create@example.test", "Sample-Password!", is_verified=True, language="en"
    )
    ops_grant = Grant.objects.create(user=ops, role="platform", operations=True)
    client = _session_client(ops, ops_grant, enforce_csrf=True)
    csrf = _csrf_token(client)
    headers = {"HTTP_X_IDENTITY_ID": str(ops.pk)}

    # Invalid slugs return 400 with slug field error.
    for bad_slug in ("", "Bad Slug", "a" * 81, 123):
        err = validate_draft_post(
            _post_json(
                client,
                CREATE_URL,
                {"grant_id": ops_grant.pk, "slug": bad_slug},
                csrf_token=csrf,
                **headers,
            ),
            CREATE_URL,
            400,
        )
        assert err["error"] == "invalid_slug"
        assert "slug" in err["field_errors"]

    # Unexpected query param and body key rejected.
    assert validate_draft_post(
        _post_json(
            client,
            f"{CREATE_URL}?state=draft",
            {"grant_id": ops_grant.pk, "slug": "query-reject"},
            csrf_token=csrf,
            **headers,
        ),
        CREATE_URL,
        400,
    )["error"] == "invalid"
    assert validate_draft_post(
        _post_json(
            client,
            CREATE_URL,
            {"grant_id": ops_grant.pk, "slug": "extra-key", "action": "publish"},
            csrf_token=csrf,
            **headers,
        ),
        CREATE_URL,
        400,
    )["error"] == "invalid"

    # Valid creation -> 201 private draft.
    created = validate_draft_post(
        _post_json(
            client,
            CREATE_URL,
            {"grant_id": ops_grant.pk, "slug": "olive-house-draft"},
            csrf_token=csrf,
            **headers,
        ),
        CREATE_URL,
        201,
    )
    assert created["slug"] == "olive-house-draft"
    assert created["state"] == "draft"
    assert created["revision"] == 1
    assert created["published"] is False
    assert created["suspended"] is False
    warning_codes = {item["code"] for item in created["warnings"]}
    assert {"unpublished", "no_owner", "incomplete_profile"} <= warning_codes

    # Survives reload via staff queue & detail reads.
    queue = client.get(f"{QUEUE_URL}?state=draft", **headers).json()
    assert any(item["id"] == created["id"] for item in queue["items"])
    detail = client.get(f"{QUEUE_URL}/{created['id']}", **headers).json()
    assert detail["slug"] == "olive-house-draft"
    assert detail["published"] is False

    # Unavailable through customer discovery and direct customer links.
    guest = Client()
    listing = guest.get("/api/v1/restaurants").json()
    assert all(item["slug"] != "olive-house-draft" for item in listing["items"])
    search = guest.get("/api/v1/discovery/search", {"q": "olive-house-draft"}).json()
    assert all(item["slug"] != "olive-house-draft" for item in search.get("items", []))
    assert guest.get("/api/v1/restaurants/olive-house-draft").status_code == 404

    # Duplicate creation returns 409 slug_taken and leaves only one row.
    dup = validate_draft_post(
        _post_json(
            client,
            CREATE_URL,
            {"grant_id": ops_grant.pk, "slug": "olive-house-draft"},
            csrf_token=csrf,
            **headers,
        ),
        CREATE_URL,
        409,
    )
    assert dup["error"] == "slug_taken"
    assert "slug" in dup["field_errors"]
    assert Restaurant.objects.filter(slug="olive-house-draft").count() == 1


@pytest.mark.django_db
def test_save_profile_draft_validates_fields_handles_stale_approved_submitted_and_redacts_audit():
    ops = User.objects.create_user(
        "dr-save@example.test", "Sample-Password!", is_verified=True, language="en"
    )
    ops_grant = Grant.objects.create(user=ops, role="platform", operations=True)
    client = _session_client(ops, ops_grant, enforce_csrf=True)
    csrf = _csrf_token(client)
    headers = {"HTTP_X_IDENTITY_ID": str(ops.pk)}

    created = validate_draft_post(
        _post_json(
            client,
            CREATE_URL,
            {"grant_id": ops_grant.pk, "slug": "cedar-bakery"},
            csrf_token=csrf,
            **headers,
        ),
        CREATE_URL,
        201,
    )
    base = {"grant_id": ops_grant.pk, "restaurant_id": created["id"], "revision": 1}

    # Invalid phone, email, oversized name/description, and empty fields -> 400 with field_errors.
    bad_phone = validate_draft_post(
        _post_json(
            client,
            SAVE_URL,
            {**base, "name_en": "Cedar Bakery", "phone": "abc"},
            csrf_token=csrf,
            **headers,
        ),
        SAVE_URL,
        400,
    )
    assert bad_phone["error"] == "invalid_phone"
    assert "phone" in bad_phone["field_errors"]

    bad_email = validate_draft_post(
        _post_json(
            client,
            SAVE_URL,
            {**base, "name_en": "Cedar Bakery", "email": "not-an-email"},
            csrf_token=csrf,
            **headers,
        ),
        SAVE_URL,
        400,
    )
    assert bad_email["error"] == "invalid_email"
    assert "email" in bad_email["field_errors"]

    bad_name = validate_draft_post(
        _post_json(
            client,
            SAVE_URL,
            {**base, "name_en": "x" * 151},
            csrf_token=csrf,
            **headers,
        ),
        SAVE_URL,
        400,
    )
    assert bad_name["error"] == "invalid_profile"
    assert "name_en" in bad_name["field_errors"]

    bad_desc = validate_draft_post(
        _post_json(
            client,
            SAVE_URL,
            {**base, "description_ar": "م" * 4001},
            csrf_token=csrf,
            **headers,
        ),
        SAVE_URL,
        400,
    )
    assert bad_desc["error"] == "invalid_profile"
    assert "description_ar" in bad_desc["field_errors"]

    assert validate_draft_post(
        _post_json(client, SAVE_URL, base, csrf_token=csrf, **headers),
        SAVE_URL,
        400,
    )["error"] == "invalid_profile"

    # Missing / invalid restaurant_id -> 404.
    assert validate_draft_post(
        _post_json(
            client,
            SAVE_URL,
            {**base, "restaurant_id": "not-a-uuid", "name_en": "Cedar"},
            csrf_token=csrf,
            **headers,
        ),
        SAVE_URL,
        404,
    ) == {"error": "not_found"}
    assert validate_draft_post(
        _post_json(
            client,
            SAVE_URL,
            {**base, "restaurant_id": str(uuid.uuid4()), "name_en": "Cedar"},
            csrf_token=csrf,
            **headers,
        ),
        SAVE_URL,
        404,
    ) == {"error": "not_found"}

    # Valid save persists, increments revision, stays private, and redacts audit PII.
    valid_payload = {
        **base,
        "name_en": "Cedar Bakery",
        "name_ar": "مخبز الأرز",
        "description_en": "Fresh sourdough & manakish",
        "description_ar": "خبز طازج ومناقيش",
        "email": "cedar-private@example.test",
        "phone": "+970599222333",
    }
    saved = validate_draft_post(
        _post_json(client, SAVE_URL, valid_payload, csrf_token=csrf, **headers),
        SAVE_URL,
        200,
    )
    assert saved["revision"] == 2
    assert saved["state"] == "draft"
    assert saved["published"] is False
    assert saved["name_en"] == "Cedar Bakery"
    assert saved["name_ar"] == "مخبز الأرز"
    assert saved["email"] == "cedar-private@example.test"
    assert saved["phone"] == "+970599222333"
    assert Client().get("/api/v1/restaurants/cedar-bakery").status_code == 404

    event = OperatorEvent.objects.filter(restaurant_id=created["id"], action="save").latest("id")
    assert "cedar-private@example.test" not in json.dumps(event.after)
    assert "599222333" not in json.dumps(event.after)
    assert event.after["email"] == "[redacted]"
    assert event.after["phone"] == "[redacted]"

    # Stale update rejected with 409 stale_revision; saved data remains untouched.
    stale = validate_draft_post(
        _post_json(
            client,
            SAVE_URL,
            {**base, "name_en": "Stale Overwrite"},
            csrf_token=csrf,
            **headers,
        ),
        SAVE_URL,
        409,
    )
    assert stale["error"] == "stale_revision"
    assert RestaurantApplication.objects.get(restaurant_id=created["id"]).name_en == "Cedar Bakery"

    # Submitted listing rejects save with 409 invalid_transition.
    submitted = _make_restaurant("locked-submitted", state="submitted")
    assert validate_draft_post(
        _post_json(
            client,
            SAVE_URL,
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(submitted.pk),
                "revision": 1,
                "name_en": "Cannot Edit",
            },
            csrf_token=csrf,
            **headers,
        ),
        SAVE_URL,
        409,
    )["error"] == "invalid_transition"

    # Editing an approved published listing creates a new draft revision while keeping public row intact.
    published = _make_restaurant("approved-live", state="approved", visible=True)
    reopened = validate_draft_post(
        _post_json(
            client,
            SAVE_URL,
            {
                "grant_id": ops_grant.pk,
                "restaurant_id": str(published.pk),
                "revision": 1,
                "name_en": "Draft Rebrand",
            },
            csrf_token=csrf,
            **headers,
        ),
        SAVE_URL,
        200,
    )
    assert reopened["state"] == "draft"
    assert reopened["published"] is True
    assert reopened["name_en"] == "Draft Rebrand"
    published.refresh_from_db()
    assert published.name_en == "Public approved-live"


@pytest.mark.django_db
def test_arabic_operator_receives_arabic_messages_and_field_errors():
    ops_ar = User.objects.create_user(
        "dr-ar@example.test", "Sample-Password!", is_verified=True, language="ar"
    )
    grant = Grant.objects.create(user=ops_ar, role="platform", operations=True)
    client = _session_client(ops_ar, grant, enforce_csrf=True)
    csrf = _csrf_token(client)
    err = validate_draft_post(
        _post_json(
            client,
            CREATE_URL,
            {"grant_id": grant.pk, "slug": "BAD SLUG"},
            csrf_token=csrf,
            HTTP_X_IDENTITY_ID=str(ops_ar.pk),
        ),
        CREATE_URL,
        400,
    )
    assert err["error"] == "invalid_slug"
    assert "أدخل معرّف رابط صالحًا." in err["message"]
    assert err["field_errors"]["slug"] == err["message"]


@pytest.mark.django_db(transaction=True)
def test_concurrent_draft_saves_have_one_winner():
    ops = User.objects.create_user(
        "dr-race@example.test", "Sample-Password!", is_verified=True, language="en"
    )
    grant = Grant.objects.create(user=ops, role="platform", operations=True)
    listing = _make_restaurant("race-draft", state="draft")
    first = _session_client(ops, grant)
    second = _session_client(ops, grant)
    start = Barrier(2)

    def save(params):
        browser, name = params
        try:
            start.wait(timeout=5)
            return _post_json(
                browser,
                SAVE_URL,
                {
                    "grant_id": grant.pk,
                    "restaurant_id": str(listing.pk),
                    "revision": 1,
                    "name_en": name,
                },
                HTTP_X_IDENTITY_ID=str(ops.pk),
            ).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(save, [(first, "Writer A"), (second, "Writer B")]))
    assert sorted(outcomes) == [200, 409]


def test_html_substitution_rejected():
    with pytest.raises(AssertionError, match="text/html"):
        validate_draft_post(HttpResponse("<html>Draft</html>"), CREATE_URL, 201)
