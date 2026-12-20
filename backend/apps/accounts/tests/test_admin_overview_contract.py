"""Contract and authorization tests for GET /api/v1/staff/overview."""

from datetime import timedelta

import pytest
from django.http import HttpResponse
from django.test import Client, override_settings
from django.utils import timezone

from apps.accounts.core import _digest
from apps.accounts.models import Grant, LoginSession, User
from apps.accounts.rollout import ROLLOUT_GROUPS
from apps.catalog.models import Restaurant
from apps.catalog.tests.api.helpers import check_get_response

OVERVIEW = "/api/v1/staff/overview"


def validate_overview(response, status):
    data = check_get_response(response, OVERVIEW, status)
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    return data


def _session_client(user, grant, *, mfa_verified=True, native=False, active=True):
    if not active:
        grant.active = False
        grant.save(update_fields=["active"])
    token = f"tok-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}"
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


@pytest.mark.django_db
def test_overview_rejects_anonymous_and_mismatched_identity():
    anon = Client()
    assert validate_overview(anon.get(OVERVIEW), 401) == {"error": "unauthorized"}

    user = User.objects.create_user("ops-id@example.test", "Sample-Password!", is_verified=True)
    grant = Grant.objects.create(user=user, role="platform", operations=True)
    client = _session_client(user, grant)
    assert validate_overview(client.get(OVERVIEW, HTTP_X_IDENTITY_ID="invalid"), 401) == {
        "error": "unauthorized"
    }
    assert validate_overview(client.get(OVERVIEW, HTTP_X_IDENTITY_ID=str(user.pk + 99)), 401) == {
        "error": "unauthorized"
    }


@pytest.mark.django_db
def test_overview_rejects_non_platform_unverified_mfa_revoked_and_native():
    restaurant = Restaurant.objects.create(
        slug="test-bistro",
        name_en="Test Bistro",
        name_ar="بيسترو",
        description_en="Test",
        description_ar="تجربة",
    )

    # Customer grant -> 403
    customer = User.objects.create_user("cust@example.test", "Sample-Password!", is_verified=True)
    customer_grant = Grant.objects.create(user=customer, role="customer")
    assert validate_overview(_session_client(customer, customer_grant).get(OVERVIEW), 403) == {
        "error": "forbidden"
    }

    # Restaurant grant -> 403
    owner = User.objects.create_user("owner@example.test", "Sample-Password!", is_verified=True)
    owner_grant = Grant.objects.create(
        user=owner, role="restaurant", restaurant=restaurant, member_role="owner"
    )
    assert validate_overview(_session_client(owner, owner_grant).get(OVERVIEW), 403) == {
        "error": "forbidden"
    }

    # Platform grant without MFA -> 403
    unverified = User.objects.create_user("nomfa@example.test", "Sample-Password!", is_verified=True)
    unverified_grant = Grant.objects.create(user=unverified, role="platform", operations=True)
    assert validate_overview(
        _session_client(unverified, unverified_grant, mfa_verified=False).get(OVERVIEW), 403
    ) == {"error": "forbidden"}

    # Platform grant with active customer workspace selected -> 403
    switched = User.objects.create_user("switch@example.test", "Sample-Password!", is_verified=True)
    Grant.objects.create(user=switched, role="platform", operations=True)
    switched_customer = Grant.objects.create(user=switched, role="customer")
    assert validate_overview(
        _session_client(switched, switched_customer, mfa_verified=True).get(OVERVIEW), 403
    ) == {"error": "forbidden"}

    # Revoked platform grant -> 401 (core._authenticate rejects inactive grants)
    revoked = User.objects.create_user("revoked@example.test", "Sample-Password!", is_verified=True)
    revoked_grant = Grant.objects.create(user=revoked, role="platform", can_manage=True)
    revoked_client = _session_client(revoked, revoked_grant, mfa_verified=True, active=False)
    assert validate_overview(revoked_client.get(OVERVIEW), 401) == {"error": "unauthorized"}

    # Native bearer session -> 403 (browser-only console overview)
    native_user = User.objects.create_user("native@example.test", "Sample-Password!", is_verified=True)
    native_grant = Grant.objects.create(user=native_user, role="platform", can_manage=True)
    native_client = _session_client(native_user, native_grant, mfa_verified=True, native=True)
    assert validate_overview(native_client.get(OVERVIEW), 403) == {"error": "forbidden"}


@pytest.mark.django_db
@override_settings(DASHBOARD_ROLLOUT_GROUPS="", PLATFORM_DRIVERS_ENABLED=False)
def test_overview_filters_sections_by_capabilities_and_dispatch_flag():
    # Bare platform grant: no sections, all capabilities false
    bare = User.objects.create_user("bare@example.test", "Sample-Password!", is_verified=True)
    bare_grant = Grant.objects.create(user=bare, role="platform")
    data = validate_overview(
        _session_client(bare, bare_grant).get(OVERVIEW, HTTP_X_IDENTITY_ID=str(bare.pk)), 200
    )
    assert data["rollout_groups"] == []
    assert data["platform_dispatch_enabled"] is False
    assert data["capabilities"] == {
        "can_manage": False,
        "operations": False,
        "support": False,
        "finance": False,
        "platform_dispatch": False,
    }
    assert data["sections"] == []

    # Operations-only grant with platform dispatch disabled
    ops = User.objects.create_user("ops@example.test", "Sample-Password!", is_verified=True)
    ops_grant = Grant.objects.create(user=ops, role="platform", operations=True)
    ops_data = validate_overview(_session_client(ops, ops_grant).get(OVERVIEW), 200)
    ops_keys = {section["key"] for section in ops_data["sections"]}
    assert ops_data["capabilities"] == {
        "can_manage": False,
        "operations": True,
        "support": False,
        "finance": False,
        "platform_dispatch": False,
    }
    assert {"restaurants", "orders", "drivers", "promotions", "banners", "payments"} == ops_keys
    assert "dispatch" not in ops_keys
    assert "staff" not in ops_keys
    assert "ledger" not in ops_keys
    assert "cases" not in ops_keys

    # Support-only grant
    support = User.objects.create_user("sup@example.test", "Sample-Password!", is_verified=True)
    sup_grant = Grant.objects.create(user=support, role="platform", support=True)
    sup_data = validate_overview(_session_client(support, sup_grant).get(OVERVIEW), 200)
    sup_keys = {section["key"] for section in sup_data["sections"]}
    assert {"payments", "customers", "cases", "review_reports", "support_refunds"} == sup_keys
    assert "restaurants" not in sup_keys
    assert "staff" not in sup_keys
    assert "ledger" not in sup_keys

    # Finance-only grant (no specialist sub-flags)
    finance = User.objects.create_user("fin@example.test", "Sample-Password!", is_verified=True)
    fin_grant = Grant.objects.create(user=finance, role="platform", finance=True)
    fin_data = validate_overview(_session_client(finance, fin_grant).get(OVERVIEW), 200)
    fin_keys = {section["key"] for section in fin_data["sections"]}
    assert {
        "adjustments",
        "terms",
        "ledger",
        "finance_history",
        "refunds",
        "cash_reimbursements",
        "finance_refunds",
    } == fin_keys
    assert "handovers" not in fin_keys
    assert "batches" not in fin_keys
    assert "payouts" not in fin_keys

    # Specialist finance sub-flags
    specialist = User.objects.create_user("spec@example.test", "Sample-Password!", is_verified=True)
    spec_grant = Grant.objects.create(
        user=specialist,
        role="platform",
        cashier=True,
        provider_reconcile=True,
        settlement_prepare=True,
        payout_reconcile=True,
    )
    spec_data = validate_overview(_session_client(specialist, spec_grant).get(OVERVIEW), 200)
    spec_keys = {section["key"] for section in spec_data["sections"]}
    assert {"handovers", "provider", "finance_history", "batches", "payouts"} == spec_keys


@pytest.mark.django_db
@override_settings(DASHBOARD_ROLLOUT_GROUPS="overview, onboarding, unknown", PLATFORM_DRIVERS_ENABLED=True)
def test_overview_manager_receives_rollout_groups_and_dispatch():
    manager = User.objects.create_user("mgr@example.test", "Sample-Password!", is_verified=True)
    mgr_grant = Grant.objects.create(user=manager, role="platform", can_manage=True)
    data = validate_overview(_session_client(manager, mgr_grant).get(OVERVIEW), 200)

    assert data["rollout_groups"] == ["onboarding", "overview"]
    assert data["platform_dispatch_enabled"] is True
    assert data["capabilities"] == {
        "can_manage": True,
        "operations": True,
        "support": False,
        "finance": False,
        "platform_dispatch": True,
    }
    keys = {section["key"] for section in data["sections"]}
    assert {"restaurants", "orders", "drivers", "dispatch", "staff", "audit", "performance"} <= keys
    assert all(section["group"] in ROLLOUT_GROUPS for section in data["sections"])


def test_overview_rejects_html_substitution():
    with pytest.raises(AssertionError, match="text/html"):
        validate_overview(HttpResponse("<html>Staff console</html>"), 200)
