"""PostgreSQL HTTP boundary tests for settlement batches (#99)."""

from datetime import UTC, timedelta

import pytest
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
    deliver_order_via_http,
    make_customer,
    make_driver,
    use_fast_hasher,
)

pytestmark = pytest.mark.django_db
seeded = catalog_conftest.seeded

BATCHES_URL = "/api/v1/staff/console/batches"
HANDOVERS_URL = "/api/v1/staff/console/handovers"
PROVIDER_URL = "/api/v1/staff/console/provider"
ADJUSTMENTS_URL = "/api/v1/staff/console/adjustments"
REFUNDS_URL = "/api/v1/staff/console/refunds"


@pytest.fixture(autouse=True)
def _fast_passwords(settings):
    use_fast_hasher(settings)


def _today_window():
    start = timezone.now().astimezone(UTC).date()
    return start.isoformat(), (start + timedelta(days=1)).isoformat()


def _prep_client(email="prep-99@example.test", *, language="en", mfa=True, native=False, **extra):
    return staff_cookie_client(
        email,
        role="platform",
        language=language,
        mfa=mfa,
        native=native,
        settlement_prepare=True,
        **extra,
    )


def _review_client(
    email="review-99@example.test", *, language="en", mfa=True, native=False, **extra
):
    return staff_cookie_client(
        email,
        role="platform",
        language=language,
        mfa=mfa,
        native=native,
        settlement_review=True,
        **extra,
    )


def test_access_mfa_native_query_validation_and_bilingual_empty_state(seeded):
    assert Client().get(BATCHES_URL).status_code == 401
    assert Client().get(BATCHES_URL, {"format": "json"}).status_code == 401

    customer, _, _ = staff_cookie_client("cust-99@example.test", role="customer")
    owner, _, _ = staff_cookie_client(
        "owner-99@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    finance_only, _, fin_grant = finance_staff_client("fin-99@example.test")
    cashier, _, _ = staff_cookie_client("cash-99@example.test", cashier=True)
    recon, _, _ = staff_cookie_client("recon-99@example.test", provider_reconcile=True)
    payout_rec, _, _ = staff_cookie_client("payrec-99@example.test", payout_record=True)
    payout_recon, _, _ = staff_cookie_client("payrecon-99@example.test", payout_reconcile=True)
    ops, _, _ = staff_cookie_client("ops-99@example.test", operations=True)
    support, _, _ = staff_cookie_client("sup-99@example.test", support=True)
    admin, _, _ = staff_cookie_client("adm-99@example.test", can_manage=True)
    prep_nomfa, _, prep_nomfa_grant = _prep_client("prep-nomfa-99@example.test", mfa=False)
    rev_nomfa, _, rev_nomfa_grant = _review_client("rev-nomfa-99@example.test", mfa=False)
    prep_native, _, prep_nat_grant, prep_headers = _prep_client(
        "prep-nat-99@example.test", native=True
    )
    rev_native, _, rev_nat_grant, rev_headers = _review_client(
        "rev-nat-99@example.test", native=True
    )
    _, driver_client = make_driver(seeded, email="drv-99@example.test")

    for client in (
        customer,
        owner,
        finance_only,
        cashier,
        recon,
        payout_rec,
        payout_recon,
        ops,
        support,
        admin,
        prep_nomfa,
        rev_nomfa,
        driver_client,
    ):
        assert client.get(BATCHES_URL).status_code == 403
        assert client.get(BATCHES_URL, {"format": "json"}).status_code == 403

    assert prep_native.get(BATCHES_URL, **prep_headers).status_code == 403
    assert rev_native.get(BATCHES_URL, **rev_headers).status_code == 403

    start, end = _today_window()
    assert (
        post_json(
            finance_only,
            BATCHES_URL,
            {
                "grant_id": fin_grant.pk,
                "action": "prepare",
                "beneficiary_type": "restaurant",
                "beneficiary_id": str(seeded.pk),
                "currency": "ILS",
                "start": start,
                "end": end,
            },
        ).status_code
        == 403
    )
    assert (
        post_json(
            prep_nomfa,
            BATCHES_URL,
            {
                "grant_id": prep_nomfa_grant.pk,
                "action": "prepare",
                "beneficiary_type": "restaurant",
                "beneficiary_id": str(seeded.pk),
                "currency": "ILS",
                "start": start,
                "end": end,
            },
        ).status_code
        == 403
    )
    assert (
        prep_native.post(
            BATCHES_URL,
            {
                "grant_id": prep_nat_grant.pk,
                "action": "prepare",
                "beneficiary_type": "restaurant",
                "beneficiary_id": str(seeded.pk),
                "currency": "ILS",
                "start": start,
                "end": end,
            },
            content_type="application/json",
            **prep_headers,
        ).status_code
        == 403
    )
    assert (
        rev_native.post(
            BATCHES_URL,
            {"grant_id": rev_nat_grant.pk, "action": "approve"},
            content_type="application/json",
            **rev_headers,
        ).status_code
        == 403
    )
    assert (
        post_json(
            rev_nomfa,
            BATCHES_URL,
            {"grant_id": rev_nomfa_grant.pk, "action": "approve"},
        ).status_code
        == 403
    )

    prep_en, _, prep_grant = _prep_client("prep-en-99@example.test", language="en")
    prep_ar, _, _ = _prep_client("prep-ar-99@example.test", language="ar")
    rev_en, _, rev_grant = _review_client("rev-en-99@example.test", language="en")

    assert prep_en.get(BATCHES_URL, {"grant_id": prep_grant.pk + 99}).status_code == 403

    for params in (
        {"format": "xml"},
        {"currency": "ils"},
        {"start": "2026-12-20", "end": "2026-12-20"},
        {"start": "9999-12-31"},
        {"end": "0001-01-01"},
        {"start": "2026-12-21", "end": "2026-12-20"},
        {"start": "2026-12-20T00:00:00Z"},
        {"beneficiary_type": "vendor"},
        {"beneficiary_id": str(seeded.pk)},
        {"beneficiary_type": "driver", "beneficiary_id": "not-an-int"},
        {"beneficiary_type": "restaurant", "beneficiary_id": "123"},
        {"status": "paid"},
        {"batch_id": "not-a-uuid"},
        {"unknown": "1"},
        [("currency", "ILS"), ("currency", "USD")],
    ):
        assert prep_en.get(BATCHES_URL, params).status_code == 400, params

    html_en = prep_en.get(BATCHES_URL)
    assert html_en.status_code == 302
    assert html_en["Location"] == "/admin/finance/settlements/batches"
    assert "no-store" in html_en["Cache-Control"]

    html_ar = prep_ar.get(BATCHES_URL)
    assert html_ar.status_code == 302
    assert html_ar["Location"] == "/admin/finance/settlements/batches"
    assert "no-store" in html_ar["Cache-Control"]

    empty_json = rev_en.get(BATCHES_URL, {"format": "json", "start": start, "end": end})
    assert empty_json.status_code == 200
    data = empty_json.json()
    assert data["timezone"] == "UTC"
    assert data["filters"]["start"] == start
    assert data["filters"]["end"] == end
    assert data["batches"] == []
    assert data["preview"] == []
    assert data["selected_batch"] is None

    # Wrong grant_id on POST is rejected.
    assert (
        post_json(
            prep_en,
            BATCHES_URL,
            {
                "grant_id": rev_grant.pk,
                "action": "prepare",
                "beneficiary_type": "restaurant",
                "beneficiary_id": str(seeded.pk),
                "currency": "ILS",
                "start": start,
                "end": end,
            },
        ).status_code
        == 403
    )


def _approve_driver_fee_terms(finance, grant, restaurant, *, currency="ILS", rate="10.00"):
    return approve_terms_via_http(
        finance,
        grant,
        restaurant,
        currency=currency,
        commission_basis="merchandise_subtotal",
        commission_rate_percent=rate,
        delivery_responsibility="fulfillment_mode",
        fee_allocation="driver",
        discount_funding="restaurant",
        rounding_policy="HALF_EVEN",
        effective_immediately=True,
        payout_evidence_ref=f"EVD-99-{currency}-{rate}",
    )


def _record_handover_http(cashier, cashier_grant, order_ref, amount, *, ref, evidence="slip:99"):
    now_iso = timezone.now().replace(microsecond=0).isoformat().replace("+00:00", "Z")
    resp = post_json(
        cashier,
        f"{HANDOVERS_URL}?format=json",
        {
            "grant_id": cashier_grant.pk,
            "action": "record_handover",
            "order_reference": order_ref,
            "handover_reference": ref,
            "amount": amount,
            "received_at": now_iso,
            "evidence": evidence,
        },
    )
    assert resp.status_code in (200, 201), resp.content
    return resp.json()


def _provider_verify_order_http(
    recon, recon_grant, order_ref, *, currency="ILS", status="settled", report_key=None
):
    start, end = _today_window()
    listing = recon.get(
        PROVIDER_URL, {"format": "json", "start": start, "end": end, "currency": currency}
    )
    assert listing.status_code == 200, listing.content
    matches = [
        row for row in listing.json()["unreported_expected"] if row["order_reference"] == order_ref
    ]
    assert matches, f"No unreported provider record for {order_ref}: {listing.json()}"
    records = [
        {
            "record_type": row["record_type"],
            "provider_reference": row["provider_reference"],
            "amount": row["expected_amount"],
            "currency": currency,
            "status": "refunded" if row["record_type"] == "refund" else status,
        }
        for row in matches
    ]
    payload = {
        "grant_id": recon_grant.pk,
        "action": "import",
        "start": start,
        "end": end,
        "currency": currency,
        "records": records,
    }
    if report_key:
        payload["report_key"] = report_key
    resp = post_json(recon, f"{PROVIDER_URL}?format=json", payload)
    assert resp.status_code in (200, 201), resp.content
    return resp.json()


def test_prepare_groups_beneficiaries_independently_and_separates_excluded_buckets(
    settings, seeded
):
    finance, _, fin_grant = finance_staff_client("fin-99-s2@example.test")
    cashier, _, cash_grant = staff_cookie_client("cash-99-s2@example.test", cashier=True)
    recon, _, recon_grant = staff_cookie_client("recon-99-s2@example.test", provider_reconcile=True)
    prep, _, prep_grant = _prep_client("prep-99-s2@example.test")

    customer = make_customer("cust-99-s2@example.test")
    driver, driver_client = make_driver(seeded, email="drv-99-s2@example.test", name="Rider 99")

    # 1. Held order delivered BEFORE approved terms -> unposted_orders (held bucket).
    deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        mode="merchant",
        price="40.00",
        fee="0.00",
    )

    _approve_driver_fee_terms(finance, fin_grant, seeded, currency="ILS", rate="10.00")

    # 2. Verified COD order: 100.00 merch + 5.00 fee -> restaurant 90.00, driver 5.00.
    cod_ok = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        mode="merchant",
        price="100.00",
        fee="5.00",
    )
    _record_handover_http(
        cashier, cash_grant, cod_ok["order"]["reference"], "105.00", ref="HOV-99-OK"
    )

    # 3. Unreconciled COD order (no handover): restaurant 45.00, driver 3.00.
    cod_unrec = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        mode="merchant",
        price="50.00",
        fee="3.00",
    )

    # 4. Verified prepaid order: 80.00 merch + 4.00 fee -> restaurant 72.00, driver 4.00.
    prepaid_ok = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="electronic",
        mode="merchant",
        price="80.00",
        fee="4.00",
    )
    _provider_verify_order_http(
        recon, recon_grant, prepaid_ok["order"]["reference"], report_key="rep-99-s2-ok"
    )

    # 5. Disputed prepaid order: 60.00 merch + 2.00 fee -> restaurant 54.00, driver 2.00.
    prepaid_disp = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="electronic",
        mode="merchant",
        price="60.00",
        fee="2.00",
    )
    _provider_verify_order_http(
        recon,
        recon_grant,
        prepaid_disp["order"]["reference"],
        status="disputed",
        report_key="rep-99-s2-disp",
    )

    start, end = _today_window()
    preview_resp = prep.get(
        BATCHES_URL, {"format": "json", "start": start, "end": end, "currency": "ILS"}
    )
    assert preview_resp.status_code == 200, preview_resp.content
    groups = {
        (g["beneficiary_type"], g["beneficiary_id"], g["currency"]): g
        for g in preview_resp.json()["preview"]
    }

    rest_group = groups[("restaurant", str(seeded.pk), "ILS")]
    assert rest_group["eligible_count"] == 2
    assert rest_group["eligible_total"] == "162.00"
    assert rest_group["carry_in_total"] == "0.00"
    assert rest_group["reconciles"] is True
    assert rest_group["excluded"]["unreconciled_total"] == "45.00"
    assert rest_group["excluded"]["unreconciled_count"] == 1
    assert rest_group["excluded"]["disputed_total"] == "54.00"
    assert rest_group["excluded"]["disputed_count"] == 1
    assert rest_group["excluded"]["held_count"] == 1
    assert len(rest_group["excluded"]["unposted_orders"]) == 1
    excluded_refs = {row["order_reference"] for row in rest_group["excluded"]["entries"]}
    assert excluded_refs == {cod_unrec["order"]["reference"], prepaid_disp["order"]["reference"]}

    drv_group = groups[("driver", str(driver.pk), "ILS")]
    assert drv_group["eligible_count"] == 2
    assert drv_group["eligible_total"] == "9.00"
    assert drv_group["reconciles"] is True
    assert drv_group["excluded"]["unreconciled_total"] == "3.00"
    assert drv_group["excluded"]["disputed_total"] == "2.00"

    # Explicit window outside today returns empty preview (reporting cutoff enforced).
    tomorrow = (timezone.now().astimezone(UTC).date() + timedelta(days=1)).isoformat()
    day_after = (timezone.now().astimezone(UTC).date() + timedelta(days=2)).isoformat()
    outside = prep.get(
        BATCHES_URL, {"format": "json", "start": tomorrow, "end": day_after, "currency": "ILS"}
    )
    assert outside.status_code == 200
    assert outside.json()["preview"] == []

    # Prepare restaurant batch and driver batch independently from the SAME verified entries.
    rest_prep = post_json(
        prep,
        BATCHES_URL,
        {
            "grant_id": prep_grant.pk,
            "action": "prepare",
            "beneficiary_type": "restaurant",
            "beneficiary_id": str(seeded.pk),
            "currency": "ILS",
            "start": start,
            "end": end,
            "notes": "Restaurant daily settlement",
        },
    )
    assert rest_prep.status_code == 201, rest_prep.content
    rest_batch = rest_prep.json()["batch"]
    assert rest_batch["status"] == "pending_review"
    assert rest_batch["beneficiary_type"] == "restaurant"
    assert rest_batch["total_amount"] == "162.00"
    assert rest_batch["entry_count"] == 2
    assert rest_batch["reconciles"] is True
    assert {item["order_reference"] for item in rest_batch["items"]} == {
        cod_ok["order"]["reference"],
        prepaid_ok["order"]["reference"],
    }

    drv_prep = post_json(
        prep,
        BATCHES_URL,
        {
            "grant_id": prep_grant.pk,
            "action": "prepare",
            "beneficiary_type": "driver",
            "beneficiary_id": str(driver.pk),
            "currency": "ILS",
            "start": start,
            "end": end,
            "notes": "Driver daily settlement",
        },
    )
    assert drv_prep.status_code == 201, drv_prep.content
    drv_batch = drv_prep.json()["batch"]
    assert drv_batch["beneficiary_type"] == "driver"
    assert drv_batch["total_amount"] == "9.00"
    assert drv_batch["entry_count"] == 2
    assert drv_batch["reconciles"] is True
    assert {item["order_reference"] for item in drv_batch["items"]} == {
        cod_ok["order"]["reference"],
        prepaid_ok["order"]["reference"],
    }


def test_review_separation_self_approval_return_releases_reservations_and_resubmit(
    settings, seeded
):
    finance, _, fin_grant = finance_staff_client("fin-99-s3@example.test")
    cashier, _, cash_grant = staff_cookie_client("cash-99-s3@example.test", cashier=True)
    prep, _, prep_grant = _prep_client("prep-99-s3@example.test")
    prep2, _, prep2_grant = _prep_client("prep2-99-s3@example.test")
    rev, _, rev_grant = _review_client("rev-99-s3@example.test")
    both, _, both_grant = staff_cookie_client(
        "both-99-s3@example.test",
        role="platform",
        settlement_prepare=True,
        settlement_review=True,
    )

    _approve_driver_fee_terms(finance, fin_grant, seeded, currency="ILS", rate="10.00")
    customer = make_customer("cust-99-s3@example.test")
    driver, driver_client = make_driver(seeded, email="drv-99-s3@example.test")

    order1 = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        price="100.00",
        fee="0.00",
    )
    _record_handover_http(
        cashier, cash_grant, order1["order"]["reference"], "100.00", ref="HOV-99-S3-1"
    )
    start, end = _today_window()

    # Reviewer-only cannot prepare.
    assert (
        post_json(
            rev,
            BATCHES_URL,
            {
                "grant_id": rev_grant.pk,
                "action": "prepare",
                "beneficiary_type": "restaurant",
                "beneficiary_id": str(seeded.pk),
                "currency": "ILS",
                "start": start,
                "end": end,
            },
        ).status_code
        == 403
    )

    # Dual-permission user prepares a batch and must NOT be able to self-approve or self-return.
    created = post_json(
        both,
        BATCHES_URL,
        {
            "grant_id": both_grant.pk,
            "action": "prepare",
            "beneficiary_type": "restaurant",
            "beneficiary_id": str(seeded.pk),
            "currency": "ILS",
            "start": start,
            "end": end,
        },
    )
    assert created.status_code == 201, created.content
    batch = created.json()["batch"]
    assert batch["total_amount"] == "90.00"

    # Preparer-only cannot approve or return.
    assert (
        post_json(
            prep,
            BATCHES_URL,
            {
                "grant_id": prep_grant.pk,
                "action": "approve",
                "batch_id": batch["id"],
                "revision": batch["revision"],
            },
        ).status_code
        == 403
    )
    assert (
        post_json(
            prep,
            BATCHES_URL,
            {
                "grant_id": prep_grant.pk,
                "action": "return",
                "batch_id": batch["id"],
                "revision": batch["revision"],
                "reason": "nope",
            },
        ).status_code
        == 403
    )

    # Self-approval and self-return denied for preparer even with settlement_review.
    self_app = post_json(
        both,
        BATCHES_URL,
        {
            "grant_id": both_grant.pk,
            "action": "approve",
            "batch_id": batch["id"],
            "revision": batch["revision"],
        },
    )
    assert self_app.status_code == 403, self_app.content
    assert self_app.json()["error"] == "self_approval_forbidden"

    self_ret = post_json(
        both,
        BATCHES_URL,
        {
            "grant_id": both_grant.pk,
            "action": "return",
            "batch_id": batch["id"],
            "revision": batch["revision"],
            "reason": "self return",
        },
    )
    assert self_ret.status_code == 403, self_ret.content

    # Return without reason is 400.
    assert (
        post_json(
            rev,
            BATCHES_URL,
            {
                "grant_id": rev_grant.pk,
                "action": "return",
                "batch_id": batch["id"],
                "revision": batch["revision"],
                "reason": "   ",
            },
        ).status_code
        == 400
    )

    # Independent reviewer returns with reason -> releases reservation.
    returned = post_json(
        rev,
        BATCHES_URL,
        {
            "grant_id": rev_grant.pk,
            "action": "return",
            "batch_id": batch["id"],
            "revision": batch["revision"],
            "reason": "Include second verified order",
        },
    )
    assert returned.status_code == 200, returned.content
    batch = returned.json()["batch"]
    assert batch["status"] == "returned"
    assert batch["revision"] == 2
    assert batch["return_reason"] == "Include second verified order"
    assert all(item["active"] is False for item in batch["items"])

    # Released entry appears eligible again in preview!
    preview = prep.get(
        BATCHES_URL, {"format": "json", "start": start, "end": end, "currency": "ILS"}
    ).json()["preview"]
    assert preview[0]["eligible_count"] == 1
    assert preview[0]["already_included_count"] == 0

    # Add a second verified order before resubmitting.
    order2 = deliver_order_via_http(
        settings,
        seeded,
        customer=customer,
        driver_device=(driver, driver_client),
        payment_method="cash_on_delivery",
        price="50.00",
        fee="0.00",
    )
    _record_handover_http(
        cashier, cash_grant, order2["order"]["reference"], "50.00", ref="HOV-99-S3-2"
    )

    # Reviewer-only cannot resubmit; stale revision fails 409; approve on returned fails 409.
    assert (
        post_json(
            rev,
            BATCHES_URL,
            {
                "grant_id": rev_grant.pk,
                "action": "resubmit",
                "batch_id": batch["id"],
                "revision": batch["revision"],
                "reason": "retry",
            },
        ).status_code
        == 403
    )
    assert (
        post_json(
            prep2,
            BATCHES_URL,
            {
                "grant_id": prep2_grant.pk,
                "action": "resubmit",
                "batch_id": batch["id"],
                "revision": 1,
                "reason": "stale",
            },
        ).status_code
        == 409
    )
    assert (
        post_json(
            rev,
            BATCHES_URL,
            {
                "grant_id": rev_grant.pk,
                "action": "approve",
                "batch_id": batch["id"],
                "revision": batch["revision"],
            },
        ).status_code
        == 409
    )

    # Second preparer resubmits corrected batch -> includes both orders (90.00 + 45.00 = 135.00).
    resub = post_json(
        prep2,
        BATCHES_URL,
        {
            "grant_id": prep2_grant.pk,
            "action": "resubmit",
            "batch_id": batch["id"],
            "revision": batch["revision"],
            "reason": "Added order 2 after handover verification",
        },
    )
    assert resub.status_code == 200, resub.content
    batch = resub.json()["batch"]
    assert batch["status"] == "pending_review"
    assert batch["submission"] == 2
    assert batch["revision"] == 3
    assert batch["total_amount"] == "135.00"
    assert batch["entry_count"] == 2
    assert batch["reconciles"] is True
    assert all(item["active"] is True for item in batch["items"])

    # Original preparer (`both`) still cannot self-approve even after prep2 resubmitted!
    assert (
        post_json(
            both,
            BATCHES_URL,
            {
                "grant_id": both_grant.pk,
                "action": "approve",
                "batch_id": batch["id"],
                "revision": batch["revision"],
            },
        ).status_code
        == 403
    )

    # Independent reviewer approves.
    approved = post_json(
        rev,
        BATCHES_URL,
        {
            "grant_id": rev_grant.pk,
            "action": "approve",
            "batch_id": batch["id"],
            "revision": batch["revision"],
            "reason": "Verified both orders",
        },
    )
    assert approved.status_code == 200, approved.content
    batch = approved.json()["batch"]
    assert batch["status"] == "approved"
    assert batch["revision"] == 4
    assert [d["action"] for d in batch["decisions"]] == [
        "prepare",
        "return",
        "resubmit",
        "approve",
    ]
    assert batch["decisions"][1]["reason"] == "Include second verified order"
    assert batch["decisions"][2]["reason"] == "Added order 2 after handover verification"
    assert batch["decisions"][3]["reason"] == "Verified both orders"

    # Returning an already-approved batch is rejected.
    assert (
        post_json(
            rev,
            BATCHES_URL,
            {
                "grant_id": rev_grant.pk,
                "action": "return",
                "batch_id": batch["id"],
                "revision": batch["revision"],
                "reason": "Too late",
            },
        ).status_code
        == 409
    )

    # Detail query returns full history.
    detail = rev.get(
        BATCHES_URL, {"format": "json", "batch_id": batch["id"], "start": start, "end": end}
    )
    assert detail.status_code == 200
    assert detail.json()["selected_batch"]["id"] == batch["id"]
    assert len(detail.json()["selected_batch"]["decisions"]) == 4


@pytest.fixture
def verified_cash_sale(settings, seeded):
    finance, _, grant = finance_staff_client()
    _approve_driver_fee_terms(finance, grant, seeded)
    cashier, _, cash_grant = staff_cookie_client("cash@example.test", cashier=True)
    order = deliver_order_via_http(settings, seeded)["order"]
    _record_handover_http(cashier, cash_grant, order["reference"], "100.00", ref="HOV-VERIFIED")
    prep, _, prep_grant = _prep_client()
    start, end = _today_window()
    payload = {
        "grant_id": prep_grant.pk,
        "action": "prepare",
        "beneficiary_type": "restaurant",
        "beneficiary_id": str(seeded.pk),
        "currency": "ILS",
        "start": start,
        "end": end,
    }
    return prep, payload, finance, grant, order["reference"]


def test_html_preparation_review_and_overlap(verified_cash_sale):
    prep, payload, _, _, reference = verified_cash_sale
    preview = prep.get(BATCHES_URL)
    assert preview.status_code == 302
    assert preview["Location"] == "/admin/finance/settlements/batches"
    assert "no-store" in preview["Cache-Control"]
    retired = prep.post(BATCHES_URL, payload)
    assert retired.status_code == 410
    assert retired.json() == {"error": "legacy_html_retired"}
    assert "no-store" in retired["Cache-Control"]
    created = post_json(prep, BATCHES_URL, payload)
    assert created.status_code == 201
    assert created.json()["batch"]["total_amount"] == "90.00"
    batch = prep.get(BATCHES_URL, {"format": "json"}).json()["batches"][0]
    overlap = {**payload, "start": (timezone.now().date() - timedelta(days=1)).isoformat()}
    assert post_json(prep, BATCHES_URL, overlap).status_code == 409
    reviewer, _, grant = _review_client(language="ar")
    details = reviewer.get(BATCHES_URL, {"batch_id": batch["id"]})
    assert details.status_code == 302
    assert details["Location"] == f"/admin/finance/settlements/batches?batch_id={batch['id']}"
    response = post_json(
        reviewer,
        BATCHES_URL,
        {
            "grant_id": grant.pk,
            "batch_id": batch["id"],
            "revision": batch["revision"],
            "action": "approve",
            "reason": "Checked order amount",
        },
    )
    assert response.status_code == 200
    assert "Checked order amount" in response.content.decode()


def test_late_pending_and_completed_refund_block_stale_approval(verified_cash_sale):
    prep, payload, finance, grant, reference = verified_cash_sale
    batch = post_json(prep, BATCHES_URL, payload).json()["batch"]
    reviewer, _, rev = _review_client()
    approve = {"grant_id": rev.pk, "action": "approve", "batch_id": batch["id"], "revision": 1}
    cash = "/api/v1/staff/cash-reimbursements/actions"
    claim = {"grant_id": grant.pk, "claim": "LATE-99", "evidence": "Receipt 99"}
    assert (
        post_json(
            finance,
            cash,
            {
                **claim,
                "action": "approve",
                "reference": reference,
                "reason": "Missing item",
                "amount": "20.00",
            },
        ).status_code
        == 200
    )
    pending = post_json(reviewer, BATCHES_URL, approve)
    assert pending.status_code == 409
    assert pending.json()["error"] == "unresolved_refund"
    assert post_json(finance, cash, {**claim, "action": "complete", "revision": 1}).status_code == 200
    stale = post_json(reviewer, BATCHES_URL, approve)
    assert stale.status_code == 409
    assert stale.json()["recheck"]["missing_negative_entries"][0]["amount"] == "-18.00"
    assert (
        post_json(
            reviewer, BATCHES_URL, {**approve, "action": "return", "reason": "Include refund"}
        ).status_code
        == 200
    )
    corrected = post_json(
        prep,
        BATCHES_URL,
        {
            "grant_id": payload["grant_id"],
            "action": "resubmit",
            "batch_id": batch["id"],
            "revision": 2,
            "reason": "Recomputed after refund",
        },
    )
    assert corrected.json()["batch"]["total_amount"] == "72.00"


@pytest.mark.django_db(transaction=True)
def test_simultaneous_approvals_create_one_decision(verified_cash_sale):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from django.db import connections

    prep, payload, *_ = verified_cash_sale
    batch = post_json(prep, BATCHES_URL, payload).json()["batch"]
    reviewers = [_review_client(f"review{i}@example.test") for i in range(2)]
    barrier = Barrier(2)

    def approve(account):
        client, _, grant = account
        try:
            barrier.wait(timeout=10)
            return post_json(
                client,
                BATCHES_URL,
                {
                    "grant_id": grant.pk,
                    "batch_id": batch["id"],
                    "revision": 1,
                    "action": "approve",
                },
            ).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(approve, reviewers)) == [200, 409]
    result = prep.get(BATCHES_URL, {"format": "json", "batch_id": batch["id"]}).json()[
        "selected_batch"
    ]
    assert result["status"] == "approved"
    assert [d["action"] for d in result["decisions"]] == ["prepare", "approve"]
