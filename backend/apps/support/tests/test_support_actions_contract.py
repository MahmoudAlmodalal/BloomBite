"""Actual staff HTTP exchanges against the merged OpenAPI contracts."""

import pytest
from django.test import Client, override_settings

from apps.accounts.models import Grant, User

from .test_case_finance import (
    checkout, devices, electronic_case_setup, payment, seeded, simulator,
)
from .test_case_queue_contract import (
    _make_case, _make_customer, _make_order, _make_restaurant,
    _session_client, validate_response,
)

pytestmark = pytest.mark.django_db
AGENTS = "/staff/support/agents"
ACTION = "/staff/support/cases/action"
OPTIONS = "/staff/support/refund-options"
REQUESTS = "/staff/support/refunds"
DECISION = "/staff/support/refunds/decision"


def staff(name="support", *, mfa=True, **access):
    user = User.objects.create(email=f"{name}@example.test", is_verified=True)
    grant = Grant.objects.create(user=user, role="platform", **access)
    return grant, _session_client(user, grant, mfa_verified=mfa)


def exchange(client, path, status, data=None, **query):
    url = "/api/v1" + path
    if data is None:
        return validate_response(client.get(url, query), path, "get", status)
    response = client.post(url, data, content_type="application/json")
    return validate_response(response, path, "post", status)


def test_investigation_options_and_history():
    customer, _ = _make_customer("case-customer@example.test")
    case = _make_case(customer, _make_order(customer, _make_restaurant()))
    grant, agent = staff(support=True)
    _, unverified = staff("no-mfa", support=True, mfa=False)
    _, finance = staff("finance", finance=True)
    for path in (AGENTS, OPTIONS):
        exchange(Client(), path, 401)
        exchange(unverified, path, 403)
        exchange(finance, path, 403)
        exchange(agent, path, 400, invalid="1")
    roster = exchange(agent, AGENTS, 200)
    assert {a["label"] for a in roster["agents"]} == {"support@example.test", "no-mfa@example.test"}
    assert exchange(agent, OPTIONS, 200)["cases"][0]["reference"] == case.reference
    payload = dict(grant_id=grant.pk, reference=case.reference, action="note",
                   body="Internal follow-up", submission_key="note-one", revision=case.revision)
    assert exchange(agent, ACTION, 201, payload)["messages"][-1]["body"] == payload["body"]
    assert exchange(agent, ACTION, 200, payload)["replayed"]
    exchange(agent, ACTION, 409, {**payload, "submission_key": "note-two"})
    grant.active = False
    grant.save()
    exchange(agent, ACTION, 401, payload)
    assert case.messages.filter(visibility="internal", body=payload["body"]).count() == 1


def test_finance_submission_and_independent_review(electronic_case_setup):
    web, _, _, order, case = electronic_case_setup
    support, agent = staff(support=True)
    finance, reviewer = staff("finance", finance=True)
    option = exchange(agent, OPTIONS, 200, reference=case.reference)["cases"][0]
    assert option["eligible"] and option["order_reference"] == order["reference"]
    payload = dict(grant_id=support.pk, reference=case.reference, order_reference=order["reference"],
                   amount="1.00", rationale="Private rationale", submission_key="finance-submit")
    req = exchange(agent, REQUESTS, 201, payload)
    assert exchange(agent, REQUESTS, 200, payload)["replayed"]
    assert req["amount"] == "1.00" and req["currency"] == order["currency"]
    assert exchange(reviewer, REQUESTS, 200, reference=case.reference)["requests"][0]["id"] == req["id"]
    assert not web.get("/api/v1/account/support/cases/refunds", {"reference": case.reference}).json()["refunds"]
    decision = dict(action="reject", grant_id=support.pk, request_id=req["id"],
                    revision=req["revision"], evidence="Private evidence", submission_key="decision")
    exchange(agent, DECISION, 403, decision)
    decision["grant_id"] = finance.pk
    assert exchange(reviewer, DECISION, 200, decision)["status"] == "rejected"
    assert exchange(reviewer, DECISION, 200, decision)["replayed"]
    customer = web.get("/api/v1/account/support/cases/refunds", {"reference": case.reference}).json()
    assert "amount" not in customer["refunds"][0] and "Private" not in str(customer)


@override_settings(DASHBOARD_ROLLOUT_GROUPS="support")
def test_role_checked_safe_rollout_no_replayed_writes():
    for name, role, path in (("support-refunds", "support", "refunds"),
                             ("finance-refunds", "finance", "finance-refunds")):
        grant, client = staff(role, **{role: True})
        legacy = "/api/v1/staff/console/" + name
        response = client.get(legacy, {"reference": "SC-AABBCCDD", "email": "secret"})
        assert response.status_code == 302
        assert response["Location"] == f"/admin/support/{path}?reference=SC-AABBCCDD"
        legacy_bypass = client.get(legacy, {"legacy": "1"})
        assert legacy_bypass.status_code == 302
        assert legacy_bypass["Location"] == f"/admin/support/{path}"
        legacy_post = client.post(legacy, {"grant_id": grant.pk})
        assert legacy_post.status_code == 410
        assert legacy_post.json() == {"error": "legacy_html_retired"}
        assert "no-store" in legacy_post["Cache-Control"]
        assert Client().get(legacy).status_code == 401
