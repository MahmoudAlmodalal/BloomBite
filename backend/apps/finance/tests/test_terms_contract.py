"""OpenAPI contract, auth/MFA/CSRF, immutability, historical snapshot, and concurrency tests for /api/v1/staff/terms*."""

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from threading import Barrier
from uuid import uuid4

import pytest
from django.db import close_old_connections
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.models import User
from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.helpers import SPEC
from apps.finance.terms import FinanceTerms, snapshot_order_terms
from apps.finance.tests.fixtures import finance_staff_client, staff_cookie_client
from apps.orders.models import Order

pytestmark = [pytest.mark.django_db]
seeded = catalog_conftest.seeded

TERMS_URL = "/api/v1/staff/terms"
CREATE_URL = "/api/v1/staff/terms/create"
UPDATE_URL = "/api/v1/staff/terms/update"
SIGN_OFF_URL = "/api/v1/staff/terms/sign-off"
APPROVE_URL = "/api/v1/staff/terms/approve"
ORDERS_URL = "/api/v1/staff/terms/orders"
CHECK_URL = "/api/v1/staff/terms/settlement-check"


def _check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema}, format_checker=FormatChecker()
    ).validate(payload)


def _validate_response(response, path_key, method, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    cache_tokens = {token.strip() for token in response["Cache-Control"].split(",")}
    assert {"private", "no-store"} <= cache_tokens, response["Cache-Control"]
    definition = SPEC["paths"][path_key][method]["responses"][str(status)]
    data = response.json()
    _check_schema(data, definition["content"]["application/json"]["schema"])
    return data


def _post_json(client, url, payload, **headers):
    return client.post(url, payload, content_type="application/json", **headers)


def _draft_payload(grant_id, restaurant_id, **overrides):
    base = {
        "grant_id": grant_id,
        "restaurant_id": str(restaurant_id),
        "currency": "ILS",
        "commission_basis": "merchandise_subtotal",
        "commission_rate_percent": "10.0000",
        "delivery_responsibility": "merchant",
        "fee_allocation": "delivery_owner",
        "discount_funding": "restaurant",
        "discount_platform_share_percent": "0.0000",
        "rounding_policy": "HALF_EVEN",
        "effective_immediately": False,
        "payout_evidence_ref": "",
        "payout_evidence_note": "",
        "reason": "Draft terms",
    }
    return {**base, **overrides}


def _make_order_with_snapshot(restaurant, *, at, currency="ILS", ref=None):
    customer = User.objects.create_user(
        email=f"terms-cust-{uuid4().hex[:8]}@example.test", password="pw", is_verified=True
    )
    customer.grants.create(role="customer")
    order = Order.objects.create(
        customer=customer,
        restaurant=restaurant,
        reference=ref or f"BB-{uuid4().hex[:8].upper()}",
        submission_key=f"sub-{uuid4().hex[:10]}",
        request_fingerprint=uuid4().hex,
        quote_digest=uuid4().hex,
        payment_method="cash_on_delivery",
        order_status="accepted",
        delivery_status="pending",
        payment_status="unpaid",
        restaurant_name={"en": restaurant.name_en, "ar": restaurant.name_ar},
        restaurant_slug=restaurant.slug,
        lines=[],
        destination={"label": "Home"},
        fulfillment_mode="merchant",
        subtotal=Decimal("100.00"),
        fee=Decimal("10.00"),
        discount=Decimal("0.00"),
        total=Decimal("110.00"),
        minimum_subtotal=Decimal("0.00"),
        currency=currency,
    )
    snapshot_order_terms(order, at=at)
    return order


def test_terms_api_enforces_auth_mfa_role_native_csrf_and_methods(seeded):
    anon = Client()
    for url, key in ((TERMS_URL, "/staff/terms"), (ORDERS_URL, "/staff/terms/orders"), (CHECK_URL, "/staff/terms/settlement-check")):
        assert _validate_response(anon.get(url), key, "get", 401) == {"error": "unauthorized"}
    for url, key in (
        (CREATE_URL, "/staff/terms/create"),
        (UPDATE_URL, "/staff/terms/update"),
        (SIGN_OFF_URL, "/staff/terms/sign-off"),
        (APPROVE_URL, "/staff/terms/approve"),
    ):
        assert _validate_response(_post_json(anon, url, {}), key, "post", 401) == {"error": "unauthorized"}

    customer, _, c_grant = staff_cookie_client("tc-cust@example.test", role="customer")
    owner, _, o_grant = staff_cookie_client(
        "tc-owner@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    support, _, s_grant = staff_cookie_client("tc-sup@example.test", support=True)
    ops, _, op_grant = staff_cookie_client("tc-ops@example.test", operations=True)
    admin, _, a_grant = staff_cookie_client("tc-adm@example.test", can_manage=True)
    no_mfa, _, nm_grant = finance_staff_client("tc-nomfa@example.test", mfa=False)
    for client, grant in (
        (customer, c_grant),
        (owner, o_grant),
        (support, s_grant),
        (ops, op_grant),
        (admin, a_grant),
        (no_mfa, nm_grant),
    ):
        assert _validate_response(client.get(TERMS_URL), "/staff/terms", "get", 403) == {"error": "forbidden"}
        assert _validate_response(client.get(ORDERS_URL), "/staff/terms/orders", "get", 403) == {"error": "forbidden"}
        assert _validate_response(client.get(CHECK_URL), "/staff/terms/settlement-check", "get", 403) == {"error": "forbidden"}
        assert _validate_response(_post_json(client, CREATE_URL, {"grant_id": grant.pk}), "/staff/terms/create", "post", 403) == {"error": "forbidden"}

    native, _, n_grant, n_headers = staff_cookie_client("tc-native@example.test", finance=True, native=True)
    assert _validate_response(native.get(TERMS_URL, **n_headers), "/staff/terms", "get", 403) == {"error": "forbidden"}
    assert _validate_response(
        _post_json(native, CREATE_URL, {"grant_id": n_grant.pk}, **n_headers),
        "/staff/terms/create",
        "post",
        403,
    ) == {"error": "forbidden"}

    finance, f_user, f_grant = finance_staff_client("tc-fin@example.test")
    assert _validate_response(
        finance.get(TERMS_URL, HTTP_X_IDENTITY_ID=str(f_user.pk + 999)), "/staff/terms", "get", 401
    ) == {"error": "unauthorized"}
    assert _validate_response(finance.post(TERMS_URL), "/staff/terms", "get", 405) == {"error": "method_not_allowed"}
    assert _validate_response(finance.get(CREATE_URL), "/staff/terms/create", "post", 405) == {"error": "method_not_allowed"}
    assert _validate_response(
        _post_json(finance, CREATE_URL, _draft_payload(f_grant.pk + 999, seeded.pk, effective_immediately=True)),
        "/staff/terms/create",
        "post",
        403,
    ) == {"error": "forbidden"}

    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.cookies["bb_session"] = finance.cookies["bb_session"].value
    payload = _draft_payload(f_grant.pk, seeded.pk, effective_immediately=True)
    assert _post_json(csrf_client, CREATE_URL, payload).status_code == 403
    token = csrf_client.get("/api/v1/auth/csrf").json()["csrfToken"]
    created = _post_json(
        csrf_client, CREATE_URL, payload, HTTP_X_CSRFTOKEN=token, HTTP_X_IDENTITY_ID=str(f_user.pk)
    )
    data = _validate_response(created, "/staff/terms/create", "post", 201)
    assert data["terms"]["status"] == "draft"


def test_terms_lifecycle_validation_overlap_and_historical_order_retention(seeded, settings):
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    finance, _, grant = finance_staff_client("tc-life@example.test")

    # Strict query validation.
    for query in (
        {"unexpected": "1"},
        {"restaurant_id": "bad"},
        {"currency": "eur"},
        {"status": "pending"},
        {"at": "2027-01-01T00:00:00Z"},
    ):
        _validate_response(finance.get(TERMS_URL, query), "/staff/terms", "get", 400)
    _validate_response(finance.get(f"{TERMS_URL}?status=draft&status=approved"), "/staff/terms", "get", 400)
    _validate_response(finance.get(ORDERS_URL, {"unexpected": "1"}), "/staff/terms/orders", "get", 400)
    _validate_response(finance.get(ORDERS_URL, {"settlement_eligible": "maybe"}), "/staff/terms/orders", "get", 400)

    # Non-JSON POST rejected.
    non_json = finance.post(CREATE_URL, _draft_payload(grant.pk, seeded.pk, effective_immediately=True))
    _validate_response(non_json, "/staff/terms/create", "post", 400)

    # Retroactive effective date rejected.
    past = (timezone.now() - timedelta(days=2)).isoformat()
    _validate_response(
        _post_json(finance, CREATE_URL, _draft_payload(grant.pk, seeded.pk, effective_from=past)),
        "/staff/terms/create",
        "post",
        409,
    )

    # Order placed before any approved terms -> ineligible snapshot.
    ineligible_order = _make_order_with_snapshot(seeded, at=timezone.now(), ref="BB-INELIG01")
    check_bad = _validate_response(
        finance.get(CHECK_URL, {"reference": ineligible_order.reference}),
        "/staff/terms/settlement-check",
        "get",
        409,
    )
    assert check_bad["eligible"] is False
    assert check_bad["error"] == "settlement_ineligible"

    # Version A: 2027-01-01 -> 2027-02-01 (10%).
    t0 = datetime(2027, 1, 1, 0, 0, 0, tzinfo=UTC)
    t1 = datetime(2027, 2, 1, 0, 0, 0, tzinfo=UTC)
    draft_a = _validate_response(
        _post_json(
            finance,
            CREATE_URL,
            _draft_payload(
                grant.pk,
                seeded.pk,
                commission_rate_percent="10.0000",
                effective_from=t0.isoformat(),
                effective_to=t1.isoformat(),
            ),
        ),
        "/staff/terms/create",
        "post",
        201,
    )["terms"]

    # Approval without sign-off fails.
    assert _validate_response(
        _post_json(
            finance,
            APPROVE_URL,
            {"grant_id": grant.pk, "terms_id": draft_a["id"], "revision": draft_a["revision"], "reason": "Try approve"},
        ),
        "/staff/terms/approve",
        "post",
        409,
    ) == {"error": "evidence_signoff_required"}

    # Sign off then update policy clears sign-off.
    signed = _validate_response(
        _post_json(
            finance,
            SIGN_OFF_URL,
            {
                "grant_id": grant.pk,
                "terms_id": draft_a["id"],
                "revision": draft_a["revision"],
                "payout_evidence_ref": "EVD-154-A",
                "payout_evidence_note": "Bank mandate verified",
                "reason": "Signed off A",
            },
        ),
        "/staff/terms/sign-off",
        "post",
        200,
    )["terms"]
    assert signed["payout_evidence_signed_off_at"] is not None

    # Stale revision rejected.
    assert _validate_response(
        _post_json(
            finance,
            UPDATE_URL,
            {"grant_id": grant.pk, "terms_id": draft_a["id"], "revision": draft_a["revision"], "reason": "Stale"},
        ),
        "/staff/terms/update",
        "post",
        409,
    ) == {"error": "stale_revision"}

    updated = _validate_response(
        _post_json(
            finance,
            UPDATE_URL,
            {
                "grant_id": grant.pk,
                "terms_id": signed["id"],
                "revision": signed["revision"],
                "commission_rate_percent": "11.0000",
                "reason": "Adjust rate",
            },
        ),
        "/staff/terms/update",
        "post",
        200,
    )["terms"]
    assert updated["payout_evidence_signed_off_at"] is None

    re_signed = _validate_response(
        _post_json(
            finance,
            SIGN_OFF_URL,
            {
                "grant_id": grant.pk,
                "terms_id": updated["id"],
                "revision": updated["revision"],
                "payout_evidence_ref": "EVD-154-A2",
                "payout_evidence_note": "Re-verified",
                "reason": "Re-sign A",
            },
        ),
        "/staff/terms/sign-off",
        "post",
        200,
    )["terms"]
    term_a = _validate_response(
        _post_json(
            finance,
            APPROVE_URL,
            {"grant_id": grant.pk, "terms_id": re_signed["id"], "revision": re_signed["revision"], "reason": "Activate A"},
        ),
        "/staff/terms/approve",
        "post",
        200,
    )["terms"]
    assert term_a["status"] == "approved"

    # Approved rows are immutable.
    assert _validate_response(
        _post_json(
            finance,
            UPDATE_URL,
            {"grant_id": grant.pk, "terms_id": term_a["id"], "revision": term_a["revision"], "reason": "Hack"},
        ),
        "/staff/terms/update",
        "post",
        409,
    ) == {"error": "terms_immutable"}

    # Snapshot order under Version A, then activate Version B (14%) starting at t1.
    order_a = _make_order_with_snapshot(seeded, at=t0 + timedelta(days=5), ref="BB-VERA0001")
    draft_b = _validate_response(
        _post_json(
            finance,
            CREATE_URL,
            _draft_payload(
                grant.pk,
                seeded.pk,
                commission_rate_percent="14.0000",
                effective_from=t1.isoformat(),
                effective_to=None,
            ),
        ),
        "/staff/terms/create",
        "post",
        201,
    )["terms"]
    signed_b = _validate_response(
        _post_json(
            finance,
            SIGN_OFF_URL,
            {
                "grant_id": grant.pk,
                "terms_id": draft_b["id"],
                "revision": draft_b["revision"],
                "payout_evidence_ref": "EVD-154-B",
                "reason": "Sign B",
            },
        ),
        "/staff/terms/sign-off",
        "post",
        200,
    )["terms"]
    term_b = _validate_response(
        _post_json(
            finance,
            APPROVE_URL,
            {"grant_id": grant.pk, "terms_id": signed_b["id"], "revision": signed_b["revision"], "reason": "Activate B"},
        ),
        "/staff/terms/approve",
        "post",
        200,
    )["terms"]

    # Overlapping window rejected.
    draft_ov = _validate_response(
        _post_json(
            finance,
            CREATE_URL,
            _draft_payload(
                grant.pk,
                seeded.pk,
                commission_rate_percent="15.0000",
                effective_from=(t0 + timedelta(days=10)).isoformat(),
                effective_to=(t1 + timedelta(days=10)).isoformat(),
            ),
        ),
        "/staff/terms/create",
        "post",
        201,
    )["terms"]
    signed_ov = _validate_response(
        _post_json(
            finance,
            SIGN_OFF_URL,
            {
                "grant_id": grant.pk,
                "terms_id": draft_ov["id"],
                "revision": draft_ov["revision"],
                "payout_evidence_ref": "EVD-OV",
                "reason": "Sign OV",
            },
        ),
        "/staff/terms/sign-off",
        "post",
        200,
    )["terms"]
    assert _validate_response(
        _post_json(
            finance,
            APPROVE_URL,
            {"grant_id": grant.pk, "terms_id": signed_ov["id"], "revision": signed_ov["revision"], "reason": "Overlap"},
        ),
        "/staff/terms/approve",
        "post",
        409,
    ) == {"error": "terms_overlap"}

    # Compare applicable version at exact boundary instants.
    at_a = _validate_response(
        finance.get(TERMS_URL, {"restaurant_id": str(seeded.pk), "currency": "ILS", "at": t0.isoformat()}),
        "/staff/terms",
        "get",
        200,
    )
    assert at_a["applicable"]["id"] == term_a["id"]
    assert at_a["summary"]["approved"] == 2
    assert at_a["summary"]["draft"] == 1
    assert any(r["id"] == str(seeded.pk) for r in at_a["restaurants"])

    at_b = _validate_response(
        finance.get(TERMS_URL, {"restaurant_id": str(seeded.pk), "currency": "ILS", "at": t1.isoformat()}),
        "/staff/terms",
        "get",
        200,
    )
    assert at_b["applicable"]["id"] == term_b["id"]

    # Historical order retains Version A even after Version B is active.
    orders_data = _validate_response(
        finance.get(ORDERS_URL, {"reference": order_a.reference}),
        "/staff/terms/orders",
        "get",
        200,
    )
    assert len(orders_data["orders"]) == 1
    assert orders_data["orders"][0]["terms_id"] == term_a["id"]
    assert orders_data["orders"][0]["commission_rate_percent"] == "11.0000"

    check_ok = _validate_response(
        finance.get(CHECK_URL, {"reference": order_a.reference}),
        "/staff/terms/settlement-check",
        "get",
        200,
    )
    assert check_ok["eligible"] is True
    assert check_ok["snapshot"]["terms_id"] == term_a["id"]


@pytest.mark.django_db(transaction=True)
def test_concurrent_approvals_allow_only_one_winner(seeded):
    fin_a, _, grant_a = finance_staff_client("tc-race-a@example.test")
    fin_b, _, grant_b = finance_staff_client("tc-race-b@example.test")
    start = datetime(2027, 6, 1, 0, 0, 0, tzinfo=UTC).isoformat()

    drafts = []
    for client, grant, ref in ((fin_a, grant_a, "EVD-RACE-A"), (fin_b, grant_b, "EVD-RACE-B")):
        d = _post_json(client, CREATE_URL, _draft_payload(grant.pk, seeded.pk, effective_from=start)).json()["terms"]
        s = _post_json(
            client,
            SIGN_OFF_URL,
            {"grant_id": grant.pk, "terms_id": d["id"], "revision": d["revision"], "payout_evidence_ref": ref, "reason": "Sign"},
        ).json()["terms"]
        drafts.append((client, grant, s))

    barrier = Barrier(2)

    def approve_one(args):
        client, grant, terms = args
        close_old_connections()
        barrier.wait()
        try:
            return _post_json(
                client,
                APPROVE_URL,
                {"grant_id": grant.pk, "terms_id": terms["id"], "revision": terms["revision"], "reason": "Race"},
            ).status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(approve_one, drafts))

    assert sorted(results) == [200, 409]
    assert FinanceTerms.objects.filter(restaurant=seeded, status="approved").count() == 1
