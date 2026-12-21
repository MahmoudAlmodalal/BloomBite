"""OpenAPI contract, filter, pagination, redaction, and auth tests for /api/v1/staff/audit."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from django.http import HttpResponse
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import Grant, LoginSession, OperatorEvent, User
from apps.catalog.tests.api.helpers import SPEC

AUDIT = "/api/v1/staff/audit"


def validate_audit_get(response, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    spec = SPEC
    definition = spec["paths"]["/staff/audit"]["get"]["responses"][str(status)]
    data = response.json()
    Draft202012Validator(
        {
            "components": spec["components"],
            **definition["content"]["application/json"]["schema"],
        },
        format_checker=FormatChecker(),
    ).validate(data)
    return data


def _session_client(user, grant, *, mfa_verified=True, native=False, active=True):
    if not active:
        grant.active = False
        grant.save(update_fields=["active"])
    token = f"au-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:6]}"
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


def _make_event(
    *,
    action="platform_permissions",
    status=200,
    operator_id=1,
    restaurant_id=None,
    target_user_id=None,
    target_session_id=None,
    before=None,
    after=None,
    reason="",
    created_at=None,
):
    event = OperatorEvent.objects.create(
        action=action,
        status=status,
        operator_id=operator_id,
        restaurant_id=restaurant_id,
        target_user_id=target_user_id,
        target_session_id=target_session_id,
        before=before if before is not None else {},
        after=after if after is not None else {},
        reason=reason,
    )
    if created_at is not None:
        OperatorEvent.objects.filter(pk=event.pk).update(created_at=created_at)
        event.refresh_from_db()
    return event


@pytest.mark.django_db
def test_audit_enforces_auth_mfa_can_manage_native_and_get_only():
    anon = Client()
    assert validate_audit_get(anon.get(AUDIT), 401) == {"error": "unauthorized"}

    customer = User.objects.create_user("au-cust@example.test", "Sample-Password!", is_verified=True)
    cust_grant = Grant.objects.create(user=customer, role="customer")
    assert validate_audit_get(_session_client(customer, cust_grant).get(AUDIT), 403) == {
        "error": "forbidden"
    }

    # Operations-only, support-only, and finance-only platform grants are denied (can_manage required).
    for label, perms in (
        ("ops", {"operations": True}),
        ("sup", {"support": True}),
        ("fin", {"finance": True}),
    ):
        user = User.objects.create_user(
            f"au-{label}@example.test", "Sample-Password!", is_verified=True
        )
        grant = Grant.objects.create(user=user, role="platform", **perms)
        assert validate_audit_get(_session_client(user, grant).get(AUDIT), 403) == {
            "error": "forbidden"
        }

    # Unverified MFA platform admin -> 403.
    no_mfa = User.objects.create_user("au-nomfa@example.test", "Sample-Password!", is_verified=True)
    no_mfa_grant = Grant.objects.create(user=no_mfa, role="platform", can_manage=True)
    assert validate_audit_get(
        _session_client(no_mfa, no_mfa_grant, mfa_verified=False).get(AUDIT), 403
    ) == {"error": "forbidden"}

    # Native Bearer platform admin -> 403 (browser-only endpoint).
    native = User.objects.create_user("au-native@example.test", "Sample-Password!", is_verified=True)
    native_grant = Grant.objects.create(user=native, role="platform", can_manage=True)
    assert validate_audit_get(
        _session_client(native, native_grant, native=True).get(AUDIT), 403
    ) == {"error": "forbidden"}

    # Revoked grant -> 401.
    revoked = User.objects.create_user("au-rev@example.test", "Sample-Password!", is_verified=True)
    revoked_grant = Grant.objects.create(user=revoked, role="platform", can_manage=True)
    assert validate_audit_get(
        _session_client(revoked, revoked_grant, active=False).get(AUDIT), 401
    ) == {"error": "unauthorized"}

    # Mismatched X-Identity-ID -> 401; non-GET methods -> 405.
    admin = User.objects.create_user("au-admin@example.test", "Sample-Password!", is_verified=True)
    admin_grant = Grant.objects.create(user=admin, role="platform", can_manage=True)
    client = _session_client(admin, admin_grant)
    assert validate_audit_get(
        client.get(AUDIT, HTTP_X_IDENTITY_ID=str(admin.pk + 1)), 401
    ) == {"error": "unauthorized"}
    assert client.post(AUDIT).status_code == 405
    assert client.put(AUDIT).status_code == 405
    assert client.patch(AUDIT).status_code == 405
    assert client.delete(AUDIT).status_code == 405


@pytest.mark.django_db
def test_audit_deterministic_pagination_and_safe_filters():
    admin = User.objects.create_user("au-pager@example.test", "Sample-Password!", is_verified=True)
    admin_grant = Grant.objects.create(user=admin, role="platform", can_manage=True)
    client = _session_client(admin, admin_grant)

    base_time = datetime(2026, 12, 10, 12, 0, 0, tzinfo=UTC)
    restaurant_a = uuid.uuid4()
    restaurant_b = uuid.uuid4()

    # Seed 35 events: 28 successful platform_permissions, 4 failed customer_lookup, 3 approve events.
    for idx in range(28):
        _make_event(
            action="platform_permissions",
            status=200,
            operator_id=admin.pk,
            target_user_id=100 + idx,
            before={"support": False},
            after={"support": True},
            reason=f"Rotation {idx}",
            created_at=base_time + timedelta(minutes=idx),
        )
    for idx in range(4):
        _make_event(
            action="customer_lookup",
            status=404 if idx % 2 == 0 else 400,
            operator_id=admin.pk + 1,
            target_user_id=200,
            target_session_id=300 + idx,
            reason=f"Lookup failure {idx}",
            created_at=base_time + timedelta(days=2, minutes=idx),
        )
    _make_event(
        action="approve",
        status=200,
        operator_id=admin.pk,
        restaurant_id=restaurant_a,
        before={"state": "submitted"},
        after={"state": "approved"},
        reason="Ready to launch",
        created_at=base_time + timedelta(days=3),
    )
    # Tie timestamp test: same created_at ordered by -id.
    tie_time = base_time + timedelta(days=3, minutes=5)
    tie_first = _make_event(
        action="approve",
        status=200,
        operator_id=admin.pk,
        restaurant_id=restaurant_b,
        reason="First tie row",
        created_at=tie_time,
    )
    tie_second = _make_event(
        action="approve",
        status=200,
        operator_id=admin.pk,
        restaurant_id=restaurant_b,
        reason="Second tie row",
        created_at=tie_time,
    )

    page1 = validate_audit_get(client.get(AUDIT), 200)
    assert page1["page"] == 1
    assert page1["page_size"] == 30
    assert page1["total_count"] == 35
    assert page1["total_pages"] == 2
    assert page1["has_next"] is True
    assert page1["has_previous"] is False
    assert len(page1["items"]) == 30
    assert page1["actions"] == ["approve", "customer_lookup", "platform_permissions"]
    # Deterministic tie-breaking (-created_at, -id).
    assert [page1["items"][0]["id"], page1["items"][1]["id"]] == [tie_second.pk, tie_first.pk]

    page2 = validate_audit_get(client.get(f"{AUDIT}?page=2"), 200)
    assert page2["page"] == 2
    assert len(page2["items"]) == 5
    assert page2["has_next"] is False
    assert page2["has_previous"] is True
    assert not ({row["id"] for row in page1["items"]} & {row["id"] for row in page2["items"]})

    # Outcome filter: failed vs success.
    failed = validate_audit_get(client.get(f"{AUDIT}?outcome=failed"), 200)
    assert failed["total_count"] == 4
    assert all(row["outcome"] == "failed" and row["status"] >= 400 for row in failed["items"])

    success = validate_audit_get(client.get(f"{AUDIT}?outcome=success&page_size=10"), 200)
    assert success["total_count"] == 31
    assert success["total_pages"] == 4
    assert len(success["items"]) == 10
    assert all(row["outcome"] == "success" and row["status"] < 400 for row in success["items"])

    # Exact status filter.
    not_found = validate_audit_get(client.get(f"{AUDIT}?status=404"), 200)
    assert not_found["total_count"] == 2
    assert all(row["status"] == 404 for row in not_found["items"])

    # Actor & target filters.
    by_actor = validate_audit_get(client.get(f"{AUDIT}?operator_id={admin.pk + 1}"), 200)
    assert by_actor["total_count"] == 4

    by_user = validate_audit_get(client.get(f"{AUDIT}?target_user_id=200"), 200)
    assert by_user["total_count"] == 4

    by_session = validate_audit_get(client.get(f"{AUDIT}?target_session_id=301"), 200)
    assert by_session["total_count"] == 1

    by_restaurant = validate_audit_get(client.get(f"{AUDIT}?restaurant_id={restaurant_a}"), 200)
    assert by_restaurant["total_count"] == 1
    assert by_restaurant["items"][0]["restaurant_id"] == str(restaurant_a)

    # Action filter & empty match.
    by_action = validate_audit_get(client.get(f"{AUDIT}?action=approve"), 200)
    assert by_action["total_count"] == 3

    empty = validate_audit_get(client.get(f"{AUDIT}?action=no_such_action"), 200)
    assert empty["items"] == []
    assert empty["total_count"] == 0
    assert empty["total_pages"] == 0
    assert empty["has_next"] is False
    assert empty["has_previous"] is False

    # UTC inclusive date range filter.
    by_date = validate_audit_get(
        client.get(f"{AUDIT}?date_from=2026-12-12&date_to=2026-12-12"), 200
    )
    assert by_date["total_count"] == 4

    # Out-of-range valid page returns empty items cleanly.
    beyond = validate_audit_get(client.get(f"{AUDIT}?page=9"), 200)
    assert beyond["items"] == []
    assert beyond["has_next"] is False
    assert beyond["has_previous"] is True


@pytest.mark.django_db
def test_audit_rejects_invalid_duplicate_and_private_query_params():
    admin = User.objects.create_user("au-valid@example.test", "Sample-Password!", is_verified=True)
    admin_grant = Grant.objects.create(user=admin, role="platform", can_manage=True)
    client = _session_client(admin, admin_grant)

    cases = (
        ("action=bad%20value", "invalid_action"),
        ("action=user@example.test", "invalid_action"),
        ("outcome=unknown", "invalid_outcome"),
        ("status=99", "invalid_status"),
        ("status=600", "invalid_status"),
        ("status=ok", "invalid_status"),
        ("operator_id=0", "invalid_operator_id"),
        ("operator_id=-1", "invalid_operator_id"),
        ("target_user_id=abc", "invalid_target_user_id"),
        ("target_session_id=0", "invalid_target_session_id"),
        ("restaurant_id=not-a-uuid", "invalid_restaurant_id"),
        ("date_from=2026-13-01", "invalid_date"),
        ("date_to=12/20/2026", "invalid_date"),
        ("date_from=2026-12-20&date_to=2026-12-10", "invalid_date_range"),
        ("page=0", "invalid_page"),
        ("page=abc", "invalid_page"),
        ("page_size=51", "invalid_page_size"),
        ("page_size=0", "invalid_page_size"),
        ("email=secret@example.test", "invalid_query"),
        ("phone=+970599111222", "invalid_query"),
        ("token=abc123", "invalid_query"),
        ("grant_id=1", "invalid_query"),
        ("reason=rotation", "invalid_query"),
        ("q=secret", "invalid_query"),
        ("outcome=success&outcome=failed", "invalid_query"),
    )
    for query, code in cases:
        assert validate_audit_get(client.get(f"{AUDIT}?{query}"), 400) == {"error": code}


@pytest.mark.django_db
def test_audit_redacts_private_fields_and_text_on_read():
    admin = User.objects.create_user("au-redact@example.test", "Sample-Password!", is_verified=True)
    admin_grant = Grant.objects.create(user=admin, role="platform", can_manage=True)
    client = _session_client(admin, admin_grant)

    long_secret = "S" * 40
    _make_event(
        action="save",
        status=200,
        operator_id=admin.pk,
        target_user_id=42,
        before={
            "email": "leak-before@example.test",
            "phone": "+970599123456",
            "password": "TopSecretPassword!",
            "token": long_secret,
            "state": "draft",
            "reference": "ref-leak@example.test",
        },
        after={
            "email": "",
            "phone": "+970599888777",
            "state": "submitted",
            "token": long_secret,
            "secret_key": "must-be-dropped",
            "reference": f"ok-{long_secret}",
        },
        reason=f"Call +970599123456 or mail private@example.test with {long_secret}",
    )

    data = validate_audit_get(client.get(AUDIT), 200)
    assert len(data["items"]) == 1
    item = data["items"][0]

    before_map = {entry["key"]: entry["value"] for entry in item["before"]}
    after_map = {entry["key"]: entry["value"] for entry in item["after"]}

    assert before_map["state"] == "draft"
    assert after_map["state"] == "submitted"
    assert before_map["email"] == "[redacted]"
    assert after_map["email"] == ""
    assert before_map["phone"] == "[redacted]"
    assert after_map["phone"] == "[redacted]"
    assert "password" not in before_map
    assert "token" not in before_map
    assert "token" not in after_map
    assert "secret_key" not in after_map
    assert before_map["reference"] == "[redacted]"
    assert after_map["reference"] == "[redacted]"

    serialized = str(item)
    assert "leak-before@example.test" not in serialized
    assert "private@example.test" not in serialized
    assert "+970599123456" not in serialized
    assert "+970599888777" not in serialized
    assert "TopSecretPassword!" not in serialized
    assert long_secret not in serialized
    assert "must-be-dropped" not in serialized


def test_html_substitution_rejected():
    with pytest.raises(AssertionError, match="text/html"):
        validate_audit_get(HttpResponse("<html>Audit</html>"), 200)
