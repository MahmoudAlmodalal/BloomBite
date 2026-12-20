from secrets import token_urlsafe

import pyotp
import pytest
from django.db import IntegrityError, transaction
from django.test import Client

from apps.accounts.models import OperatorEvent, User
from apps.accounts.tests import test_addresses
from apps.accounts.tests.test_addresses import post
from apps.catalog.models import MenuItem
from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.test_choices import extras
from apps.delivery.tests.test_coverage import area
from apps.notifications.models import InboxEntry, NotificationEvent
from apps.support.models import SupportCase, SupportCaseEvent, SupportMessage
from apps.support.tests.test_support_api import _customer_client, _place_order

devices = test_addresses.devices
seeded = catalog_conftest.seeded

CASES_URL = "/api/v1/account/support/cases"
REPLY_URL = "/api/v1/account/support/cases/reply"
REOPEN_URL = "/api/v1/account/support/cases/reopen"
STAFF_CASES_API = "/api/v1/staff/support/cases"
STAFF_ACTION_API = "/api/v1/staff/support/cases/action"
STAFF_CONSOLE_QUEUE = "/api/v1/staff/console/cases"
STAFF_CONSOLE_DETAIL = "/api/v1/staff/console/cases/detail"


def _platform_client(email, *, mfa=True, **permissions):
    password = token_urlsafe()
    user = User.objects.create_user(email=email, password=password, is_verified=True, language="en")
    grant = user.grants.create(role="platform", **permissions)
    client = Client()
    assert post(client, "/api/v1/auth/login", email=email, password=password).status_code == 200
    if mfa:
        secret = post(client, "/api/v1/auth/mfa/enroll").json()["secret"]
        assert post(client, "/api/v1/auth/mfa/verify", code=pyotp.TOTP(secret).now()).status_code == 200
        assert post(client, "/api/v1/workspace/select", grant_id=grant.pk).status_code == 200
    return user, grant, client


@pytest.fixture
def case_setup(devices, seeded):
    web, _ = devices
    (home,) = test_addresses.create(web)
    area(seeded, fee="5.00")
    payload = web.get("/api/v1/restaurants/samboro-ramen").json()
    item = MenuItem.objects.get(pk=payload["sections"][0]["items"][0]["id"])
    group = extras()
    item.groups = [group]
    item.save()
    order = _place_order(web, seeded, home, item=item, group=group, submission_key="inv-ord-1")
    customer = User.objects.get(email="sam@example.test")
    case = SupportCase.objects.create(
        customer=customer,
        order_id=order["id"],
        topic=SupportCase.Topic.MISSING_ITEM,
        subject="Missing item",
        locale="en",
        submission_key="inv-case-1",
        request_fingerprint="a" * 64,
    )
    SupportMessage.objects.create(
        case=case,
        author=customer,
        author_role=SupportMessage.AuthorRole.CUSTOMER,
        visibility=SupportMessage.Visibility.PUBLIC,
        body="Initial customer message",
    )
    return web, customer, order, case


def test_model_constraints_block_customer_internal_and_public_internal_notes(case_setup):
    _, customer, _, case = case_setup
    assert hasattr(SupportCase.Status, "INVESTIGATING")
    assert hasattr(SupportCase.Status, "ESCALATED")

    with pytest.raises(IntegrityError), transaction.atomic():
        SupportMessage.objects.create(
            case=case,
            author=customer,
            author_role=SupportMessage.AuthorRole.CUSTOMER,
            visibility=SupportMessage.Visibility.INTERNAL,
            body="Must be rejected",
        )

    with pytest.raises(IntegrityError), transaction.atomic():
        SupportCaseEvent.objects.create(
            case=case,
            actor_role=SupportMessage.AuthorRole.SUPPORT,
            event_type=SupportCaseEvent.EventType.INTERNAL_NOTE,
            visibility=SupportCaseEvent.Visibility.PUBLIC,
        )


def test_notifications_and_hooks_register_localized_safe_messages(case_setup):
    from apps.notifications.models import InboxEntry, NotificationEvent
    from apps.notifications.services import deliver_event
    from apps.support import hooks, notifications

    _, customer, _, case = case_setup
    event_row = SupportCaseEvent.objects.create(
        case=case,
        actor_role=SupportMessage.AuthorRole.SUPPORT,
        event_type=SupportCaseEvent.EventType.ESCALATED,
        visibility=SupportCaseEvent.Visibility.PUBLIC,
        from_status=SupportCase.Status.OPEN,
        to_status=SupportCase.Status.ESCALATED,
        escalated_to=SupportCase.EscalationTarget.OPERATIONS,
        internal_note="SECRET-ESCALATION-RATIONALE",
    )

    first = notifications.enqueue_case_event(case, event_row)
    second = notifications.enqueue_case_event(case, event_row)
    assert first is not None and second is not None
    assert first.pk == second.pk
    assert first.order_id is None
    assert first.case_reference == case.reference
    assert deliver_event(first.pk) == "delivered"
    assert InboxEntry.objects.filter(recipient=customer).count() == 1
    assert NotificationEvent.objects.count() == 1
    entry = InboxEntry.objects.get(recipient=customer)
    assert case.reference in entry.message_en
    assert case.reference in entry.message_ar
    assert "SECRET-ESCALATION-RATIONALE" not in entry.message_en
    assert "SECRET-ESCALATION-RATIONALE" not in entry.message_ar
    assert "operations" not in entry.message_en.lower()

    internal_event = SupportCaseEvent.objects.create(
        case=case,
        actor_role=SupportMessage.AuthorRole.SUPPORT,
        event_type=SupportCaseEvent.EventType.INTERNAL_NOTE,
        visibility=SupportCaseEvent.Visibility.INTERNAL,
        internal_note="PRIVATE-STAFF-NOTE",
    )
    assert notifications.enqueue_case_event(case, internal_event) is None
    assert NotificationEvent.objects.count() == 1

    seen = []

    def listener(ctx):
        seen.append((ctx.event.event_type, ctx.case.reference))

    unregister = hooks.register_case_hook(SupportCaseEvent.EventType.ESCALATED, listener)
    try:
        hooks.emit_case_event(case, event_row, actor=None, action="escalate")
    finally:
        unregister()
    assert seen == [(SupportCaseEvent.EventType.ESCALATED, case.reference)]


def test_staff_endpoints_enforce_mfa_support_role_grant_and_native_denial(case_setup):
    web, _, _, case = case_setup
    assert Client().get(STAFF_CASES_API).status_code == 401
    assert Client().get(STAFF_CONSOLE_QUEUE).status_code == 401
    assert web.get(STAFF_CASES_API).status_code == 403
    assert web.get(STAFF_CONSOLE_QUEUE).status_code == 403

    driver_client = Client()
    assert (
        post(
            driver_client,
            "/api/v1/auth/login",
            email="sam@example.test",
            password="private sample",
            workspace="driver",
        ).status_code
        == 200
    )
    assert driver_client.get(STAFF_CASES_API).status_code == 403
    assert driver_client.get(STAFF_CONSOLE_QUEUE).status_code == 403

    _, no_mfa_grant, no_mfa = _platform_client("nomfa@example.test", mfa=False, support=True)
    assert no_mfa.get(STAFF_CASES_API).status_code == 403
    assert no_mfa.get(STAFF_CONSOLE_QUEUE).status_code == 403
    assert (
        post(
            no_mfa,
            STAFF_ACTION_API,
            grant_id=no_mfa_grant.pk,
            reference=case.reference,
            action="assign",
            revision=1,
            submission_key="nomfa-1",
        ).status_code
        == 403
    )

    for email, perms in (
        ("finance@example.test", {"finance": True}),
        ("ops@example.test", {"operations": True}),
        ("admin@example.test", {"can_manage": True}),
    ):
        _, grant, client = _platform_client(email, **perms)
        assert client.get(STAFF_CASES_API).status_code == 403
        assert client.get(STAFF_CONSOLE_QUEUE).status_code == 403
        assert (
            post(
                client,
                STAFF_ACTION_API,
                grant_id=grant.pk,
                reference=case.reference,
                action="assign",
                revision=1,
                submission_key=f"deny-{grant.pk}",
            ).status_code
            == 403
        )

    agent, agent_grant, agent_client = _platform_client("case-agent@example.test", support=True)
    assert agent_client.get(STAFF_CASES_API).status_code == 200
    assert (
        post(
            agent_client,
            STAFF_ACTION_API,
            grant_id=agent_grant.pk + 999,
            reference=case.reference,
            action="assign",
            revision=1,
            submission_key="bad-grant",
        ).status_code
        == 403
    )

    # Native sessions cannot use staff console or staff support actions.
    pw = token_urlsafe()
    agent.set_password(pw)
    agent.save()
    native_token = post(
        Client(), "/api/v1/auth/native-login", email=agent.email, password=pw
    ).json()["token"]
    native_client = Client(HTTP_AUTHORIZATION="Bearer " + native_token)
    assert native_client.get(STAFF_CASES_API).status_code == 403
    assert native_client.get(STAFF_CONSOLE_QUEUE).status_code == 403


def test_agent_investigation_escalation_notes_resolution_and_customer_reopen(case_setup):
    from apps.support import hooks

    customer_web, customer, _order, case = case_setup
    agent, agent_grant, agent_client = _platform_client("case-agent@example.test", support=True)
    peer, peer_grant, peer_client = _platform_client("case-peer@example.test", support=True)
    _, stranger_client = _customer_client("stranger@example.test")

    def staff_act(client, grant, action, key, **extra):
        current = client.get(STAFF_CASES_API, {"reference": case.reference}).json()
        return post(
            client,
            STAFF_ACTION_API,
            grant_id=grant.pk,
            reference=case.reference,
            action=action,
            revision=current["revision"],
            submission_key=key,
            **extra,
        )

    # Invalid assignee rejected (customer is not platform support).
    bad_assign = staff_act(
        agent_client, agent_grant, "assign", "bad-assignee", assignee_id=customer.pk
    )
    assert bad_assign.status_code == 400
    assert bad_assign.json() == {"error": "invalid_assignee"}

    # Assign self, reject duplicate assign to peer without reassign, reject stale revision.
    assigned = staff_act(agent_client, agent_grant, "assign", "assign-1")
    assert assigned.status_code == 200
    assert assigned.json()["assigned_to"]["id"] == agent.pk
    assert assigned.json()["revision"] == 2
    assert NotificationEvent.objects.count() == 0

    already = staff_act(peer_client, peer_grant, "assign", "assign-conflict")
    assert already.status_code == 409
    assert already.json() == {"error": "already_assigned"}

    stale = post(
        agent_client,
        STAFF_ACTION_API,
        grant_id=agent_grant.pk,
        reference=case.reference,
        action="investigate",
        revision=1,
        submission_key="stale-rev",
    )
    assert stale.status_code == 409
    assert stale.json() == {"error": "conflict"}

    # Start investigation -> public status change + localized inbox entry.
    inv = staff_act(agent_client, agent_grant, "investigate", "inv-1")
    assert inv.status_code == 200
    assert inv.json()["status"] == "investigating"
    assert NotificationEvent.objects.filter(case_reference=case.reference).count() == 1

    # Internal note MUST stay hidden from customer responses, history, and notifications.
    note_secret = "INTERNAL-NOTE-NEVER-LEAK-112"
    note_resp = staff_act(agent_client, agent_grant, "note", "note-1", body=note_secret)
    assert note_resp.status_code == 201
    note_replay = post(
        agent_client,
        STAFF_ACTION_API,
        grant_id=agent_grant.pk,
        reference=case.reference,
        action="note",
        revision=note_resp.json()["revision"] - 1,
        submission_key="note-1",
        body=note_secret,
    )
    assert note_replay.status_code == 200
    assert note_replay.json()["replayed"] is True
    assert NotificationEvent.objects.filter(case_reference=case.reference).count() == 1

    # Public reply updates customer view & creates one deduplicated inbox alert.
    reply_body = "We checked with the restaurant and are investigating."
    reply_resp = staff_act(agent_client, agent_grant, "reply", "reply-1", body=reply_body)
    assert reply_resp.status_code == 201
    assert reply_resp.json()["status"] == "waiting_customer"
    assert NotificationEvent.objects.filter(case_reference=case.reference).count() == 2

    # Idempotent replay of reply does not create a second message or notification.
    reply_replay = post(
        agent_client,
        STAFF_ACTION_API,
        grant_id=agent_grant.pk,
        reference=case.reference,
        action="reply",
        revision=reply_resp.json()["revision"] - 1,
        submission_key="reply-1",
        body=reply_body,
    )
    assert reply_replay.status_code == 200
    assert reply_replay.json()["replayed"] is True
    assert NotificationEvent.objects.filter(case_reference=case.reference).count() == 2
    assert SupportMessage.objects.filter(case=case, visibility="public").count() == 2

    # Mismatched payload with same submission_key returns 409.
    assert (
        post(
            agent_client,
            STAFF_ACTION_API,
            grant_id=agent_grant.pk,
            reference=case.reference,
            action="reply",
            revision=reply_resp.json()["revision"] - 1,
            submission_key="reply-1",
            body="Tampered body",
        ).status_code
        == 409
    )

    # Escalate with internal reason (never leaked to customer).
    esc_secret = "INTERNAL-ESCALATION-REASON-112"
    esc_resp = staff_act(
        agent_client,
        agent_grant,
        "escalate",
        "esc-1",
        escalated_to="operations",
        reason=esc_secret,
    )
    assert esc_resp.status_code == 200
    assert esc_resp.json()["status"] == "escalated"
    assert esc_resp.json()["escalated_to"] == "operations"
    assert esc_resp.json()["escalation_reason"] == esc_secret

    # Reassign from case-agent to case-peer.
    reassign = staff_act(
        agent_client, agent_grant, "reassign", "reassign-1", assignee_id=peer.pk, reason="Shift handoff"
    )
    assert reassign.status_code == 200
    assert reassign.json()["assigned_to"]["id"] == peer.pk

    # Customer follows conversation; zero internal note / escalation reason leakage.
    cust_detail_resp = customer_web.get(CASES_URL, {"reference": case.reference})
    assert cust_detail_resp.status_code == 200
    cust_raw = cust_detail_resp.content.decode()
    assert reply_body in cust_raw
    assert note_secret not in cust_raw
    assert esc_secret not in cust_raw
    assert agent.email not in cust_raw
    assert peer.email not in cust_raw
    assert "assigned" not in [e["event_type"] for e in cust_detail_resp.json()["events"]]
    assert "internal_note" not in [e["event_type"] for e in cust_detail_resp.json()["events"]]
    assert "visibility" not in cust_detail_resp.json()["messages"][0]

    # Foreign customer cannot read, reply, or reopen.
    assert stranger_client.get(CASES_URL, {"reference": case.reference}).status_code == 404
    assert (
        post(
            stranger_client,
            REPLY_URL,
            reference=case.reference,
            body="Intruder reply",
            submission_key="intr-reply",
        ).status_code
        == 404
    )
    assert (
        post(
            stranger_client,
            REOPEN_URL,
            reference=case.reference,
            body="Intruder reopen",
            submission_key="intr-reopen",
        ).status_code
        == 404
    )

    # Customer sends private reply (cannot inject visibility="internal").
    assert (
        post(
            customer_web,
            REPLY_URL,
            reference=case.reference,
            body="bad",
            submission_key="bad-vis",
            visibility="internal",
        ).status_code
        == 400
    )
    cust_reply = post(
        customer_web,
        REPLY_URL,
        reference=case.reference,
        body="Thank you, I attached photos later if needed.",
        submission_key="cust-reply-1",
    )
    assert cust_reply.status_code == 201
    assert cust_reply.json()["status"] == "escalated"

    # #113 resolution validator seam can block resolution with ValueError.
    def block_finance(target_case, actor, summary):
        raise ValueError("finance_check_required")

    unregister = hooks.register_resolution_validator("referred_finance", block_finance)
    try:
        blocked = staff_act(
            peer_client,
            peer_grant,
            "resolve",
            "res-blocked",
            outcome="referred_finance",
            summary="Pending finance review",
        )
        assert blocked.status_code == 400
        assert blocked.json() == {"error": "finance_check_required"}
    finally:
        unregister()

    # Resolve with recorded outcome & customer-visible summary.
    resolved = staff_act(
        peer_client,
        peer_grant,
        "resolve",
        "res-1",
        outcome="order_issue_confirmed",
        summary="Confirmed missing item with the restaurant.",
    )
    assert resolved.status_code == 200
    assert resolved.json()["status"] == "resolved"
    assert resolved.json()["resolution_outcome"] == "order_issue_confirmed"
    assert resolved.json()["resolved_at"] is not None
    assert resolved.json()["resolved_by"]["id"] == peer.pk

    # Customer cannot reply to a resolved case (must reopen first).
    assert (
        post(
            customer_web,
            REPLY_URL,
            reference=case.reference,
            body="Still missing",
            submission_key="reply-on-resolved",
        ).status_code
        == 409
    )

    # Customer reopens resolved case without losing history.
    reopened = post(
        customer_web,
        REOPEN_URL,
        reference=case.reference,
        body="The issue is still unresolved, please review again.",
        submission_key="reopen-1",
    )
    assert reopened.status_code == 200
    reopened_data = reopened.json()
    assert reopened_data["status"] == "waiting_support"
    assert reopened_data["reopen_count"] == 1
    assert reopened_data["resolved_at"] is None
    assert reopened_data["can_reply"] is True
    assert reopened_data["can_reopen"] is False
    assert len(reopened_data["messages"]) == 4
    assert any(m["body"] == reply_body for m in reopened_data["messages"])
    assert any(e["event_type"] == "resolved" for e in reopened_data["events"])
    assert any(e["event_type"] == "reopened" for e in reopened_data["events"])
    assert note_secret not in reopened.content.decode()
    assert esc_secret not in reopened.content.decode()

    # Reopen replay is idempotent.
    reopen_replay = post(
        customer_web,
        REOPEN_URL,
        reference=case.reference,
        body="The issue is still unresolved, please review again.",
        submission_key="reopen-1",
    )
    assert reopen_replay.status_code == 200
    assert reopen_replay.json()["replayed"] is True
    assert SupportCase.objects.get(pk=case.pk).reopen_count == 1

    # Customer reply after reopen succeeds.
    follow_up = post(
        customer_web,
        REPLY_URL,
        reference=case.reference,
        body="Adding extra detail after reopening.",
        submission_key="cust-reply-2",
    )
    assert follow_up.status_code == 201

    # Closed cases block customer reply and reopen.
    SupportCase.objects.filter(pk=case.pk).update(status=SupportCase.Status.CLOSED)
    assert (
        post(
            customer_web,
            REPLY_URL,
            reference=case.reference,
            body="Closed reply",
            submission_key="closed-reply",
        ).status_code
        == 409
    )
    assert (
        post(
            customer_web,
            REOPEN_URL,
            reference=case.reference,
            body="Closed reopen",
            submission_key="closed-reopen",
        ).status_code
        == 409
    )

    # Check OperatorEvent audit records contain zero PII or internal note bodies.
    audit_rows = list(OperatorEvent.objects.filter(action__startswith="support_case_"))
    assert len(audit_rows) >= 6
    audit_blob = " ".join(f"{r.reason} {r.before} {r.after}" for r in audit_rows)
    assert note_secret not in audit_blob
    assert esc_secret not in audit_blob
    assert customer.email not in audit_blob

    # Deliver queued notifications and verify localized inbox entries contain zero internal text.
    from apps.notifications.services import deliver_due_events

    counts = deliver_due_events(recipient_id=customer.pk)
    assert counts["delivered"] == 5
    inbox_en = customer_web.get("/api/v1/account/inbox", {"locale": "en"}).json()["entries"]
    inbox_ar = customer_web.get("/api/v1/account/inbox", {"locale": "ar"}).json()["entries"]
    assert len(inbox_en) == 5
    assert len(inbox_ar) == 5
    assert all(row["case_reference"] == case.reference and row["order_id"] is None for row in inbox_en)
    combined_inbox = " ".join(r["message"] for r in inbox_en + inbox_ar)
    assert note_secret not in combined_inbox
    assert esc_secret not in combined_inbox


@pytest.mark.django_db(transaction=True)
def test_committed_public_reply_delivers_inbox_entry_via_on_commit(case_setup):
    _, customer, _, case = case_setup
    _, agent_grant, agent_client = _platform_client("case-agent@example.test", support=True)
    resp = post(
        agent_client,
        STAFF_ACTION_API,
        grant_id=agent_grant.pk,
        reference=case.reference,
        action="reply",
        revision=case.revision,
        submission_key="commit-reply-1",
        body="Public update after commit.",
    )
    assert resp.status_code == 201
    assert InboxEntry.objects.filter(recipient=customer, case_reference=case.reference).count() == 1
    assert NotificationEvent.objects.filter(case_reference=case.reference, status="delivered").count() == 1


def test_staff_console_html_renders_queue_detail_and_processes_forms(case_setup):
    _, customer, _, case = case_setup
    agent, agent_grant, agent_client = _platform_client("case-agent@example.test", support=True)
    peer, _, _ = _platform_client("case-peer@example.test", support=True)

    queue = agent_client.get(STAFF_CONSOLE_QUEUE)
    assert queue.status_code == 200
    assert "Content-Security-Policy" in queue
    assert "no-store" in queue["Cache-Control"]
    assert case.reference in queue.content.decode()

    detail = agent_client.get(STAFF_CONSOLE_DETAIL, {"reference": case.reference})
    assert detail.status_code == 200
    assert case.reference in detail.content.decode()
    assert f"Customer #{customer.pk}" in detail.content.decode()
    assert customer.email not in detail.content.decode()

    def form_post(action, key, **extra):
        current_rev = SupportCase.objects.get(pk=case.pk).revision
        return agent_client.post(
            STAFF_CONSOLE_DETAIL,
            {
                "grant_id": agent_grant.pk,
                "reference": case.reference,
                "revision": current_rev,
                "action": action,
                "submission_key": key,
                **extra,
            },
        )

    assert form_post("assign", "html-assign-1", assignee_id=agent.pk).status_code == 200
    assert form_post("investigate", "html-inv-1").status_code == 200
    assert (
        form_post("note", "html-note-1", body="HTML-INTERNAL-ONLY").status_code == 200
    )
    assert (
        form_post("reply", "html-reply-1", body="HTML-PUBLIC-REPLY").status_code == 200
    )
    assert (
        form_post(
            "escalate",
            "html-esc-1",
            escalated_to="finance",
            reason="HTML-INTERNAL-ESC",
        ).status_code
        == 200
    )
    assert form_post("reassign", "html-reassign-1", assignee_id=peer.pk).status_code == 200
    assert (
        form_post(
            "resolve",
            "html-res-1",
            outcome="resolved_with_info",
            summary="Explained next steps.",
        ).status_code
        == 200
    )

    final_html = agent_client.get(STAFF_CONSOLE_DETAIL, {"reference": case.reference}).content.decode()
    for expected in (
        "HTML-INTERNAL-ONLY",
        "HTML-PUBLIC-REPLY",
        "HTML-INTERNAL-ESC",
        "Explained next steps.",
        peer.email,
    ):
        assert expected in final_html

    # Queue filters work.
    assert case.reference in agent_client.get(STAFF_CONSOLE_QUEUE, {"status": "resolved"}).content.decode()
    assert case.reference not in agent_client.get(STAFF_CONSOLE_QUEUE, {"status": "open"}).content.decode()
    assert (
        case.reference
        in agent_client.get(STAFF_CONSOLE_QUEUE, {"escalated": "1"}).content.decode()
    )
    assert (
        case.reference
        not in agent_client.get(STAFF_CONSOLE_QUEUE, {"assignment": "mine"}).content.decode()
    )


def test_rolled_back_case_transition_creates_no_notification(case_setup, monkeypatch):
    from apps.support import workflow

    _, _, _, case = case_setup
    agent, _agent_grant, _ = _platform_client("case-agent@example.test", support=True)

    def boom(*args, **kwargs):
        raise RuntimeError("simulated_failure")

    monkeypatch.setattr(workflow, "emit_case_event", boom)
    with pytest.raises(RuntimeError, match="simulated_failure"), transaction.atomic():
        workflow.run_staff_action(
            actor=agent,
            case_ref=case.reference,
            action="investigate",
            data={"submission_key": "rollback-inv-1"},
            expected_revision=case.revision,
        )

    case.refresh_from_db()
    assert case.status == SupportCase.Status.OPEN
    assert NotificationEvent.objects.count() == 0
    assert InboxEntry.objects.count() == 0
