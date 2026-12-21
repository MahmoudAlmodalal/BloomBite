"""Independent HTTP contract checks for the existing statement JSON and CSV formats."""

import csv
import io
from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from django.test import Client

from apps.catalog.tests import conftest as catalog
from apps.catalog.tests.api.helpers import SPEC, check_schema
from apps.finance.tests.fixtures import finance_staff_client, staff_cookie_client
from apps.finance.tests.journeys import deliver_order_via_http, use_fast_hasher
from apps.finance.tests.test_98 import _approve_10_pct, _ledger_json

pytestmark = pytest.mark.django_db
seeded = catalog.seeded
cafe = catalog.cafe
PATH = "/workspace/statements"
URL = "/api/v1" + PATH


def validate(response, status=200):
    assert response.status_code == status, response.content
    assert "no-store" in response["Cache-Control"]
    media = response["Content-Type"].split(";")[0]
    schema = SPEC["paths"][PATH]["get"]["responses"][str(status)]["content"][media]["schema"]
    if media == "text/csv":
        assert status == 200
        assert response["Content-Disposition"].startswith('attachment; filename="statement-')
        text = response.content.decode()
        check_schema(text, schema)
        return list(csv.DictReader(io.StringIO(text)))
    assert media == "application/json"
    check_schema(response.json(), schema)
    return response.json()


def test_statement_scope_and_existing_formats(settings, seeded, cafe):
    use_fast_hasher(settings)
    owner, user, grant = staff_cookie_client(
        "statements-owner@example.test", role="restaurant", restaurant=seeded
    )
    params = {"grant_id": grant.pk, "format": "json"}
    validate(Client().get(URL, params), 401)
    validate(owner.get(URL, params, HTTP_X_IDENTITY_ID=str(user.pk + 1)), 401)
    validate(owner.post(URL, params), 405)
    validate(owner.get(URL, {**params, "start": "2026-02-30"}), 400)
    validate(owner.get(URL, {**params, "page": 0}), 400)
    assert owner.get(URL, {**params, "format": "html"})["Content-Type"].startswith("text/html")
    kitchen, _, kitchen_grant = staff_cookie_client(
        "statements-kitchen@example.test", role="restaurant", restaurant=seeded, member_role="kitchen"
    )
    for fmt in ("json", "csv"):
        query = {**params, "format": fmt}
        validate(kitchen.get(URL, {**query, "grant_id": kitchen_grant.pk}), 403)
        validate(owner.get(URL, {**query, "restaurant_id": str(cafe.pk)}), 403)
        validate(owner.get(URL, {**query, "order_id": str(uuid4())}), 404)
    native, _, native_grant, headers = staff_cookie_client(
        "statements-native@example.test", role="restaurant", restaurant=seeded,
        member_role="manager", native=True
    )
    data = validate(native.get(URL, {**params, "grant_id": native_grant.pk}, **headers))
    assert data["rows"] == [] and data["totals"]["net_payable"] == "0.00"


def test_statement_ledger_boundaries_and_csv_match(settings, seeded, cafe):
    use_fast_hasher(settings)
    finance, _, financial_grant = finance_staff_client("statements-finance@example.test")
    _approve_10_pct(finance, financial_grant, seeded)
    order = deliver_order_via_http(settings, seeded, price="100.00", fee="0.00")["order"]
    posted = _ledger_json(finance, order["reference"])["entries"][0]["posted_at"]
    start = datetime.fromisoformat(posted)
    owner, _, grant = staff_cookie_client(
        "statements-most@example.test", role="restaurant", restaurant=seeded, member_role="manager"
    )
    params = {
        "grant_id": grant.pk, "format": "json", "currency": "ILS",
        "start": posted, "end": (start + timedelta(days=1)).isoformat(),
    }
    statement = validate(owner.get(URL, params))
    assert statement["totals"]["gross_sales"] == "100.00"
    assert statement["totals"]["net_total"] == "90.00"
    assert statement["rows"][0]["order_id"] == order["id"]
    csv_rows = validate(owner.get(URL, {**params, "format": "csv"}))
    assert [row["row_type"] for row in csv_rows] == ["entry", "total"]
    assert csv_rows[0]["restaurant_net"] == "90.00"
    assert csv_rows[1]["net_payable"] == statement["totals"]["net_payable"]
    detail = validate(owner.get(URL, {**params, "order_id": order["id"]}))
    assert detail["entries"] == statement["rows"]
    assert detail["order"]["reference"] == order["reference"]
    assert validate(owner.get(URL, {**params, "format": "csv", "order_id": order["id"]})) == csv_rows
    previous = {**params, "start": (start - timedelta(days=1)).isoformat(), "end": posted}
    assert validate(owner.get(URL, previous))["rows"] == []
    assert validate(owner.get(URL, {**params, "currency": "USD"}))["rows"] == []
    other, _, other_grant = staff_cookie_client(
        "statements-other@example.test", role="restaurant", restaurant=cafe
    )
    for fmt in ("json", "csv"):
        response = other.get(URL, {"grant_id": other_grant.pk, "order_id": order["id"], "format": fmt})
        validate(response, 404)
        assert "Content-Disposition" not in response
