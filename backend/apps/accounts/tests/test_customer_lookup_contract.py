"""OpenAPI contract, scope, MFA, CSRF, masking, and audit tests for POST /api/v1/staff/customer-lookup."""

import uuid
from datetime import timedelta

import pytest
from django.http import HttpResponse
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import Grant, LoginSession, OperatorEvent, User
from apps.catalog.models import Restaurant
from apps.catalog.tests.api.helpers import SPEC

LOOKUP_URL = "/api/v1/staff/customer-lookup"
CSRF_URL = "/api/v1/auth/csrf"




def _check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema},
        format_checker=FormatChecker(),
    ).validate(payload)


def validate_lookup_response(response, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    definition = SPEC["paths"]["/staff/customer-lookup"]["post"]["responses"][str(status)]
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
    token = f"cl-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:6]}"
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


def _post_json(client, payload, *, url=LOOKUP_URL, **headers):
    return client.post(url, payload, content_type="application/json", **headers)


def _lookup_events():
    return OperatorEvent.objects.filter(action="customer_lookup").order_by("id")


def _make_customer(
    email,
    *,
    name="Sample Customer",
    phone="+970599123490",
    is_verified=True,
    is_active=True,
    closed_at=None,
    grant_active=True,
):
    customer = User.objects.create_user(
        email,
        "Customer-Secret-Password!",
        name=name,
        phone=phone,
        is_verified=is_verified,
        is_active=is_active,
        closed_at=closed_at,
    )
    Grant.objects.create(user=customer, role="customer", active=grant_active)
    return customer


@pytest.mark.django_db
def test_customer_lookup_enforces_auth_mfa_role_scope_and_post_only():
    customer = _make_customer("cl-target@example.test")
    payload = {"grant_id": 1, "query": customer.email}

    # Anonymous -> 401.
    anon = Client()
    assert validate_lookup_response(_post_json(anon, payload), 401) == {"error": "unauthorized"}

    # Customer, restaurant, and driver grants -> 403.
    cust_grant = Grant.objects.get(user=customer, role="customer")
    assert validate_lookup_response(
        _post_json(_session_client(customer, cust_grant), {"grant_id": cust_grant.pk, "query": customer.email}),
        403,
    ) == {"error": "forbidden"}

    restaurant = Restaurant.objects.create(
        slug="cl-bistro",
        name_en="CL Bistro",
        name_ar="بيسترو",
        description_en="Desc",
        description_ar="وصف",
    )
    owner = User.objects.create_user("cl-owner@example.test", "Sample-Password!", is_verified=True)
    owner_grant = Grant.objects.create(
        user=owner, role="restaurant", restaurant=restaurant, member_role="owner"
    )
    assert validate_lookup_response(
        _post_json(_session_client(owner, owner_grant), {"grant_id": owner_grant.pk, "query": customer.email}),
        403,
    ) == {"error": "forbidden"}

    driver = User.objects.create_user("cl-driver@example.test", "Sample-Password!", is_verified=True)
    driver_grant = Grant.objects.create(user=driver, role="driver")
    assert validate_lookup_response(
        _post_json(_session_client(driver, driver_grant), {"grant_id": driver_grant.pk, "query": customer.email}),
        403,
    ) == {"error": "forbidden"}

    # Platform can_manage-only, operations-only, and finance-only -> 403 (can_manage does not imply support).
    for prefix, perms in (
        ("mgr", {"can_manage": True}),
        ("ops", {"operations": True}),
        ("fin", {"finance": True}),
    ):
        staff = User.objects.create_user(
            f"cl-{prefix}@example.test", "Sample-Password!", is_verified=True
        )
        grant = Grant.objects.create(user=staff, role="platform", **perms)
        assert validate_lookup_response(
            _post_json(_session_client(staff, grant), {"grant_id": grant.pk, "query": customer.email}),
            403,
        ) == {"error": "forbidden"}

    # Unverified MFA platform support grant -> 403.
    no_mfa = User.objects.create_user("cl-nomfa@example.test", "Sample-Password!", is_verified=True)
    no_mfa_grant = Grant.objects.create(user=no_mfa, role="platform", support=True)
    assert validate_lookup_response(
        _post_json(
            _session_client(no_mfa, no_mfa_grant, mfa_verified=False),
            {"grant_id": no_mfa_grant.pk, "query": customer.email},
        ),
        403,
    ) == {"error": "forbidden"}

    # Platform support user currently switched to customer grant -> 403.
    switched = User.objects.create_user("cl-switch@example.test", "Sample-Password!", is_verified=True)
    support_grant_unused = Grant.objects.create(user=switched, role="platform", support=True)
    switched_cust_grant = Grant.objects.create(user=switched, role="customer")
    assert validate_lookup_response(
        _post_json(
            _session_client(switched, switched_cust_grant),
            {"grant_id": support_grant_unused.pk, "query": customer.email},
        ),
        403,
    ) == {"error": "forbidden"}

    # Native Bearer -> 403 (browser-only endpoint).
    native_user = User.objects.create_user("cl-native@example.test", "Sample-Password!", is_verified=True)
    native_grant = Grant.objects.create(user=native_user, role="platform", support=True)
    assert validate_lookup_response(
        _post_json(
            _session_client(native_user, native_grant, native=True),
            {"grant_id": native_grant.pk, "query": customer.email},
        ),
        403,
    ) == {"error": "forbidden"}

    # Revoked support grant -> 401.
    revoked = User.objects.create_user("cl-revoked@example.test", "Sample-Password!", is_verified=True)
    revoked_grant = Grant.objects.create(user=revoked, role="platform", support=True)
    assert validate_lookup_response(
        _post_json(
            _session_client(revoked, revoked_grant, active=False),
            {"grant_id": revoked_grant.pk, "query": customer.email},
        ),
        401,
    ) == {"error": "unauthorized"}

    # Authorized support agent: mismatched X-Identity-ID, missing/wrong/bool grant_id, non-POST.
    agent = User.objects.create_user("cl-agent@example.test", "Sample-Password!", is_verified=True)
    agent_grant = Grant.objects.create(user=agent, role="platform", support=True)
    agent_client = _session_client(agent, agent_grant)

    assert validate_lookup_response(
        _post_json(
            agent_client,
            {"grant_id": agent_grant.pk, "query": customer.email},
            HTTP_X_IDENTITY_ID=str(agent.pk + 1),
        ),
        401,
    ) == {"error": "unauthorized"}
    assert validate_lookup_response(
        _post_json(agent_client, {"query": customer.email}),
        403,
    ) == {"error": "forbidden"}
    assert validate_lookup_response(
        _post_json(agent_client, {"grant_id": agent_grant.pk + 1, "query": customer.email}),
        403,
    ) == {"error": "forbidden"}
    assert validate_lookup_response(
        _post_json(agent_client, {"grant_id": True, "query": customer.email}),
        403,
    ) == {"error": "forbidden"}

    for method in (agent_client.get, agent_client.put, agent_client.patch, agent_client.delete):
        assert validate_lookup_response(method(LOOKUP_URL), 405) == {"error": "method_not_allowed"}

    # Denied/unauthorized requests never write customer_lookup audit events.
    assert _lookup_events().count() == 0


@pytest.mark.django_db
def test_customer_lookup_enforces_csrf_on_cookie_session():
    agent = User.objects.create_user("cl-csrf@example.test", "Sample-Password!", is_verified=True)
    grant = Grant.objects.create(user=agent, role="platform", support=True)
    customer = _make_customer("cl-csrf-target@example.test")
    client = _session_client(agent, grant, enforce_csrf=True)
    body = {"grant_id": grant.pk, "query": customer.email}

    assert _post_json(client, body).status_code == 403
    assert _post_json(client, body, HTTP_X_CSRFTOKEN="invalid-token").status_code == 403
    assert _lookup_events().count() == 0

    csrf_token = client.get(CSRF_URL).json()["csrfToken"]
    result = validate_lookup_response(
        _post_json(
            client,
            body,
            HTTP_X_CSRFTOKEN=csrf_token,
            HTTP_X_IDENTITY_ID=str(agent.pk),
        ),
        200,
    )
    assert result == {
        "customer_id": customer.pk,
        "active": True,
        "masked_email": "c***@***",
        "masked_phone": "***90",
    }
    assert _lookup_events().count() == 1


@pytest.mark.django_db
def test_customer_lookup_exact_matches_masking_and_non_pii_audit():
    agent = User.objects.create_user("cl-match-agent@example.test", "Sample-Password!", is_verified=True)
    grant = Grant.objects.create(user=agent, role="platform", support=True)
    client = _session_client(agent, grant)

    active_customer = _make_customer(
        "pat-lookup@example.test",
        name="Pat Private Name",
        phone="+970 599-123-490",
        is_active=True,
    )
    suspended_customer = _make_customer(
        "sam-suspended@example.test",
        name="Sam Suspended",
        phone="12",
        is_active=False,
    )

    for raw_grant_id, query in (
        (grant.pk, str(active_customer.pk)),
        (str(grant.pk), f"  {active_customer.email.upper()}  "),
    ):
        data = validate_lookup_response(
            _post_json(client, {"grant_id": raw_grant_id, "query": query}),
            200,
        )
        assert data == {
            "customer_id": active_customer.pk,
            "active": True,
            "masked_email": "p***@***",
            "masked_phone": "***90",
        }
        serialized = str(data)
        assert active_customer.name not in serialized
        assert active_customer.email not in serialized
        assert active_customer.phone not in serialized
        assert "Customer-Secret-Password" not in serialized

    suspended_data = validate_lookup_response(
        _post_json(client, {"grant_id": grant.pk, "query": suspended_customer.email}),
        200,
    )
    assert suspended_data == {
        "customer_id": suspended_customer.pk,
        "active": False,
        "masked_email": "s***@***",
        "masked_phone": "—",
    }

    events = list(_lookup_events())
    assert len(events) == 3
    assert [event.target_user_id for event in events] == [
        active_customer.pk,
        active_customer.pk,
        suspended_customer.pk,
    ]
    for event in events:
        assert event.operator_id == agent.pk
        assert event.status == 200
        assert event.before == {}
        assert event.after == {}
        assert event.reason == ""
        event_text = f"{event.before}{event.after}{event.reason}"
        assert "pat-lookup@example.test" not in event_text
        assert "sam-suspended@example.test" not in event_text
        assert "+970" not in event_text


@pytest.mark.django_db
def test_customer_lookup_rejects_ambiguous_invalid_url_query_and_missing_targets():
    agent = User.objects.create_user("cl-edge-agent@example.test", "Sample-Password!", is_verified=True)
    grant = Grant.objects.create(user=agent, role="platform", support=True)
    client = _session_client(agent, grant)

    existing = _make_customer("cl-exists@example.test")
    unverified = _make_customer("cl-unverified@example.test", is_verified=False)
    closed = _make_customer("cl-closed@example.test", closed_at=timezone.now())
    inactive_grant = _make_customer("cl-inactive-grant@example.test", grant_active=False)

    # URL query parameters are rejected without exposing or auditing them.
    assert validate_lookup_response(
        _post_json(
            client,
            {"grant_id": grant.pk, "query": existing.email},
            url=f"{LOOKUP_URL}?query={existing.email}",
        ),
        400,
    ) == {"error": "invalid_query"}
    assert _lookup_events().count() == 0

    # Extra body property rejected.
    assert validate_lookup_response(
        _post_json(client, {"grant_id": grant.pk, "query": existing.email, "extra": "nope"}),
        400,
    ) == {"error": "invalid_query"}

    # Malformed JSON body rejected.
    malformed = client.post(LOOKUP_URL, "{bad json", content_type="application/json")
    assert validate_lookup_response(malformed, 400) == {"error": "invalid"}

    # Ambiguous, partial, empty, oversized, or non-string queries -> 400 and audited.
    invalid_queries = (
        "",
        "   ",
        "pat",
        "@example.test",
        "12 34",
        "0",
        "-5",
        str(2**31),
        f"{'a' * 250}@b.com",
        123,
        None,
        [existing.email],
    )
    events_before = _lookup_events().count()
    for bad_query in invalid_queries:
        assert validate_lookup_response(
            _post_json(client, {"grant_id": grant.pk, "query": bad_query}),
            400,
        ) == {"error": "invalid_query"}
    bad_events = list(_lookup_events()[events_before:])
    assert len(bad_events) == len(invalid_queries)
    assert all(event.status == 400 and event.target_user_id is None for event in bad_events)

    # Missing, non-customer, unverified, closed, or inactive-grant accounts -> 404 and audited.
    missing_queries = (
        agent.email,
        "nobody@example.test",
        str(existing.pk + 999999),
        unverified.email,
        closed.email,
        inactive_grant.email,
    )
    events_before_404 = _lookup_events().count()
    for missing_query in missing_queries:
        assert validate_lookup_response(
            _post_json(client, {"grant_id": grant.pk, "query": missing_query}),
            404,
        ) == {"error": "not_found"}
    missing_events = list(_lookup_events()[events_before_404:])
    assert len(missing_events) == len(missing_queries)
    assert all(event.status == 404 and event.target_user_id is None for event in missing_events)
    assert all(
        "nobody@example.test" not in f"{event.before}{event.after}{event.reason}"
        for event in missing_events
    )


def test_customer_lookup_rejects_html_substitution():
    with pytest.raises(AssertionError, match="text/html"):
        validate_lookup_response(HttpResponse("<html>Support</html>"), 200)
