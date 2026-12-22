"""OpenAPI contract, policy parity, role, CSRF, and concurrency tests for #142 order actions."""

import json
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from threading import Barrier
from unittest.mock import patch

import pytest
from django.db import IntegrityError, OperationalError, connections
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import Grant, LoginSession, OperatorEvent
from apps.catalog.tests.api.helpers import SPEC
from apps.orders.models import CashException, DeliveryCase, DeliveryProof, Order, Trip
from apps.orders.tests import test_delivery
from apps.orders.tests.test_delivery import deliver
from apps.orders.tests.test_expiry_and_console import (
    ORDERS_CONSOLE_URL,
    _make_order,
    _make_restaurant,
    _make_user,
    _native_client,
    _platform_cookie_client,
)
from apps.orders.tests.test_offers import inbox
from apps.orders.tests.test_order_search_contract import _attach_case

ORDER_ACTIONS_URL = "/api/v1/staff/order-actions"

dispatch = test_delivery.dispatch
assigned = test_delivery.assigned
ready = test_delivery.ready
receipt = test_delivery.receipt
picked_up = test_delivery.picked_up


def validate_response(response, method, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    cache_directives = {d.strip() for d in response["Cache-Control"].split(",")}
    assert {"private", "no-store"} <= cache_directives, response["Cache-Control"]
    definition = SPEC["paths"]["/staff/order-actions"][method]["responses"][str(status)]
    data = response.json()
    Draft202012Validator(
        {
            "components": SPEC["components"],
            **definition["content"]["application/json"]["schema"],
        },
        format_checker=FormatChecker(),
    ).validate(data)
    return data


def _session_client(user, grant, *, mfa_verified=True, native=False):
    token = f"oa-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:6]}"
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


def _post_json(client, payload, **headers):
    return client.post(
        ORDER_ACTIONS_URL,
        data=json.dumps(payload),
        content_type="application/json",
        **headers,
    )


def _csrf_client(base_client):
    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.cookies = base_client.cookies
    token = csrf_client.get("/api/v1/auth/csrf").json()["csrfToken"]
    return csrf_client, {"HTTP_X_CSRFTOKEN": token}


@pytest.fixture(autouse=True)
def _fast_hasher(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


@pytest.mark.django_db
def test_order_actions_auth_role_grant_and_csrf_matrix():
    rest = _make_restaurant("oa-auth-kitchen")
    cust = _make_user("oa-auth-cust@example.test")
    cust_grant = cust.grants.create(role="customer")
    owner = _make_user("oa-auth-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=rest, member_role="owner")
    order = _make_order(cust, rest, order_status="preparing")
    get_url = f"{ORDER_ACTIONS_URL}?order_id={order.id}"

    ops_client, ops_user, ops_grant = _platform_cookie_client(
        "oa-auth-ops@example.test", operations=True
    )
    admin_client, _, admin_grant = _platform_cookie_client(
        "oa-auth-admin@example.test", can_manage=True
    )
    sup_client, _, sup_grant = _platform_cookie_client("oa-auth-sup@example.test", support=True)
    fin_client, _, fin_grant = _platform_cookie_client("oa-auth-fin@example.test", finance=True)

    cancel_payload = {
        "grant_id": ops_grant.pk,
        "action": "cancel",
        "order_id": str(order.id),
        "reason": "Role matrix check",
    }

    # Anonymous -> 401
    anon = Client()
    assert validate_response(anon.get(get_url), "get", 401) == {"error": "unauthorized"}
    assert validate_response(_post_json(anon, cancel_payload), "post", 401) == {
        "error": "unauthorized"
    }

    # Support-only & finance-only -> 403 on both GET and POST (even with their own grant_id)
    for client, grant in ((sup_client, sup_grant), (fin_client, fin_grant)):
        assert validate_response(client.get(get_url), "get", 403) == {"error": "forbidden"}
        assert validate_response(
            _post_json(client, cancel_payload | {"grant_id": grant.pk}), "post", 403
        ) == {"error": "forbidden"}

    # Platform without MFA -> 403
    no_mfa_user = _make_user("oa-auth-nomfa@example.test")
    no_mfa_grant = Grant.objects.create(user=no_mfa_user, role="platform", operations=True)
    no_mfa_client = _session_client(no_mfa_user, no_mfa_grant, mfa_verified=False)
    assert validate_response(no_mfa_client.get(get_url), "get", 403) == {"error": "forbidden"}
    assert validate_response(
        _post_json(no_mfa_client, cancel_payload | {"grant_id": no_mfa_grant.pk}), "post", 403
    ) == {"error": "forbidden"}

    # Native Bearer platform session -> 403 (browser-only)
    native_user = _make_user("oa-auth-native@example.test")
    native_grant = Grant.objects.create(user=native_user, role="platform", operations=True)
    native_client = _session_client(native_user, native_grant, mfa_verified=True, native=True)
    assert validate_response(native_client.get(get_url), "get", 403) == {"error": "forbidden"}
    assert validate_response(
        _post_json(native_client, cancel_payload | {"grant_id": native_grant.pk}), "post", 403
    ) == {"error": "forbidden"}

    # Customer & restaurant owner -> 403
    for user, grant in ((owner, owner_grant), (cust, cust_grant)):
        client, headers = _native_client(user, grant)
        assert validate_response(client.get(get_url, **headers), "get", 403) == {
            "error": "forbidden"
        }
        assert validate_response(
            _post_json(client, cancel_payload | {"grant_id": grant.pk}, **headers), "post", 403
        ) == {"error": "forbidden"}

    # Mismatched X-Identity-ID -> 401
    assert validate_response(
        ops_client.get(get_url, HTTP_X_IDENTITY_ID=str(ops_user.pk + 999)), "get", 401
    ) == {"error": "unauthorized"}
    assert validate_response(
        _post_json(ops_client, cancel_payload, HTTP_X_IDENTITY_ID=str(ops_user.pk + 999)),
        "post",
        401,
    ) == {"error": "unauthorized"}

    # Mismatched / missing grant_id on POST -> 403
    assert validate_response(
        _post_json(ops_client, cancel_payload | {"grant_id": admin_grant.pk}), "post", 403
    ) == {"error": "forbidden"}
    missing_grant = {k: v for k, v in cancel_payload.items() if k != "grant_id"}
    assert validate_response(_post_json(ops_client, missing_grant), "post", 403) == {
        "error": "forbidden"
    }

    # Unsupported HTTP methods -> 405
    for method in ("put", "patch", "delete"):
        assert validate_response(getattr(ops_client, method)(ORDER_ACTIONS_URL), "post", 405) == {
            "error": "method_not_allowed"
        }

    # CSRF enforced on cookie POST (rejected without header, allowed with header)
    raw_csrf = Client(enforce_csrf_checks=True)
    raw_csrf.cookies = ops_client.cookies
    assert raw_csrf.post(
        ORDER_ACTIONS_URL,
        data=json.dumps(cancel_payload),
        content_type="application/json",
    ).status_code == 403

    csrf_admin, csrf_headers = _csrf_client(admin_client)
    res = _post_json(
        csrf_admin,
        cancel_payload | {"grant_id": admin_grant.pk},
        **csrf_headers,
    )
    data = validate_response(res, "post", 200)
    assert data["action"] == "cancel"
    assert data["order_status"] == "cancelled"
    assert data["message_code"] == "order_cancelled"


@pytest.mark.django_db
def test_get_order_actions_eligibility_and_errors():
    rest = _make_restaurant("oa-get-kitchen")
    cust = _make_user("oa-get-cust@example.test")
    driver_user = _make_user("oa-get-driver@example.test")
    ops_client, ops_user, _ = _platform_cookie_client("oa-get-ops@example.test", operations=True)
    ar_client, _, _ = _platform_cookie_client(
        "oa-get-ar@example.test", operations=True, language="ar"
    )

    prep_order = _make_order(cust, rest, order_status="preparing")
    prep = validate_response(
        ops_client.get(ORDER_ACTIONS_URL, {"order_id": str(prep_order.id)}), "get", 200
    )
    assert prep["actions"]["cancel"] == {
        "allowed": True,
        "requires_after_pickup": False,
        "reason_code": None,
    }
    assert prep["actions"]["authorize_cash"] == {
        "allowed": False,
        "max_exclusive_amount": "35.00",
        "has_cash_exception": False,
        "reason_code": "not_eligible",
    }
    assert prep["actions"]["open_case"] is None

    cash_order = _make_order(
        cust,
        rest,
        order_status="out_for_delivery",
        delivery_status="picked_up",
        payment_method="cash_on_delivery",
        payment_status="cash_due",
    )
    cash_trip = Trip.objects.create(order=cash_order, status=Trip.Status.PICKED_UP)
    eligible = validate_response(
        ops_client.get(ORDER_ACTIONS_URL, {"order_id": str(cash_order.id)}), "get", 200
    )
    assert eligible["actions"]["cancel"]["requires_after_pickup"] is True
    assert eligible["actions"]["authorize_cash"] == {
        "allowed": True,
        "max_exclusive_amount": "35.00",
        "has_cash_exception": False,
        "reason_code": None,
    }

    CashException.objects.create(
        trip=cash_trip,
        amount=Decimal("20.00"),
        authorized_by=ops_user,
        reason="Existing waiver",
    )
    already = validate_response(
        ops_client.get(ORDER_ACTIONS_URL, {"order_id": str(cash_order.id)}), "get", 200
    )
    assert already["actions"]["authorize_cash"] == {
        "allowed": False,
        "max_exclusive_amount": "35.00",
        "has_cash_exception": True,
        "reason_code": "already_authorized",
    }

    case_order = _make_order(
        cust,
        rest,
        order_status="delivery_review",
        delivery_status="picked_up",
        payment_status="cash_due",
    )
    cash_case = _attach_case(
        case_order,
        driver_user=driver_user,
        restaurant=rest,
        reason=DeliveryCase.Reason.CASH,
        details="Short 10 ILS",
        cash_due=Decimal("35.00"),
        cash_offered=Decimal("25.00"),
    )
    case_state = validate_response(
        ops_client.get(ORDER_ACTIONS_URL, {"order_id": str(case_order.id)}), "get", 200
    )
    assert case_state["actions"]["cancel"] == {
        "allowed": False,
        "requires_after_pickup": True,
        "reason_code": "invalid_transition",
    }
    assert case_state["actions"]["open_case"]["id"] == str(cash_case.id)
    assert case_state["actions"]["open_case"]["can_approve"] is True
    assert case_state["actions"]["open_case"]["decisions"] == [
        "retry",
        "approve_cash",
        "fail",
        "cancel",
    ]

    # Arabic label localization
    ar_case_state = validate_response(
        ar_client.get(ORDER_ACTIONS_URL, {"order_id": str(case_order.id)}), "get", 200
    )
    assert ar_case_state["actions"]["open_case"]["reason_label"] == "اختلاف المبلغ النقدي"

    # Non-cash case omits approve_cash
    unreachable_order = _make_order(
        cust,
        rest,
        order_status="delivery_review",
        delivery_status="picked_up",
        payment_status="cash_due",
    )
    _attach_case(
        unreachable_order,
        driver_user=driver_user,
        restaurant=rest,
        reason=DeliveryCase.Reason.UNREACHABLE,
        details="No answer",
        cash_due=Decimal("35.00"),
        cash_offered=None,
    )
    unreachable_state = validate_response(
        ops_client.get(ORDER_ACTIONS_URL, {"order_id": str(unreachable_order.id)}), "get", 200
    )
    assert unreachable_state["actions"]["open_case"]["can_approve"] is False
    assert unreachable_state["actions"]["open_case"]["decisions"] == ["retry", "fail", "cancel"]

    # Invalid query & not-found errors
    assert validate_response(
        ops_client.get(ORDER_ACTIONS_URL, {"order_id": str(prep_order.id), "extra": "1"}),
        "get",
        400,
    ) == {"error": "invalid_query"}
    assert validate_response(
        ops_client.get(ORDER_ACTIONS_URL, {"order_id": "not-a-uuid"}), "get", 404
    ) == {"error": "order_not_found"}
    assert validate_response(
        ops_client.get(ORDER_ACTIONS_URL, {"order_id": str(uuid.uuid4())}), "get", 404
    ) == {"error": "order_not_found"}
    assert validate_response(ops_client.get(ORDER_ACTIONS_URL), "get", 404) == {
        "error": "order_not_found"
    }


@pytest.mark.django_db
def test_cancel_preserves_legacy_rules_and_after_pickup_guard(dispatch, assigned, picked_up):
    trip, _, _ = dispatch
    rest = trip.order.restaurant
    cust = trip.order.customer
    ops_client, ops_user, ops_grant = _platform_cookie_client(
        "oa-cancel-ops@example.test", operations=True
    )

    # Pre-pickup cancel on overdue awaiting_acceptance order
    overdue = _make_order(
        cust,
        rest,
        order_status="awaiting_acceptance",
        acceptance_deadline_at=timezone.now() - timedelta(minutes=5),
    )
    # Validation checks
    assert validate_response(
        _post_json(
            ops_client,
            {"grant_id": ops_grant.pk, "action": "cancel", "order_id": str(overdue.id), "reason": " "},
        ),
        "post",
        400,
    ) == {"error": "reason_required"}
    assert validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "action": "cancel",
                "order_id": str(overdue.id),
                "reason": "Too many fields",
                "amount": "10.00",
            },
        ),
        "post",
        400,
    ) == {"error": "invalid"}
    assert validate_response(
        _post_json(
            ops_client,
            {"grant_id": ops_grant.pk, "action": "cancel", "order_id": "bad-id", "reason": "Valid"},
        ),
        "post",
        404,
    ) == {"error": "order_not_found"}
    assert validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "action": "unknown",
                "order_id": str(overdue.id),
                "reason": "Valid",
            },
        ),
        "post",
        400,
    ) == {"error": "invalid"}

    # Non-JSON POST -> 400
    form_resp = ops_client.post(
        ORDER_ACTIONS_URL,
        {
            "grant_id": ops_grant.pk,
            "action": "cancel",
            "order_id": str(overdue.id),
            "reason": "Form attempt",
        },
    )
    assert validate_response(form_resp, "post", 400) == {"error": "invalid"}

    ok_overdue = validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "action": "cancel",
                "order_id": str(overdue.id),
                "reason": "Kitchen unreachable",
            },
        ),
        "post",
        200,
    )
    assert ok_overdue["order_status"] == "cancelled"
    assert ok_overdue["delivery_status"] == "cancelled"
    assert ok_overdue["waiver_amount"] is None
    assert ok_overdue["case_id"] is None
    overdue.refresh_from_db()
    assert overdue.events.filter(event_type="ops_cancelled", actor=ops_user).count() == 1
    assert OperatorEvent.objects.filter(
        action="order_cancel", operator_id=ops_user.pk, reason="Kitchen unreachable"
    ).count() == 1

    # Repeat cancel -> 409 invalid_transition
    assert validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "action": "cancel",
                "order_id": str(overdue.id),
                "reason": "Duplicate cancel",
            },
        ),
        "post",
        409,
    ) == {"error": "invalid_transition"}

    # Picked-up order requires after_pickup="yes"
    assert validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "action": "cancel",
                "order_id": str(trip.order_id),
                "reason": "Stale form without pickup ack",
            },
        ),
        "post",
        409,
    ) == {"error": "conflict"}
    trip.order.refresh_from_db()
    assert trip.order.order_status == "out_for_delivery"

    ok_picked = validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "action": "cancel",
                "order_id": str(trip.order_id),
                "reason": "Cancelled after pickup",
                "after_pickup": "yes",
            },
        ),
        "post",
        200,
    )
    assert ok_picked["order_status"] == "cancelled"
    assert ok_picked["payment_status"] == "uncollected"
    trip.refresh_from_db()
    assert trip.status == Trip.Status.CANCELLED
    assert not inbox(assigned[0])


@pytest.mark.django_db
def test_authorize_cash_preserves_legacy_validation_and_one_time_rule(dispatch, assigned, picked_up):
    trip, _, _ = dispatch
    ops_client, ops_user, ops_grant = _platform_cookie_client(
        "oa-cash-ops@example.test", operations=True
    )

    for bad in (
        {"amount": "35.00"},  # must be strictly less than total
        {"amount": "40.00"},
        {"amount": "-1.00"},
        {"amount": 25},  # non-string number rejected
        {"amount": "25.123"},
        {"reason": "   "},
        {"reason": "x" * 501},
        {"extra": "nope"},
    ):
        payload = {
            "grant_id": ops_grant.pk,
            "action": "authorize_cash",
            "order_id": str(trip.order_id),
            "amount": "25.00",
            "reason": "Approved waiver",
        } | bad
        assert validate_response(_post_json(ops_client, payload), "post", 400) == {
            "error": "invalid"
        }

    ok = validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "action": "authorize_cash",
                "order_id": str(trip.order_id),
                "amount": "30.25",
                "reason": "Approved service adjustment",
            },
        ),
        "post",
        200,
    )
    assert ok["action"] == "authorize_cash"
    assert ok["message_code"] == "cash_authorized"
    assert ok["waiver_amount"] == "30.25"
    assert trip.cash_exception.authorized_by == ops_user
    assert OperatorEvent.objects.filter(
        action="order_cash_exception", operator_id=ops_user.pk
    ).count() == 1

    # Second waiver on same order -> 409 conflict
    assert validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "action": "authorize_cash",
                "order_id": str(trip.order_id),
                "amount": "20.00",
                "reason": "Second waiver attempt",
            },
        ),
        "post",
        409,
    ) == {"error": "conflict"}

    # Missing order -> 409 conflict (exact legacy _authorize_cash behavior)
    assert validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "action": "authorize_cash",
                "order_id": str(uuid.uuid4()),
                "amount": "10.00",
                "reason": "Missing order",
            },
        ),
        "post",
        409,
    ) == {"error": "conflict"}

    # Driver now collects waived amount only
    assert deliver(*assigned, picked_up, cash_collected="30.25").status_code == 200
    assert DeliveryProof.objects.get().cash_collected == Decimal("30.25")


@pytest.mark.django_db
def test_resolve_case_idempotency_attempt_guard_and_decisions(dispatch, assigned, picked_up, receipt):
    trip, _, _ = dispatch
    ops_client, ops_user, ops_grant = _platform_cookie_client(
        "oa-case-ops@example.test", operations=True
    )
    other_client, _, other_grant = _platform_cookie_client(
        "oa-case-other@example.test", operations=True
    )

    def report_case(**overrides):
        (rider, dev_client), key = assigned
        payload = {
            "grant_id": rider.grant_id,
            "offer_id": key,
            "reason": "cash_discrepancy",
            "details": "Customer offered less",
            "attempt": 1,
            "cash_offered": "20.00",
        } | overrides
        if payload["reason"] != "cash_discrepancy":
            payload.pop("cash_offered", None)
        res = dev_client.post(
            "/api/v1/delivery/cases",
            data=json.dumps(payload),
            content_type="application/json",
        )
        assert res.status_code == 200, res.content
        return res.json()["case_id"]

    case_id = report_case()

    # Direct cancel & authorize_cash blocked while order is in delivery_review
    assert validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "action": "cancel",
                "order_id": str(trip.order_id),
                "reason": "Bypass case",
                "after_pickup": "yes",
            },
        ),
        "post",
        409,
    ) == {"error": "invalid_transition"}
    assert validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "action": "authorize_cash",
                "order_id": str(trip.order_id),
                "amount": "20.00",
                "reason": "Bypass case",
            },
        ),
        "post",
        409,
    ) == {"error": "conflict"}

    # Validation checks
    base_resolve = {
        "grant_id": ops_grant.pk,
        "action": "resolve_case",
        "case_id": case_id,
        "decision": "approve_cash",
        "reason": "Approved short cash",
        "after_pickup": "yes",
    }
    for bad in (
        {"after_pickup": "no"},
        {"decision": "deliver"},
        {"reason": " "},
        {"case_id": "not-a-uuid"},
        {"case_id": 123},
        {"extra": "x"},
    ):
        assert validate_response(_post_json(ops_client, base_resolve | bad), "post", 400) == {
            "error": "invalid"
        }
    assert validate_response(
        _post_json(ops_client, base_resolve | {"case_id": str(uuid.uuid4())}), "post", 404
    ) == {"error": "order_not_found"}

    # approve_cash commits waiver & advances attempt; identical replay returns 200
    first = validate_response(_post_json(ops_client, base_resolve), "post", 200)
    replay = validate_response(_post_json(ops_client, base_resolve), "post", 200)
    assert first["action"] == replay["action"] == "resolve_case"
    assert first["decision"] == replay["decision"] == "approve_cash"
    assert first["waiver_amount"] == replay["waiver_amount"] == "20.00"
    assert first["order_status"] == "out_for_delivery"
    assert CashException.objects.filter(trip=trip).count() == 1
    assert OperatorEvent.objects.filter(action="order_cash_exception").count() == 1

    # Replay with different reason or different operator -> 409 conflict
    assert validate_response(
        _post_json(ops_client, base_resolve | {"reason": "Different reason"}), "post", 409
    ) == {"error": "conflict"}
    assert validate_response(
        _post_json(other_client, base_resolve | {"grant_id": other_grant.pk}), "post", 409
    ) == {"error": "conflict"}

    # Attempt 2 non-cash case: approve_cash rejected, cancel terminates
    case2_id = report_case(attempt=2, reason="failed_handoff", details="Door locked")
    case2_res_bad = base_resolve | {"case_id": case2_id, "decision": "approve_cash"}
    case2_res_bad.pop("cash_offered", None)
    assert validate_response(_post_json(ops_client, case2_res_bad), "post", 409) == {
        "error": "conflict"
    }
    cancelled = validate_response(
        _post_json(
            ops_client,
            {
                "grant_id": ops_grant.pk,
                "action": "resolve_case",
                "case_id": case2_id,
                "decision": "cancel",
                "reason": "Unable to complete handoff",
                "after_pickup": "yes",
            },
        ),
        "post",
        200,
    )
    assert cancelled["order_status"] == "cancelled"
    assert cancelled["payment_status"] == "uncollected"
    assert cancelled["decision"] == "cancel"
    assert DeliveryCase.objects.get(pk=case2_id).resolved_by == ops_user
    assert receipt()["order_status"] == "cancelled"


@pytest.mark.django_db(transaction=True)
def test_concurrent_resolve_case_and_db_conflict_mapping(assigned, picked_up):
    (rider, dev_client), key = assigned
    case_res = dev_client.post(
        "/api/v1/delivery/cases",
        data=json.dumps(
            {
                "grant_id": rider.grant_id,
                "offer_id": key,
                "reason": "cash_discrepancy",
                "details": "Race test",
                "attempt": 1,
                "cash_offered": "15.00",
            }
        ),
        content_type="application/json",
    )
    case_id = case_res.json()["case_id"]
    first = _platform_cookie_client("oa-race-1@example.test", operations=True)
    second = _platform_cookie_client("oa-race-2@example.test", operations=True)
    barrier = Barrier(2, timeout=10)

    def decide(actor, decision):
        try:
            barrier.wait()
            return _post_json(
                actor[0],
                {
                    "grant_id": actor[2].pk,
                    "action": "resolve_case",
                    "case_id": case_id,
                    "decision": decision,
                    "reason": "Race decision",
                    "after_pickup": "yes",
                },
            ).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(decide, [first, second], ["approve_cash", "fail"]))
    assert sorted(results) == [200, 409]

    # Serialization failure (40001) and IntegrityError map to 409 conflict
    class _PgCause(Exception):
        sqlstate = "40001"

    op_err = OperationalError("serialization failure")
    op_err.__cause__ = _PgCause()
    for exc in (op_err, IntegrityError("unique violation")):
        with patch("apps.orders.order_actions_api.resolve_case", side_effect=exc):
            resp = _post_json(
                first[0],
                {
                    "grant_id": first[2].pk,
                    "action": "resolve_case",
                    "case_id": case_id,
                    "decision": "fail",
                    "reason": "Simulated conflict",
                    "after_pickup": "yes",
                },
            )
        assert validate_response(resp, "post", 409) == {"error": "conflict"}


@pytest.mark.django_db
def test_legacy_console_writes_preserved():
    rest = _make_restaurant("oa-legacy-kitchen")
    cust = _make_user("oa-legacy-cust@example.test")
    order = _make_order(cust, rest, order_status="preparing")
    ops_client, _, ops_grant = _platform_cookie_client("oa-legacy-ops@example.test", operations=True)

    resp = ops_client.post(
        ORDERS_CONSOLE_URL,
        {
            "grant_id": ops_grant.pk,
            "action": "cancel",
            "order_id": str(order.id),
            "reason": "Legacy fallback cancel",
        },
    )
    assert resp.status_code == 200
    assert "text/html" in resp["Content-Type"]
    order.refresh_from_db()
    assert order.order_status == "cancelled"
    assert Order.objects.filter(pk=order.pk, cancellation_reason="Legacy fallback cancel").exists()
