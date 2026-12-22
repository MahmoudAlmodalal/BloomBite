"""Isolated PostgreSQL HTTP tests for /workspace/balance (#141)."""

from datetime import UTC, datetime

import pytest
from django.test import Client
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.models import User
from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.helpers import SPEC
from apps.delivery.models import Driver
from apps.finance.tests.fixtures import (
    approve_terms_via_http,
    finance_staff_client,
    post_json,
    staff_cookie_client,
)
from apps.finance.tests.journeys import (
    deliver_order_via_http,
    make_customer,
    make_driver,
    use_fast_hasher,
)
from apps.orders.models import DeliveryProof

pytestmark = pytest.mark.django_db
seeded = catalog_conftest.seeded

DRIVER_BALANCE_URL = "/api/v1/delivery/balance"
WORKSPACE_SELECT_URL = "/api/v1/workspace/select"
SPEC_BALANCE = "/delivery/balance"


def _check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema}, format_checker=FormatChecker()
    ).validate(payload)


def _validate_response(response, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    cache_directives = {d.strip() for d in response["Cache-Control"].split(",")}
    assert {"private", "no-store"} <= cache_directives, response["Cache-Control"]
    definition = SPEC["paths"][SPEC_BALANCE]["get"]["responses"][str(status)]
    data = response.json()
    _check_schema(data, definition["content"]["application/json"]["schema"])
    return data


@pytest.fixture(autouse=True)
def _fast_passwords(settings):
    use_fast_hasher(settings)


def _driver_cookie_client(restaurant, *, email, approved=True, language="en"):
    password = "secret password"
    user = User.objects.create_user(
        email=email, password=password, is_verified=True, language=language, name="Driver"
    )
    grant = user.grants.create(role="driver")
    driver = Driver.objects.create(
        grant=grant, approved=True, available=approved, restaurant=restaurant
    )
    client = Client()
    login = post_json(client, "/api/v1/auth/login", {"email": email, "password": password})
    assert login.status_code == 200, login.content
    selected = post_json(client, WORKSPACE_SELECT_URL, {"grant_id": grant.pk})
    assert selected.status_code == 200, selected.content
    if not approved:
        driver.approved = False
        driver.save(update_fields=["approved"])
    return driver, client, user, grant


def _set_delivered_at(order_id, when_utc):
    updated = DeliveryProof.objects.filter(trip__order_id=order_id).update(created_at=when_utc)
    assert updated == 1


def test_utc_date_boundaries_multi_currency_exact_decimals_and_pending(settings, seeded):
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    finance, _, fin_grant = finance_staff_client("fin-141-cur@example.test")
    approve_terms_via_http(
        finance,
        fin_grant,
        seeded,
        currency="ILS",
        commission_basis="merchandise_subtotal",
        commission_rate_percent="10.00",
        delivery_responsibility="fulfillment_mode",
        fee_allocation="driver",
        discount_funding="restaurant",
        rounding_policy="HALF_EVEN",
        effective_immediately=True,
        payout_evidence_ref="EVD-141-ILS",
    )

    customer = make_customer("cust-141-cur@example.test")
    driver, native_client = make_driver(seeded, email="drv-141-cur@example.test", name="Omar")

    # Just before UTC midnight of 2026-12-20 — must be excluded from [2026-12-20, 2026-12-22).
    prev_day = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, native_client),
        payment_method="cash_on_delivery",
        mode="merchant",
        price="20.00",
        fee="2.00",
        currency="ILS",
    )
    _set_delivered_at(prev_day["order"]["id"], datetime(2026, 12, 19, 23, 59, 59, 999999, tzinfo=UTC))

    # Exactly at UTC start boundary — included.
    day_one_ils = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, native_client),
        payment_method="cash_on_delivery",
        mode="merchant",
        price="100.25",
        fee="5.75",
        currency="ILS",
    )
    _set_delivered_at(day_one_ils["order"]["id"], datetime(2026, 12, 20, 0, 0, 0, tzinfo=UTC))

    # Separate currency without approved terms on second day — earnings pending, cash exact.
    day_two_usd = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, native_client),
        payment_method="cash_on_delivery",
        mode="merchant",
        price="30.10",
        fee="4.20",
        currency="USD",
    )
    _set_delivered_at(day_two_usd["order"]["id"], datetime(2026, 12, 21, 12, 0, 0, tzinfo=UTC))

    # Exactly at UTC exclusive end boundary — must be excluded.
    next_day = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, native_client),
        payment_method="cash_on_delivery",
        mode="merchant",
        price="40.00",
        fee="3.00",
        currency="ILS",
    )
    _set_delivered_at(next_day["order"]["id"], datetime(2026, 12, 22, 0, 0, 0, tzinfo=UTC))

    resp = native_client.get(
        DRIVER_BALANCE_URL,
        {
            "grant_id": driver.grant_id,
            "start": "2026-12-20",
            "end": "2026-12-22",
        },
    )
    data = _validate_response(resp, 200)
    assert data["timezone"] == "UTC"
    assert data["grant_id"] == driver.grant_id
    assert data["start"] == "2026-12-20"
    assert data["end"] == "2026-12-22"
    assert data["currency"] is None

    assert [(s["shift_date"], s["currency"]) for s in data["shifts"]] == [
        ("2026-12-20", "ILS"),
        ("2026-12-21", "USD"),
    ]
    ils_shift, usd_shift = data["shifts"]
    assert ils_shift["delivery_earnings"] == "5.75"
    assert ils_shift["cash_owed"] == "106.00"
    assert ils_shift["earnings_pending_count"] == 0
    assert usd_shift["delivery_earnings"] == "0.00"
    assert usd_shift["cash_owed"] == "34.30"
    assert usd_shift["earnings_pending_count"] == 1
    assert usd_shift["trips"][0]["delivery_earnings"] is None
    assert usd_shift["trips"][0]["earnings_status"] == "pending_terms"

    assert set(data["totals_by_currency"]) == {"ILS", "USD"}
    assert data["totals_by_currency"]["ILS"]["cash_owed"] == "106.00"
    assert data["totals_by_currency"]["USD"]["cash_owed"] == "34.30"

    # Currency filter isolates USD only.
    usd_only = native_client.get(
        DRIVER_BALANCE_URL,
        {
            "grant_id": driver.grant_id,
            "start": "2026-12-20",
            "end": "2026-12-22",
            "currency": "USD",
        },
    )
    usd_only_data = _validate_response(usd_only, 200)
    assert [s["currency"] for s in usd_only_data["shifts"]] == ["USD"]
    assert set(usd_only_data["totals_by_currency"]) == {"USD"}

    # Empty date window returns empty shifts and totals.
    empty = native_client.get(
        DRIVER_BALANCE_URL,
        {
            "grant_id": driver.grant_id,
            "start": "2026-12-25",
            "end": "2026-12-26",
        },
    )
    empty_data = _validate_response(empty, 200)
    assert empty_data["shifts"] == []
    assert empty_data["totals_by_currency"] == {}

    # Unknown query parameter rejected 400.
    bad_query = native_client.get(
        DRIVER_BALANCE_URL,
        {"grant_id": driver.grant_id, "extra": "1"},
    )
    assert _validate_response(bad_query, 400) == {"error": "invalid"}


def test_browser_scope_identity_header_csrf_mfa_and_method_checks(settings, seeded):
    driver, client, user, driver_grant = _driver_cookie_client(
        seeded, email="drv-141-web@example.test"
    )
    other_driver, _, _, _ = _driver_cookie_client(seeded, email="drv-141-other@example.test")
    unapproved, unapproved_client, _, _ = _driver_cookie_client(
        seeded, email="drv-141-unapproved@example.test", approved=False
    )

    # Matching cookie session + X-Identity-ID succeeds with no-store cache headers.
    ok = client.get(
        DRIVER_BALANCE_URL,
        {"grant_id": driver_grant.pk, "start": "2026-12-20"},
        HTTP_X_IDENTITY_ID=str(user.pk),
    )
    ok_data = _validate_response(ok, 200)
    assert ok_data["driver_id"] == driver.pk

    # Mismatched X-Identity-ID returns 401.
    wrong_id = client.get(
        DRIVER_BALANCE_URL,
        {"grant_id": driver_grant.pk},
        HTTP_X_IDENTITY_ID=str(user.pk + 999),
    )
    assert _validate_response(wrong_id, 401) == {"error": "unauthorized"}

    # Another driver's grant_id is denied 403.
    cross_driver = client.get(
        DRIVER_BALANCE_URL,
        {"grant_id": other_driver.grant_id},
        HTTP_X_IDENTITY_ID=str(user.pk),
    )
    assert _validate_response(cross_driver, 403) == {"error": "forbidden"}

    # Unapproved driver grant is denied 403 driver_not_approved.
    denied_unapproved = unapproved_client.get(
        DRIVER_BALANCE_URL, {"grant_id": unapproved.grant_id}
    )
    assert _validate_response(denied_unapproved, 403) == {"error": "driver_not_approved"}

    # Non-GET methods rejected 405.
    for method in (client.post, client.put, client.delete):
        resp = method(DRIVER_BALANCE_URL)
        assert _validate_response(resp, 405) == {"error": "method_not_allowed"}

    # Platform admin (with and without MFA) and restaurant owner are denied 403.
    platform_no_mfa, _, _ = staff_cookie_client("plat-nomfa-141@example.test", mfa=False)
    platform_mfa, _, _ = staff_cookie_client("plat-mfa-141@example.test", can_manage=True, mfa=True)
    owner, _, _ = staff_cookie_client(
        "owner-141@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    for blocked in (platform_no_mfa, platform_mfa, owner):
        assert _validate_response(
            blocked.get(DRIVER_BALANCE_URL, {"grant_id": driver_grant.pk}), 403
        ) == {"error": "forbidden"}

    # Switching from driver grant to customer grant revokes access to the old driver grant_id
    # and enforces CSRF on cookie POST /api/v1/workspace/select.
    customer_grant = user.grants.create(role="customer")
    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.cookies.update(client.cookies)
    _validate_response(
        csrf_client.get(
            DRIVER_BALANCE_URL,
            {"grant_id": driver_grant.pk},
            HTTP_X_IDENTITY_ID=str(user.pk),
        ),
        200,
    )
    no_csrf = csrf_client.post(
        WORKSPACE_SELECT_URL,
        {"grant_id": customer_grant.pk},
        content_type="application/json",
    )
    assert no_csrf.status_code == 403

    csrf_token = csrf_client.get("/api/v1/auth/csrf").json()["csrfToken"]
    switched = csrf_client.post(
        WORKSPACE_SELECT_URL,
        {"grant_id": customer_grant.pk},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=csrf_token,
        HTTP_X_IDENTITY_ID=str(user.pk),
    )
    assert switched.status_code == 200, switched.content
    after_switch = client.get(
        DRIVER_BALANCE_URL,
        {"grant_id": driver_grant.pk},
        HTTP_X_IDENTITY_ID=str(user.pk),
    )
    assert _validate_response(after_switch, 403) == {"error": "forbidden"}
