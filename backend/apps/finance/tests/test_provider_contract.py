"""OpenAPI contract, auth/MFA/CSRF, scoping, idempotency, and concurrency tests for provider reconciliation."""

from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, timedelta
from threading import Barrier
from uuid import uuid4

import pytest
from django.db import connections
from django.test import Client
from django.utils import timezone
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.models import OperatorEvent
from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.helpers import SPEC
from apps.finance.ledger import OrderClearance
from apps.finance.provider_models import ProviderDecision, ProviderRecord, ProviderReport
from apps.finance.tests.fixtures import (
    approve_terms_via_http,
    finance_staff_client,
    post_json,
    staff_cookie_client,
)
from apps.finance.tests.journeys import deliver_order_via_http, use_fast_hasher

GET_URL = "/api/v1/staff/provider-reconciliation"
IMPORT_URL = "/api/v1/staff/provider-reconciliation/import"
RESOLVE_URL = "/api/v1/staff/provider-reconciliation/resolve"
LEGACY_PROVIDER_URL = "/api/v1/staff/console/provider"

seeded = catalog_conftest.seeded
pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def _fast_passwords(settings):
    use_fast_hasher(settings)


def _check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema}, format_checker=FormatChecker()
    ).validate(payload)


def _validate_response(response, path_key, method, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    definition = SPEC["paths"][path_key][method]["responses"][str(status)]
    data = response.json()
    _check_schema(data, definition["content"]["application/json"]["schema"])
    return data


def _validate_request(path_key, payload):
    schema = SPEC["paths"][path_key]["post"]["requestBody"]["content"]["application/json"]["schema"]
    _check_schema(payload, schema)


def _window_today():
    today = timezone.now().astimezone(UTC).date()
    return today.isoformat(), (today + timedelta(days=1)).isoformat()


def _attempt_id(journey):
    return journey["order"]["payment_url"].rsplit("/", 1)[-1]


def _approve_terms(finance, grant, restaurant, *, currency="ILS"):
    return approve_terms_via_http(
        finance,
        grant,
        restaurant,
        currency=currency,
        commission_basis="merchandise_subtotal",
        commission_rate_percent="10.00",
        delivery_responsibility="merchant",
        fee_allocation="delivery_owner",
        discount_funding="restaurant",
        rounding_policy="HALF_EVEN",
        effective_immediately=True,
        payout_evidence_ref=f"EVD-PROV157-{currency}",
    )


def _provider_client(email, *, mfa=True, native=False, finance=False):
    return staff_cookie_client(
        email,
        role="platform",
        mfa=mfa,
        native=native,
        provider_reconcile=True,
        finance=finance,
    )


def test_provider_api_enforces_auth_mfa_role_native_csrf_and_methods():
    anon = Client()
    assert _validate_response(
        anon.get(GET_URL), "/staff/provider-reconciliation", "get", 401
    ) == {"error": "unauthorized"}
    assert _validate_response(
        post_json(anon, IMPORT_URL, {}), "/staff/provider-reconciliation/import", "post", 401
    ) == {"error": "unauthorized"}
    assert _validate_response(
        post_json(anon, RESOLVE_URL, {}), "/staff/provider-reconciliation/resolve", "post", 401
    ) == {"error": "unauthorized"}

    customer, _, _ = staff_cookie_client("prov157-cust@example.test", role="customer")
    assert _validate_response(
        customer.get(GET_URL), "/staff/provider-reconciliation", "get", 403
    ) == {"error": "forbidden"}

    # Platform with provider_reconcile but no MFA -> 403.
    no_mfa, _, no_mfa_grant = _provider_client("prov157-nomfa@example.test", mfa=False)
    assert _validate_response(
        no_mfa.get(GET_URL), "/staff/provider-reconciliation", "get", 403
    ) == {"error": "forbidden"}
    start, end = _window_today()
    assert _validate_response(
        post_json(
            no_mfa,
            IMPORT_URL,
            {
                "grant_id": no_mfa_grant.pk,
                "start": start,
                "end": end,
                "currency": "ILS",
                "records": [],
            },
        ),
        "/staff/provider-reconciliation/import",
        "post",
        403,
    ) == {"error": "forbidden"}

    # Other platform capabilities (including finance-only) -> 403.
    for idx, cap in enumerate(("finance", "cashier", "operations", "support", "can_manage")):
        other, _, other_grant = staff_cookie_client(
            f"prov157-other-{idx}@example.test", role="platform", **{cap: True}
        )
        assert _validate_response(
            other.get(GET_URL), "/staff/provider-reconciliation", "get", 403
        ) == {"error": "forbidden"}
        assert _validate_response(
            post_json(
                other,
                RESOLVE_URL,
                {
                    "grant_id": other_grant.pk,
                    "record_id": str(uuid4()),
                    "revision": 1,
                    "decision": "hold",
                    "evidence": "ev",
                    "reason": "no permission",
                },
            ),
            "/staff/provider-reconciliation/resolve",
            "post",
            403,
        ) == {"error": "forbidden"}

    # Native bearer session rejected even with provider_reconcile + MFA.
    native, _, native_grant, native_headers = _provider_client(
        "prov157-native@example.test", native=True
    )
    assert _validate_response(
        native.get(GET_URL, **native_headers), "/staff/provider-reconciliation", "get", 403
    ) == {"error": "forbidden"}
    assert _validate_response(
        native.post(
            IMPORT_URL,
            {
                "grant_id": native_grant.pk,
                "start": start,
                "end": end,
                "currency": "ILS",
                "records": [],
            },
            content_type="application/json",
            **native_headers,
        ),
        "/staff/provider-reconciliation/import",
        "post",
        403,
    ) == {"error": "forbidden"}

    # Valid agent: mismatched X-Identity-ID -> 401, missing/wrong grant_id -> 403, methods -> 405.
    agent, user, grant = _provider_client("prov157-agent@example.test")
    assert _validate_response(
        agent.get(GET_URL, HTTP_X_IDENTITY_ID=str(user.pk + 999)),
        "/staff/provider-reconciliation",
        "get",
        401,
    ) == {"error": "unauthorized"}
    assert _validate_response(
        post_json(agent, IMPORT_URL, {"start": start, "end": end, "currency": "ILS", "records": []}),
        "/staff/provider-reconciliation/import",
        "post",
        403,
    ) == {"error": "forbidden"}
    assert _validate_response(
        post_json(
            agent,
            RESOLVE_URL,
            {
                "grant_id": grant.pk + 999,
                "record_id": str(uuid4()),
                "revision": 1,
                "decision": "hold",
                "evidence": "ev",
                "reason": "wrong grant",
            },
        ),
        "/staff/provider-reconciliation/resolve",
        "post",
        403,
    ) == {"error": "forbidden"}
    assert _validate_response(
        agent.post(GET_URL, {}, content_type="application/json"),
        "/staff/provider-reconciliation",
        "get",
        405,
    ) == {"error": "method_not_allowed"}
    assert _validate_response(
        agent.get(IMPORT_URL), "/staff/provider-reconciliation/import", "post", 405
    ) == {"error": "method_not_allowed"}
    assert _validate_response(
        agent.get(RESOLVE_URL), "/staff/provider-reconciliation/resolve", "post", 405
    ) == {"error": "method_not_allowed"}

    # CSRF check enabled on browser POST.
    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.cookies.update(agent.cookies)
    resp = csrf_client.post(
        IMPORT_URL,
        {"grant_id": grant.pk, "start": start, "end": end, "currency": "ILS", "records": []},
        content_type="application/json",
    )
    assert resp.status_code == 403


def test_provider_api_rejects_bad_queries_and_payloads():
    agent, _, grant = _provider_client("prov157-bad@example.test")
    start, end = _window_today()

    assert _validate_response(
        agent.get(f"{GET_URL}?format=json"), "/staff/provider-reconciliation", "get", 400
    ) == {"error": "invalid_query"}
    assert _validate_response(
        agent.get(f"{GET_URL}?unknown=1"), "/staff/provider-reconciliation", "get", 400
    ) == {"error": "invalid_query"}
    assert _validate_response(
        agent.get(f"{GET_URL}?currency=ILS&currency=USD"),
        "/staff/provider-reconciliation",
        "get",
        400,
    ) == {"error": "invalid_query"}
    for query in (
        "currency=il",
        "status=nope",
        "record_type=cash",
        "report_id=not-a-uuid",
        "page=0",
        "start=2026-12-02&end=2026-12-01",
    ):
        assert _validate_response(
            agent.get(f"{GET_URL}?{query}"), "/staff/provider-reconciliation", "get", 400
        ) == {"error": "invalid"}

    # Unknown body key / invalid records / non-JSON.
    assert _validate_response(
        post_json(
            agent,
            IMPORT_URL,
            {
                "grant_id": grant.pk,
                "start": start,
                "end": end,
                "currency": "ILS",
                "records": [],
                "extra": True,
            },
        ),
        "/staff/provider-reconciliation/import",
        "post",
        400,
    ) == {"error": "invalid"}
    assert _validate_response(
        post_json(
            agent,
            IMPORT_URL,
            {
                "grant_id": grant.pk,
                "start": start,
                "end": end,
                "currency": "ILS",
                "records": [{"provider_reference": "ref-1", "amount": "-5.00"}],
            },
        ),
        "/staff/provider-reconciliation/import",
        "post",
        400,
    ) == {"error": "invalid_records"}
    assert _validate_response(
        agent.post(IMPORT_URL, {"grant_id": grant.pk}),
        "/staff/provider-reconciliation/import",
        "post",
        400,
    ) == {"error": "invalid"}
    assert _validate_response(
        post_json(
            agent,
            RESOLVE_URL,
            {
                "grant_id": grant.pk,
                "record_id": str(uuid4()),
                "revision": 1,
                "decision": "hold",
                "evidence": "EVD-404",
                "reason": "Unknown record",
            },
        ),
        "/staff/provider-reconciliation/resolve",
        "post",
        404,
    ) == {"error": "record_not_found"}


def test_provider_reconciliation_import_filters_restricted_links_idempotency_and_resolve(
    settings, seeded
):
    finance, _, fin_grant = finance_staff_client("prov157-fin@example.test")
    agent, _, agent_grant = _provider_client("prov157-ops@example.test", finance=False)
    dual, _, _ = _provider_client("prov157-dual@example.test", finance=True)
    restaurant = seeded
    _approve_terms(finance, fin_grant, restaurant, currency="ILS")

    matched_order = deliver_order_via_http(
        settings, restaurant, payment_method="electronic", price="100.00", currency="ILS"
    )
    mismatch_order = deliver_order_via_http(
        settings, restaurant, payment_method="electronic", price="120.00", currency="ILS"
    )
    missing_order = deliver_order_via_http(
        settings, restaurant, payment_method="electronic", price="80.00", currency="ILS"
    )
    matched_ref = _attempt_id(matched_order)
    mismatch_ref = _attempt_id(mismatch_order)
    missing_ref = _attempt_id(missing_order)
    start, end = _window_today()

    # Before import, expected prepaid attempts appear under unreported_expected with masked ledger links.
    pre_agent = _validate_response(
        agent.get(GET_URL, {"start": start, "end": end, "currency": "ILS"}),
        "/staff/provider-reconciliation",
        "get",
        200,
    )
    assert pre_agent["can_view_ledger"] is False
    unreported_refs = {row["provider_reference"] for row in pre_agent["unreported_expected"]}
    assert {matched_ref, mismatch_ref, missing_ref} <= unreported_refs
    assert all(row["links"]["ledger_order"] is None for row in pre_agent["unreported_expected"])

    pre_dual = _validate_response(
        dual.get(GET_URL, {"start": start, "end": end, "currency": "ILS"}),
        "/staff/provider-reconciliation",
        "get",
        200,
    )
    assert pre_dual["can_view_ledger"] is True
    assert all(
        row["links"]["ledger_order"] and row["links"]["ledger_order"].startswith("/api/v1/staff/console/ledger?reference=")
        for row in pre_dual["unreported_expected"]
    )

    import_payload = {
        "grant_id": agent_grant.pk,
        "start": start,
        "end": end,
        "currency": "ILS",
        "report_key": "rep-157-main",
        "provider_name": "simulator",
        "records": [
            {
                "record_type": "payment",
                "provider_reference": matched_ref,
                "amount": "100.00",
                "currency": "ILS",
                "status": "settled",
            },
            {
                "record_type": "payment",
                "provider_reference": mismatch_ref,
                "amount": "115.00",
                "currency": "ILS",
                "status": "settled",
            },
            {
                "record_type": "payment",
                "provider_reference": matched_ref,
                "amount": "100.00",
                "currency": "ILS",
                "status": "settled",
            },
            {
                "record_type": "payment",
                "provider_reference": "ext-unmatched-157",
                "amount": "55.00",
                "currency": "ILS",
                "status": "disputed",
            },
        ],
    }
    _validate_request("/staff/provider-reconciliation/import", import_payload)
    imported = _validate_response(
        post_json(agent, IMPORT_URL, import_payload),
        "/staff/provider-reconciliation/import",
        "post",
        201,
    )
    assert imported["notice"] == "imported"
    assert imported["reprocessed"] is False
    report_id = imported["report"]["id"]
    statuses = {(r["provider_reference"], r["status"]) for r in imported["records"]}
    assert (matched_ref, "matched") in statuses
    assert (mismatch_ref, "mismatched") in statuses
    assert (matched_ref, "duplicated") in statuses
    assert ("ext-unmatched-157", "disputed") in statuses
    assert (missing_ref, "missing") in statuses

    totals = imported["totals_by_currency"]["ILS"]
    assert totals["counts"]["matched"] == 1
    assert totals["counts"]["mismatched"] == 1
    assert totals["counts"]["duplicated"] == 1
    assert totals["counts"]["disputed"] == 1
    assert totals["counts"]["missing"] == 1
    assert totals["unresolved_count"] == 4

    # Idempotent replay -> 200, reprocessed=True, zero duplicate reports or records.
    replay = _validate_response(
        post_json(agent, IMPORT_URL, import_payload),
        "/staff/provider-reconciliation/import",
        "post",
        200,
    )
    assert replay["reprocessed"] is True
    assert replay["notice"] == "reprocessed"
    assert ProviderReport.objects.filter(report_key="rep-157-main").count() == 1
    assert ProviderRecord.objects.filter(report_id=report_id).count() == len(imported["records"])

    # Divergent replay with same report_key -> 409 report_conflict.
    bad_replay = {**import_payload, "records": []}
    assert _validate_response(
        post_json(agent, IMPORT_URL, bad_replay),
        "/staff/provider-reconciliation/import",
        "post",
        409,
    ) == {"error": "report_conflict"}

    # Filtered GET and restricted vs dual ledger link visibility.
    filtered = _validate_response(
        agent.get(GET_URL, {"report_id": report_id, "status": "mismatched", "record_type": "payment"}),
        "/staff/provider-reconciliation",
        "get",
        200,
    )
    assert len(filtered["records"]) == 1
    mismatch_row = filtered["records"][0]
    assert mismatch_row["difference"] == "-5.00"
    assert mismatch_row["links"]["ledger_order"] is None

    dual_filtered = _validate_response(
        dual.get(GET_URL, {"report_id": report_id, "status": "mismatched"}),
        "/staff/provider-reconciliation",
        "get",
        200,
    )
    assert dual_filtered["records"][0]["links"]["ledger_order"] is not None

    # Hold -> Release lifecycle updates OrderClearance and ProviderDecision history.
    hold_payload = {
        "grant_id": agent_grant.pk,
        "record_id": mismatch_row["id"],
        "revision": mismatch_row["revision"],
        "decision": "hold",
        "evidence": "CASE-157-HOLD",
        "reason": "Investigating 5.00 ILS fee deduction",
    }
    _validate_request("/staff/provider-reconciliation/resolve", hold_payload)
    held = _validate_response(
        post_json(agent, RESOLVE_URL, hold_payload),
        "/staff/provider-reconciliation/resolve",
        "post",
        200,
    )
    assert held["notice"] == "resolved"
    assert held["record"]["resolution"] == "hold"
    assert held["record"]["revision"] == 2
    clearance = OrderClearance.objects.get(order_id=mismatch_order["order"]["id"])
    assert clearance.disputed is True
    assert clearance.provider_verified is False

    # Stale revision rejected -> 409 stale_revision.
    assert _validate_response(
        post_json(agent, RESOLVE_URL, hold_payload),
        "/staff/provider-reconciliation/resolve",
        "post",
        409,
    ) == {"error": "stale_revision"}

    release_payload = {
        "grant_id": agent_grant.pk,
        "record_id": mismatch_row["id"],
        "revision": held["record"]["revision"],
        "decision": "release",
        "evidence": "BANK-157-OK",
        "reason": "Fee deduction confirmed valid",
    }
    released = _validate_response(
        post_json(agent, RESOLVE_URL, release_payload),
        "/staff/provider-reconciliation/resolve",
        "post",
        200,
    )
    assert released["record"]["resolution"] == "release"
    assert released["record"]["resolved_effective"] is True
    assert len(released["record"]["decisions"]) == 2
    clearance.refresh_from_db()
    assert clearance.disputed is False
    assert clearance.provider_verified is True

    # Already resolved -> 409 already_resolved.
    assert _validate_response(
        post_json(
            agent,
            RESOLVE_URL,
            {**release_payload, "revision": released["record"]["revision"], "decision": "dismiss"},
        ),
        "/staff/provider-reconciliation/resolve",
        "post",
        409,
    ) == {"error": "already_resolved"}

    # Legacy JSON fallback returns exact same report & resolution state.
    legacy = agent.get(LEGACY_PROVIDER_URL, {"format": "json", "report_id": report_id})
    assert legacy.status_code == 200
    legacy_row = next(r for r in legacy.json()["records"] if r["id"] == mismatch_row["id"])
    assert legacy_row["resolution"] == "release"
    assert legacy_row["revision"] == released["record"]["revision"]
    assert OperatorEvent.objects.filter(action="provider_report_import").exists()
    assert OperatorEvent.objects.filter(action="provider_record_resolve").count() == 2


@pytest.mark.django_db(transaction=True)
def test_provider_resolve_concurrency_produces_single_decision():
    agent_a, _, grant_a = _provider_client("prov157-conc-a@example.test")
    agent_b, _, grant_b = _provider_client("prov157-conc-b@example.test")
    start, end = _window_today()

    imported = post_json(
        agent_a,
        IMPORT_URL,
        {
            "grant_id": grant_a.pk,
            "start": start,
            "end": end,
            "currency": "ILS",
            "report_key": "rep-157-conc",
            "records": [
                {
                    "record_type": "payment",
                    "provider_reference": "ext-conc-157",
                    "amount": "25.00",
                    "currency": "ILS",
                    "status": "settled",
                }
            ],
        },
    )
    assert imported.status_code == 201, imported.content
    rec = imported.json()["records"][0]
    barrier = Barrier(2)

    def submit(client, grant_id, evidence):
        connections.close_all()
        barrier.wait()
        try:
            resp = post_json(
                client,
                RESOLVE_URL,
                {
                    "grant_id": grant_id,
                    "record_id": rec["id"],
                    "revision": rec["revision"],
                    "decision": "dismiss",
                    "evidence": evidence,
                    "reason": "Concurrent review check",
                },
            )
            return resp.status_code, resp.json()
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(submit, agent_a, grant_a.pk, "EVD-CONC-A")
        f2 = pool.submit(submit, agent_b, grant_b.pk, "EVD-CONC-B")
        results = [f1.result(), f2.result()]

    statuses = sorted(code for code, _ in results)
    assert statuses == [200, 409], results
    conflict_body = next(body for code, body in results if code == 409)
    assert conflict_body["error"] in ("stale_revision", "conflict", "retry")
    assert ProviderDecision.objects.filter(record_id=rec["id"]).count() == 1
