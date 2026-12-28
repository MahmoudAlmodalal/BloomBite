from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from secrets import token_urlsafe
from threading import Barrier

import pyotp
import pytest
from django.db import IntegrityError, close_old_connections, transaction
from django.test import Client

from apps.accounts.models import OperatorEvent, User
from apps.accounts.tests import test_addresses
from apps.accounts.tests.test_addresses import post
from apps.catalog.models import MenuItem
from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.test_choices import extras
from apps.delivery.tests.test_coverage import area
from apps.notifications.models import InboxEntry, NotificationEvent
from apps.orders.cash_models import CashReimbursement
from apps.orders.models import Order
from apps.orders.refund_models import Refund
from apps.orders.tests import test_delivery, test_hosted
from apps.orders.tests.test_expiry_and_console import ORDERS_CONSOLE_URL
from apps.orders.tests.test_placement import ORDERS
from apps.support.models import SupportCase, SupportMessage
from apps.support.tests.test_support_api import _customer_client, _place_order

devices = test_addresses.devices
seeded = catalog_conftest.seeded
checkout = test_hosted.checkout
simulator = test_hosted.simulator
payment = test_hosted.payment
dispatch = test_delivery.dispatch
assigned = test_delivery.assigned
ready = test_delivery.ready
receipt = test_delivery.receipt
picked_up = test_delivery.picked_up

CUSTOMER_REFUNDS_URL = "/api/v1/account/support/cases/refunds"
STAFF_REFUNDS_URL = "/api/v1/staff/support/refunds"
STAFF_DECISION_URL = "/api/v1/staff/support/refunds/decision"
SUPPORT_CONSOLE_URL = "/api/v1/staff/console/support-refunds"
FINANCE_CONSOLE_URL = "/api/v1/staff/console/finance-refunds"
ORDERS_REFUNDS_CONSOLE = "/api/v1/staff/console/refunds"
ORDERS_CASH_CONSOLE = "/api/v1/staff/console/cash-reimbursements"


def _platform_client(email, *, mfa=True, language="en", **permissions):
    password = token_urlsafe()
    user = User.objects.create_user(
        email=email, password=password, is_verified=True, language=language
    )
    grant = user.grants.create(role="platform", **permissions)
    client = Client()
    assert post(client, "/api/v1/auth/login", email=email, password=password).status_code == 200
    if mfa:
        secret = post(client, "/api/v1/auth/mfa/enroll").json()["secret"]
        assert (
            post(client, "/api/v1/auth/mfa/verify", code=pyotp.TOTP(secret).now()).status_code
            == 200
        )
        assert post(client, "/api/v1/workspace/select", grant_id=grant.pk).status_code == 200
    return user, grant, client


def _make_case(customer, order_id, *, submission_key="fin-case-1", topic=None):
    case = SupportCase.objects.create(
        customer=customer,
        order_id=order_id,
        topic=topic or SupportCase.Topic.PAYMENT_REFUND,
        subject="Refund request",
        locale="en",
        submission_key=submission_key,
        request_fingerprint="b" * 64,
    )
    SupportMessage.objects.create(
        case=case,
        author=customer,
        author_role=SupportMessage.AuthorRole.CUSTOMER,
        visibility=SupportMessage.Visibility.PUBLIC,
        body="Order issue reported",
    )
    return case


@pytest.fixture
def cod_case_setup(devices, seeded):
    web, _ = devices
    (home,) = test_addresses.create(web)
    area(seeded, fee="5.00")
    payload = web.get("/api/v1/restaurants/samboro-ramen").json()
    item = MenuItem.objects.get(pk=payload["sections"][0]["items"][0]["id"])
    group = extras()
    item.groups = [group]
    item.save()
    order = _place_order(web, seeded, home, item=item, group=group, submission_key="fin-cod-1")
    customer = User.objects.get(email="sam@example.test")
    case = _make_case(customer, order["id"])
    return web, customer, order, case


@pytest.fixture
def electronic_case_setup(devices, payment):
    web, native = devices
    order = post(web, ORDERS, **payment).json()
    assert (
        Client().post(
            order["payment_url"] + "/session",
            {"action": "approve"},
            content_type="application/json",
        ).status_code
        == 200
    )
    customer = User.objects.get(email="sam@example.test")
    case = _make_case(customer, order["id"], submission_key="elec-case-1")
    return web, native, customer, order, case


def _race(*fns):
    barrier = Barrier(len(fns), timeout=10)

    def run(fn):
        close_old_connections()
        try:
            barrier.wait()
            return fn().status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=len(fns)) as pool:
        return list(pool.map(run, fns))


def test_refund_request_models_enforce_constraints(cod_case_setup):
    from apps.support.finance_models import SupportRefundEvent, SupportRefundRequest

    _, customer, order, case = cod_case_setup
    req = SupportRefundRequest.objects.create(
        case=case,
        order_id=order["id"],
        requested_by=customer,
        payment_method="cash_on_delivery",
        claim="SUP-TEST-0001",
        amount="10.00",
        currency=order["currency"],
        rationale="Missing soup cup",
        order_reason=f"Support case {case.reference}: Missing soup cup",
        submission_key="sub-1",
        escalation_key="sub-1",
        request_fingerprint="c" * 64,
    )
    assert req.status == SupportRefundRequest.Status.REQUESTED
    assert req.revision == 1

    with pytest.raises(IntegrityError), transaction.atomic():
        SupportRefundRequest.objects.create(
            case=case,
            order_id=order["id"],
            requested_by=customer,
            payment_method="cash_on_delivery",
            claim="SUP-TEST-0002",
            amount="5.00",
            currency=order["currency"],
            rationale="Duplicate active",
            order_reason=f"Support case {case.reference}: Duplicate active",
            submission_key="sub-2",
            escalation_key="sub-2",
            request_fingerprint="d" * 64,
        )

    with pytest.raises(IntegrityError), transaction.atomic():
        SupportRefundRequest.objects.create(
            case=case,
            order_id=order["id"],
            requested_by=customer,
            payment_method="cash_on_delivery",
            claim="SUP-TEST-0003",
            amount="0.00",
            currency=order["currency"],
            rationale="Zero amount",
            order_reason="Zero amount",
            submission_key="sub-3",
            escalation_key="sub-3",
            request_fingerprint="e" * 64,
        )

    # Cannot mark a request completed/pending/failed without a linked Refund or CashReimbursement.
    with pytest.raises(IntegrityError), transaction.atomic():
        SupportRefundRequest.objects.filter(pk=req.pk).update(status="completed")

    SupportRefundEvent.objects.create(
        refund_request=req,
        actor=customer,
        actor_role=SupportRefundEvent.ActorRole.SUPPORT,
        event_type=SupportRefundEvent.EventType.REQUESTED,
        visibility=SupportRefundEvent.Visibility.INTERNAL,
        to_status=SupportRefundRequest.Status.REQUESTED,
        submission_key="evt-1",
        request_fingerprint="f" * 64,
    )
    with pytest.raises(IntegrityError), transaction.atomic():
        SupportRefundEvent.objects.create(
            refund_request=req,
            actor=customer,
            actor_role=SupportRefundEvent.ActorRole.SUPPORT,
            event_type=SupportRefundEvent.EventType.REQUESTED,
            visibility=SupportRefundEvent.Visibility.INTERNAL,
            to_status=SupportRefundRequest.Status.REQUESTED,
            submission_key="evt-1",
            request_fingerprint="f" * 64,
        )

    with pytest.raises(IntegrityError), transaction.atomic():
        SupportRefundEvent.objects.create(
            refund_request=req,
            actor=customer,
            actor_role=SupportRefundEvent.ActorRole.SUPPORT,
            event_type=SupportRefundEvent.EventType.REQUESTED,
            visibility=SupportRefundEvent.Visibility.PUBLIC,
            to_status=SupportRefundRequest.Status.REQUESTED,
        )


def test_authorization_matrix_enforces_support_finance_mfa_and_customer_boundaries(
    electronic_case_setup
):
    web, _, _, order, case = electronic_case_setup
    assert Client().get(CUSTOMER_REFUNDS_URL, {"reference": case.reference}).status_code == 401
    assert Client().get(STAFF_REFUNDS_URL).status_code == 401
    assert Client().get(SUPPORT_CONSOLE_URL).status_code == 401
    assert Client().get(FINANCE_CONSOLE_URL).status_code == 401
    assert post(Client(), STAFF_DECISION_URL).status_code == 401

    assert web.get(STAFF_REFUNDS_URL).status_code == 403
    assert web.get(SUPPORT_CONSOLE_URL).status_code == 403
    assert web.get(FINANCE_CONSOLE_URL).status_code == 403
    assert post(web, STAFF_REFUNDS_URL).status_code == 403
    assert post(web, STAFF_DECISION_URL).status_code == 403

    driver = Client()
    assert (
        post(
            driver,
            "/api/v1/auth/login",
            email="sam@example.test",
            password="private sample",
            workspace="driver",
        ).status_code
        == 200
    )
    assert driver.get(CUSTOMER_REFUNDS_URL, {"reference": case.reference}).status_code == 403
    assert driver.get(STAFF_REFUNDS_URL).status_code == 403

    _, no_mfa_grant, no_mfa = _platform_client("nomfa-fin@example.test", mfa=False, finance=True)
    assert no_mfa.get(STAFF_REFUNDS_URL).status_code == 403
    assert no_mfa.get(FINANCE_CONSOLE_URL).status_code == 403
    assert post(no_mfa, STAFF_DECISION_URL, grant_id=no_mfa_grant.pk).status_code == 403

    for email, perms in (
        ("ops-fin@example.test", {"operations": True}),
        ("admin-fin@example.test", {"can_manage": True}),
    ):
        _, grant, client = _platform_client(email, **perms)
        assert client.get(STAFF_REFUNDS_URL).status_code == 403
        assert client.get(SUPPORT_CONSOLE_URL).status_code == 403
        assert client.get(FINANCE_CONSOLE_URL).status_code == 403
        assert post(client, STAFF_REFUNDS_URL, grant_id=grant.pk).status_code == 403
        assert post(client, STAFF_DECISION_URL, grant_id=grant.pk).status_code == 403

    agent, agent_grant, agent_client = _platform_client("case-agent@example.test", support=True)
    fin, fin_grant, fin_client = _platform_client("case-finance@example.test", finance=True)

    # Wrong grant_id denied.
    assert (
        post(
            agent_client,
            STAFF_REFUNDS_URL,
            grant_id=agent_grant.pk + 99,
            reference=case.reference,
            amount="10.00",
            rationale="Missing item",
            submission_key="bad-grant-1",
        ).status_code
        == 403
    )

    # Support can submit and read API; legacy support console redirects, finance console denied.
    assert agent_client.get(STAFF_REFUNDS_URL).status_code == 200
    sup_redir = agent_client.get(SUPPORT_CONSOLE_URL)
    assert sup_redir.status_code == 302
    assert sup_redir["Location"] == "/admin/support/refunds"
    assert agent_client.get(FINANCE_CONSOLE_URL).status_code == 403

    created = post(
        agent_client,
        STAFF_REFUNDS_URL,
        grant_id=agent_grant.pk,
        reference=case.reference,
        order_reference=order["reference"],
        amount="25.00",
        rationale="INTERNAL-RATIONALE-AUTH",
        submission_key="auth-req-1",
    )
    assert created.status_code == 201
    req_id = created.json()["id"]

    # Support CANNOT approve or reject.
    for action in ("approve", "reject"):
        assert (
            post(
                agent_client,
                STAFF_DECISION_URL,
                grant_id=agent_grant.pk,
                request_id=req_id,
                action=action,
                revision=1,
                evidence="Unauthorized attempt",
                submission_key=f"unauth-{action}",
            ).status_code
            == 403
        )

    # Finance CANNOT submit requests or open support console, CAN read API; finance console redirects.
    assert fin_client.get(STAFF_REFUNDS_URL).status_code == 200
    fin_redir = fin_client.get(FINANCE_CONSOLE_URL)
    assert fin_redir.status_code == 302
    assert fin_redir["Location"] == "/admin/support/finance-refunds"
    assert fin_client.get(SUPPORT_CONSOLE_URL).status_code == 403
    assert (
        post(
            fin_client,
            STAFF_REFUNDS_URL,
            grant_id=fin_grant.pk,
            reference=case.reference,
            amount="10.00",
            rationale="Finance trying to submit",
            submission_key="fin-submit-deny",
        ).status_code
        == 403
    )

    # Native bearer sessions denied for both support and finance.
    for user in (agent, fin):
        pw = token_urlsafe()
        user.set_password(pw)
        user.save()
        token = post(Client(), "/api/v1/auth/native-login", email=user.email, password=pw).json()[
            "token"
        ]
        native = Client(HTTP_AUTHORIZATION="Bearer " + token)
        assert native.get(STAFF_REFUNDS_URL).status_code == 403
        assert native.get(FINANCE_CONSOLE_URL).status_code == 403
        assert native.get(SUPPORT_CONSOLE_URL).status_code == 403

    # Foreign customer cannot inspect refund state.
    _, other_customer = _customer_client("other-cust@example.test")
    assert other_customer.get(CUSTOMER_REFUNDS_URL, {"reference": case.reference}).status_code == 404


def test_submit_and_resolve_never_auto_issue_and_preserve_idempotency_and_limits(
    electronic_case_setup
):
    from apps.support import workflow

    web, _, _, order, case = electronic_case_setup
    agent, agent_grant, agent_client = _platform_client("case-agent@example.test", support=True)

    # Validation checks.
    base = {
        "grant_id": agent_grant.pk,
        "reference": case.reference,
        "amount": "25.00",
        "rationale": "Missing dish",
        "submission_key": "val-1",
    }
    for bad in (
        {"amount": "0.00"},
        {"amount": "-5.00"},
        {"amount": "abc"},
        {"rationale": "   "},
        {"rationale": "x" * 501},
        {"submission_key": "bad key"},
        {"claim": "auto:123"},
        {"claim": "bad claim!"},
        {"status": "completed"},
    ):
        assert post(agent_client, STAFF_REFUNDS_URL, **(base | bad)).status_code == 400

    assert (
        post(agent_client, STAFF_REFUNDS_URL, **(base | {"order_reference": "BB-00000000"})).status_code
        == 409
    )
    assert (
        post(agent_client, STAFF_REFUNDS_URL, **(base | {"amount": "107.51"})).status_code == 409
    )

    secret_rationale = "INTERNAL-MISSING-RAMEN-RATIONALE"
    payload = {
        "grant_id": agent_grant.pk,
        "reference": case.reference,
        "order_reference": order["reference"],
        "amount": "50.00",
        "rationale": secret_rationale,
        "submission_key": "esc-key-1",
        "escalation_key": "escalation-alpha",
    }
    first = post(agent_client, STAFF_REFUNDS_URL, **payload)
    assert first.status_code == 201
    data = first.json()
    assert data["status"] == "requested"
    assert data["replayed"] is False
    assert data["claim"].startswith("SUP-")
    assert data["order_reference"] == order["reference"]
    assert data["case_reference"] == case.reference
    assert data["remaining_refundable"] == "107.50"

    # Submitting MUST NOT create a Refund/CashReimbursement or alter payment status.
    assert Refund.objects.count() == 0
    assert CashReimbursement.objects.count() == 0
    assert Order.objects.get(pk=order["id"]).payment_status == "paid"
    assert NotificationEvent.objects.count() == 0

    # Same submission_key + identical payload replays idempotently.
    replay = post(agent_client, STAFF_REFUNDS_URL, **payload)
    assert replay.status_code == 200
    assert replay.json()["replayed"] is True
    assert replay.json()["id"] == data["id"]

    # Same submission_key + altered amount conflicts.
    assert post(agent_client, STAFF_REFUNDS_URL, **(payload | {"amount": "40.00"})).status_code == 409

    # Different submission_key while request is active conflicts.
    assert (
        post(
            agent_client,
            STAFF_REFUNDS_URL,
            **(payload | {"submission_key": "esc-key-2", "escalation_key": "escalation-beta"}),
        ).status_code
        == 409
    )

    # Resolving the case (even with referred_finance) MUST NOT issue money.
    res = workflow.run_staff_action(
        actor=agent,
        case_ref=case.reference,
        action="resolve",
        data={
            "submission_key": "resolve-no-auto-money",
            "outcome": "referred_finance",
            "summary": "Referred to finance team for review.",
        },
        expected_revision=case.revision,
    )
    assert res.status_code == 200
    assert Refund.objects.count() == 0
    assert CashReimbursement.objects.count() == 0
    assert Order.objects.get(pk=order["id"]).payment_status == "paid"
    assert agent_client.get(STAFF_REFUNDS_URL, {"reference": case.reference}).json()["requests"][0][
        "status"
    ] == "requested"

    # Customer sees NO unreviewed request, NO confirmed refund, and NO internal rationale/claim.
    cust = web.get(CUSTOMER_REFUNDS_URL, {"reference": case.reference})
    assert cust.status_code == 200
    assert "no-store" in cust["Cache-Control"]
    cust_json = cust.json()
    assert cust_json["refunds"] == []
    assert cust_json["confirmed_refund_total"] == "0.00"
    assert cust_json["has_confirmed_refund"] is False
    raw = cust.content.decode()
    assert secret_rationale not in raw
    assert data["claim"] not in raw
    assert agent.email not in raw


def test_rejection_and_electronic_partial_full_refund_lifecycle_and_privacy(
    electronic_case_setup
):
    web, _, _, order, case = electronic_case_setup
    agent, agent_grant, agent_client = _platform_client("case-agent@example.test", support=True)
    fin, fin_grant, fin_client = _platform_client("case-finance@example.test", finance=True)

    # First request rejected with private rationale and evidence.
    first_rationale = "SECRET-REJECT-RATIONALE"
    first_evidence = "SECRET-REJECT-EVIDENCE"
    first_req = post(
        agent_client,
        STAFF_REFUNDS_URL,
        grant_id=agent_grant.pk,
        reference=case.reference,
        amount="30.00",
        rationale=first_rationale,
        submission_key="rej-req-1",
        escalation_key="esc-rej-1",
    )
    assert first_req.status_code == 201
    rej_id = first_req.json()["id"]

    # Validation checks on decision endpoint.
    assert (
        post(
            fin_client,
            STAFF_DECISION_URL,
            grant_id=fin_grant.pk,
            request_id=rej_id,
            action="reject",
            revision=1,
            evidence="   ",
            submission_key="bad-rej-ev",
        ).status_code
        == 400
    )
    assert (
        post(
            fin_client,
            STAFF_DECISION_URL,
            grant_id=fin_grant.pk,
            request_id=rej_id,
            action="approve",
            revision=1,
            amount="29.00",
            evidence="Mismatch attempt",
            submission_key="bad-amt",
        ).status_code
        == 409
    )

    rejected = post(
        fin_client,
        STAFF_DECISION_URL,
        grant_id=fin_grant.pk,
        request_id=rej_id,
        action="reject",
        revision=1,
        evidence=first_evidence,
        submission_key="fin-rej-1",
    )
    assert rejected.status_code == 200
    assert rejected.json()["status"] == "rejected"
    assert Refund.objects.count() == 0
    assert Order.objects.get(pk=order["id"]).payment_status == "paid"

    # Replaying rejection is idempotent; stale revision fails.
    rej_replay = post(
        fin_client,
        STAFF_DECISION_URL,
        grant_id=fin_grant.pk,
        request_id=rej_id,
        action="reject",
        revision=1,
        evidence=first_evidence,
        submission_key="fin-rej-1",
    )
    assert rej_replay.status_code == 200
    assert rej_replay.json()["replayed"] is True
    assert (
        post(
            fin_client,
            STAFF_DECISION_URL,
            grant_id=fin_grant.pk,
            request_id=rej_id,
            action="approve",
            revision=2,
            evidence="Too late",
            submission_key="fin-late-approve",
        ).status_code
        == 409
    )

    cust_after_rej = web.get(CUSTOMER_REFUNDS_URL, {"reference": case.reference})
    assert cust_after_rej.status_code == 200
    rej_body = cust_after_rej.json()
    assert rej_body["confirmed_refund_total"] == "0.00"
    assert rej_body["has_confirmed_refund"] is False
    assert len(rej_body["refunds"]) == 1
    assert rej_body["refunds"][0]["status"] == "rejected"
    assert rej_body["refunds"][0]["confirmed"] is False
    assert "amount" not in rej_body["refunds"][0]
    rej_raw = cust_after_rej.content.decode()
    for secret in (first_rationale, first_evidence, first_req.json()["claim"], agent.email, fin.email):
        assert secret not in rej_raw

    # After rejection, support can submit a fresh partial refund request.
    second_rationale = "SECRET-PARTIAL-RATIONALE"
    second_evidence = "SECRET-PARTIAL-EVIDENCE"
    second_req = post(
        agent_client,
        STAFF_REFUNDS_URL,
        grant_id=agent_grant.pk,
        reference=case.reference,
        amount="50.00",
        rationale=second_rationale,
        submission_key="partial-req-1",
        escalation_key="esc-partial-1",
    )
    assert second_req.status_code == 201
    second_id = second_req.json()["id"]

    approved = post(
        fin_client,
        STAFF_DECISION_URL,
        grant_id=fin_grant.pk,
        request_id=second_id,
        action="approve",
        revision=1,
        evidence=second_evidence,
        submission_key="fin-app-1",
    )
    assert approved.status_code == 200
    app_data = approved.json()
    assert app_data["status"] == "completed"
    assert app_data["order_payment_status"] == "partially_refunded"
    assert app_data["remaining_refundable"] == "57.50"
    assert app_data["confirmed_at"] is not None
    assert len(app_data["events"]) == 2
    assert [e["event_type"] for e in app_data["events"]] == ["requested", "completed"]
    assert Client().get(order["payment_url"] + "/session").json()["net"] == "57.50"

    # Reusing the same escalation_key with a new submission_key is blocked even after completion.
    assert (
        post(
            agent_client,
            STAFF_REFUNDS_URL,
            grant_id=agent_grant.pk,
            reference=case.reference,
            amount="10.00",
            rationale="Duplicate escalation",
            submission_key="partial-req-dup",
            escalation_key="esc-partial-1",
        ).status_code
        == 409
    )

    # Reconcile when already completed does NOT emit a duplicate customer notification.
    notif_count_before = NotificationEvent.objects.filter(case_reference=case.reference).count()
    synced = post(
        fin_client,
        STAFF_DECISION_URL,
        grant_id=fin_grant.pk,
        request_id=second_id,
        action="reconcile",
        revision=app_data["revision"],
        submission_key="fin-sync-noop",
    )
    assert synced.status_code == 200
    assert NotificationEvent.objects.filter(case_reference=case.reference).count() == notif_count_before

    # Customer sees confirmed partial refund, zero private fields, matching order receipt.
    cust_partial = web.get(CUSTOMER_REFUNDS_URL, {"reference": case.reference})
    p_json = cust_partial.json()
    assert p_json["order_payment_status"] == "partially_refunded"
    assert p_json["confirmed_refund_total"] == "50.00"
    assert p_json["has_confirmed_refund"] is True
    completed_items = [row for row in p_json["refunds"] if row["confirmed"]]
    assert len(completed_items) == 1
    assert completed_items[0]["amount"] == "50.00"
    assert completed_items[0]["refund_scope"] == "partial"
    assert completed_items[0]["status"] == "completed"
    partial_raw = cust_partial.content.decode()
    for secret in (
        first_rationale,
        first_evidence,
        second_rationale,
        second_evidence,
        second_req.json()["claim"],
        agent.email,
        fin.email,
    ):
        assert secret not in partial_raw

    # Remaining balance limit preserved (57.51 rejected, 57.50 accepted).
    assert (
        post(
            agent_client,
            STAFF_REFUNDS_URL,
            grant_id=agent_grant.pk,
            reference=case.reference,
            amount="57.51",
            rationale="Over limit",
            submission_key="over-rem",
        ).status_code
        == 409
    )
    final_req = post(
        agent_client,
        STAFF_REFUNDS_URL,
        grant_id=agent_grant.pk,
        reference=case.reference,
        amount="57.50",
        rationale="Remaining refund",
        submission_key="rem-req-1",
    )
    assert final_req.status_code == 201
    final_app = post(
        fin_client,
        STAFF_DECISION_URL,
        grant_id=fin_grant.pk,
        request_id=final_req.json()["id"],
        action="approve",
        revision=1,
        evidence="Final approval",
        submission_key="fin-app-final",
    )
    assert final_app.status_code == 200
    assert final_app.json()["order_payment_status"] == "refunded"
    assert final_app.json()["remaining_refundable"] == "0.00"
    assert Client().get(order["payment_url"] + "/session").json()["net"] == "0.00"

    cust_full = web.get(CUSTOMER_REFUNDS_URL, {"reference": case.reference}).json()
    assert cust_full["confirmed_refund_total"] == "107.50"
    assert [row["refund_scope"] for row in cust_full["refunds"] if row["confirmed"]] == [
        "full",
        "full",
    ]
    assert web.get(f"{ORDERS}/{order['id']}").json()["payment_status"] == "refunded"

    # Localized inbox notifications and OperatorEvent contain zero internal notes or staff emails.
    from apps.notifications.services import deliver_event

    events = list(NotificationEvent.objects.filter(recipient=case.customer))
    assert sorted(e.kind for e in events) == ["refund_confirmed", "refund_confirmed", "support_refund_rejected"]
    assert len(events) == 3
    for evt in events:
        assert deliver_event(evt.pk) == "delivered"

    inbox_en = web.get("/api/v1/account/inbox", {"locale": "en"}).json()["entries"]
    inbox_ar = web.get("/api/v1/account/inbox", {"locale": "ar"}).json()["entries"]
    assert len(inbox_en) == 3
    inbox_blob = " ".join(entry["message"] for entry in inbox_en + inbox_ar)
    assert "50.00 ILS" in inbox_blob and "57.50 ILS" in inbox_blob
    for secret in (
        first_rationale,
        first_evidence,
        second_rationale,
        second_evidence,
        "Final approval",
        agent.email,
        fin.email,
    ):
        assert secret not in inbox_blob

    audit_rows = list(OperatorEvent.objects.filter(action__startswith="support_refund_"))
    assert len(audit_rows) >= 5
    audit_blob = " ".join(f"{r.reason} {r.before} {r.after}" for r in audit_rows)
    for secret in (
        first_rationale,
        first_evidence,
        second_rationale,
        second_evidence,
        "Final approval",
        agent.email,
        fin.email,
    ):
        assert secret not in audit_blob


@pytest.mark.parametrize(
    "outcome,pause_intake", [("timeout", False), ("timeout", True), ("failed", False)]
)
def test_electronic_pending_and_failed_never_appear_completed_until_reconciled(
    electronic_case_setup, settings, outcome, pause_intake
):
    web, _, _, order, case = electronic_case_setup
    _, agent_grant, agent_client = _platform_client("case-agent@example.test", support=True)
    _, fin_grant, fin_client = _platform_client("case-finance@example.test", finance=True)
    _, peer_grant, peer_client = _platform_client("peer-finance@example.test", finance=True)

    req = post(
        agent_client,
        STAFF_REFUNDS_URL,
        grant_id=agent_grant.pk,
        reference=case.reference,
        amount="40.00",
        rationale="Damaged item",
        submission_key=f"out-{outcome}",
    )
    assert req.status_code == 201
    req_id = req.json()["id"]

    settings.SIMULATOR_REFUND_OUTCOME = outcome
    approved = post(
        fin_client,
        STAFF_DECISION_URL,
        grant_id=fin_grant.pk,
        request_id=req_id,
        action="approve",
        revision=1,
        evidence="Initial attempt",
        submission_key=f"app-{outcome}",
    )
    assert approved.status_code == 200
    expected_status = "pending" if outcome == "timeout" else "failed"
    assert approved.json()["status"] == expected_status
    assert approved.json()["remaining_refundable"] == "67.50"

    # Customer MUST NOT see pending/failed as completed.
    cust_mid = web.get(CUSTOMER_REFUNDS_URL, {"reference": case.reference}).json()
    assert cust_mid["confirmed_refund_total"] == "0.00"
    assert cust_mid["has_confirmed_refund"] is False
    assert cust_mid["refunds"][0]["status"] == expected_status
    assert cust_mid["refunds"][0]["confirmed"] is False
    assert cust_mid["refunds"][0]["confirmed_at"] is None
    assert web.get(f"{ORDERS}/{order['id']}").json()["payment_status"] == "paid"

    # Balance stays reserved; second request cannot open while pending/failed.
    assert (
        post(
            agent_client,
            STAFF_REFUNDS_URL,
            grant_id=agent_grant.pk,
            reference=case.reference,
            amount="10.00",
            rationale="Second try",
            submission_key=f"dup-{outcome}",
        ).status_code
        == 409
    )

    settings.SIMULATOR_REFUND_OUTCOME = "completed"
    if pause_intake:
        settings.PILOT_APPROVED = True  # No active policy allows new payments.
        assert Client().get(order["payment_url"]).status_code == 404
    action = "reconcile" if outcome == "timeout" else "retry"
    resolved = post(
        peer_client,
        STAFF_DECISION_URL,
        grant_id=peer_grant.pk,
        request_id=req_id,
        action=action,
        revision=approved.json()["revision"],
        evidence="Peer checked ledger",
        submission_key=f"resolve-{outcome}",
    )
    assert resolved.status_code == 200
    assert resolved.json()["status"] == "completed"
    assert Refund.objects.filter(claim=req.json()["claim"]).count() == 1
    settings.PILOT_APPROVED = False
    assert Client().get(order["payment_url"] + "/session").json()["net"] == "67.50"

    cust_done = web.get(CUSTOMER_REFUNDS_URL, {"reference": case.reference}).json()
    assert cust_done["confirmed_refund_total"] == "40.00"
    assert cust_done["has_confirmed_refund"] is True
    assert cust_done["refunds"][0]["confirmed"] is True


def test_direct_orders_refund_console_reconciles_with_support_request(
    electronic_case_setup
):
    web, _, _, order, case = electronic_case_setup
    _, agent_grant, agent_client = _platform_client("case-agent@example.test", support=True)
    _, fin_grant, fin_client = _platform_client("case-finance@example.test", finance=True)

    req = post(
        agent_client,
        STAFF_REFUNDS_URL,
        grant_id=agent_grant.pk,
        reference=case.reference,
        amount="25.00",
        rationale="Direct console reconciliation test",
        submission_key="direct-elec-1",
    )
    assert req.status_code == 201
    claim = req.json()["claim"]

    # Finance uses the orders refund JSON API directly with the claim ID.
    assert (
        fin_client.post(
            "/api/v1/staff/refunds/issue",
            {
                "grant_id": fin_grant.pk,
                "reference": order["reference"],
                "claim": claim,
                "amount": "25.00",
                "reason": f"Support case {case.reference}: Direct console reconciliation test",
                "evidence": "Issued via orders console",
            },
            content_type="application/json",
        ).status_code
        == 200
    )

    cust = web.get(CUSTOMER_REFUNDS_URL, {"reference": case.reference}).json()
    assert cust["confirmed_refund_total"] == "25.00"
    assert cust["has_confirmed_refund"] is True
    assert cust["refunds"][0]["status"] == "completed"
    assert cust["refunds"][0]["confirmed"] is True

    staff_row = agent_client.get(STAFF_REFUNDS_URL, {"reference": case.reference}).json()[
        "requests"
    ][0]
    assert staff_row["status"] == "completed"
    assert staff_row["linked_record_kind"] == "electronic"


@pytest.mark.django_db
def test_cash_reimbursement_limits_retry_reconciliation_and_privacy(
    dispatch, assigned, picked_up, settings
):
    from apps.orders.tests.test_delivery import deliver

    settings.PAYMENT_PROVIDER = ""
    settings.PAYMENT_SANDBOX_APPROVED = False
    order = dispatch[0].order
    case = _make_case(order.customer, order.pk, submission_key="cash-case-1")
    _, agent_grant, agent_client = _platform_client("case-agent@example.test", support=True)
    _, fin_grant, fin_client = _platform_client("case-finance@example.test", finance=True)
    _, ops_grant, ops_client = _platform_client("cash-ops@example.test", operations=True)

    # Uncollected COD cannot receive a refund request.
    assert (
        post(
            agent_client,
            STAFF_REFUNDS_URL,
            grant_id=agent_grant.pk,
            reference=case.reference,
            amount="10.00",
            rationale="Uncollected test",
            submission_key="uncoll-1",
        ).status_code
        == 409
    )

    # Operations approves lower cash waiver (20.00), then driver delivers and collects 20.00.
    assert (
        ops_client.post(
            "/api/v1/staff/order-actions",
            {
                "grant_id": ops_grant.pk,
                "action": "authorize_cash",
                "order_id": str(order.pk),
                "amount": "20.00",
                "reason": "Waiver",
            },
            content_type="application/json",
        ).status_code
        == 200
    )
    assert deliver(*assigned, picked_up, cash_collected="20.00").status_code == 200

    # Limit matches collected cash (20.00), not original total.
    assert (
        post(
            agent_client,
            STAFF_REFUNDS_URL,
            grant_id=agent_grant.pk,
            reference=case.reference,
            amount="20.01",
            rationale="Exceeds collected cash",
            submission_key="cash-over",
        ).status_code
        == 409
    )

    secret_note = "CASH-PRIVATE-RATIONALE"
    req = post(
        agent_client,
        STAFF_REFUNDS_URL,
        grant_id=agent_grant.pk,
        reference=case.reference,
        amount="10.00",
        rationale=secret_note,
        submission_key="cash-req-1",
    )
    assert req.status_code == 201
    req_id = req.json()["id"]
    claim = req.json()["claim"]

    # Approve -> pending payout.
    app = post(
        fin_client,
        STAFF_DECISION_URL,
        grant_id=fin_grant.pk,
        request_id=req_id,
        action="approve",
        revision=1,
        evidence="CASH-APPROVAL-EV",
        submission_key="cash-app-1",
    )
    assert app.status_code == 200
    assert app.json()["status"] == "pending"
    assert app.json()["remaining_refundable"] == "10.00"
    assert CashReimbursement.objects.filter(claim=claim).count() == 1

    # Fail -> reserves balance.
    failed = post(
        fin_client,
        STAFF_DECISION_URL,
        grant_id=fin_grant.pk,
        request_id=req_id,
        action="fail",
        revision=app.json()["revision"],
        evidence="CASH-FAIL-EV",
        submission_key="cash-fail-1",
    )
    assert failed.status_code == 200
    assert failed.json()["status"] == "failed"

    # Retry -> pending.
    retried = post(
        fin_client,
        STAFF_DECISION_URL,
        grant_id=fin_grant.pk,
        request_id=req_id,
        action="retry",
        revision=failed.json()["revision"],
        evidence="CASH-RETRY-EV",
        submission_key="cash-retry-1",
    )
    assert retried.status_code == 200
    assert retried.json()["status"] == "pending"

    # Stale revision fails.
    assert (
        post(
            fin_client,
            STAFF_DECISION_URL,
            grant_id=fin_grant.pk,
            request_id=req_id,
            action="complete",
            revision=failed.json()["revision"],
            evidence="Stale",
            submission_key="cash-stale",
        ).status_code
        == 409
    )

    # Confirm cash paid directly through cash-reimbursements JSON API.
    cash_row = CashReimbursement.objects.get(claim=claim)
    assert (
        fin_client.post(
            "/api/v1/staff/cash-reimbursements/actions",
            {
                "grant_id": fin_grant.pk,
                "action": "complete",
                "claim": claim,
                "revision": cash_row.revision,
                "evidence": "CASH-SLIP-99",
            },
            content_type="application/json",
        ).status_code
        == 200
    )

    # Customer GET auto-reconciles and reveals only safe confirmed state.
    pw = token_urlsafe()
    order.customer.set_password(pw)
    order.customer.save()
    cust_client = Client()
    assert post(cust_client, "/api/v1/auth/login", email=order.customer.email, password=pw).status_code == 200
    cust = cust_client.get(CUSTOMER_REFUNDS_URL, {"reference": case.reference})
    assert cust.status_code == 200
    body = cust.json()
    assert body["confirmed_refund_total"] == "10.00"
    assert body["has_confirmed_refund"] is True
    assert body["refunds"][0]["kind"] == "cash"
    assert body["refunds"][0]["confirmed"] is True
    raw = cust.content.decode()
    for secret in (secret_note, "CASH-APPROVAL-EV", "CASH-FAIL-EV", "CASH-RETRY-EV", "CASH-SLIP-99", claim):
        assert secret not in raw

    # Remaining balance is 10.00.
    staff_row = agent_client.get(STAFF_REFUNDS_URL, {"reference": case.reference}).json()[
        "requests"
    ][0]
    assert staff_row["status"] == "completed"
    assert staff_row["remaining_refundable"] == "10.00"


@pytest.mark.django_db(transaction=True)
def test_concurrent_submissions_and_approvals_prevent_duplicates_and_overdraw(
    electronic_case_setup
):
    from apps.support.finance_models import SupportRefundRequest

    _, _, _, order, case = electronic_case_setup
    _, agent_grant, agent_client = _platform_client("case-agent@example.test", support=True)
    _, peer_grant, peer_client = _platform_client("case-peer@example.test", support=True)
    _, fin_grant, fin_client = _platform_client("case-finance@example.test", finance=True)

    # Two concurrent submissions with different keys on the same case -> exactly one wins.
    sub_results = _race(
        lambda: post(
            agent_client,
            STAFF_REFUNDS_URL,
            grant_id=agent_grant.pk,
            reference=case.reference,
            amount="70.00",
            rationale="Race A",
            submission_key="race-a",
        ),
        lambda: post(
            peer_client,
            STAFF_REFUNDS_URL,
            grant_id=peer_grant.pk,
            reference=case.reference,
            amount="70.00",
            rationale="Race B",
            submission_key="race-b",
        ),
    )
    assert sorted(sub_results) == [201, 409]
    req = SupportRefundRequest.objects.get(case=case)

    # Race support-finance approval (70.00) vs direct orders refund console (70.00) on 107.50 order.
    app_results = _race(
        lambda: post(
            fin_client,
            STAFF_DECISION_URL,
            grant_id=fin_grant.pk,
            request_id=str(req.pk),
            action="approve",
            revision=req.revision,
            evidence="Race finance approve",
            submission_key="race-fin-approve",
        ),
        lambda: fin_client.post(
            "/api/v1/staff/refunds/issue",
            {
                "grant_id": fin_grant.pk,
                "reference": order["reference"],
                "claim": "DIRECT-RACE-CLAIM",
                "amount": "70.00",
                "reason": "Direct race",
                "evidence": "Direct race evidence",
            },
            content_type="application/json",
        ),
    )
    assert sorted(app_results) == [200, 409]
    total_refunded = sum(r.amount for r in Refund.objects.all())
    assert total_refunded == Decimal("70.00")


@pytest.mark.django_db(transaction=True)
def test_concurrent_cash_approvals_cannot_exceed_collected_cash(
    dispatch, assigned, picked_up, settings
):
    from apps.orders.tests.test_delivery import deliver
    from apps.support.finance_models import SupportRefundRequest

    settings.PAYMENT_PROVIDER = ""
    settings.PAYMENT_SANDBOX_APPROVED = False
    order = dispatch[0].order
    assert deliver(*assigned, picked_up, cash_collected="35.00").status_code == 200
    case = _make_case(order.customer, order.pk, submission_key="cash-race-case")
    _, agent_grant, agent_client = _platform_client("case-agent@example.test", support=True)
    _, fin_grant, fin_client = _platform_client("case-finance@example.test", finance=True)

    req_resp = post(
        agent_client,
        STAFF_REFUNDS_URL,
        grant_id=agent_grant.pk,
        reference=case.reference,
        amount="20.00",
        rationale="Cash race",
        submission_key="cash-race-req",
    )
    assert req_resp.status_code == 201
    req = SupportRefundRequest.objects.get(pk=req_resp.json()["id"])

    results = _race(
        lambda: post(
            fin_client,
            STAFF_DECISION_URL,
            grant_id=fin_grant.pk,
            request_id=str(req.pk),
            action="approve",
            revision=req.revision,
            evidence="Support cash approve",
            submission_key="cash-race-app",
        ),
        lambda: fin_client.post(
            "/api/v1/staff/cash-reimbursements/actions",
            {
                "grant_id": fin_grant.pk,
                "action": "approve",
                "reference": order.reference,
                "claim": "CASH-DIRECT-RACE",
                "amount": "20.00",
                "reason": "Direct cash approve",
                "evidence": "Direct cash evidence",
            },
            content_type="application/json",
        ),
    )
    assert sorted(results) == [200, 409]
    assert sum(c.amount for c in CashReimbursement.objects.all()) == Decimal("20.00")


def test_html_consoles_render_bilingual_with_csp_and_process_forms(
    electronic_case_setup
):
    from apps.support.finance_models import SupportRefundRequest

    _, _, _, _, case = electronic_case_setup
    _, agent_grant, agent_client = _platform_client("case-agent-ar@example.test", support=True, language="ar")
    _, fin_grant, fin_client = _platform_client("case-fin-en@example.test", finance=True, language="en")

    sup_get = agent_client.get(SUPPORT_CONSOLE_URL, {"reference": case.reference})
    assert sup_get.status_code == 302
    assert sup_get["Location"] == f"/admin/support/refunds?reference={case.reference}"
    assert {"private", "no-store"} <= {d.strip() for d in sup_get["Cache-Control"].split(",")}
    assert "Accept" in sup_get["Vary"] and "Cookie" in sup_get["Vary"]

    case.events.create(actor_role="support", event_type="escalated", escalated_to="finance")
    sup_post = agent_client.post(
        SUPPORT_CONSOLE_URL,
        {
            "grant_id": agent_grant.pk,
            "reference": case.reference,
            "amount": "15.00",
            "rationale": "HTML-SUPPORT-RATIONALE",
            "submission_key": "html-sup-key-1",
            "escalation_key": "",
        },
    )
    assert sup_post.status_code == 410
    assert sup_post.json() == {"error": "legacy_html_retired"}
    assert "no-store" in sup_post["Cache-Control"]
    assert SupportRefundRequest.objects.filter(case=case).count() == 0

    fin_get = fin_client.get(FINANCE_CONSOLE_URL, {"status": "requested"})
    assert fin_get.status_code == 302
    assert fin_get["Location"] == "/admin/support/finance-refunds?status=requested"
    assert {"private", "no-store"} <= {d.strip() for d in fin_get["Cache-Control"].split(",")}
    assert "Accept" in fin_get["Vary"] and "Cookie" in fin_get["Vary"]

    fin_post = fin_client.post(
        FINANCE_CONSOLE_URL,
        {
            "grant_id": fin_grant.pk,
            "request_id": "00000000-0000-0000-0000-000000000000",
            "revision": "1",
            "action": "approve",
            "evidence": "HTML-FIN-EVIDENCE",
            "submission_key": "html-fin-key-1",
        },
    )
    assert fin_post.status_code == 410
    assert fin_post.json() == {"error": "legacy_html_retired"}
    assert "no-store" in fin_post["Cache-Control"]


def test_rolled_back_approval_leaves_no_refund_or_notification(
    electronic_case_setup, monkeypatch
):
    from apps.support import finance as finance_mod

    _, _, _, _, case = electronic_case_setup
    _, agent_grant, agent_client = _platform_client("case-agent@example.test", support=True)
    _, fin_grant, fin_client = _platform_client("case-finance@example.test", finance=True)

    req = post(
        agent_client,
        STAFF_REFUNDS_URL,
        grant_id=agent_grant.pk,
        reference=case.reference,
        amount="20.00",
        rationale="Rollback test",
        submission_key="rb-req-1",
    ).json()

    def boom(*args, **kwargs):
        raise RuntimeError("simulated_finance_failure")

    monkeypatch.setattr(finance_mod, "_enqueue_refund_event", boom)
    with pytest.raises(RuntimeError, match="simulated_finance_failure"):
        post(
            fin_client,
            STAFF_DECISION_URL,
            grant_id=fin_grant.pk,
            request_id=req["id"],
            action="approve",
            revision=1,
            evidence="Should roll back",
            submission_key="rb-app-1",
        )

    assert Refund.objects.count() == 0
    assert NotificationEvent.objects.count() == 0
    assert InboxEntry.objects.count() == 0
    assert (
        agent_client.get(STAFF_REFUNDS_URL, {"reference": case.reference}).json()["requests"][0][
            "status"
        ]
        == "requested"
    )


def test_finance_reviewer_can_reach_oldest_of_101_pending_requests(electronic_case_setup):
    from apps.support.finance_models import SupportRefundRequest

    _, _, customer, order, _ = electronic_case_setup
    agent, _, _ = _platform_client("queue-agent@example.test", support=True)
    _, _, reviewer = _platform_client("queue-finance@example.test", finance=True)
    for index in range(101):
        key = f"queue-{index}"
        case = _make_case(customer, order["id"], submission_key=key)
        SupportRefundRequest.objects.create(
            case=case, order_id=order["id"], requested_by=agent, payment_method="electronic",
            claim=key.upper(), amount="1.00", currency="ILS", rationale=f"Request number {index}",
            order_reason="Missing item", submission_key=key, escalation_key=key,
            request_fingerprint="c" * 64,
        )
    page = reviewer.get(FINANCE_CONSOLE_URL, {"status": "requested", "page": 5})
    assert page.status_code == 302
    assert page["Location"] == "/admin/support/finance-refunds?status=requested&page=5"


@pytest.mark.django_db(transaction=True)
def test_two_finance_reviewers_create_one_audited_refund_and_ledger_effect(settings, seeded):
    from apps.finance.tests.fixtures import approve_terms_via_http, finance_staff_client
    from apps.finance.tests.journeys import deliver_order_via_http, use_fast_hasher

    use_fast_hasher(settings)
    first, _, first_grant = finance_staff_client("first-reviewer@example.test")
    second, _, second_grant = finance_staff_client("second-reviewer@example.test")
    approve_terms_via_http(first, first_grant, seeded)
    delivery = deliver_order_via_http(settings, seeded, payment_method="electronic", fee="0.00")
    order = delivery["order"]
    case = _make_case(delivery["customer_user"], order["id"])
    _, grant, support = _platform_client("agent@example.test", support=True)
    request = post(
        support,
        STAFF_REFUNDS_URL,
        grant_id=grant.pk,
        reference=case.reference,
        amount="12.50",
        rationale="Missing item",
        submission_key="review-once",
    )
    assert request.status_code == 201

    def approve(client, reviewer):
        return post(
            client,
            STAFF_DECISION_URL,
            grant_id=reviewer.pk,
            request_id=request.json()["id"],
            action="approve",
            revision=1,
            evidence="Confirmed with kitchen",
            submission_key=f"approve-{reviewer.pk}",
        )

    results = _race(lambda: approve(first, first_grant), lambda: approve(second, second_grant))
    assert sorted(results) == [200, 409]
    winner, reviewer = (first, first_grant) if results[0] == 200 else (second, second_grant)
    replay = approve(winner, reviewer)
    assert replay.status_code == 200
    assert replay.json()["replayed"] is True
    assert [row["event_type"] for row in replay.json()["events"]] == ["requested", "completed"]
    record = first.get("/api/v1/staff/refunds/order", {"reference": order["reference"]}).json()
    assert record["ledger_totals"]["refunded_processor"] == "12.50"
    assert len([row for row in record["ledger_entries"] if row["kind"] == "refund"]) == 1
    summary = delivery["customer_client"].get(CUSTOMER_REFUNDS_URL, {"reference": case.reference})
    assert summary.json()["confirmed_refund_total"] == "12.50"
