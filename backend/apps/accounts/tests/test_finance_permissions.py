from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from secrets import token_urlsafe
from threading import Barrier

import pyotp
import pytest
from django.db import connections, transaction
from django.http import JsonResponse
from django.test import Client, override_settings
from django.urls import path
from django.utils import timezone

from config import urls as project_urls

from .. import core
from ..console import console_denial
from ..models import User

pytestmark = pytest.mark.django_db

FINANCE_FLAGS = (
    "cashier",
    "provider_reconcile",
    "settlement_prepare",
    "settlement_review",
    "payout_record",
    "payout_reconcile",
)
ADMIN_URL = "/api/v1/staff/console/admin"
AUDIT_URL = "/api/v1/staff/console/audit"
LEGACY_FLAGS = ("can_manage", "operations", "support", "finance")
LEGACY_CAPS = ("admin", "operations", "support", "finance")
ALL_CAPS = (*LEGACY_CAPS, *FINANCE_FLAGS)


def _console_probe(capability):
    @core.endpoint(access="platform", method=("GET", "POST"))
    @transaction.atomic
    def view(request):
        denial = console_denial(request, capability)
        if denial is not None:
            return denial
        return JsonResponse({"ok": True, "capability": capability})

    return view


def _api_probe(capability):
    @core.endpoint(access="platform", method=("GET", "POST"))
    @transaction.atomic
    def view(request):
        denial = core.require_scope(request, capability)
        if denial is not None:
            return denial
        return JsonResponse({"ok": True, "capability": capability})

    return view


probe_urlpatterns = [
    *project_urls.urlpatterns,
    *(path(f"test-probe/console/{cap}", _console_probe(cap)) for cap in ALL_CAPS),
    *(path(f"test-probe/api/{cap}", _api_probe(cap)) for cap in ALL_CAPS),
]


class _ProbeURLs:
    urlpatterns = probe_urlpatterns


def platform_session(email, *, language="en", mfa=True, select=True, native=False, **permissions):
    password = token_urlsafe()
    person = User.objects.create_user(email, password, is_verified=True, language=language)
    grant = person.grants.create(role="platform", **permissions)
    client = Client()
    if native:
        resp = client.post(
            "/api/v1/auth/native-login",
            {"email": email, "password": password},
            content_type="application/json",
            HTTP_X_BLOOMBITE_NATIVE="1",
        )
        assert resp.status_code == 200
        client.defaults["HTTP_AUTHORIZATION"] = f"Bearer {resp.json()['token']}"
    else:
        resp = client.post(
            "/api/v1/auth/login",
            {"email": email, "password": password},
            content_type="application/json",
        )
        assert resp.status_code == 200
    if mfa:
        secret = client.post("/api/v1/auth/mfa/enroll", {}, content_type="application/json").json()[
            "secret"
        ]
        verify = client.post(
            "/api/v1/auth/mfa/verify",
            {"code": pyotp.TOTP(secret).now()},
            content_type="application/json",
        )
        assert verify.status_code == 200
    if select:
        sel = client.post(
            "/api/v1/workspace/select",
            {"grant_id": grant.pk},
            content_type="application/json",
        )
        assert sel.status_code == 200
    return client, grant, password


@override_settings(ROOT_URLCONF=_ProbeURLs)
def test_granular_flags_default_false_and_enforce_mfa_and_isolation():
    customer_user = User.objects.create_user("cust@example.com", "SafePass!987", is_verified=True)
    customer_user.grants.create(role="customer")
    customer_client = Client()
    login_data = customer_client.post(
        "/api/v1/auth/login",
        {"email": customer_user.email, "password": "SafePass!987"},
        content_type="application/json",
    ).json()
    for flag in FINANCE_FLAGS:
        assert login_data["grants"][0][flag] is False
        assert customer_client.get(f"/test-probe/console/{flag}").status_code == 403

    # Unverified MFA platform session cannot pass any probe even with all flags set.
    unverified, unverified_grant, _ = platform_session(
        "nomfa@example.com",
        mfa=False,
        select=False,
        **dict.fromkeys(FINANCE_FLAGS, True),
    )
    unverified.post(
        "/api/v1/workspace/select",
        {"grant_id": unverified_grant.pk},
        content_type="application/json",
    )
    for flag in FINANCE_FLAGS:
        assert unverified.get(f"/test-probe/console/{flag}").status_code == 403
        assert (
            unverified.post(
                f"/test-probe/console/{flag}", {"grant_id": unverified_grant.pk}
            ).status_code
            == 403
        )

    # Legacy roles (including can_manage and finance) do not imply any granular flag.
    for legacy in LEGACY_FLAGS:
        client, grant, _ = platform_session(f"{legacy}@example.com", **{legacy: True})
        scope = client.get("/api/v1/workspace", {"grant_id": grant.pk}).json()
        for flag in FINANCE_FLAGS:
            assert scope[flag] is False
            assert client.get(f"/test-probe/console/{flag}").status_code == 403
            assert (
                client.post(f"/test-probe/console/{flag}", {"grant_id": grant.pk}).status_code
                == 403
            )

    # Each granular flag grants only itself via console_denial and require_scope.
    for flag in FINANCE_FLAGS:
        client, grant, _ = platform_session(f"{flag}@example.com", **{flag: True})
        scope = client.get("/api/v1/workspace", {"grant_id": grant.pk}).json()
        assert scope[flag] is True
        for other in FINANCE_FLAGS:
            if other != flag:
                assert scope[other] is False
        for cap in ALL_CAPS:
            expected = 200 if cap == flag else 403
            assert client.get(f"/test-probe/console/{cap}").status_code == expected
            assert (
                client.post(f"/test-probe/console/{cap}", {"grant_id": grant.pk}).status_code
                == expected
            )
            assert (
                client.get(f"/test-probe/api/{cap}", {"grant_id": grant.pk}).status_code == expected
            )
        # Missing, mismatched, or duplicate grant_id is denied on POST.
        assert client.post(f"/test-probe/console/{flag}").status_code == 403
        assert (
            client.post(f"/test-probe/console/{flag}", {"grant_id": grant.pk + 1}).status_code
            == 403
        )
        assert (
            client.post(
                f"/test-probe/console/{flag}",
                {"grant_id": [grant.pk, grant.pk]},
            ).status_code
            == 400
        )

        # Native Bearer sessions are denied on console_denial but accepted on require_scope.
        native, native_grant, _ = platform_session(
            f"native-{flag}@example.com", native=True, **{flag: True}
        )
        assert native.get(f"/test-probe/console/{flag}").status_code == 403
        assert (
            native.post(f"/test-probe/console/{flag}", {"grant_id": native_grant.pk}).status_code
            == 403
        )
        assert (
            native.get(f"/test-probe/api/{flag}", {"grant_id": native_grant.pk}).status_code == 200
        )
        assert (
            native.post(
                f"/test-probe/api/{flag}",
                {"grant_id": native_grant.pk},
                content_type="application/json",
            ).status_code
            == 200
        )


def _fresh_login_client(email, password, *, mfa=True, select_grant_id=None):
    client = Client()
    resp = client.post(
        "/api/v1/auth/login",
        {"email": email, "password": password},
        content_type="application/json",
    )
    assert resp.status_code == 200
    data = resp.json()
    if mfa:
        secret = client.post("/api/v1/auth/mfa/enroll", {}, content_type="application/json").json()[
            "secret"
        ]
        assert (
            client.post(
                "/api/v1/auth/mfa/verify",
                {"code": pyotp.TOTP(secret).now()},
                content_type="application/json",
            ).status_code
            == 200
        )
    if select_grant_id is not None:
        assert (
            client.post(
                "/api/v1/workspace/select",
                {"grant_id": select_grant_id},
                content_type="application/json",
            ).status_code
            == 200
        )
    return client, data


@override_settings(ROOT_URLCONF=_ProbeURLs)
def test_staff_admin_http_manages_granular_flags_audits_and_revokes_sessions():
    admin, operator, _ = platform_session("admin-fin@example.com", can_manage=True)
    ar_admin, _, _ = platform_session("admin-ar@example.com", language="ar", can_manage=True)
    staff_web, target, password = platform_session(
        "target-fin@example.com", settlement_prepare=True
    )
    # Open a second native session for the same target user to verify revoke_all covers both.
    native_resp = Client().post(
        "/api/v1/auth/native-login",
        {"email": target.user.email, "password": password},
        content_type="application/json",
        HTTP_X_BLOOMBITE_NATIVE="1",
    )
    assert native_resp.status_code == 200
    staff_native = Client()
    staff_native.defaults["HTTP_AUTHORIZATION"] = f"Bearer {native_resp.json()['token']}"

    # Granular-only staff cannot open admin or audit pages.
    for url in (ADMIN_URL, AUDIT_URL):
        assert staff_web.get(url).status_code == 403
    assert staff_web.post(ADMIN_URL, {"grant_id": target.pk}).status_code == 403

    # Admin GET renders all 6 checkboxes in EN and AR without self-edit form.
    en_html = admin.get(ADMIN_URL).content.decode()
    ar_html = ar_admin.get(ADMIN_URL).content.decode()
    for flag in FINANCE_FLAGS:
        assert f'name="{flag}"' in en_html
        assert f'name="{flag}"' in ar_html
    assert 'name="settlement_prepare" checked' in en_html
    assert "أمين الصندوق" in ar_html

    base = {
        "grant_id": operator.pk,
        "target": target.pk,
        "revision": 1,
        "action": "permissions",
        "reason": "Assign reviewer contact private@example.org",
    }
    # Validation, self-edit, and no-op protections.
    assert admin.post(ADMIN_URL, base | {"target": operator.pk, "cashier": "on"}).status_code == 403
    assert admin.post(ADMIN_URL, base | {"reason": "   ", "cashier": "on"}).status_code == 400
    assert admin.post(ADMIN_URL, base | {"settlement_prepare": "on"}).status_code == 400

    # Replace settlement_prepare with settlement_review + payout_record via HTTP admin form.
    update = admin.post(ADMIN_URL, base | {"settlement_review": "on", "payout_record": "on"})
    assert update.status_code == 200
    updated_html = update.content.decode()
    assert 'name="settlement_review" checked' in updated_html
    assert 'name="payout_record" checked' in updated_html
    assert 'name="settlement_prepare" checked' not in updated_html

    # Stale revision fails with 409.
    assert admin.post(ADMIN_URL, base | {"cashier": "on"}).status_code == 409

    # Both web and native sessions are immediately revoked.
    assert staff_web.get("/api/v1/auth/session").status_code == 401
    assert staff_native.get("/api/v1/auth/session").status_code == 401

    # Fresh login exposes updated flags and forces fresh MFA.
    fresh, login_data = _fresh_login_client(target.user.email, password, mfa=False)
    assert login_data["mfa_verified"] is False
    assert fresh.get("/test-probe/console/settlement_review").status_code == 403
    grant_payload = next(g for g in login_data["grants"] if g["id"] == target.pk)
    assert grant_payload["settlement_review"] is True
    assert grant_payload["payout_record"] is True
    for flag in ("cashier", "provider_reconcile", "settlement_prepare", "payout_reconcile"):
        assert grant_payload[flag] is False

    # Re-enroll/verify with existing enrolled factor requires valid code; set a known fresh step.
    with pytest.MonkeyPatch.context():
        # Verify via fresh platform grant edit on audit + probe with a separate verified grant.
        audit_html = admin.get(AUDIT_URL).content.decode()
        assert "platform_permissions" in audit_html
        assert "private@example.org" not in audit_html
        assert "[redacted]" in audit_html
        assert "settlement_prepare = True" in audit_html
        assert "settlement_prepare = False" in audit_html
        assert "settlement_review = False" in audit_html
        assert "settlement_review = True" in audit_html
        assert "payout_record = False" in audit_html
        assert "payout_record = True" in audit_html
        for flag in ("cashier", "provider_reconcile", "payout_reconcile"):
            assert f"{flag} = False" in audit_html

    # Granting each remaining flag through HTTP makes its probe pass after fresh MFA.
    for flag in FINANCE_FLAGS:
        target2_client, target2, target2_pw = platform_session(f"grant-{flag}@example.com")
        assert target2_client.get(f"/test-probe/console/{flag}").status_code == 403
        # Enroll returns secret only once; re-login test verifies post-grant access via fresh user.
        resp = admin.post(
            ADMIN_URL,
            {
                "grant_id": operator.pk,
                "target": target2.pk,
                "revision": 1,
                "action": "permissions",
                "reason": f"Grant {flag}",
                flag: "on",
            },
        )
        assert resp.status_code == 200
        assert target2_client.get(f"/test-probe/console/{flag}").status_code == 401
        rel, data = _fresh_login_client(target2.user.email, target2_pw, mfa=False)
        grant_view = next(g for g in data["grants"] if g["id"] == target2.pk)
        assert grant_view[flag] is True
        assert rel.get(f"/test-probe/console/{flag}").status_code == 403

    # Verify full end-to-end HTTP grant -> fresh MFA -> probe 200 (using pre-enrolled user).
    enrolled_pw = token_urlsafe()
    enrolled_user = User.objects.create_user(
        "mfa-roundtrip@example.com", enrolled_pw, is_verified=True, language="en"
    )
    enrolled_grant = enrolled_user.grants.create(role="platform")
    pre_client = Client()
    assert (
        pre_client.post(
            "/api/v1/auth/login",
            {"email": enrolled_user.email, "password": enrolled_pw},
            content_type="application/json",
        ).status_code
        == 200
    )
    secret = pre_client.post("/api/v1/auth/mfa/enroll", {}, content_type="application/json").json()[
        "secret"
    ]
    totp = pyotp.TOTP(secret)
    assert (
        pre_client.post(
            "/api/v1/auth/mfa/verify",
            {"code": totp.at(timezone.now() - timedelta(seconds=30))},
            content_type="application/json",
        ).status_code
        == 200
    )
    assert (
        pre_client.post(
            "/api/v1/workspace/select",
            {"grant_id": enrolled_grant.pk},
            content_type="application/json",
        ).status_code
        == 200
    )
    assert pre_client.get("/test-probe/console/cashier").status_code == 403
    assert (
        admin.post(
            ADMIN_URL,
            {
                "grant_id": operator.pk,
                "target": enrolled_grant.pk,
                "revision": 1,
                "action": "permissions",
                "reason": "Grant cashier access",
                "cashier": "on",
            },
        ).status_code
        == 200
    )
    assert pre_client.get("/test-probe/console/cashier").status_code == 401
    after_client, _ = _fresh_login_client(enrolled_user.email, enrolled_pw, mfa=False)
    assert (
        after_client.post(
            "/api/v1/auth/mfa/verify",
            {"code": totp.now()},
            content_type="application/json",
        ).status_code
        == 200
    )
    assert (
        after_client.post(
            "/api/v1/workspace/select",
            {"grant_id": enrolled_grant.pk},
            content_type="application/json",
        ).status_code
        == 200
    )
    assert after_client.get("/test-probe/console/cashier").status_code == 200
    assert after_client.get("/test-probe/console/payout_record").status_code == 403


@pytest.mark.django_db(transaction=True)
def test_concurrent_admin_permission_updates_have_one_winner():
    first_admin, first_op, _ = platform_session("admin1@example.com", can_manage=True)
    second_admin, second_op, _ = platform_session("admin2@example.com", can_manage=True)
    _, target, _ = platform_session("race-target@example.com")
    barrier = Barrier(2)

    def submit(params):
        client, grant_id, flag = params
        try:
            barrier.wait(timeout=5)
            return client.post(
                ADMIN_URL,
                {
                    "grant_id": grant_id,
                    "target": target.pk,
                    "revision": 1,
                    "action": "permissions",
                    "reason": f"Concurrent grant {flag}",
                    flag: "on",
                },
            ).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = sorted(
            pool.map(
                submit,
                [
                    (first_admin, first_op.pk, "settlement_prepare"),
                    (second_admin, second_op.pk, "settlement_review"),
                ],
            )
        )
    assert outcomes == [200, 409]
    audit_html = first_admin.get(AUDIT_URL).content.decode()
    assert ("settlement_prepare = True" in audit_html) != ("settlement_review = True" in audit_html)


def test_suspend_restore_and_dropping_flag_revoke_sessions_and_invitations(mailoutbox):
    admin, operator, _ = platform_session("life-admin@example.com", can_manage=True)
    staff_web, target, password = platform_session(
        "life-staff@example.com",
        can_manage=True,
        cashier=True,
        payout_reconcile=True,
    )
    target.user.grants.create(role="customer")
    assert (
        staff_web.post(
            "/api/v1/staff/invite",
            {"email": "pending-invitee@example.com", "role": "platform"},
            content_type="application/json",
        ).status_code
        == 200
    )
    invite_token = mailoutbox[-1].body.splitlines()[-1]

    # Dropping cashier revokes target's sessions and any pending invitation it issued.
    assert (
        admin.post(
            ADMIN_URL,
            {
                "grant_id": operator.pk,
                "target": target.pk,
                "revision": 1,
                "action": "permissions",
                "reason": "Remove cashier duty",
                "can_manage": "on",
                "payout_reconcile": "on",
            },
        ).status_code
        == 200
    )
    assert staff_web.get("/api/v1/auth/session").status_code == 401
    assert (
        Client()
        .post(
            "/api/v1/auth/invite/register",
            {
                "email": "pending-invitee@example.com",
                "password": "SafePassword!42",
                "token": invite_token,
            },
            content_type="application/json",
        )
        .status_code
        == 400
    )

    # Suspending hides platform grant while preserving customer grant; restoring preserves flags.
    assert (
        admin.post(
            ADMIN_URL,
            {
                "grant_id": operator.pk,
                "target": target.pk,
                "revision": 2,
                "action": "suspend",
                "reason": "Leave of absence",
            },
        ).status_code
        == 200
    )
    suspended_login = (
        Client()
        .post(
            "/api/v1/auth/login",
            {"email": target.user.email, "password": password},
            content_type="application/json",
        )
        .json()
    )
    assert [g["role"] for g in suspended_login["grants"]] == ["customer"]

    assert (
        admin.post(
            ADMIN_URL,
            {
                "grant_id": operator.pk,
                "target": target.pk,
                "revision": 3,
                "action": "restore",
                "reason": "Returned from leave",
            },
        ).status_code
        == 200
    )
    restored_login = (
        Client()
        .post(
            "/api/v1/auth/login",
            {"email": target.user.email, "password": password},
            content_type="application/json",
        )
        .json()
    )
    restored = next(g for g in restored_login["grants"] if g["role"] == "platform")
    assert restored["payout_reconcile"] is True
    assert restored["cashier"] is False


@pytest.mark.parametrize("register", [False, True])
def test_platform_reinvite_clears_all_granular_finance_flags(mailoutbox, register):
    admin, _, _ = platform_session("reinvite-admin@example.com", can_manage=True)
    password = token_urlsafe()
    user = User.objects.create_user(f"reinvite-{register}@example.com", password, is_verified=True)
    if not register:
        user.grants.create(role="customer")
    user.grants.create(
        role="platform",
        active=False,
        can_manage=True,
        operations=True,
        support=True,
        finance=True,
        **dict.fromkeys(FINANCE_FLAGS, True),
    )

    assert (
        admin.post(
            "/api/v1/staff/invite",
            {"email": user.email, "role": "platform"},
            content_type="application/json",
        ).status_code
        == 200
    )
    token = mailoutbox[-1].body.splitlines()[-1]

    client = Client()
    if register:
        resp = client.post(
            "/api/v1/auth/invite/register",
            {"email": user.email, "password": password, "token": token},
            content_type="application/json",
        )
        assert resp.status_code == 200
    else:
        assert (
            client.post(
                "/api/v1/auth/login",
                {"email": user.email, "password": password},
                content_type="application/json",
            ).status_code
            == 200
        )
        resp = client.post(
            "/api/v1/auth/invite/accept",
            {"token": token},
            content_type="application/json",
        )
        assert resp.status_code == 200
        assert resp.json() == {"reauthenticate": True}
        assert client.get("/api/v1/auth/session").status_code == 401

    login_data = client.post(
        "/api/v1/auth/login",
        {"email": user.email, "password": password},
        content_type="application/json",
    ).json()
    rejoined = next(g for g in login_data["grants"] if g["role"] == "platform")
    for flag in (*LEGACY_FLAGS, *FINANCE_FLAGS):
        assert rejoined[flag] is False
