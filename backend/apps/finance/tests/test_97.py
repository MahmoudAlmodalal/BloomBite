"""PostgreSQL-backed HTTP tests for provider reconciliation (#97)."""

import hmac
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier
from uuid import uuid4

import pytest
from django.db import connections
from django.test import Client
from django.utils import timezone

from apps.catalog.tests import conftest as catalog_conftest
from apps.finance.tests.fixtures import (
    approve_terms_via_http,
    finance_staff_client,
    post_json,
    staff_cookie_client,
)
from apps.finance.tests.journeys import (
    LEDGER_CONSOLE_URL,
    deliver_order_via_http,
    use_fast_hasher,
)

pytestmark = pytest.mark.django_db
seeded = catalog_conftest.seeded
PROVIDER_URL = "/api/v1/staff/console/provider"
REFUNDS_URL = "/api/v1/staff/console/refunds"
CALLBACK_URL = "/api/v1/payments/callback"


@pytest.fixture(autouse=True)
def _fast_passwords(settings):
    use_fast_hasher(settings)


def _provider_client(email="recon@example.test", *, language="en", mfa=True, native=False, **extra):
    return staff_cookie_client(
        email,
        role="platform",
        language=language,
        mfa=mfa,
        native=native,
        provider_reconcile=True,
        **extra,
    )


def _approve_10_pct(finance, grant, restaurant, *, currency="ILS"):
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
        payout_evidence_ref=f"EVD-PROV-{currency}",
    )


def _window_today():
    today = timezone.now().astimezone(UTC).date()
    return today.isoformat(), (today + timedelta(days=1)).isoformat()


def _attempt_id(journey):
    return journey["order"]["payment_url"].rsplit("/", 1)[-1]


def _import_report(
    client,
    grant_id,
    *,
    start,
    end,
    currency="ILS",
    records,
    report_key=None,
    provider_name="simulator",
):
    payload = {
        "grant_id": grant_id,
        "action": "import",
        "start": start,
        "end": end,
        "currency": currency,
        "provider_name": provider_name,
        "records": records,
    }
    if report_key is not None:
        payload["report_key"] = report_key
    return post_json(client, f"{PROVIDER_URL}?format=json", payload)


def _resolve_record(client, grant_id, record_id, *, revision, decision, evidence, reason):
    return post_json(
        client,
        f"{PROVIDER_URL}?format=json",
        {
            "grant_id": grant_id,
            "action": "resolve",
            "record_id": record_id,
            "revision": revision,
            "decision": decision,
            "evidence": evidence,
            "reason": reason,
        },
    )


def _provider_listing(client, *, start=None, end=None, currency="ILS", reference=None):
    params = {"format": "json"}
    if start is not None:
        params["start"] = start
    if end is not None:
        params["end"] = end
    if currency is not None:
        params["currency"] = currency
    if reference is not None:
        params["reference"] = reference
    resp = client.get(PROVIDER_URL, params)
    assert resp.status_code == 200, resp.content
    return resp.json()


def _refund_id(client, *, order_reference, start, end, currency="ILS"):
    rows = _provider_listing(
        client, start=start, end=end, currency=currency, reference=order_reference
    )["unreported_expected"]
    refund_rows = [row for row in rows if row["record_type"] == "refund"]
    assert len(refund_rows) == 1, refund_rows
    return refund_rows[0]["provider_reference"]


def _ledger_entries(finance, reference):
    resp = finance.get(LEDGER_CONSOLE_URL, {"format": "json", "reference": reference})
    assert resp.status_code == 200, resp.content
    entries = resp.json()["entries"]
    assert entries, resp.json()
    return entries


def _assert_eligibility(finance, reference, *, eligible, reason=""):
    entries = _ledger_entries(finance, reference)
    for entry in entries:
        assert entry["payout_eligible"] is eligible
        assert entry["hold_reason"] == reason
    return next(entry for entry in entries if entry["kind"] == "sale")


def _signed_callback(settings, attempt_id, *, amount, currency="ILS", status="paid"):
    body = json.dumps(
        {
            "attempt_id": attempt_id,
            "amount": amount,
            "currency": currency,
            "status": status,
        }
    ).encode()
    signature = hmac.digest(settings.PAYMENT_CREDENTIALS.encode(), body, "sha256").hex()
    return Client().post(
        CALLBACK_URL,
        body,
        content_type="application/json",
        HTTP_X_PAYMENT_SIGNATURE=signature,
    )


def test_access_controls_mfa_and_bilingual_console(seeded):
    anon = Client()
    assert anon.get(PROVIDER_URL).status_code == 401
    assert anon.get(f"{PROVIDER_URL}?format=json").status_code == 401

    customer, _, _ = staff_cookie_client("cust-p@example.test", role="customer")
    assert customer.get(PROVIDER_URL).status_code == 403

    owner, _, owner_grant = staff_cookie_client(
        "owner-p@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    assert owner.get(PROVIDER_URL).status_code == 403
    assert (
        _import_report(
            owner, owner_grant.pk, start="2026-12-01", end="2026-12-02", records=[]
        ).status_code
        == 403
    )

    for idx, flag in enumerate(
        (
            "finance",
            "can_manage",
            "operations",
            "support",
            "cashier",
            "settlement_prepare",
            "settlement_review",
            "payout_record",
            "payout_reconcile",
        )
    ):
        other, _, other_grant = staff_cookie_client(
            f"other-{idx}@example.test", role="platform", **{flag: True}
        )
        assert other.get(PROVIDER_URL).status_code == 403
        assert (
            _import_report(
                other, other_grant.pk, start="2026-12-01", end="2026-12-02", records=[]
            ).status_code
            == 403
        )

    nomfa, _, nomfa_grant = _provider_client("nomfa-p@example.test", mfa=False)
    assert nomfa.get(PROVIDER_URL).status_code == 403
    assert (
        _import_report(
            nomfa, nomfa_grant.pk, start="2026-12-01", end="2026-12-02", records=[]
        ).status_code
        == 403
    )

    native, _, native_grant, headers = _provider_client("native-p@example.test", native=True)
    assert native.get(PROVIDER_URL, **headers).status_code == 403
    assert (
        native.post(
            PROVIDER_URL,
            {
                "grant_id": native_grant.pk,
                "action": "import",
                "start": "2026-12-01",
                "end": "2026-12-02",
                "currency": "ILS",
                "records": [],
            },
            content_type="application/json",
            **headers,
        ).status_code
        == 403
    )

    recon_en, _, recon_grant = _provider_client("recon-en@example.test", language="en")
    recon_ar, _, _ = _provider_client("recon-ar@example.test", language="ar")

    en_resp = recon_en.get(PROVIDER_URL)
    assert en_resp.status_code == 302
    assert en_resp["Location"] == "/admin/finance/reconcile/provider"
    assert "no-store" in en_resp["Cache-Control"]

    ar_resp = recon_ar.get(PROVIDER_URL)
    assert ar_resp.status_code == 302
    assert ar_resp["Location"] == "/admin/finance/reconcile/provider"

    json_resp = recon_en.get(PROVIDER_URL, {"format": "json"})
    assert json_resp.status_code == 200
    data = json_resp.json()
    assert data["records"] == []
    assert data["reports"] == []
    assert data["totals_by_currency"] == {}

    assert (
        _import_report(
            recon_en, recon_grant.pk + 1, start="2026-12-01", end="2026-12-02", records=[]
        ).status_code
        == 403
    )

    assert (
        recon_en.get(PROVIDER_URL, {"start": "2026-12-05", "end": "2026-12-05"}).status_code == 400
    )
    assert (
        recon_en.get(PROVIDER_URL, {"start": "2026-12-06", "end": "2026-12-05"}).status_code == 400
    )
    assert recon_en.get(PROVIDER_URL, {"start": "2026-12-05T10:00:00"}).status_code == 400
    assert recon_en.get(PROVIDER_URL, {"currency": "ils"}).status_code == 400
    assert recon_en.get(PROVIDER_URL, {"currency": "IL"}).status_code == 400
    assert recon_en.get(f"{PROVIDER_URL}?currency=ILS&currency=USD").status_code == 400
    assert recon_en.get(PROVIDER_URL, {"format": "xml"}).status_code == 400
    assert recon_en.get(PROVIDER_URL, {"status": "bogus"}).status_code == 400
    assert recon_en.get(PROVIDER_URL, {"report_id": "not-a-uuid"}).status_code == 400


def test_matching_prepaid_payment_and_refund_idempotent_reprocess_and_drill_down(settings, seeded):
    finance, _, fin_grant = finance_staff_client()
    recon, _, recon_grant = _provider_client()
    _approve_10_pct(finance, fin_grant, seeded)

    start, end = _window_today()
    journey = deliver_order_via_http(
        settings, seeded, payment_method="electronic", price="100.00", fee="0.00"
    )
    order_id = journey["order"]["id"]
    order_ref = journey["order"]["reference"]
    attempt_id = _attempt_id(journey)

    refund_resp = post_json(
        finance,
        "/api/v1/staff/refunds/issue",
        {
            "grant_id": fin_grant.pk,
            "reference": order_ref,
            "claim": "claim-97-partial",
            "amount": "20.00",
            "reason": "Partial return",
            "evidence": "Support ticket #97",
        },
    )
    assert refund_resp.status_code == 200, refund_resp.content

    _assert_eligibility(finance, order_ref, eligible=False, reason="provider_unverified")

    unreported = _provider_listing(recon, start=start, end=end, currency="ILS")[
        "unreported_expected"
    ]
    refund_rows = [row for row in unreported if row["record_type"] == "refund"]
    assert len(refund_rows) == 1
    refund_id = refund_rows[0]["provider_reference"]
    assert {row["provider_reference"] for row in unreported} == {attempt_id, refund_id}

    records = [
        {
            "record_type": "payment",
            "provider_reference": attempt_id,
            "amount": "100.00",
            "currency": "ILS",
            "status": "settled",
        },
        {
            "record_type": "refund",
            "provider_reference": refund_id,
            "amount": "20.00",
            "currency": "ILS",
            "status": "refunded",
        },
    ]
    imported = _import_report(
        recon,
        recon_grant.pk,
        start=start,
        end=end,
        currency="ILS",
        records=records,
        report_key="rep-match-1",
    )
    assert imported.status_code == 201, imported.content
    data = imported.json()
    assert data["reprocessed"] is False
    totals = data["totals_by_currency"]["ILS"]
    assert totals["expected_payments"] == "100.00"
    assert totals["reported_payments"] == "100.00"
    assert totals["expected_refunds"] == "20.00"
    assert totals["reported_refunds"] == "20.00"
    assert totals["expected_net"] == "80.00"
    assert totals["reported_net"] == "80.00"
    assert totals["variance"] == "0.00"
    assert totals["unresolved_count"] == 0
    assert totals["counts"]["matched"] == 2

    pay_row = next(r for r in data["records"] if r["record_type"] == "payment")
    assert pay_row["status"] == "matched"
    assert pay_row["payout_eligible"] is True
    assert pay_row["clearance"]["provider_verified"] is True
    assert pay_row["clearance"]["disputed"] is False
    assert pay_row["links"] == {
        "order_timeline": f"/api/v1/staff/console/finance-history?order={order_id}#order",
        "payment_timeline": f"/api/v1/staff/console/finance-history?order={order_id}#payments",
        "ledger_order": f"/api/v1/staff/console/ledger?reference={order_ref}",
    }

    for link_key in ("order_timeline", "payment_timeline"):
        drill = recon.get(pay_row["links"][link_key])
        assert drill.status_code == 302, drill.content
        assert order_id in drill["Location"] or "/admin/" in drill["Location"]
        assert "no-store" in drill["Cache-Control"]
    assert recon.get(pay_row["links"]["ledger_order"]).status_code == 403

    ledger_drill = finance.get(f"{pay_row['links']['ledger_order']}&format=json")
    assert ledger_drill.status_code == 200, ledger_drill.content
    ledger_entries = ledger_drill.json()["entries"]
    assert {entry["kind"] for entry in ledger_entries} == {"sale", "refund"}
    ledger_entry = next(entry for entry in ledger_entries if entry["kind"] == "sale")
    assert ledger_entry["order_id"] == order_id
    assert ledger_entry["payout_eligible"] is True
    assert ledger_entry["hold_reason"] == ""
    assert ledger_entry["clearance"] == {
        "cash_verified": False,
        "provider_verified": True,
        "disputed": False,
    }

    # Reprocessing same report (even with reversed row order) leaves totals and rows unchanged.
    reprocessed = _import_report(
        recon,
        recon_grant.pk,
        start=start,
        end=end,
        currency="ILS",
        records=list(reversed(records)),
        report_key="rep-match-1",
    )
    assert reprocessed.status_code == 200
    assert reprocessed.json()["reprocessed"] is True
    assert reprocessed.json()["totals_by_currency"] == data["totals_by_currency"]
    listing = _provider_listing(recon, start=start, end=end, currency="ILS")
    assert len(listing["reports"]) == 1
    assert listing["reports"][0]["id"] == data["report"]["id"]
    assert len(listing["records"]) == 2
    assert listing["totals_by_currency"] == data["totals_by_currency"]

    # Same report_key with different content is rejected with 409.
    tampered = _import_report(
        recon,
        recon_grant.pk,
        start=start,
        end=end,
        currency="ILS",
        records=[{**records[0], "amount": "99.00"}],
        report_key="rep-match-1",
    )
    assert tampered.status_code == 409
    assert tampered.json()["error"] == "report_conflict"

    # Omitting report_key derives deterministic digest idempotency.
    auto_1 = _import_report(
        recon, recon_grant.pk, start=start, end=end, currency="ILS", records=[records[0]]
    )
    assert auto_1.status_code == 201
    auto_2 = _import_report(
        recon, recon_grant.pk, start=start, end=end, currency="ILS", records=[records[0]]
    )
    assert auto_2.status_code == 200
    assert auto_2.json()["reprocessed"] is True
    assert auto_2.json()["report"]["id"] == auto_1.json()["report"]["id"]
    # Second distinct report re-reporting an already reported attempt flags duplicate_prior_report.
    dup_rec = next(r for r in auto_1.json()["records"] if r["provider_reference"] == attempt_id)
    assert dup_rec["status"] == "duplicated"
    assert dup_rec["detail_code"] == "duplicate_prior_report"
    assert dup_rec["payout_eligible"] is False
    _assert_eligibility(finance, order_ref, eligible=False, reason="provider_unverified")


def test_detects_missing_duplicated_mismatched_disputed_cod_and_utc_cutoff(settings, seeded):
    finance, _, fin_grant = finance_staff_client()
    recon, _, recon_grant = _provider_client()
    _approve_10_pct(finance, fin_grant, seeded)

    start, _ = _window_today()

    def prepaid(price):
        j = deliver_order_via_http(settings, seeded, payment_method="electronic", price=price)
        return j["order"]["reference"], _attempt_id(j)

    matched_ref, matched_a = prepaid("100.00")
    missing_ref, missing_a = prepaid("40.00")
    amt_ref, amt_a = prepaid("50.00")
    cur_ref, cur_a = prepaid("30.00")
    disp_ref, disp_a = prepaid("60.00")
    dup_ref, dup_a = prepaid("25.00")
    outside_ref, outside_a = prepaid("70.00")

    cash_j = deliver_order_via_http(
        settings, seeded, payment_method="cash_on_delivery", price="80.00"
    )
    cash_ref = cash_j["order"]["reference"]

    outside_rows = _provider_listing(recon, currency="ILS", reference=outside_a)[
        "unreported_expected"
    ]
    assert len(outside_rows) == 1
    end = outside_rows[0]["created_at"]
    assert datetime.fromisoformat(end) > datetime.fromisoformat(f"{start}T00:00:00+00:00")

    unknown_ref = str(uuid4())
    resp = _import_report(
        recon,
        recon_grant.pk,
        start=start,
        end=end,
        currency="ILS",
        report_key="rep-mixed-1",
        records=[
            {
                "provider_reference": matched_a,
                "amount": "100.00",
                "currency": "ILS",
                "status": "settled",
            },
            {
                "provider_reference": amt_a,
                "amount": "45.00",
                "currency": "ILS",
                "status": "settled",
            },
            {
                "provider_reference": cur_a,
                "amount": "30.00",
                "currency": "USD",
                "status": "settled",
            },
            {
                "provider_reference": disp_a,
                "amount": "60.00",
                "currency": "ILS",
                "status": "disputed",
            },
            {
                "provider_reference": dup_a,
                "amount": "25.00",
                "currency": "ILS",
                "status": "settled",
            },
            {
                "provider_reference": dup_a,
                "amount": "25.00",
                "currency": "ILS",
                "status": "settled",
            },
            {
                "provider_reference": unknown_ref,
                "amount": "15.00",
                "currency": "ILS",
                "status": "settled",
            },
            {
                "provider_reference": cash_ref,
                "amount": "80.00",
                "currency": "ILS",
                "status": "settled",
            },
        ],
    )
    assert resp.status_code == 201, resp.content
    data = resp.json()
    by_ref = {}
    for row in data["records"]:
        by_ref.setdefault(row["provider_reference"], []).append(row)

    assert by_ref[matched_a][0]["status"] == "matched"
    assert by_ref[amt_a][0]["status"] == "mismatched"
    assert by_ref[amt_a][0]["detail_code"] == "amount_mismatch"
    assert by_ref[amt_a][0]["difference"] == "-5.00"
    assert by_ref[cur_a][0]["status"] == "mismatched"
    assert by_ref[cur_a][0]["detail_code"] == "currency_mismatch"
    assert by_ref[disp_a][0]["status"] == "disputed"
    assert by_ref[disp_a][0]["detail_code"] == "provider_disputed"
    assert [r["status"] for r in by_ref[dup_a]] == ["matched", "duplicated"]
    assert by_ref[dup_a][1]["detail_code"] == "duplicate_in_report"
    assert by_ref[missing_a][0]["status"] == "missing"
    assert by_ref[missing_a][0]["detail_code"] == "missing_from_report"
    assert by_ref[unknown_ref][0]["status"] == "missing"
    assert by_ref[unknown_ref][0]["detail_code"] == "missing_local"
    assert by_ref[cash_ref][0]["status"] == "mismatched"
    assert by_ref[cash_ref][0]["detail_code"] == "unexpected_cod"
    assert outside_a not in by_ref

    totals = data["totals_by_currency"]["ILS"]
    # Expected ILS: 100 + 40 + 50 + 30 + 60 + 25 = 305.00 (outside_a at exact UTC end excluded).
    # Reported ILS: 100 + 45 + 60 + 25 + 25 + 15 + 80 = 350.00 (USD 30.00 excluded from ILS sum).
    assert totals["expected_payments"] == "305.00"
    assert totals["reported_payments"] == "350.00"
    assert totals["variance"] == "45.00"
    assert totals["cross_currency_count"] == 1
    assert totals["unresolved_count"] == 7

    _assert_eligibility(finance, matched_ref, eligible=True, reason="")
    _assert_eligibility(finance, missing_ref, eligible=False, reason="provider_unverified")
    _assert_eligibility(finance, amt_ref, eligible=False, reason="provider_unverified")
    _assert_eligibility(finance, cur_ref, eligible=False, reason="provider_unverified")
    _assert_eligibility(finance, disp_ref, eligible=False, reason="disputed")
    _assert_eligibility(finance, dup_ref, eligible=False, reason="provider_unverified")
    _assert_eligibility(finance, outside_ref, eligible=False, reason="provider_unverified")

    # COD clearance is never modified by provider reconciliation.
    cash_entry = _assert_eligibility(finance, cash_ref, eligible=False, reason="cash_unverified")
    assert cash_entry["clearance"] == {
        "cash_verified": False,
        "provider_verified": False,
        "disputed": False,
    }


def test_payment_event_review_and_refund_mismatch_hold_order(settings, seeded):
    finance, _, fin_grant = finance_staff_client()
    recon, _, recon_grant = _provider_client()
    _approve_10_pct(finance, fin_grant, seeded)

    start, end = _window_today()
    j1 = deliver_order_via_http(settings, seeded, payment_method="electronic", price="100.00")
    o1_ref = j1["order"]["reference"]
    a1_id = _attempt_id(j1)
    mismatch_cb = _signed_callback(settings, a1_id, amount="99.00", currency="ILS", status="paid")
    assert mismatch_cb.status_code == 409, mismatch_cb.content
    assert mismatch_cb.json()["error"] == "payment_mismatch"

    j2 = deliver_order_via_http(settings, seeded, payment_method="electronic", price="100.00")
    o2_ref = j2["order"]["reference"]
    a2_id = _attempt_id(j2)
    assert (
        post_json(
            finance,
            "/api/v1/staff/refunds/issue",
            {
                "grant_id": fin_grant.pk,
                "reference": o2_ref,
                "claim": "claim-97-ref-mis",
                "amount": "15.00",
                "reason": "Partial refund",
                "evidence": "Case #97B",
            },
        ).status_code
        == 200
    )
    r2_id = _refund_id(recon, order_reference=o2_ref, start=start, end=end)

    resp = _import_report(
        recon,
        recon_grant.pk,
        start=start,
        end=end,
        currency="ILS",
        report_key="rep-events-1",
        records=[
            {
                "record_type": "payment",
                "provider_reference": a1_id,
                "amount": "100.00",
                "status": "settled",
            },
            {
                "record_type": "payment",
                "provider_reference": a2_id,
                "amount": "100.00",
                "status": "settled",
            },
            {
                "record_type": "refund",
                "provider_reference": r2_id,
                "amount": "20.00",
                "status": "refunded",
            },
        ],
    )
    assert resp.status_code == 201, resp.content
    by_ref = {r["provider_reference"]: r for r in resp.json()["records"]}

    assert by_ref[a1_id]["status"] == "disputed"
    assert by_ref[a1_id]["detail_code"] == "payment_event_review"
    _assert_eligibility(finance, o1_ref, eligible=False, reason="disputed")

    assert by_ref[a2_id]["status"] == "matched"
    assert by_ref[r2_id]["status"] == "mismatched"
    assert by_ref[r2_id]["detail_code"] == "amount_mismatch"
    _assert_eligibility(finance, o2_ref, eligible=False, reason="provider_unverified")

    # Resolving the mismatched refund releases o2.
    res = _resolve_record(
        recon,
        recon_grant.pk,
        by_ref[r2_id]["id"],
        revision=1,
        decision="release",
        evidence="BANK-ADJ-2026",
        reason="Processor refund adjustment confirmed",
    )
    assert res.status_code == 200, res.content
    _assert_eligibility(finance, o2_ref, eligible=True, reason="")


def test_resolution_requires_evidence_retains_history_immutability_and_html_form(settings, seeded):
    finance, _, fin_grant = finance_staff_client()
    recon, _, recon_grant = _provider_client(language="en")
    _approve_10_pct(finance, fin_grant, seeded)

    start, end = _window_today()
    j_disp = deliver_order_via_http(settings, seeded, payment_method="electronic", price="60.00")
    o_disp_ref = j_disp["order"]["reference"]
    a_disp_id = _attempt_id(j_disp)

    j_miss = deliver_order_via_http(settings, seeded, payment_method="electronic", price="40.00")
    o_miss_ref = j_miss["order"]["reference"]
    a_miss_id = _attempt_id(j_miss)

    j_dup = deliver_order_via_http(settings, seeded, payment_method="electronic", price="25.00")
    o_dup_ref = j_dup["order"]["reference"]
    a_dup_id = _attempt_id(j_dup)

    # Submit via browser HTML form with records_json.
    form_rows = [
        {
            "provider_reference": a_disp_id,
            "amount": "60.00",
            "currency": "ILS",
            "status": "disputed",
        },
        {
            "provider_reference": a_dup_id,
            "amount": "25.00",
            "currency": "ILS",
            "status": "settled",
        },
        {
            "provider_reference": a_dup_id,
            "amount": "25.00",
            "currency": "ILS",
            "status": "settled",
        },
    ]
    # Non-JSON legacy HTML form submission returns 410 without mutating DB.
    html_post = recon.post(
        PROVIDER_URL,
        {
            "grant_id": recon_grant.pk,
            "action": "import",
            "start": start,
            "end": end,
            "currency": "ILS",
            "report_key": "rep-html-1",
            "records_json": json.dumps(form_rows),
        },
    )
    assert html_post.status_code == 410, html_post.content
    assert html_post.json() == {"error": "legacy_html_retired"}
    assert "no-store" in html_post["Cache-Control"]
    assert _provider_listing(recon, start=start, end=end, currency="ILS")["reports"] == []

    # Submit the same report via JSON API.
    json_post = _import_report(
        recon,
        recon_grant.pk,
        start=start,
        end=end,
        currency="ILS",
        report_key="rep-html-1",
        records=form_rows,
    )
    assert json_post.status_code == 201, json_post.content

    listing = _provider_listing(recon, start=start, end=end, currency="ILS")
    original_report = listing["reports"][0]
    disp_rec = next(r for r in listing["records"] if r["provider_reference"] == a_disp_id)
    miss_rec = next(r for r in listing["records"] if r["provider_reference"] == a_miss_id)
    dup_rec = next(
        r
        for r in listing["records"]
        if r["provider_reference"] == a_dup_id and r["status"] == "duplicated"
    )

    # Empty evidence or reason rejected with 400.
    assert (
        _resolve_record(
            recon,
            recon_grant.pk,
            disp_rec["id"],
            revision=1,
            decision="release",
            evidence="",
            reason="ok",
        ).status_code
        == 400
    )
    assert (
        _resolve_record(
            recon,
            recon_grant.pk,
            disp_rec["id"],
            revision=1,
            decision="release",
            evidence="EV-1",
            reason="  ",
        ).status_code
        == 400
    )

    # Hold keeps disputed and appends history #1.
    held = _resolve_record(
        recon,
        recon_grant.pk,
        disp_rec["id"],
        revision=1,
        decision="hold",
        evidence="CB-OPEN-1",
        reason="Waiting on issuer response",
    )
    assert held.status_code == 200
    assert held.json()["record"]["revision"] == 2
    _assert_eligibility(finance, o_disp_ref, eligible=False, reason="disputed")

    # Stale revision rejected.
    assert (
        _resolve_record(
            recon,
            recon_grant.pk,
            disp_rec["id"],
            revision=1,
            decision="release",
            evidence="CB-WON-2",
            reason="Dispute won",
        ).status_code
        == 409
    )

    # Release clears hold and retains both decisions in history.
    released = _resolve_record(
        recon,
        recon_grant.pk,
        disp_rec["id"],
        revision=2,
        decision="release",
        evidence="CB-WON-2",
        reason="Dispute won by merchant",
    )
    assert released.status_code == 200
    rec_data = released.json()["record"]
    assert rec_data["revision"] == 3
    assert rec_data["payout_eligible"] is True
    assert [d["decision"] for d in rec_data["decisions"]] == ["hold", "release"]
    assert [d["evidence"] for d in rec_data["decisions"]] == ["CB-OPEN-1", "CB-WON-2"]
    assert [d["reason"] for d in rec_data["decisions"]] == [
        "Waiting on issuer response",
        "Dispute won by merchant",
    ]
    original_decisions = rec_data["decisions"]
    _assert_eligibility(finance, o_disp_ref, eligible=True, reason="")

    # Already resolved rejected with 409.
    assert (
        _resolve_record(
            recon,
            recon_grant.pk,
            disp_rec["id"],
            revision=3,
            decision="release",
            evidence="CB-DUP",
            reason="Retry",
        ).status_code
        == 409
    )

    # Dismissing a missing payment does NOT verify payout eligibility.
    assert (
        _resolve_record(
            recon,
            recon_grant.pk,
            miss_rec["id"],
            revision=1,
            decision="dismiss",
            evidence="NOTE-1",
            reason="No bank receipt yet",
        ).status_code
        == 200
    )
    _assert_eligibility(finance, o_miss_ref, eligible=False, reason="provider_unverified")

    # Dismissing duplicate row while line 1 is matched releases o_dup.
    assert (
        _resolve_record(
            recon,
            recon_grant.pk,
            dup_rec["id"],
            revision=1,
            decision="dismiss",
            evidence="DUP-CONFIRMED",
            reason="Processor settled once",
        ).status_code
        == 200
    )
    _assert_eligibility(finance, o_dup_ref, eligible=True, reason="")

    # Reprocessing same report and rejecting conflicting key preserve report and decision history.
    reproc = _import_report(
        recon,
        recon_grant.pk,
        start=start,
        end=end,
        currency="ILS",
        records=form_rows,
        report_key="rep-html-1",
    )
    assert reproc.status_code == 200
    assert reproc.json()["reprocessed"] is True
    _assert_eligibility(finance, o_disp_ref, eligible=True, reason="")

    tampered = _import_report(
        recon,
        recon_grant.pk,
        start=start,
        end=end,
        currency="ILS",
        provider_name="tampered",
        records=form_rows,
        report_key="rep-html-1",
    )
    assert tampered.status_code == 409
    assert tampered.json()["error"] == "report_conflict"

    listing_after = _provider_listing(recon, start=start, end=end, currency="ILS")
    assert listing_after["reports"] == [original_report]
    disp_after = next(r for r in listing_after["records"] if r["provider_reference"] == a_disp_id)
    assert disp_after["revision"] == 3
    assert disp_after["payout_eligible"] is True
    assert disp_after["decisions"] == original_decisions


@pytest.mark.django_db(transaction=True)
def test_concurrent_duplicate_import_and_resolution_race(settings, seeded):
    finance, _, fin_grant = finance_staff_client()
    r1, _, g1 = _provider_client("r1@example.test")
    r2, _, g2 = _provider_client("r2@example.test")
    _approve_10_pct(finance, fin_grant, seeded)

    start, end = _window_today()
    j = deliver_order_via_http(settings, seeded, payment_method="electronic", price="100.00")
    o_ref = j["order"]["reference"]
    a_id = _attempt_id(j)
    rows = [{"provider_reference": a_id, "amount": "95.00", "currency": "ILS", "status": "settled"}]

    barrier = Barrier(2)

    def run_import(args):
        client, gid = args
        try:
            barrier.wait(timeout=5)
            return _import_report(
                client,
                gid,
                start=start,
                end=end,
                currency="ILS",
                records=rows,
                report_key="rep-race-1",
            ).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        imp_codes = sorted(pool.map(run_import, [(r1, g1.pk), (r2, g2.pk)]))
    assert imp_codes == [200, 201]

    listing = _provider_listing(r1, start=start, end=end, currency="ILS")
    assert [r["report_key"] for r in listing["reports"]] == ["rep-race-1"]
    rec = next(r for r in listing["records"] if r["provider_reference"] == a_id)

    barrier2 = Barrier(2)

    def run_resolve(args):
        client, gid, evidence = args
        try:
            barrier2.wait(timeout=5)
            return _resolve_record(
                client,
                gid,
                rec["id"],
                revision=1,
                decision="release",
                evidence=evidence,
                reason="Race test",
            ).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        res_codes = sorted(pool.map(run_resolve, [(r1, g1.pk, "EV-A"), (r2, g2.pk, "EV-B")]))
    assert res_codes == [200, 409]

    after_listing = _provider_listing(r1, start=start, end=end, currency="ILS", reference=a_id)
    assert len(after_listing["records"]) == 1
    updated = after_listing["records"][0]
    assert updated["revision"] == 2
    assert len(updated["decisions"]) == 1
    assert updated["decisions"][0]["decision"] == "release"
    assert updated["decisions"][0]["evidence"] in ("EV-A", "EV-B")
    assert updated["payout_eligible"] is True
    _assert_eligibility(finance, o_ref, eligible=True, reason="")


def test_releasing_a_payment_does_not_verify_an_unreported_refund(settings, seeded):
    finance, _, grant = finance_staff_client()
    recon, _, reviewer = _provider_client()
    _approve_10_pct(finance, grant, seeded)
    journey = deliver_order_via_http(settings, seeded, payment_method="electronic")
    reference = journey["order"]["reference"]
    start, end = _window_today()
    report = _import_report(
        recon,
        reviewer.pk,
        start=start,
        end=end,
        report_key="before-refund",
        records=[
            {"provider_reference": _attempt_id(journey), "amount": "99.00", "status": "settled"}
        ],
    )
    assert report.status_code == 201
    record = report.json()["records"][0]
    assert (
        post_json(
            finance,
            "/api/v1/staff/refunds/issue",
            {
                "grant_id": grant.pk,
                "reference": reference,
                "claim": "late-refund",
                "amount": "15.00",
                "reason": "Missing item",
                "evidence": "Order review",
            },
        ).status_code
        == 200
    )
    result = _resolve_record(
        recon,
        reviewer.pk,
        record["id"],
        revision=1,
        decision="release",
        reason="Verified original collection",
        evidence="Statement 123",
    )
    assert result.status_code == 200
    _assert_eligibility(finance, reference, eligible=False, reason="provider_unverified")


@pytest.mark.django_db
def test_new_mismatch_after_provider_match_blocks_payout(settings, seeded):
    finance, _, grant = finance_staff_client()
    recon, _, reviewer = _provider_client()
    _approve_10_pct(finance, grant, seeded)
    journey = deliver_order_via_http(settings, seeded, payment_method="electronic")
    start, end = _window_today()
    attempt = _attempt_id(journey)
    ref = journey["order"]["reference"]
    report = _import_report(
        recon,
        reviewer.pk,
        start=start,
        end=end,
        report_key="before-mismatch",
        records=[{"provider_reference": attempt, "amount": "100.00", "status": "settled"}],
    )
    assert report.status_code == 201
    _assert_eligibility(finance, ref, eligible=True)
    assert _signed_callback(settings, attempt, amount="90.00").status_code == 409
    _assert_eligibility(finance, ref, eligible=False, reason="payment_review")
