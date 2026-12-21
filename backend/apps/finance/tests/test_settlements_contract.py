"""Real PostgreSQL, browser sessions and JSON contract checks for settlement operations."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from types import SimpleNamespace
from uuid import uuid4

import pytest
from django.db import connections
from django.test import Client
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.models import OperatorEvent
from apps.catalog.models import Restaurant
from apps.catalog.tests.api.helpers import SPEC
from apps.catalog.tests.conftest import seeded as catalog_seeded
from apps.finance.ledger import LedgerEntry
from apps.finance.payout_models import Payout

from .fixtures import approve_terms_via_http, finance_staff_client, post_json, staff_cookie_client
from .test_99 import _today_window
from .test_100 import _approve, _prepare, _record, _sale
from .test_100 import team as settlement_team

seeded = catalog_seeded
team = settlement_team
pytestmark = pytest.mark.django_db
BATCHES = "/api/v1/staff/batches"
PAYOUTS = "/api/v1/staff/payouts"


def seed_settlements():
    """Loopback fixture with a previously approved batch and a separate eligible sale."""
    tag = uuid4().hex[:8]
    restaurant = Restaurant.objects.create(
        slug=f"settlements-{tag}", name_en=f"Settlement Cafe {tag}", name_ar="مقهى التسوية",
        description_en="Lunch", description_ar="غداء", is_visible=True,
    )
    restaurant.sections.create(name_en="Food", name_ar="طعام", is_visible=True).items.create(
        name_en="Soup", name_ar="حساء", description_en="Fresh", description_ar="طازج",
        price_amount="100.00", currency="ILS", is_visible=True,
    )
    actors = {
        role: staff_cookie_client(f"{role}-{tag}@example.test", **{role: True})
        for role in ("cashier", "settlement_prepare", "settlement_review")
    }
    client, _, grant = finance_staff_client(f"terms-{tag}@example.test")
    approve_terms_via_http(client, grant, restaurant)
    _sale(SimpleNamespace(), restaurant, actors)
    batch = _prepare(restaurant, actors)
    _approve(actors, batch)
    reference = _sale(SimpleNamespace(), restaurant, actors)
    return {"restaurant_id": str(restaurant.pk), "batch_id": batch["id"], "reference": reference}


def exchange(response, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"].startswith("application/json")
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    req = response.wsgi_request
    op = SPEC["paths"][req.path.removeprefix("/api/v1")][req.method.lower()]
    schema = op["responses"][str(status)]["content"]["application/json"]["schema"]
    Draft202012Validator(
        {"components": SPEC["components"], **schema}, format_checker=FormatChecker()
    ).validate(response.json())
    return response.json()


def write(actor, url, **payload):
    return post_json(actor[0], url, {"grant_id": actor[2].pk, **payload})


@pytest.mark.parametrize("url,permission", [(BATCHES, "settlement_prepare"), (PAYOUTS, "payout_record")])
def test_settlement_access(url, permission, team):
    exchange(Client().get(url), 401)
    exchange(team["finance"][0].get(url), 403)
    no_mfa = staff_cookie_client("unverified@example.test", mfa=False, **{permission: True})
    exchange(no_mfa[0].get(url), 403)
    native, _, _, headers = staff_cookie_client("native@example.test", native=True, **{permission: True})
    exchange(native.get(url, **headers), 403)
    actor = team[permission]
    exchange(actor[0].get(url, HTTP_X_IDENTITY_ID=str(actor[1].pk + 1)), 401)
    exchange(actor[0].get(url, {"page": "0"}), 400)
    exchange(actor[0].get(url, {"format": "html"}), 400)
    exchange(actor[0].get(url, [("page", "1"), ("page", "2")]), 400)
    exchange(actor[0].get(url), 200)
    assert actor[0].delete(url).status_code == 405
    web = Client(enforce_csrf_checks=True)
    web.cookies = actor[0].cookies
    exchange(post_json(web, url, {"grant_id": actor[2].pk}), 403)
    assert not Payout.objects.exists()


def test_stages_and_eligibility(settings, seeded, team):
    preparer = team["settlement_prepare"]
    reviewer = team["settlement_review"]
    ref = _sale(settings, seeded, team)
    start, end = _today_window()
    filters = {"start": start, "end": end, "currency": "ILS",
               "beneficiary_type": "restaurant", "beneficiary_id": str(seeded.pk)}
    data = exchange(preparer[0].get(BATCHES, filters), 200)
    group, = data["preview"]
    assert group["eligible_total"] == "90.00"
    assert group["eligible_entries"][0]["order_reference"] == ref
    assert group["excluded"]["held_total"] == "0.00"
    body = {**filters, "action": "prepare", "entry_ids": [group["eligible_entries"][0]["ledger_entry_id"]]}
    exchange(write(reviewer, BATCHES, **body), 403)
    batch = exchange(write(preparer, BATCHES, **body), 201)["batch"]
    exchange(write(preparer, BATCHES, **body), 409)
    assert exchange(preparer[0].get(BATCHES, filters), 200)["preview"][0]["already_included_count"] == 1
    decision = {"batch_id": batch["id"], "revision": batch["revision"], "reason": "Verify totals"}
    exchange(write(preparer, BATCHES, action="approve", **decision), 403)
    returned = exchange(write(reviewer, BATCHES, action="return", **decision), 200)["batch"]
    exchange(write(preparer, BATCHES, action="resubmit", **{**decision, "revision": returned["revision"]}), 200)
    exchange(write(reviewer, BATCHES, action="approve", **decision), 409)
    selected = exchange(reviewer[0].get(BATCHES, {"batch_id": batch["id"]}), 200)["selected_batch"]
    decision["revision"] = selected["revision"]
    approved = exchange(write(reviewer, BATCHES, action="approve", **decision), 200)["batch"]
    assert approved["unpaid_approval"]
    assert [d["action"] for d in approved["decisions"]] == ["prepare", "return", "resubmit", "approve"]
    assert approved["reviewed_by_id"] == reviewer[1].pk


@pytest.mark.django_db(transaction=True)
def test_seeded_payout_concurrency_and_reconciliation(settings, seeded, team):
    _sale(settings, seeded, team)
    batch = _prepare(seeded, team)
    payload = _record(batch)
    recorder, checker = team["payout_record"], team["payout_reconcile"]
    exchange(write(recorder, PAYOUTS, **payload), 409)
    _approve(team, batch)
    before = list(LedgerEntry.objects.values_list("pk", flat=True))
    other = staff_cookie_client("other-recorder@example.test", payout_record=True)
    barrier = Barrier(2)

    def race(actor):
        try:
            barrier.wait(timeout=10)
            return write(actor, PAYOUTS, **payload).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = sorted(pool.map(race, [recorder, other]))
    assert statuses in ([200, 201], [201, 409])
    assert Payout.objects.count() == 1
    assert OperatorEvent.objects.filter(action="payout_record").count() == 1
    batch_query = {"batch_id": batch["id"]}
    row, = exchange(recorder[0].get(PAYOUTS, batch_query), 200)["batches"]
    assert row["recorded"] == "90.00" and row["outstanding"] == "0.00"
    exchange(write(recorder, PAYOUTS, **payload), 200)
    check = {**payload, "action": "reconcile", "amount": "89.99", "evidence": "Statement"}
    exchange(write(recorder, PAYOUTS, **check), 403)
    assert exchange(write(checker, PAYOUTS, **check), 200)["batches"][0]["discrepancy"]
    check.update(amount="90.00", evidence="Corrected statement")
    exchange(write(checker, PAYOUTS, **check), 200)
    result, = exchange(checker[0].get(PAYOUTS, batch_query), 200)["batches"]
    assert result["checked"] and result["reconciled"] == "90.00"
    assert [row["amount"] for row in result["checks"]] == ["89.99", "90.00"]
    assert list(LedgerEntry.objects.values_list("pk", flat=True)) == before
