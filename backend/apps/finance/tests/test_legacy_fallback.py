"""Tests for authorized legacy=1 HTML fallback on finance consoles (#121)."""

import html as html_lib
import re
from datetime import UTC, timedelta
from urllib.parse import parse_qs, urlsplit

import pytest
from django.test import Client
from django.utils import timezone

from apps.catalog.tests import conftest as catalog_conftest
from apps.finance.batch_models import BatchStatus, BeneficiaryType, SettlementBatch
from apps.finance.ledger import LedgerEntry
from apps.finance.tests.fixtures import (
    approve_terms_via_http,
    finance_staff_client,
    post_json,
    staff_cookie_client,
)
from apps.finance.tests.journeys import deliver_order_via_http, use_fast_hasher
from apps.finance.tests.test_99 import _record_handover_http, _today_window

pytestmark = pytest.mark.django_db
seeded = catalog_conftest.seeded
create_cafe = catalog_conftest.create_cafe

STATEMENTS_URL = "/api/v1/workspace/statements"
BATCHES_URL = "/api/v1/staff/console/batches"
PAYOUTS_URL = "/api/v1/staff/console/payouts"


@pytest.fixture(autouse=True)
def _fast_hash(settings):
    use_fast_hasher(settings)


def _hrefs(response) -> list[str]:
    return [html_lib.unescape(h) for h in re.findall(r'href="([^"]+)"', response.content.decode())]


def _qs(href: str) -> dict[str, list[str]]:
    return parse_qs(urlsplit(href).query, keep_blank_values=True)


def _delivered_cod_order(settings, restaurant):
    finance, fin_grant = finance_staff_client("fin-legacy@example.test")[::2]
    approve_terms_via_http(finance, fin_grant, restaurant)
    sale = deliver_order_via_http(settings, restaurant, payment_method="cash_on_delivery")
    return sale["order"], finance, fin_grant


def test_statements_legacy_fallback_auth_links_and_formats(settings, seeded, create_cafe):
    settings.DASHBOARD_ROLLOUT_GROUPS = "workspace"
    order, _, _ = _delivered_cod_order(settings, seeded)
    other_cafe = create_cafe(currency="ILS")

    owner, _, owner_grant = staff_cookie_client(
        "owner-leg@example.test",
        role="restaurant",
        restaurant=seeded,
        member_role="owner",
        language="en",
    )
    kitchen, _, _ = staff_cookie_client(
        "kitchen-leg@example.test",
        role="restaurant",
        restaurant=seeded,
        member_role="kitchen",
    )
    customer, _, _ = staff_cookie_client("cust-leg@example.test", role="customer")

    start, end = _today_window()
    base = {"grant_id": owner_grant.pk, "start": start, "end": end, "currency": "ILS"}

    # Auth and permission checks remain enforced with legacy=1.
    assert Client().get(STATEMENTS_URL, {"legacy": "1"}).status_code == 401
    assert customer.get(STATEMENTS_URL, {"legacy": "1"}).status_code == 403
    assert kitchen.get(STATEMENTS_URL, {"legacy": "1"}).status_code == 403
    assert (
        owner.get(
            STATEMENTS_URL,
            {**base, "restaurant_id": str(other_cafe.pk), "legacy": "1"},
        ).status_code
        == 403
    )

    # Normal HTML GET redirects when rollout group is enabled.
    redirected = owner.get(STATEMENTS_URL, base)
    assert redirected.status_code == 302
    assert redirected["Location"].startswith("/workspace/statements")

    # legacy=1 HTML GET succeeds without redirecting.
    html = owner.get(STATEMENTS_URL, {**base, "legacy": "1"})
    assert html.status_code == 200
    assert html["Content-Type"].startswith("text/html")

    explicit_html = owner.get(STATEMENTS_URL, {**base, "format": "html", "legacy": "1"})
    assert explicit_html.status_code == 200
    assert explicit_html["Content-Type"].startswith("text/html")

    # Strict validation rejects invalid, empty, duplicate, or unknown params.
    for bad in (
        {**base, "legacy": "0"},
        {**base, "legacy": "2"},
        {**base, "legacy": "true"},
        {**base, "legacy": ""},
        {**base, "legacy": ["1", "1"]},
        {**base, "legacy": "1", "unexpected": "1"},
    ):
        assert owner.get(STATEMENTS_URL, bad).status_code == 400, bad

    # Detail links in the HTML list keep legacy=1 and do not loop.
    detail_links = [
        href
        for href in _hrefs(html)
        if href.startswith(STATEMENTS_URL) and "order_id=" in href
    ]
    assert detail_links, "Expected at least one order detail link in statements HTML"
    for href in detail_links:
        assert _qs(href).get("legacy") == ["1"], href
    detail_resp = owner.get(detail_links[0])
    assert detail_resp.status_code == 200
    assert detail_resp["Content-Type"].startswith("text/html")

    # Back link in detail HTML keeps legacy=1 and does not loop.
    back_links = [
        href
        for href in _hrefs(detail_resp)
        if href.startswith(STATEMENTS_URL)
        and "order_id=" not in href
        and "format=json" not in href
        and "format=csv" not in href
    ]
    assert back_links, "Expected back link in statement detail HTML"
    assert _qs(back_links[0]).get("legacy") == ["1"], back_links[0]
    assert owner.get(back_links[0]).status_code == 200

    # JSON and CSV remain preserved (no redirect, canonical JSON links).
    json_resp = owner.get(STATEMENTS_URL, {**base, "format": "json"})
    assert json_resp.status_code == 200
    assert json_resp["Content-Type"].startswith("application/json")
    assert "legacy=" not in json_resp.json()["links"]["html"]

    json_legacy = owner.get(STATEMENTS_URL, {**base, "format": "json", "legacy": "1"})
    assert json_legacy.status_code == 200
    assert json_legacy["Content-Type"].startswith("application/json")
    assert "legacy=" not in json_legacy.json()["links"]["html"]

    detail_json = owner.get(
        STATEMENTS_URL, {**base, "order_id": order["id"], "format": "json", "legacy": "1"}
    )
    assert detail_json.status_code == 200
    assert "legacy=" not in detail_json.json()["links"]["back"]

    csv_resp = owner.get(STATEMENTS_URL, {**base, "format": "csv"})
    assert csv_resp.status_code == 200
    assert csv_resp["Content-Type"].startswith("text/csv")

    csv_legacy = owner.get(STATEMENTS_URL, {**base, "format": "csv", "legacy": "1"})
    assert csv_legacy.status_code == 200
    assert csv_legacy["Content-Type"].startswith("text/csv")


def test_legacy_statement_pagination_preserves_scope_in_both_directions(settings, seeded):
    settings.DASHBOARD_ROLLOUT_GROUPS = "workspace"
    order, _, _ = _delivered_cod_order(settings, seeded)
    owner, _, grant = staff_cookie_client(
        "pages@example.test", role="restaurant", restaurant=seeded, member_role="owner"
    )
    # The posted sale plus these adjustments crosses the 100-entry page boundary.
    LedgerEntry.objects.bulk_create(
        [
            LedgerEntry(
                order_id=order["id"],
                kind=LedgerEntry.Kind.ADJUSTMENT,
                currency="ILS",
                reference=f"pagination-{i}",
                restaurant="0.01",
                platform="-0.01",
            )
            for i in range(100)
        ]
    )
    start, end = _today_window()
    scope = {
        "grant_id": str(grant.pk),
        "start": start,
        "end": end,
        "currency": "ILS",
        "legacy": "1",
    }
    response = owner.get(STATEMENTS_URL, scope)
    for page in ("2", "1"):
        (link,) = [href for href in _hrefs(response) if _qs(href).get("page") == [page]]
        assert _qs(link) == {key: [value] for key, value in {**scope, "page": page}.items()}
        response = owner.get(link)
        assert response.status_code == 200
        assert response["Content-Type"].startswith("text/html")


def test_batches_legacy_fallback_auth_links_pagination_and_post(settings, seeded):
    settings.DASHBOARD_ROLLOUT_GROUPS = "finance_settlement"
    sale_order, _, _ = _delivered_cod_order(settings, seeded)
    cashier, _, cashier_grant = staff_cookie_client("cash-leg@example.test", cashier=True)
    _record_handover_http(
        cashier, cashier_grant, sale_order["reference"], "100.00", ref="VAULT-LEG-1"
    )

    prep, _, prep_grant = staff_cookie_client(
        "prep-leg@example.test", settlement_prepare=True, language="en"
    )
    prep_nomfa, _, _ = staff_cookie_client(
        "prep-nomfa-leg@example.test", settlement_prepare=True, mfa=False
    )
    prep_native, _, _, native_headers = staff_cookie_client(
        "prep-nat-leg@example.test", settlement_prepare=True, native=True
    )
    finance_only, _, fin_grant = finance_staff_client("fin-only-leg@example.test")

    start, end = _today_window()
    base = {"start": start, "end": end, "currency": "ILS"}

    # Auth and permission checks remain enforced with legacy=1.
    assert Client().get(BATCHES_URL, {"legacy": "1"}).status_code == 401
    assert finance_only.get(BATCHES_URL, {"legacy": "1"}).status_code == 403
    assert prep_nomfa.get(BATCHES_URL, {"legacy": "1"}).status_code == 403
    assert prep_native.get(BATCHES_URL, {"legacy": "1"}, **native_headers).status_code == 403

    # Normal HTML GET redirects when rollout group is enabled.
    redirected = prep.get(BATCHES_URL, base)
    assert redirected.status_code == 302
    assert redirected["Location"].startswith("/admin/finance/settlements/batches")

    # legacy=1 HTML GET succeeds without redirecting.
    html = prep.get(BATCHES_URL, {**base, "legacy": "1"})
    assert html.status_code == 200
    assert html["Content-Type"].startswith("text/html")

    # Strict validation rejects invalid, empty, duplicate, or unknown params.
    for bad in (
        {**base, "legacy": "0"},
        {**base, "legacy": "2"},
        {**base, "legacy": "yes"},
        {**base, "legacy": ""},
        {**base, "legacy": ["1", "1"]},
        {**base, "legacy": "1", "unexpected": "1"},
    ):
        assert prep.get(BATCHES_URL, bad).status_code == 400, bad

    # POST to ?legacy=1 preserves permissions and allows batch preparation from fallback page.
    denied_post = post_json(
        finance_only,
        f"{BATCHES_URL}?legacy=1",
        {
            "grant_id": fin_grant.pk,
            "action": "prepare",
            "beneficiary_type": "restaurant",
            "beneficiary_id": str(seeded.pk),
            "currency": "ILS",
            "start": start,
            "end": end,
        },
    )
    assert denied_post.status_code == 403

    prepared = post_json(
        prep,
        f"{BATCHES_URL}?legacy=1&format=json",
        {
            "grant_id": prep_grant.pk,
            "action": "prepare",
            "beneficiary_type": "restaurant",
            "beneficiary_id": str(seeded.pk),
            "currency": "ILS",
            "start": start,
            "end": end,
        },
    )
    assert prepared.status_code == 201, prepared.content
    batch_id = prepared.json()["batch"]["id"]

    # Detail link preserves legacy=1 and does not loop.
    listing_html = prep.get(BATCHES_URL, {**base, "legacy": "1"})
    assert listing_html.status_code == 200
    detail_links = [h for h in _hrefs(listing_html) if f"batch_id={batch_id}" in h]
    assert detail_links, "Expected batch detail link in batches HTML"
    assert _qs(detail_links[0]).get("legacy") == ["1"], detail_links[0]
    detail_resp = prep.get(BATCHES_URL + detail_links[0])
    assert detail_resp.status_code == 200
    assert detail_resp["Content-Type"].startswith("text/html")

    # JSON link stays clean and JSON GET still works.
    json_links = [h for h in _hrefs(listing_html) if "format=json" in h]
    assert json_links
    assert "legacy=" not in json_links[0]
    json_resp = prep.get(BATCHES_URL, {**base, "format": "json"})
    assert json_resp.status_code == 200
    assert json_resp["Content-Type"].startswith("application/json")

    # Pagination links preserve legacy=1.
    prep_identity = prep_grant.user
    now = timezone.now()
    start_dt = now.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    end_dt = start_dt + timedelta(days=1)
    for idx in range(25):
        SettlementBatch.objects.create(
            beneficiary_type=BeneficiaryType.RESTAURANT,
            restaurant=seeded,
            currency="ILS",
            period_start=start_dt,
            period_end=end_dt,
            status=BatchStatus.PENDING_REVIEW,
            submission=1,
            revision=1,
            total_amount="10.00",
            carry_in_amount="0.00",
            entry_count=1,
            prepared_by=prep_identity,
            prepared_at=now,
            submitted_by=prep_identity,
            submitted_at=now,
            notes=f"pg-{idx}",
        )
    page1 = prep.get(BATCHES_URL, {**base, "legacy": "1", "page": "1"})
    assert page1.status_code == 200
    next_links = [h for h in _hrefs(page1) if "page=2" in h and "batch_id=" not in h]
    assert next_links
    assert _qs(next_links[0]).get("legacy") == ["1"], next_links[0]
    page2 = prep.get(BATCHES_URL + next_links[0])
    assert page2.status_code == 200
    assert page2["Content-Type"].startswith("text/html")
    prev_links = [h for h in _hrefs(page2) if "page=1" in h and "batch_id=" not in h]
    assert len(prev_links) == 1
    assert _qs(prev_links[0]).get("legacy") == ["1"]
    assert prep.get(BATCHES_URL + prev_links[0]).status_code == 200


def test_payouts_legacy_fallback_auth_formats_and_post(settings, seeded):
    settings.DASHBOARD_ROLLOUT_GROUPS = "finance_settlement"
    sale_order, _, _ = _delivered_cod_order(settings, seeded)
    cashier, _, cashier_grant = staff_cookie_client("cash-pay-leg@example.test", cashier=True)
    _record_handover_http(
        cashier, cashier_grant, sale_order["reference"], "100.00", ref="VAULT-PAY-LEG"
    )
    prep, _, prep_grant = staff_cookie_client("prep-pay-leg@example.test", settlement_prepare=True)
    review, _, review_grant = staff_cookie_client(
        "rev-pay-leg@example.test", settlement_review=True
    )
    recorder, _, rec_grant = staff_cookie_client("rec-pay-leg@example.test", payout_record=True)
    reconciler, _, _ = staff_cookie_client("recon-pay-leg@example.test", payout_reconcile=True)
    finance_only, _, _ = finance_staff_client("fin-pay-leg@example.test")

    start, end = _today_window()
    prep_resp = post_json(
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
        },
    )
    assert prep_resp.status_code == 201, prep_resp.content
    batch = prep_resp.json()["batch"]
    app_resp = post_json(
        review,
        BATCHES_URL,
        {
            "grant_id": review_grant.pk,
            "action": "approve",
            "batch_id": batch["id"],
            "revision": batch["revision"],
        },
    )
    assert app_resp.status_code == 200, app_resp.content

    # Auth and permission checks remain enforced with legacy=1.
    assert Client().get(PAYOUTS_URL, {"legacy": "1"}).status_code == 401
    assert finance_only.get(PAYOUTS_URL, {"legacy": "1"}).status_code == 403
    assert prep.get(PAYOUTS_URL, {"legacy": "1"}).status_code == 403

    # Normal HTML GET redirects when rollout group is enabled.
    redirected = recorder.get(PAYOUTS_URL)
    assert redirected.status_code == 302
    assert redirected["Location"].startswith("/admin/finance/settlements/payouts")

    # legacy=1 HTML GET succeeds without redirecting.
    html = recorder.get(PAYOUTS_URL, {"legacy": "1"})
    assert html.status_code == 200
    assert html["Content-Type"].startswith("text/html")

    explicit_html = reconciler.get(PAYOUTS_URL, {"legacy": "1", "format": "html", "page": "1"})
    assert explicit_html.status_code == 200
    assert explicit_html["Content-Type"].startswith("text/html")

    # Strict validation rejects invalid, empty, duplicate, or unknown params.
    for bad in (
        {"legacy": "0"},
        {"legacy": "2"},
        {"legacy": "true"},
        {"legacy": ""},
        {"legacy": ["1", "1"]},
        {"legacy": "1", "unexpected": "1"},
    ):
        assert recorder.get(PAYOUTS_URL, bad).status_code == 400, bad

    # JSON remains preserved.
    json_resp = reconciler.get(PAYOUTS_URL, {"format": "json"})
    assert json_resp.status_code == 200
    assert json_resp["Content-Type"].startswith("application/json")
    json_legacy = reconciler.get(PAYOUTS_URL, {"format": "json", "legacy": "1"})
    assert json_legacy.status_code == 200
    assert json_legacy["Content-Type"].startswith("application/json")

    # POST on ?legacy=1 preserves permissions and records payout.
    denied_post = post_json(
        reconciler,
        f"{PAYOUTS_URL}?legacy=1",
        {
            "grant_id": rec_grant.pk,
            "action": "record",
            "batch_id": batch["id"],
            "reference": "BANK-LEG-1",
            "evidence": "receipt-leg-1",
        },
    )
    assert denied_post.status_code == 403

    recorded = post_json(
        recorder,
        f"{PAYOUTS_URL}?legacy=1&format=json",
        {
            "grant_id": rec_grant.pk,
            "action": "record",
            "batch_id": batch["id"],
            "reference": "BANK-LEG-1",
            "evidence": "receipt-leg-1",
        },
    )
    assert recorded.status_code == 201, recorded.content
