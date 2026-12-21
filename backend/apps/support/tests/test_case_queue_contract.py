"""OpenAPI contract, scope, MFA, CSRF, isolation, and order-linking tests for #148."""

import uuid
from datetime import timedelta
from decimal import Decimal

import pytest
from django.http import HttpResponse
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.core import _digest
from apps.accounts.models import Grant, LoginSession, OperatorEvent, User
from apps.catalog.models import Restaurant
from apps.catalog.tests.api.helpers import SPEC
from apps.orders.models import Order
from apps.support.finance_models import SupportRefundRequest
from apps.support.models import SupportCase, SupportCaseEvent, SupportMessage

QUEUE_URL = "/api/v1/staff/support-cases"
DETAIL_URL = "/api/v1/staff/support-cases/detail"
LINK_ORDER_URL = "/api/v1/staff/support-cases/link-order"
CUSTOMER_CASES_URL = "/api/v1/account/support/cases"
CSRF_URL = "/api/v1/auth/csrf"


def _check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema},
        format_checker=FormatChecker(),
    ).validate(payload)


def validate_response(response, path_key, method, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    cache_control = response.get("Cache-Control", "")
    assert {"private", "no-store"} <= {part.strip() for part in cache_control.split(",")}, cache_control
    definition = SPEC["paths"][path_key][method]["responses"][str(status)]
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
    token = f"cq-{user.pk}-{grant.pk}-{int(mfa_verified)}-{int(native)}-{uuid.uuid4().hex[:6]}"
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


def _make_customer(email):
    user = User.objects.create_user(email, "Customer-Secret-Password!", is_verified=True, language="en")
    grant = Grant.objects.create(user=user, role="customer", active=True)
    return user, grant


def _make_restaurant(slug="cq-bistro"):
    restaurant, _ = Restaurant.objects.get_or_create(
        slug=slug,
        defaults={
            "name_en": "CQ Bistro",
            "name_ar": "بيسترو",
            "description_en": "Desc",
            "description_ar": "وصف",
        },
    )
    return restaurant


def _make_order(customer, restaurant, *, suffix=None, total="25.00", order_status="delivered"):
    tag = suffix or uuid.uuid4().hex[:8].upper()
    return Order.objects.create(
        reference=f"BB-{tag[:8].upper()}",
        customer=customer,
        restaurant=restaurant,
        submission_key=f"cq-ord-{uuid.uuid4().hex[:12]}",
        request_fingerprint=uuid.uuid4().hex * 2,
        quote_digest=uuid.uuid4().hex * 2,
        payment_method="cash_on_delivery",
        order_status=order_status,
        delivery_status="delivered" if order_status == "delivered" else "pending",
        payment_status="cash_due",
        restaurant_name={"en": restaurant.name_en, "ar": restaurant.name_ar},
        restaurant_slug=restaurant.slug,
        lines=[],
        promotion={},
        destination={},
        fulfillment_mode="delivery",
        subtotal=Decimal(total),
        fee=Decimal("5.00"),
        discount=Decimal("0.00"),
        total=Decimal(total) + Decimal("5.00"),
        minimum_subtotal=Decimal("0.00"),
        currency="USD",
    )


def _make_case(
    customer,
    order,
    *,
    status=SupportCase.Status.OPEN,
    topic=SupportCase.Topic.MISSING_ITEM,
    priority=SupportCase.Priority.NORMAL,
    assigned_to=None,
    escalated_to="",
    escalation_reason="",
    subject="Case subject",
):
    case = SupportCase.objects.create(
        customer=customer,
        order=order,
        topic=topic,
        subject=subject,
        status=status,
        priority=priority,
        locale="en",
        assigned_to=assigned_to,
        escalated_to=escalated_to,
        escalation_reason=escalation_reason,
        submission_key=f"cq-case-{uuid.uuid4().hex[:12]}",
        request_fingerprint=uuid.uuid4().hex * 2,
    )
    SupportMessage.objects.create(
        case=case,
        author=customer,
        author_role=SupportMessage.AuthorRole.CUSTOMER,
        visibility=SupportMessage.Visibility.PUBLIC,
        body="Public customer inquiry",
    )
    SupportMessage.objects.create(
        case=case,
        author=assigned_to,
        author_role=SupportMessage.AuthorRole.SUPPORT,
        visibility=SupportMessage.Visibility.INTERNAL,
        body="SECRET-INTERNAL-NOTE-BODY",
    )
    SupportCaseEvent.objects.create(
        case=case,
        actor=customer,
        actor_role=SupportMessage.AuthorRole.CUSTOMER,
        event_type=SupportCaseEvent.EventType.CREATED,
        visibility=SupportCaseEvent.Visibility.PUBLIC,
        to_status=status,
    )
    return case


def _post_json(client, payload, *, url=LINK_ORDER_URL, **headers):
    return client.post(url, payload, content_type="application/json", **headers)


@pytest.mark.django_db
def test_support_case_endpoints_enforce_auth_mfa_role_scope_and_methods():
    restaurant = _make_restaurant("cq-auth")
    customer, cust_grant = _make_customer("cq-cust-auth@example.test")
    order_a = _make_order(customer, restaurant)
    order_b = _make_order(customer, restaurant)
    case = _make_case(customer, order_a)

    # Anonymous -> 401 on all 3 endpoints.
    anon = Client()
    assert validate_response(anon.get(QUEUE_URL), "/staff/support-cases", "get", 401) == {
        "error": "unauthorized"
    }
    assert validate_response(
        anon.get(DETAIL_URL, {"reference": case.reference}),
        "/staff/support-cases/detail",
        "get",
        401,
    ) == {"error": "unauthorized"}
    assert validate_response(
        _post_json(
            anon,
            {
                "grant_id": 1,
                "reference": case.reference,
                "revision": case.revision,
                "submission_key": "anon-link-1",
                "order_reference": order_b.reference,
            },
        ),
        "/staff/support-cases/link-order",
        "post",
        401,
    ) == {"error": "unauthorized"}

    # Customer grant -> 403 on all 3 endpoints.
    cust_client = _session_client(customer, cust_grant)
    assert validate_response(cust_client.get(QUEUE_URL), "/staff/support-cases", "get", 403) == {
        "error": "forbidden"
    }
    assert validate_response(
        cust_client.get(DETAIL_URL, {"reference": case.reference}),
        "/staff/support-cases/detail",
        "get",
        403,
    ) == {"error": "forbidden"}
    assert validate_response(
        _post_json(
            cust_client,
            {
                "grant_id": cust_grant.pk,
                "reference": case.reference,
                "revision": case.revision,
                "submission_key": "cust-link-1",
                "order_reference": order_b.reference,
            },
        ),
        "/staff/support-cases/link-order",
        "post",
        403,
    ) == {"error": "forbidden"}

    # Platform can_manage-only, operations-only, finance-only -> 403.
    for prefix, perms in (
        ("mgr", {"can_manage": True}),
        ("ops", {"operations": True}),
        ("fin", {"finance": True}),
    ):
        staff = User.objects.create_user(f"cq-{prefix}@example.test", "Sample-Password!", is_verified=True)
        grant = Grant.objects.create(user=staff, role="platform", **perms)
        client = _session_client(staff, grant)
        assert validate_response(client.get(QUEUE_URL), "/staff/support-cases", "get", 403) == {
            "error": "forbidden"
        }
        assert validate_response(
            client.get(DETAIL_URL, {"reference": case.reference}),
            "/staff/support-cases/detail",
            "get",
            403,
        ) == {"error": "forbidden"}
        assert validate_response(
            _post_json(
                client,
                {
                    "grant_id": grant.pk,
                    "reference": case.reference,
                    "revision": case.revision,
                    "submission_key": f"{prefix}-link-1",
                    "order_reference": order_b.reference,
                },
            ),
            "/staff/support-cases/link-order",
            "post",
            403,
        ) == {"error": "forbidden"}

    # Unverified MFA platform support -> 403.
    no_mfa = User.objects.create_user("cq-nomfa@example.test", "Sample-Password!", is_verified=True)
    no_mfa_grant = Grant.objects.create(user=no_mfa, role="platform", support=True)
    no_mfa_client = _session_client(no_mfa, no_mfa_grant, mfa_verified=False)
    assert validate_response(no_mfa_client.get(QUEUE_URL), "/staff/support-cases", "get", 403) == {
        "error": "forbidden"
    }

    # Native Bearer platform support -> 403 (browser-only endpoints).
    native_user = User.objects.create_user("cq-native@example.test", "Sample-Password!", is_verified=True)
    native_grant = Grant.objects.create(user=native_user, role="platform", support=True)
    native_client = _session_client(native_user, native_grant, native=True)
    assert validate_response(native_client.get(QUEUE_URL), "/staff/support-cases", "get", 403) == {
        "error": "forbidden"
    }
    assert validate_response(
        native_client.get(DETAIL_URL, {"reference": case.reference}),
        "/staff/support-cases/detail",
        "get",
        403,
    ) == {"error": "forbidden"}

    # Revoked support grant -> 401.
    revoked = User.objects.create_user("cq-revoked@example.test", "Sample-Password!", is_verified=True)
    revoked_grant = Grant.objects.create(user=revoked, role="platform", support=True)
    revoked_client = _session_client(revoked, revoked_grant, active=False)
    assert validate_response(revoked_client.get(QUEUE_URL), "/staff/support-cases", "get", 401) == {
        "error": "unauthorized"
    }

    # Wrong method checks -> 405.
    agent = User.objects.create_user("cq-agent-m@example.test", "Sample-Password!", is_verified=True)
    agent_grant = Grant.objects.create(user=agent, role="platform", support=True)
    agent_client = _session_client(agent, agent_grant)
    assert validate_response(agent_client.post(QUEUE_URL), "/staff/support-cases", "get", 405) == {
        "error": "method_not_allowed"
    }
    assert validate_response(
        agent_client.post(DETAIL_URL), "/staff/support-cases/detail", "get", 405
    ) == {"error": "method_not_allowed"}
    assert validate_response(
        agent_client.get(LINK_ORDER_URL), "/staff/support-cases/link-order", "post", 405
    ) == {"error": "method_not_allowed"}

    # Mismatched X-Identity-ID -> 401.
    assert validate_response(
        agent_client.get(QUEUE_URL, HTTP_X_IDENTITY_ID=str(agent.pk + 1)),
        "/staff/support-cases",
        "get",
        401,
    ) == {"error": "unauthorized"}


@pytest.mark.django_db
def test_support_cases_queue_filters_sorts_paginates_and_hides_internal_bodies():
    restaurant = _make_restaurant("cq-queue")
    agent = User.objects.create_user("cq-q-agent@example.test", "Sample-Password!", is_verified=True, language="en")
    grant = Grant.objects.create(user=agent, role="platform", support=True)
    client = _session_client(agent, grant)

    customer, _ = _make_customer("cq-q-cust@example.test")
    order_1 = _make_order(customer, restaurant)
    c_normal = _make_case(
        customer,
        order_1,
        status=SupportCase.Status.OPEN,
        topic=SupportCase.Topic.OTHER,
        priority=SupportCase.Priority.NORMAL,
    )
    c_urgent = _make_case(
        customer,
        order_1,
        status=SupportCase.Status.ESCALATED,
        topic=SupportCase.Topic.DELIVERY_ISSUE,
        priority=SupportCase.Priority.URGENT,
        assigned_to=agent,
        escalated_to=SupportCase.EscalationTarget.OPERATIONS,
        escalation_reason="SECRET-ESC-REASON",
    )

    page = validate_response(client.get(QUEUE_URL), "/staff/support-cases", "get", 200)
    assert page["page"] == 1
    assert page["page_size"] == 25
    assert page["total_count"] == 2
    serialized = str(page)
    assert "SECRET-INTERNAL-NOTE-BODY" not in serialized
    assert "SECRET-ESC-REASON" not in serialized
    assert "cq-q-cust@example.test" not in serialized

    # Sort priority_desc puts urgent first.
    by_prio = validate_response(
        client.get(QUEUE_URL, {"sort": "priority_desc"}),
        "/staff/support-cases",
        "get",
        200,
    )
    assert [row["reference"] for row in by_prio["items"]] == [c_urgent.reference, c_normal.reference]

    # Filters: assignment, escalated, status, topic, priority, exact ref q.
    filtered = validate_response(
        client.get(
            QUEUE_URL,
            {
                "assignment": "mine",
                "escalated": "1",
                "status": "escalated",
                "topic": "delivery_issue",
                "priority": "urgent",
            },
        ),
        "/staff/support-cases",
        "get",
        200,
    )
    assert [row["reference"] for row in filtered["items"]] == [c_urgent.reference]

    unassigned = validate_response(
        client.get(QUEUE_URL, {"assignment": "unassigned"}),
        "/staff/support-cases",
        "get",
        200,
    )
    assert [row["reference"] for row in unassigned["items"]] == [c_normal.reference]

    exact = validate_response(
        client.get(QUEUE_URL, {"q": c_normal.reference.lower()}),
        "/staff/support-cases",
        "get",
        200,
    )
    assert [row["reference"] for row in exact["items"]] == [c_normal.reference]

    # Invalid reference search returns empty page (parity with legacy console).
    empty = validate_response(
        client.get(QUEUE_URL, {"q": "not-a-case"}),
        "/staff/support-cases",
        "get",
        200,
    )
    assert empty["items"] == []
    assert empty["total_count"] == 0

    # Pagination bounds.
    p1 = validate_response(
        client.get(QUEUE_URL, {"page_size": "1", "page": "1", "sort": "created_asc"}),
        "/staff/support-cases",
        "get",
        200,
    )
    assert p1["total_pages"] == 2
    assert p1["has_next"] is True
    assert p1["has_previous"] is False
    assert p1["items"][0]["reference"] == c_normal.reference

    # Invalid query params -> 400.
    for params, expected in (
        ({"status": "bogus"}, "invalid_status"),
        ({"assignment": "bogus"}, "invalid_assignment"),
        ({"topic": "bogus"}, "invalid_topic"),
        ({"escalated": "yes"}, "invalid_escalated"),
        ({"priority": "critical"}, "invalid_priority"),
        ({"sort": "random"}, "invalid_sort"),
        ({"page": "0"}, "invalid_page"),
        ({"page_size": "51"}, "invalid_page_size"),
        ({"extra": "1"}, "invalid_query"),
    ):
        assert validate_response(
            client.get(QUEUE_URL, params), "/staff/support-cases", "get", 400
        ) == {"error": expected}


@pytest.mark.django_db
def test_support_case_link_order_enforces_csrf_scope_idempotency_and_protects_internal_details():
    restaurant = _make_restaurant("cq-link")
    agent_a = User.objects.create_user("cq-link-a@example.test", "Sample-Password!", is_verified=True, language="en")
    grant_a = Grant.objects.create(user=agent_a, role="platform", support=True)
    agent_b = User.objects.create_user("cq-link-b@example.test", "Sample-Password!", is_verified=True, language="en")
    grant_b = Grant.objects.create(user=agent_b, role="platform", support=True)

    customer, cust_grant = _make_customer("cq-link-cust@example.test")
    other_customer, _ = _make_customer("cq-link-other@example.test")
    order_1 = _make_order(customer, restaurant, suffix="ORD10001")
    order_2 = _make_order(customer, restaurant, suffix="ORD20002")
    unrelated_order = _make_order(other_customer, restaurant, suffix="OTHR9999")

    case = _make_case(
        customer,
        order_1,
        assigned_to=agent_a,
        escalation_reason="SECRET-ESC-RATIONALE",
    )

    # CSRF enforced on cookie session POST.
    csrf_client = _session_client(agent_a, grant_a, enforce_csrf=True)
    link_body = {
        "grant_id": grant_a.pk,
        "reference": case.reference,
        "revision": case.revision,
        "submission_key": "link-key-1",
        "order_reference": order_2.reference,
        "reason": "SECRET-LINK-RATIONALE",
    }
    assert _post_json(csrf_client, link_body).status_code == 403
    csrf_token = csrf_client.get(CSRF_URL).json()["csrfToken"]

    # Unrelated customer order is rejected 403 without leaking order details.
    unrelated_resp = _post_json(
        csrf_client,
        {
            "grant_id": grant_a.pk,
            "reference": case.reference,
            "revision": case.revision,
            "submission_key": "link-unrelated-1",
            "order_reference": unrelated_order.reference,
        },
        HTTP_X_CSRFTOKEN=csrf_token,
        HTTP_X_IDENTITY_ID=str(agent_a.pk),
    )
    assert validate_response(
        unrelated_resp, "/staff/support-cases/link-order", "post", 403
    ) == {"error": "order_not_permitted"}
    assert unrelated_order.reference not in unrelated_resp.content.decode()
    assert str(other_customer.pk) not in unrelated_resp.content.decode()

    # Unknown order -> 404.
    assert validate_response(
        _post_json(
            csrf_client,
            {
                "grant_id": grant_a.pk,
                "reference": case.reference,
                "revision": case.revision,
                "submission_key": "link-missing-1",
                "order_reference": "BB-DEADBEEF",
            },
            HTTP_X_CSRFTOKEN=csrf_token,
        ),
        "/staff/support-cases/link-order",
        "post",
        404,
    ) == {"error": "order_not_found"}

    # Already-linked order -> 409.
    assert validate_response(
        _post_json(
            csrf_client,
            {
                "grant_id": grant_a.pk,
                "reference": case.reference,
                "revision": case.revision,
                "submission_key": "link-same-1",
                "order_reference": order_1.reference,
            },
            HTTP_X_CSRFTOKEN=csrf_token,
        ),
        "/staff/support-cases/link-order",
        "post",
        409,
    ) == {"error": "already_linked"}

    for state in SupportCase.Status.values:
        if state == SupportCase.Status.OPEN:
            continue
        SupportCase.objects.filter(pk=case.pk).update(status=state)
        assert not csrf_client.get(DETAIL_URL, {"reference": case.reference}).json()["can_link_order"]
        rejected = _post_json(csrf_client, link_body, HTTP_X_CSRFTOKEN=csrf_token)
        assert rejected.status_code == 409
        assert SupportCase.objects.get(pk=case.pk).order_id == order_1.pk
    SupportCase.objects.filter(pk=case.pk).update(status=SupportCase.Status.OPEN)

    # Valid link succeeds and persists internal event + OperatorEvent.
    linked = validate_response(
        _post_json(
            csrf_client,
            link_body,
            HTTP_X_CSRFTOKEN=csrf_token,
            HTTP_X_IDENTITY_ID=str(agent_a.pk),
        ),
        "/staff/support-cases/link-order",
        "post",
        200,
    )
    assert linked["replayed"] is False
    assert linked["order"]["reference"] == order_2.reference
    assert linked["revision"] == case.revision + 1
    assert any(
        ev["visibility"] == "internal"
        and ev["internal_note"] == "SECRET-LINK-RATIONALE"
        and ev["metadata"].get("order_reference") == order_2.reference
        for ev in linked["events"]
    )
    assert {o["reference"] for o in linked["permitted_orders"]} == {order_1.reference, order_2.reference}
    assert unrelated_order.reference not in {o["reference"] for o in linked["permitted_orders"]}

    # Idempotent replay with same submission_key returns 200 replayed=True.
    replayed = validate_response(
        _post_json(
            csrf_client,
            link_body,
            HTTP_X_CSRFTOKEN=csrf_token,
        ),
        "/staff/support-cases/link-order",
        "post",
        200,
    )
    assert replayed["replayed"] is True
    assert replayed["order"]["reference"] == order_2.reference

    # Same submission_key with different payload -> 409 conflict.
    assert validate_response(
        _post_json(
            csrf_client,
            {**link_body, "reason": "different reason"},
            HTTP_X_CSRFTOKEN=csrf_token,
        ),
        "/staff/support-cases/link-order",
        "post",
        409,
    ) == {"error": "conflict"}

    # Second authorized session sees persisted order association.
    client_b = _session_client(agent_b, grant_b)
    detail_b = validate_response(
        client_b.get(DETAIL_URL, {"reference": case.reference}),
        "/staff/support-cases/detail",
        "get",
        200,
    )
    assert detail_b["order"]["reference"] == order_2.reference
    assert detail_b["revision"] == case.revision + 1

    # Customer endpoint never exposes internal notes, escalation rationale, or link-order internal event.
    cust_client = _session_client(customer, cust_grant)
    cust_detail = cust_client.get(CUSTOMER_CASES_URL, {"reference": case.reference}).json()
    cust_text = str(cust_detail)
    assert "SECRET-INTERNAL-NOTE-BODY" not in cust_text
    assert "SECRET-ESC-RATIONALE" not in cust_text
    assert "SECRET-LINK-RATIONALE" not in cust_text
    assert "link_order" not in cust_text
    assert "cq-link-a@example.test" not in cust_text

    # Audit log recorded both the 403 denial and the 200 success without leaking secrets.
    audit_rows = list(OperatorEvent.objects.filter(action="support_case_link_order").order_by("id"))
    assert [row.status for row in audit_rows] == [403, 200]
    assert "SECRET-LINK-RATIONALE" not in f"{audit_rows[1].before}{audit_rows[1].after}{audit_rows[1].reason}"

    # Refund request locks order re-linking -> 409 order_link_locked.
    SupportRefundRequest.objects.create(
        case=case,
        order=order_2,
        requested_by=agent_a,
        payment_method="cash_on_delivery",
        claim=f"cq-claim-{uuid.uuid4().hex[:8]}",
        amount=Decimal("5.00"),
        currency="USD",
        rationale="Refund lock test",
        order_reason="Order lock",
        submission_key=f"cq-ref-{uuid.uuid4().hex[:8]}",
        escalation_key=f"cq-esc-{uuid.uuid4().hex[:8]}",
        request_fingerprint=uuid.uuid4().hex * 2,
    )
    locked_detail = validate_response(
        client_b.get(DETAIL_URL, {"reference": case.reference}),
        "/staff/support-cases/detail",
        "get",
        200,
    )
    assert locked_detail["order_link_locked"] is True
    assert locked_detail["can_link_order"] is False
    assert validate_response(
        _post_json(
            csrf_client,
            {
                "grant_id": grant_a.pk,
                "reference": case.reference,
                "revision": locked_detail["revision"],
                "submission_key": "link-locked-1",
                "order_reference": order_1.reference,
            },
            HTTP_X_CSRFTOKEN=csrf_token,
        ),
        "/staff/support-cases/link-order",
        "post",
        409,
    ) == {"error": "order_link_locked"}


def test_support_case_contract_rejects_html_substitution():
    with pytest.raises(AssertionError, match="text/html"):
        validate_response(HttpResponse("<html>Support</html>"), "/staff/support-cases", "get", 200)
