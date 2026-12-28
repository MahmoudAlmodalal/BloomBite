"""OpenAPI contract, search, timeline, privacy, and auth tests for #142."""

import json
import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import Grant, LoginSession, User
from apps.catalog.tests.api.helpers import SPEC
from apps.delivery.models import Driver
from apps.orders.models import CashException, DeliveryCase, OrderEvent, Trip, TripOffer
from apps.orders.tests.test_expiry_and_console import (
    ORDERS_CONSOLE_URL,
    _make_order,
    _make_restaurant,
    _make_user,
    _native_client,
    _platform_cookie_client,
)

STAFF_ORDERS_URL = "/api/v1/staff/orders"
STAFF_TIMELINE_URL = "/api/v1/staff/order-timeline"


def validate_response(response, path_key, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    cache_directives = {d.strip() for d in response["Cache-Control"].split(",")}
    assert {"private", "no-store"} <= cache_directives, response["Cache-Control"]
    definition = SPEC["paths"][path_key]["get"]["responses"][str(status)]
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
    token = f"os-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:6]}"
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


def _attach_case(
    order,
    *,
    driver_user,
    restaurant,
    reason=DeliveryCase.Reason.CASH,
    details="Private gate code 4821",
    cash_due=Decimal("35.00"),
    cash_offered=Decimal("25.00"),
    attempt=1,
    resolved=False,
    resolved_by=None,
    decision="",
    resolution_reason="",
    waiver_amount=None,
):
    driver_grant, _ = Grant.objects.get_or_create(
        user=driver_user, role="driver"
    )
    driver_obj, _ = Driver.objects.get_or_create(
        grant=driver_grant,
        defaults={"restaurant": restaurant, "approved": True, "available": True},
    )
    trip, _ = Trip.objects.get_or_create(order=order, defaults={"status": Trip.Status.PICKED_UP})
    if trip.status != Trip.Status.PICKED_UP:
        trip.status = Trip.Status.PICKED_UP
        trip.save(update_fields=["status"])
    offer, _ = TripOffer.objects.get_or_create(
        trip=trip,
        driver=driver_obj,
        defaults={
            "grant_revision": 1,
            "offered_by": resolved_by or driver_user,
            "status": TripOffer.Status.ASSIGNED,
            "expires_at": timezone.now() + timedelta(hours=1),
            "delivery_attempt": attempt,
        },
    )
    waiver = None
    if resolved and waiver_amount is not None:
        waiver = CashException.objects.create(
            trip=trip,
            amount=waiver_amount,
            authorized_by=resolved_by or driver_user,
            reason=resolution_reason or "Approved waiver",
        )
    case = DeliveryCase.objects.create(
        offer=offer,
        attempt=attempt,
        reported_by=driver_user,
        reason=reason,
        details=details,
        cash_due=cash_due,
        cash_offered=cash_offered,
        decision=decision if resolved else "",
        resolution_reason=resolution_reason if resolved else "",
        resolved_by=resolved_by if resolved else None,
        resolved_at=timezone.now() if resolved else None,
        waiver=waiver,
    )
    return case


@pytest.fixture(autouse=True)
def _fast_hasher(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


@pytest.mark.django_db
def test_order_search_and_timeline_auth_matrix():
    rest = _make_restaurant("os-auth-kitchen")
    cust = _make_user("os-auth-cust@example.test")
    cust_grant = cust.grants.create(role="customer")
    owner = _make_user("os-auth-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=rest, member_role="owner")
    order = _make_order(cust, rest, order_status="accepted")
    tl_url = f"{STAFF_TIMELINE_URL}?order_id={order.id}"

    # Anonymous -> 401
    anon = Client()
    assert validate_response(anon.get(STAFF_ORDERS_URL), "/staff/orders", 401) == {
        "error": "unauthorized"
    }
    assert validate_response(anon.get(tl_url), "/staff/order-timeline", 401) == {
        "error": "unauthorized"
    }

    # Finance-only -> 403 on both
    fin_client, _, _ = _platform_cookie_client("os-auth-fin@example.test", finance=True)
    assert validate_response(fin_client.get(STAFF_ORDERS_URL), "/staff/orders", 403) == {
        "error": "forbidden"
    }
    assert validate_response(fin_client.get(tl_url), "/staff/order-timeline", 403) == {
        "error": "forbidden"
    }

    # Support-only -> 403 on list, allowed on timeline (privacy asserted in separate test)
    sup_client, _, _ = _platform_cookie_client("os-auth-sup@example.test", support=True)
    assert validate_response(sup_client.get(STAFF_ORDERS_URL), "/staff/orders", 403) == {
        "error": "forbidden"
    }
    assert sup_client.get(tl_url).status_code == 200

    # Platform without MFA -> 403
    no_mfa_user = _make_user("os-auth-nomfa@example.test")
    no_mfa_grant = Grant.objects.create(user=no_mfa_user, role="platform", operations=True)
    no_mfa_client = _session_client(no_mfa_user, no_mfa_grant, mfa_verified=False)
    assert validate_response(no_mfa_client.get(STAFF_ORDERS_URL), "/staff/orders", 403) == {
        "error": "forbidden"
    }
    assert validate_response(no_mfa_client.get(tl_url), "/staff/order-timeline", 403) == {
        "error": "forbidden"
    }

    # Native Bearer platform token -> 403 (browser-only endpoint)
    native_user = _make_user("os-auth-native@example.test")
    native_grant = Grant.objects.create(user=native_user, role="platform", operations=True)
    native_client = _session_client(native_user, native_grant, mfa_verified=True, native=True)
    assert validate_response(native_client.get(STAFF_ORDERS_URL), "/staff/orders", 403) == {
        "error": "forbidden"
    }
    assert validate_response(native_client.get(tl_url), "/staff/order-timeline", 403) == {
        "error": "forbidden"
    }

    # Customer & restaurant owner -> 403
    owner_client, owner_headers = _native_client(owner, owner_grant)
    assert validate_response(
        owner_client.get(STAFF_ORDERS_URL, **owner_headers), "/staff/orders", 403
    ) == {"error": "forbidden"}
    assert validate_response(
        owner_client.get(tl_url, **owner_headers), "/staff/order-timeline", 403
    ) == {"error": "forbidden"}

    cust_client, cust_headers = _native_client(cust, cust_grant)
    assert validate_response(
        cust_client.get(STAFF_ORDERS_URL, **cust_headers), "/staff/orders", 403
    ) == {"error": "forbidden"}
    assert validate_response(
        cust_client.get(tl_url, **cust_headers), "/staff/order-timeline", 403
    ) == {"error": "forbidden"}

    # Mismatched X-Identity-ID -> 401
    ops_client, ops_user, _ = _platform_cookie_client("os-auth-ops@example.test", operations=True)
    assert validate_response(
        ops_client.get(STAFF_ORDERS_URL, HTTP_X_IDENTITY_ID=str(ops_user.pk + 999)),
        "/staff/orders",
        401,
    ) == {"error": "unauthorized"}
    assert validate_response(
        ops_client.get(tl_url, HTTP_X_IDENTITY_ID=str(ops_user.pk + 999)),
        "/staff/order-timeline",
        401,
    ) == {"error": "unauthorized"}

    # Non-GET methods -> 405
    for method in ("post", "put", "patch", "delete"):
        assert validate_response(
            getattr(ops_client, method)(STAFF_ORDERS_URL), "/staff/orders", 405
        ) == {"error": "method_not_allowed"}
        assert validate_response(
            getattr(ops_client, method)(tl_url), "/staff/order-timeline", 405
        ) == {"error": "method_not_allowed"}


@pytest.mark.django_db
def test_orders_with_and_without_cases_and_support_privacy():
    now = timezone.now()
    rest = _make_restaurant("os-case-kitchen", name_en="Cedar Grill", name_ar="مشويات الأرز")
    cust = _make_user("os-case-cust@example.test")
    driver_user = _make_user("os-case-driver@example.test")
    ops_client, ops_user, _ = _platform_cookie_client(
        "os-case-ops@example.test", operations=True
    )
    admin_client, _, _ = _platform_cookie_client(
        "os-case-admin@example.test", can_manage=True, language="ar"
    )
    sup_client, _, _ = _platform_cookie_client("os-case-sup@example.test", support=True)

    order_open_case = _make_order(
        cust,
        rest,
        order_status="delivery_review",
        delivery_status="picked_up",
        payment_status="cash_due",
    )
    OrderEvent.objects.create(
        order=order_open_case,
        event_type="delivery_reported",
        from_status="out_for_delivery",
        to_status="delivery_review",
        actor=driver_user,
        actor_role="driver",
        reason="Customer short on cash",
    )
    open_case = _attach_case(
        order_open_case,
        driver_user=driver_user,
        restaurant=rest,
        reason=DeliveryCase.Reason.CASH,
        details="Private gate code 4821",
        cash_due=Decimal("35.00"),
        cash_offered=Decimal("20.00"),
    )

    order_no_case = _make_order(
        cust,
        rest,
        order_status="preparing",
        cancellation_requested_at=now - timedelta(minutes=5),
        cancellation_request_reason="Ordered wrong dish",
    )
    OrderEvent.objects.create(
        order=order_no_case,
        event_type="accepted",
        from_status="awaiting_acceptance",
        to_status="accepted",
        actor=ops_user,
        actor_role="platform_operations",
        reason="Kitchen confirmed",
    )

    order_resolved_case = _make_order(
        cust,
        rest,
        order_status="out_for_delivery",
        delivery_status="picked_up",
        payment_status="cash_due",
    )
    resolved_case = _attach_case(
        order_resolved_case,
        driver_user=driver_user,
        restaurant=rest,
        reason=DeliveryCase.Reason.CASH,
        details="Resolved private note 9910",
        cash_due=Decimal("35.00"),
        cash_offered=Decimal("25.00"),
        resolved=True,
        resolved_by=ops_user,
        decision=DeliveryCase.Decision.APPROVE,
        resolution_reason="Approved short cash waiver",
        waiver_amount=Decimal("25.00"),
    )

    # Operations list preserves embedded case reports, latest actor/stage/timestamp, and links.
    list_data = validate_response(ops_client.get(STAFF_ORDERS_URL), "/staff/orders", 200)
    by_id = {row["id"]: row for row in list_data["items"]}
    assert str(order_open_case.id) in by_id
    assert str(order_no_case.id) in by_id
    assert str(order_resolved_case.id) in by_id

    open_row = by_id[str(order_open_case.id)]
    assert open_row["reference"] == order_open_case.reference
    assert open_row["restaurant_title"] == "Cedar Grill"
    assert open_row["customer_email"] == cust.email
    assert open_row["case_count"] == 1
    assert open_row["open_case_count"] == 1
    assert open_row["latest_event"]["event_type"] == "delivery_reported"
    assert open_row["latest_event"]["actor_email"] == driver_user.email
    assert open_row["cases"][0]["id"] == str(open_case.id)
    assert open_row["cases"][0]["details"] == "Private gate code 4821"
    assert open_row["cases"][0]["reported_by_email"] == driver_user.email
    assert open_row["cases"][0]["can_approve"] is True
    assert open_row["links"]["timeline"] == f"/admin/orders?order_id={order_open_case.id}"
    assert (
        open_row["links"]["legacy_timeline"]
        == f"/api/v1/staff/console/orders/{order_open_case.id}/timeline"
    )

    no_case_row = by_id[str(order_no_case.id)]
    assert no_case_row["case_count"] == 0
    assert no_case_row["open_case_count"] == 0
    assert no_case_row["cases"] == []
    assert no_case_row["cancellation_request_reason"] == "Ordered wrong dish"

    res_row = by_id[str(order_resolved_case.id)]
    assert res_row["case_count"] == 1
    assert res_row["open_case_count"] == 0
    assert res_row["cases"][0]["id"] == str(resolved_case.id)
    assert res_row["cases"][0]["resolved_by_email"] == ops_user.email
    assert res_row["cases"][0]["waiver_amount"] == "25.00"
    assert res_row["cases"][0]["decision"] == "approve_cash"

    # Arabic can_manage admin gets localized labels and restaurant title.
    ar_data = validate_response(admin_client.get(STAFF_ORDERS_URL), "/staff/orders", 200)
    ar_open = next(r for r in ar_data["items"] if r["id"] == str(order_open_case.id))
    assert ar_open["restaurant_title"] == "مشويات الأرز"
    assert ar_open["cases"][0]["reason_label"] == "اختلاف المبلغ النقدي"

    # Operations timeline preserves actors, timestamps, stages, and embedded cases.
    ops_tl = validate_response(
        ops_client.get(f"{STAFF_TIMELINE_URL}?order_id={order_open_case.id}"),
        "/staff/order-timeline",
        200,
    )
    assert ops_tl["can_view_cases"] is True
    assert ops_tl["order"]["customer_email"] == cust.email
    assert [e["event_type"] for e in ops_tl["events"]] == ["placed", "delivery_reported"]
    assert ops_tl["cases"][0]["details"] == "Private gate code 4821"
    assert ops_tl["links"]["orders_console"] == "/api/v1/staff/console/orders"

    # Support-only timeline with DIRECT order_id reference MUST NOT leak private case details.
    sup_tl = validate_response(
        sup_client.get(f"{STAFF_TIMELINE_URL}?order_id={order_open_case.id}"),
        "/staff/order-timeline",
        200,
    )
    assert sup_tl["can_view_cases"] is False
    assert sup_tl["order"]["customer_email"] is None
    assert sup_tl["cases"] == []
    assert sup_tl["links"]["orders_console"] is None
    assert [e["event_type"] for e in sup_tl["events"]] == ["placed", "delivery_reported"]
    raw_sup = json.dumps(sup_tl)
    assert "Private gate code 4821" not in raw_sup
    assert str(open_case.id) not in raw_sup
    assert cust.email not in raw_sup

    # Order without cases timeline returns empty cases list cleanly.
    no_case_tl = validate_response(
        ops_client.get(f"{STAFF_TIMELINE_URL}?order_id={order_no_case.id}"),
        "/staff/order-timeline",
        200,
    )
    assert no_case_tl["cases"] == []
    assert [e["event_type"] for e in no_case_tl["events"]] == ["placed", "accepted"]


@pytest.mark.django_db
def test_search_filters_queue_pagination_and_errors():
    now = timezone.now()
    rest = _make_restaurant("os-flt-kitchen", name_en="Olive Bistro", name_ar="مطعم الزيتون")
    cust = _make_user("os-flt-cust@example.test")
    driver_user = _make_user("os-flt-driver@example.test")
    ops_client, _, _ = _platform_cookie_client("os-flt-ops@example.test", operations=True)

    overdue = _make_order(
        cust,
        rest,
        order_status="awaiting_acceptance",
        acceptance_deadline_at=now - timedelta(minutes=15),
    )
    with_case = _make_order(
        cust,
        rest,
        order_status="delivery_review",
        delivery_status="picked_up",
        payment_status="cash_due",
    )
    _attach_case(
        with_case,
        driver_user=driver_user,
        restaurant=rest,
        reason=DeliveryCase.Reason.UNREACHABLE,
        details="Gate unanswered",
        cash_due=Decimal("35.00"),
        cash_offered=None,
    )
    cash_order = _make_order(
        cust,
        rest,
        order_status="out_for_delivery",
        delivery_status="picked_up",
        payment_method="cash_on_delivery",
        payment_status="cash_due",
    )
    Trip.objects.create(order=cash_order, status=Trip.Status.PICKED_UP)

    # Extra orders to verify pagination > page_size
    for _ in range(5):
        _make_order(cust, rest, order_status="delivered", delivery_status="delivered")

    # Search by reference, UUID, Arabic name, email
    for q, expected_id in (
        (overdue.reference, str(overdue.id)),
        (str(with_case.id), str(with_case.id)),
        ("الزيتون", str(overdue.id)),
        (cust.email, str(overdue.id)),
    ):
        data = validate_response(ops_client.get(STAFF_ORDERS_URL, {"q": q}), "/staff/orders", 200)
        assert expected_id in {row["id"] for row in data["items"]}

    # Queue buckets
    exc_data = validate_response(
        ops_client.get(STAFF_ORDERS_URL, {"queue": "exceptions"}), "/staff/orders", 200
    )
    assert [row["id"] for row in exc_data["items"]] == [str(with_case.id)]

    ov_data = validate_response(
        ops_client.get(STAFF_ORDERS_URL, {"queue": "overdue"}), "/staff/orders", 200
    )
    assert [row["id"] for row in ov_data["items"]] == [str(overdue.id)]
    assert ov_data["items"][0]["is_overdue"] is True

    cash_data = validate_response(
        ops_client.get(STAFF_ORDERS_URL, {"queue": "cash_exceptions"}), "/staff/orders", 200
    )
    assert [row["id"] for row in cash_data["items"]] == [str(cash_order.id)]

    # has_case & status filters
    open_data = validate_response(
        ops_client.get(STAFF_ORDERS_URL, {"has_case": "open"}), "/staff/orders", 200
    )
    assert [row["id"] for row in open_data["items"]] == [str(with_case.id)]

    no_data = validate_response(
        ops_client.get(STAFF_ORDERS_URL, {"has_case": "no"}), "/staff/orders", 200
    )
    assert str(with_case.id) not in {row["id"] for row in no_data["items"]}

    # Pagination
    p1 = validate_response(
        ops_client.get(STAFF_ORDERS_URL, {"page": "1", "page_size": "3"}), "/staff/orders", 200
    )
    assert len(p1["items"]) == 3
    assert p1["total_count"] == 8
    assert p1["total_pages"] == 3
    assert p1["has_next"] is True
    assert p1["has_previous"] is False

    # Invalid queries -> 400
    for params, code in (
        ({"unknown": "1"}, "invalid_query"),
        ({"status": "bogus"}, "invalid_status"),
        ({"payment_status": "bogus"}, "invalid_payment_status"),
        ({"queue": "bogus"}, "invalid_queue"),
        ({"has_case": "maybe"}, "invalid_has_case"),
        ({"page": "0"}, "invalid_page"),
        ({"page_size": "51"}, "invalid_page_size"),
        ({"q": "x" * 121}, "invalid_query"),
    ):
        assert validate_response(
            ops_client.get(STAFF_ORDERS_URL, params), "/staff/orders", 400
        ) == {"error": code}

    # Timeline invalid query & missing/malformed order_id
    assert validate_response(
        ops_client.get(STAFF_TIMELINE_URL, {"order_id": str(overdue.id), "extra": "1"}),
        "/staff/order-timeline",
        400,
    ) == {"error": "invalid_query"}
    assert validate_response(
        ops_client.get(STAFF_TIMELINE_URL, {"order_id": "not-a-uuid"}),
        "/staff/order-timeline",
        404,
    ) == {"error": "order_not_found"}
    assert validate_response(
        ops_client.get(STAFF_TIMELINE_URL, {"order_id": str(uuid.uuid4())}),
        "/staff/order-timeline",
        404,
    ) == {"error": "order_not_found"}
    assert validate_response(
        ops_client.get(STAFF_TIMELINE_URL),
        "/staff/order-timeline",
        404,
    ) == {"error": "order_not_found"}


@pytest.mark.django_db
def test_legacy_console_html_and_csrf_guards_preserved():
    rest = _make_restaurant("os-leg-kitchen")
    cust = _make_user("os-leg-cust@example.test")
    driver_user = _make_user("os-leg-driver@example.test")
    order = _make_order(
        cust,
        rest,
        order_status="delivery_review",
        delivery_status="picked_up",
        payment_status="cash_due",
    )
    _attach_case(
        order,
        driver_user=driver_user,
        restaurant=rest,
        details="Legacy private note 1122",
    )

    ops_client, _, ops_grant = _platform_cookie_client("os-leg-ops@example.test", operations=True)
    html_list = ops_client.get(ORDERS_CONSOLE_URL)
    assert html_list.status_code == 302
    assert html_list["Location"] == "/admin/orders"
    assert {"private", "no-store"} <= {d.strip() for d in html_list["Cache-Control"].split(",")}
    assert "Accept" in html_list["Vary"] and "Cookie" in html_list["Vary"]

    html_tl = ops_client.get(f"{ORDERS_CONSOLE_URL}/{order.id}/timeline")
    assert html_tl.status_code == 302
    assert f"/admin/orders?order_id={order.id}" in html_tl["Location"]
    assert {"private", "no-store"} <= {d.strip() for d in html_tl["Cache-Control"].split(",")}

    # Support still gets redirect on timeline, and 403 on orders console
    sup_client, _, _ = _platform_cookie_client("os-leg-sup@example.test", support=True)
    assert sup_client.get(ORDERS_CONSOLE_URL).status_code == 403
    sup_tl = sup_client.get(f"{ORDERS_CONSOLE_URL}/{order.id}/timeline")
    assert sup_tl.status_code == 302
    assert f"/admin/orders?order_id={order.id}" in sup_tl["Location"]

    # CSRF enforced on legacy console mutations (cancel / authorize_cash)
    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.cookies = ops_client.cookies
    denied = csrf_client.post(
        ORDERS_CONSOLE_URL,
        {
            "grant_id": ops_grant.pk,
            "action": "cancel",
            "order_id": str(order.id),
            "reason": "Missing CSRF",
        },
    )
    assert denied.status_code == 403
