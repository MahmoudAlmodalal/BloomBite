"""OpenAPI contract, auth/MFA/CSRF, grant-change, suspend/restore, and audit tests for /api/v1/staff/team."""

import uuid
from datetime import timedelta

import pyotp
import pytest
from django.http import HttpResponse
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import Grant, Invitation, LoginSession, OperatorEvent, User
from apps.accounts.models.core import FINANCE_PERMISSIONS
from apps.catalog.tests.api.helpers import SPEC

TEAM = "/api/v1/staff/team"
OVERVIEW = "/api/v1/staff/overview"
SESSION = "/api/v1/auth/session"
CSRF = "/api/v1/auth/csrf"
ALL_PERMISSIONS = ("can_manage", "operations", "support", "finance", *FINANCE_PERMISSIONS)




def check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema}, format_checker=FormatChecker()
    ).validate(payload)


def validate_team_response(response, method, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    definition = SPEC["paths"]["/staff/team"][method]["responses"][str(status)]
    data = response.json()
    check_schema(data, definition["content"]["application/json"]["schema"])
    return data


def validate_request_body(payload):
    schema = SPEC["paths"]["/staff/team"]["post"]["requestBody"]["content"]["application/json"][
        "schema"
    ]
    check_schema(payload, schema)


def _permissions(**overrides):
    return {key: bool(overrides.get(key, False)) for key in ALL_PERMISSIONS}


def _session_client(user, grant, *, mfa_verified=True, native=False, active=True):
    if not active:
        grant.active = False
        grant.save(update_fields=["active"])
    token = f"st-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:8]}"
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


def _login_platform_with_mfa(email, password="Sample-Password!", language="en", **permissions):
    user = User.objects.create_user(email, password, is_verified=True, language=language)
    grant = Grant.objects.create(user=user, role="platform", **permissions)
    client = Client()
    assert (
        client.post(
            "/api/v1/auth/login",
            {"email": email, "password": password},
            content_type="application/json",
        ).status_code
        == 200
    )
    secret = client.post(
        "/api/v1/auth/mfa/enroll", {}, content_type="application/json"
    ).json()["secret"]
    assert (
        client.post(
            "/api/v1/auth/mfa/verify",
            {"code": pyotp.TOTP(secret).now()},
            content_type="application/json",
        ).status_code
        == 200
    )
    assert (
        client.post(
            "/api/v1/workspace/select",
            {"grant_id": grant.pk},
            content_type="application/json",
        ).status_code
        == 200
    )
    return client, user, grant, password


def _post_json(client, payload, **headers):
    return client.post(TEAM, payload, content_type="application/json", **headers)


@pytest.mark.django_db
def test_team_enforces_auth_mfa_role_native_and_methods():
    anon = Client()
    assert validate_team_response(anon.get(TEAM), "get", 401) == {"error": "unauthorized"}
    assert validate_team_response(_post_json(anon, {}), "post", 401) == {"error": "unauthorized"}

    customer = User.objects.create_user("st-cust@example.test", "Sample-Password!", is_verified=True)
    cust_grant = Grant.objects.create(user=customer, role="customer")
    cust_client = _session_client(customer, cust_grant)
    assert validate_team_response(cust_client.get(TEAM), "get", 403) == {"error": "forbidden"}
    assert validate_team_response(_post_json(cust_client, {}), "post", 403) == {
        "error": "forbidden"
    }

    for role_flag in ("operations", "support", "finance"):
        email = f"st-{role_flag}@example.test"
        user = User.objects.create_user(email, "Sample-Password!", is_verified=True)
        grant = Grant.objects.create(user=user, role="platform", **{role_flag: True})
        client = _session_client(user, grant)
        assert validate_team_response(client.get(TEAM), "get", 403) == {"error": "forbidden"}
        assert validate_team_response(
            _post_json(client, {"grant_id": grant.pk}), "post", 403
        ) == {"error": "forbidden"}

    # Unverified MFA platform admin -> 403.
    no_mfa = User.objects.create_user("st-nomfa@example.test", "Sample-Password!", is_verified=True)
    no_mfa_grant = Grant.objects.create(user=no_mfa, role="platform", can_manage=True)
    no_mfa_client = _session_client(no_mfa, no_mfa_grant, mfa_verified=False)
    assert validate_team_response(no_mfa_client.get(TEAM), "get", 403) == {"error": "forbidden"}

    # Native Bearer admin -> 403 (Flutter/native compatibility preserved without exposing admin API).
    native = User.objects.create_user("st-native@example.test", "Sample-Password!", is_verified=True)
    native_grant = Grant.objects.create(user=native, role="platform", can_manage=True)
    native_client = _session_client(native, native_grant, native=True)
    assert validate_team_response(native_client.get(TEAM), "get", 403) == {"error": "forbidden"}
    assert validate_team_response(
        _post_json(native_client, {"grant_id": native_grant.pk}), "post", 403
    ) == {"error": "forbidden"}
    # Existing native session endpoint continues to work.
    assert native_client.get(SESSION).status_code == 200

    # Revoked grant -> 401.
    revoked = User.objects.create_user("st-rev@example.test", "Sample-Password!", is_verified=True)
    revoked_grant = Grant.objects.create(user=revoked, role="platform", can_manage=True)
    revoked_client = _session_client(revoked, revoked_grant, active=False)
    assert validate_team_response(revoked_client.get(TEAM), "get", 401) == {"error": "unauthorized"}

    # Mismatched X-Identity-ID -> 401; PUT/PATCH/DELETE -> 405.
    admin = User.objects.create_user("st-admin@example.test", "Sample-Password!", is_verified=True)
    admin_grant = Grant.objects.create(user=admin, role="platform", can_manage=True)
    admin_client = _session_client(admin, admin_grant)
    assert validate_team_response(
        admin_client.get(TEAM, HTTP_X_IDENTITY_ID=str(admin.pk + 1)), "get", 401
    ) == {"error": "unauthorized"}
    for method in ("put", "patch", "delete"):
        resp = getattr(admin_client, method)(TEAM)
        assert validate_team_response(resp, "get", 405) == {"error": "method_not_allowed"}


@pytest.mark.django_db
def test_team_post_enforces_csrf_on_browser_sessions():
    admin = User.objects.create_user("st-csrf@example.test", "Sample-Password!", is_verified=True)
    admin_grant = Grant.objects.create(user=admin, role="platform", can_manage=True)
    target = User.objects.create_user("st-csrf-t@example.test", "Sample-Password!", is_verified=True)
    target_grant = Grant.objects.create(user=target, role="platform", finance=True)

    token = f"csrf-{uuid.uuid4().hex}"
    LoginSession.objects.create(
        user=admin,
        grant=admin_grant,
        mfa_verified=True,
        native=False,
        token_digest=_digest(token),
        expires_at=timezone.now() + timedelta(hours=1),
    )
    client = Client(enforce_csrf_checks=True)
    client.cookies["bb_session"] = token

    payload = {
        "grant_id": admin_grant.pk,
        "target": target_grant.pk,
        "revision": 1,
        "action": "permissions",
        "reason": "CSRF check",
        "permissions": _permissions(support=True),
    }
    validate_request_body(payload)

    # Missing CSRF token -> rejected 403 and grant unchanged.
    denied = _post_json(client, payload, HTTP_X_IDENTITY_ID=str(admin.pk))
    assert denied.status_code == 403
    target_grant.refresh_from_db()
    assert target_grant.finance is True
    assert target_grant.support is False

    # Valid CSRF token -> succeeds 200.
    csrf_token = client.get(CSRF).json()["csrfToken"]
    ok = _post_json(
        client,
        payload,
        HTTP_X_CSRFTOKEN=csrf_token,
        HTTP_X_IDENTITY_ID=str(admin.pk),
    )
    data = validate_team_response(ok, "post", 200)
    assert data["item"]["permissions"]["support"] is True
    assert data["item"]["revision"] == 2


@pytest.mark.django_db
def test_team_get_filters_paginates_omits_private_fields_and_rejects_invalid_queries():
    admin = User.objects.create_user(
        "st-list-admin@example.test", "TopSecretAdminPass!", is_verified=True, phone="+970599111222"
    )
    admin_grant = Grant.objects.create(user=admin, role="platform", can_manage=True)
    client = _session_client(admin, admin_grant)

    # Seed 32 active staff members + 0 suspended (tests empty match) + 1 closed user (excluded).
    for idx in range(32):
        member = User.objects.create_user(
            f"member-{idx:02d}@example.test",
            "TopSecretMemberPass!",
            is_verified=True,
            phone=f"+970599000{idx:03d}",
        )
        Grant.objects.create(user=member, role="platform", operations=True)

    closed = User.objects.create_user(
        "closed-staff@example.test",
        "Sample-Password!",
        is_verified=True,
        closed_at=timezone.now(),
    )
    Grant.objects.create(user=closed, role="platform", support=True)

    page1 = validate_team_response(client.get(TEAM), "get", 200)
    assert page1["current_grant_id"] == admin_grant.pk
    assert page1["total_count"] == 33
    assert page1["total_pages"] == 2
    assert page1["has_next"] is True
    assert page1["has_previous"] is False
    assert len(page1["items"]) == 30
    serialized = str(page1)
    assert "TopSecret" not in serialized
    assert "+970599" not in serialized
    assert "closed-staff@example.test" not in serialized

    page2 = validate_team_response(client.get(f"{TEAM}?page=2"), "get", 200)
    assert page2["page"] == 2
    assert len(page2["items"]) == 3
    assert page2["has_next"] is False
    assert page2["has_previous"] is True
    assert not ({row["id"] for row in page1["items"]} & {row["id"] for row in page2["items"]})

    small = validate_team_response(
        client.get(f"{TEAM}?status=active&page=1&page_size=10"), "get", 200
    )
    assert len(small["items"]) == 10
    assert small["total_count"] == 33
    assert small["total_pages"] == 4

    empty = validate_team_response(client.get(f"{TEAM}?status=suspended"), "get", 200)
    assert empty["items"] == []
    assert empty["total_count"] == 0
    assert empty["total_pages"] == 0

    assert validate_team_response(client.get(f"{TEAM}?status=bogus"), "get", 400) == {
        "error": "invalid_status"
    }
    assert validate_team_response(client.get(f"{TEAM}?page=0"), "get", 400) == {
        "error": "invalid_page"
    }
    assert validate_team_response(client.get(f"{TEAM}?page_size=51"), "get", 400) == {
        "error": "invalid_page_size"
    }
    assert validate_team_response(
        client.get(f"{TEAM}?email=leak@example.test"), "get", 400
    ) == {"error": "invalid_query"}
    assert validate_team_response(
        client.get(f"{TEAM}?status=active&status=suspended"), "get", 400
    ) == {"error": "invalid_query"}


@pytest.mark.django_db
def test_permission_change_revokes_existing_session_updates_nav_and_records_audit():
    admin_client, admin_user, admin_grant, _ = _login_platform_with_mfa(
        "perm-admin@example.test", can_manage=True
    )
    staff_client, staff_user, staff_grant, staff_password = _login_platform_with_mfa(
        "perm-staff@example.test", finance=True
    )
    # Create an open invitation issued by target to confirm revocation on capability removal.
    invite = Invitation.objects.create(
        inviter=staff_grant,
        role="platform",
        email="invited-by-target@example.test",
        digest=uuid.uuid4().hex * 2,
        expires_at=timezone.now() + timedelta(days=2),
    )

    assert staff_client.get(OVERVIEW).status_code == 200
    before_keys = {s["key"] for s in staff_client.get(OVERVIEW).json()["sections"]}
    assert "ledger" in before_keys
    assert "cases" not in before_keys

    # Forbidden changes: self-edit, wrong grant_id, non-JSON, invalid reason/permissions/no-op.
    self_payload = {
        "grant_id": admin_grant.pk,
        "target": admin_grant.pk,
        "revision": 1,
        "action": "permissions",
        "reason": "Self edit blocked",
        "permissions": _permissions(can_manage=True, support=True),
    }
    validate_request_body(self_payload)
    assert validate_team_response(_post_json(admin_client, self_payload), "post", 403) == {
        "error": "forbidden"
    }

    bad_scope = {
        "grant_id": admin_grant.pk + 1,
        "target": staff_grant.pk,
        "revision": 1,
        "action": "permissions",
        "reason": "Wrong grant",
        "permissions": _permissions(support=True),
    }
    assert validate_team_response(_post_json(admin_client, bad_scope), "post", 403) == {
        "error": "forbidden"
    }

    noop = {
        "grant_id": admin_grant.pk,
        "target": staff_grant.pk,
        "revision": 1,
        "action": "permissions",
        "reason": "No change",
        "permissions": _permissions(finance=True),
    }
    assert validate_team_response(_post_json(admin_client, noop), "post", 400) == {
        "error": "invalid_change"
    }

    blank_reason = {**noop, "reason": "   ", "permissions": _permissions(support=True)}
    assert validate_team_response(_post_json(admin_client, blank_reason), "post", 400) == {
        "error": "invalid_reason"
    }

    bad_perms = {**noop, "permissions": {"support": True}}
    assert validate_team_response(_post_json(admin_client, bad_perms), "post", 400) == {
        "error": "invalid_permissions"
    }

    extra_key = {**noop, "permissions": _permissions(support=True), "unexpected": 1}
    assert validate_team_response(_post_json(admin_client, extra_key), "post", 400) == {
        "error": "invalid"
    }

    non_json = admin_client.post(TEAM, {"grant_id": admin_grant.pk})
    assert validate_team_response(non_json, "post", 400) == {"error": "invalid"}

    # Valid permission change: finance -> support.
    update = {
        "grant_id": admin_grant.pk,
        "target": staff_grant.pk,
        "revision": 1,
        "action": "permissions",
        "reason": "Help desk rotation",
        "permissions": _permissions(support=True),
    }
    validate_request_body(update)
    result = validate_team_response(_post_json(admin_client, update), "post", 200)
    assert result["action"] == "permissions"
    assert result["item"]["id"] == staff_grant.pk
    assert result["item"]["revision"] == 2
    assert result["item"]["permissions"]["support"] is True
    assert result["item"]["permissions"]["finance"] is False
    assert result["item"]["is_self"] is False

    # Stale revision -> 409 conflict.
    assert validate_team_response(_post_json(admin_client, update), "post", 409) == {
        "error": "conflict"
    }

    # Existing session of target is immediately invalidated.
    assert staff_client.get(SESSION).status_code == 401
    assert staff_client.get(OVERVIEW).status_code == 401

    # Pending invitation issued by target was revoked.
    invite.refresh_from_db()
    assert invite.revoked_at is not None

    # Attributable audit event recorded without leaking target email.
    event = OperatorEvent.objects.get(
        action="platform_permissions",
        target_user_id=staff_user.pk,
    )
    assert event.operator_id == admin_user.pk
    assert event.reason == "Help desk rotation"
    assert event.before["finance"] is True
    assert event.after["finance"] is False
    assert event.before["support"] is False
    assert event.after["support"] is True
    assert staff_user.email not in event.reason

    # Target logs back in -> must re-verify MFA before platform access works.
    login_data = staff_client.post(
        "/api/v1/auth/login",
        {"email": staff_user.email, "password": staff_password},
        content_type="application/json",
    ).json()
    assert login_data["mfa_verified"] is False
    assert staff_client.get(OVERVIEW).status_code == 403
    assert staff_client.get("/api/v1/staff/console/support").status_code == 403

    # Verify fresh MFA exposes new support capability and blocks removed finance access.
    from apps.accounts.models.staff import PlatformFactor
    from apps.accounts.staff import _cipher

    factor = PlatformFactor.objects.get(user=staff_user)
    otp = pyotp.TOTP(_cipher(staff_user).decrypt(bytes(factor.ciphertext)).decode())
    # Advance step by one interval to avoid TOTP replay protection in the same test second.
    next_time = timezone.now() + timedelta(seconds=otp.interval)
    assert (
        staff_client.post(
            "/api/v1/auth/mfa/verify",
            {"code": otp.at(next_time)},
            content_type="application/json",
        ).status_code
        == 200
    )
    assert (
        staff_client.post(
            "/api/v1/workspace/select",
            {"grant_id": staff_grant.pk},
            content_type="application/json",
        ).status_code
        == 200
    )
    after_keys = {s["key"] for s in staff_client.get(OVERVIEW).json()["sections"]}
    assert "cases" in after_keys
    assert "ledger" not in after_keys
    assert staff_client.get("/api/v1/staff/console/support").status_code == 200
    assert staff_client.get("/api/v1/staff/console/ledger").status_code == 403


@pytest.mark.django_db
def test_suspend_and_restore_require_mfa_preserve_non_platform_grants_and_audit():
    admin_client, admin_user, admin_grant, _ = _login_platform_with_mfa(
        "sr-admin@example.test", can_manage=True
    )
    staff_client, staff_user, staff_grant, staff_password = _login_platform_with_mfa(
        "sr-staff@example.test", operations=True
    )
    customer_grant = Grant.objects.create(user=staff_user, role="customer")
    pending_platform_invite = Invitation.objects.create(
        inviter=admin_grant,
        role="platform",
        email=staff_user.email,
        digest=uuid.uuid4().hex * 2,
        expires_at=timezone.now() + timedelta(days=2),
    )

    # Suspending a non-platform grant is forbidden.
    bad_target = {
        "grant_id": admin_grant.pk,
        "target": customer_grant.pk,
        "revision": 1,
        "action": "suspend",
        "reason": "Wrong role target",
    }
    validate_request_body(bad_target)
    assert validate_team_response(_post_json(admin_client, bad_target), "post", 403) == {
        "error": "forbidden"
    }

    # Suspend platform access.
    suspend_payload = {
        "grant_id": admin_grant.pk,
        "target": staff_grant.pk,
        "revision": 1,
        "action": "suspend",
        "reason": "Temporary leave",
    }
    validate_request_body(suspend_payload)
    suspended = validate_team_response(_post_json(admin_client, suspend_payload), "post", 200)
    assert suspended["action"] == "suspend"
    assert suspended["item"]["active"] is False
    assert suspended["item"]["revision"] == 2

    # Existing session revoked and pending platform invitation revoked.
    assert staff_client.get(SESSION).status_code == 401
    pending_platform_invite.refresh_from_db()
    assert pending_platform_invite.revoked_at is not None

    # Suspended target only sees customer grant on fresh login.
    roles_while_suspended = staff_client.post(
        "/api/v1/auth/login",
        {"email": staff_user.email, "password": staff_password},
        content_type="application/json",
    ).json()["grants"]
    assert [g["role"] for g in roles_while_suspended] == ["customer"]

    # Editing permissions while suspended is rejected (400).
    edit_suspended = {
        "grant_id": admin_grant.pk,
        "target": staff_grant.pk,
        "revision": 2,
        "action": "permissions",
        "reason": "Should fail while suspended",
        "permissions": _permissions(support=True),
    }
    assert validate_team_response(_post_json(admin_client, edit_suspended), "post", 400) == {
        "error": "invalid_change"
    }

    # Duplicate suspend is rejected (400).
    dup_suspend = {**suspend_payload, "revision": 2}
    assert validate_team_response(_post_json(admin_client, dup_suspend), "post", 400) == {
        "error": "invalid_change"
    }

    # Restore platform access.
    restore_payload = {
        "grant_id": admin_grant.pk,
        "target": staff_grant.pk,
        "revision": 2,
        "action": "restore",
        "reason": "Returned from leave",
    }
    validate_request_body(restore_payload)
    restored = validate_team_response(_post_json(admin_client, restore_payload), "post", 200)
    assert restored["action"] == "restore"
    assert restored["item"]["active"] is True
    assert restored["item"]["revision"] == 3
    assert restored["item"]["permissions"]["operations"] is True

    # Target session revoked on restore too; fresh login sees platform grant with operations.
    assert staff_client.get(SESSION).status_code == 401
    restored_login = staff_client.post(
        "/api/v1/auth/login",
        {"email": staff_user.email, "password": staff_password},
        content_type="application/json",
    ).json()
    assert restored_login["mfa_verified"] is False
    platform_grant = next(g for g in restored_login["grants"] if g["role"] == "platform")
    assert platform_grant["operations"] is True

    # Verify attributable audit records for suspend and restore.
    suspend_event = OperatorEvent.objects.get(
        action="platform_suspend", target_user_id=staff_user.pk
    )
    restore_event = OperatorEvent.objects.get(
        action="platform_restore", target_user_id=staff_user.pk
    )
    assert suspend_event.operator_id == admin_user.pk
    assert suspend_event.before == {"active": True}
    assert suspend_event.after == {"active": False}
    assert restore_event.operator_id == admin_user.pk
    assert restore_event.before == {"active": False}
    assert restore_event.after == {"active": True}


def test_html_substitution_rejected():
    with pytest.raises(AssertionError, match="text/html"):
        validate_team_response(HttpResponse("<html>Staff</html>"), "get", 200)
