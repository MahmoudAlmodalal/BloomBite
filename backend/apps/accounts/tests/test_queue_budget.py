"""Server-side pagination, response-size, query-count, and OpenAPI budget tests for #130."""

from dataclasses import dataclass

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.accounts.models import Grant, User
from apps.accounts.restaurants_api import DEFAULT_PAGE_SIZE, MAX_PAGE, MAX_PAGE_SIZE
from apps.accounts.tests.test_restaurants_queue_contract import (
    QUEUE,
    _make_restaurant,
    _session_client,
    validate_staff_get,
)
from apps.catalog.tests.api.helpers import SPEC

DEFAULT_PAGE_BUDGET_BYTES = 20_480
MAX_PAGE_BUDGET_BYTES = 32_768
DETAIL_BUDGET_BYTES = 8_192
MAX_QUEUE_SQL_QUERIES = 4
MAX_DETAIL_SQL_QUERIES = 4
MAX_GROWTH_RATIO = 1.15


@dataclass(frozen=True)
class QueueBudgetCheck:
    item_count: int
    response_bytes: int
    sql_queries: int
    max_items: int
    max_bytes: int
    max_queries: int


def evaluate_server_budget(check: QueueBudgetCheck) -> list[str]:
    violations: list[str] = []
    if check.item_count > check.max_items:
        violations.append(f"items {check.item_count} exceeded max {check.max_items}")
    if check.response_bytes > check.max_bytes:
        violations.append(f"bytes {check.response_bytes} exceeded max {check.max_bytes}")
    if check.sql_queries > check.max_queries:
        violations.append(f"sql_queries {check.sql_queries} exceeded max {check.max_queries}")
    return violations


def _seed_restaurants(start: int, count: int):
    states = ("draft", "submitted", "returned", "approved")
    created = []
    for idx in range(start, start + count):
        state = states[idx % len(states)]
        created.append(
            _make_restaurant(
                f"budget-{idx:03d}",
                state=state,
                visible=(state == "approved"),
                email=f"budget-{idx:03d}@example.test",
                phone=f"+970599{idx:06d}",
            )
        )
    return created


def test_documented_pagination_bounds_match_openapi_spec():
    params = {
        param["name"]: param["schema"]
        for param in SPEC["paths"]["/staff/restaurants"]["get"]["parameters"]
        if param["in"] == "query"
    }
    assert params["page_size"]["default"] == DEFAULT_PAGE_SIZE == 30
    assert params["page_size"]["maximum"] == MAX_PAGE_SIZE == 50
    assert params["page_size"]["minimum"] == 1
    assert params["page"]["default"] == 1
    assert params["page"]["maximum"] == MAX_PAGE == 10_000
    assert params["page"]["minimum"] == 1


@pytest.mark.django_db
def test_queue_response_bytes_and_sql_queries_stay_bounded_as_dataset_grows():
    ops = User.objects.create_user(
        "queue-budget-ops@example.test", "Sample-Password!", is_verified=True, language="en"
    )
    grant = Grant.objects.create(user=ops, role="platform", operations=True)
    client = _session_client(ops, grant)

    # Phase 1: 50 restaurants (enough to fill both default=30 and max=50 pages completely).
    seeded = _seed_restaurants(0, 50)
    with CaptureQueriesContext(connection) as default_q_50:
        resp_default_50 = client.get(QUEUE)
    data_default_50 = validate_staff_get(resp_default_50, QUEUE, 200)
    bytes_default_50 = len(resp_default_50.content)
    assert len(data_default_50["items"]) == DEFAULT_PAGE_SIZE
    assert data_default_50["total_count"] == 50
    assert evaluate_server_budget(
        QueueBudgetCheck(
            item_count=len(data_default_50["items"]),
            response_bytes=bytes_default_50,
            sql_queries=len(default_q_50),
            max_items=DEFAULT_PAGE_SIZE,
            max_bytes=DEFAULT_PAGE_BUDGET_BYTES,
            max_queries=MAX_QUEUE_SQL_QUERIES,
        )
    ) == []

    with CaptureQueriesContext(connection) as max_q_50:
        resp_max_50 = client.get(f"{QUEUE}?page_size={MAX_PAGE_SIZE}")
    data_max_50 = validate_staff_get(resp_max_50, f"{QUEUE}?page_size={MAX_PAGE_SIZE}", 200)
    bytes_max_50 = len(resp_max_50.content)
    assert len(data_max_50["items"]) == MAX_PAGE_SIZE
    assert evaluate_server_budget(
        QueueBudgetCheck(
            item_count=len(data_max_50["items"]),
            response_bytes=bytes_max_50,
            sql_queries=len(max_q_50),
            max_items=MAX_PAGE_SIZE,
            max_bytes=MAX_PAGE_BUDGET_BYTES,
            max_queries=MAX_QUEUE_SQL_QUERIES,
        )
    ) == []

    # Phase 2: Grow dataset 3x to 150 restaurants.
    _seed_restaurants(50, 100)
    with CaptureQueriesContext(connection) as default_q_150:
        resp_default_150 = client.get(QUEUE)
    data_default_150 = validate_staff_get(resp_default_150, QUEUE, 200)
    bytes_default_150 = len(resp_default_150.content)
    assert len(data_default_150["items"]) == DEFAULT_PAGE_SIZE
    assert data_default_150["total_count"] == 150
    assert data_default_150["total_pages"] == 5
    assert bytes_default_150 <= int(bytes_default_50 * MAX_GROWTH_RATIO)
    assert len(default_q_150) == len(default_q_50)

    with CaptureQueriesContext(connection) as max_q_150:
        resp_max_150 = client.get(f"{QUEUE}?page_size={MAX_PAGE_SIZE}")
    data_max_150 = validate_staff_get(resp_max_150, f"{QUEUE}?page_size={MAX_PAGE_SIZE}", 200)
    bytes_max_150 = len(resp_max_150.content)
    assert len(data_max_150["items"]) == MAX_PAGE_SIZE
    assert data_max_150["total_count"] == 150
    assert data_max_150["total_pages"] == 3
    assert bytes_max_150 <= int(bytes_max_50 * MAX_GROWTH_RATIO)
    assert len(max_q_150) == len(max_q_50)
    assert evaluate_server_budget(
        QueueBudgetCheck(
            item_count=len(data_max_150["items"]),
            response_bytes=bytes_max_150,
            sql_queries=len(max_q_150),
            max_items=MAX_PAGE_SIZE,
            max_bytes=MAX_PAGE_BUDGET_BYTES,
            max_queries=MAX_QUEUE_SQL_QUERIES,
        )
    ) == []

    # Filtering stays bounded and accurate at N=150.
    filtered_url = f"{QUEUE}?state=submitted&page=1&page_size=20"
    resp_filtered = client.get(filtered_url)
    data_filtered = validate_staff_get(resp_filtered, filtered_url, 200)
    assert len(data_filtered["items"]) == 20
    assert all(row["state"] == "submitted" for row in data_filtered["items"])
    assert data_filtered["total_count"] == len([i for i in range(150) if i % 4 == 1])
    assert len(resp_filtered.content) <= DEFAULT_PAGE_BUDGET_BYTES

    # Oversized page sizes rejected with 400.
    for bad_size in ("0", "-1", "51", "100", "1000"):
        assert validate_staff_get(client.get(f"{QUEUE}?page_size={bad_size}"), QUEUE, 400) == {
            "error": "invalid_page_size"
        }

    # Detail response size & query count stay bounded.
    detail_url = f"{QUEUE}/{seeded[0].pk}"
    with CaptureQueriesContext(connection) as detail_q:
        resp_detail = client.get(detail_url)
    validate_staff_get(resp_detail, detail_url, 200)
    assert evaluate_server_budget(
        QueueBudgetCheck(
            item_count=1,
            response_bytes=len(resp_detail.content),
            sql_queries=len(detail_q),
            max_items=1,
            max_bytes=DETAIL_BUDGET_BYTES,
            max_queries=MAX_DETAIL_SQL_QUERIES,
        )
    ) == []


def test_server_budget_gate_rejects_overfetching_and_n_plus_one():
    violations = evaluate_server_budget(
        QueueBudgetCheck(
            item_count=MAX_PAGE_SIZE + 1,
            response_bytes=MAX_PAGE_BUDGET_BYTES + 1024,
            sql_queries=MAX_QUEUE_SQL_QUERIES + 10,
            max_items=MAX_PAGE_SIZE,
            max_bytes=MAX_PAGE_BUDGET_BYTES,
            max_queries=MAX_QUEUE_SQL_QUERIES,
        )
    )
    assert len(violations) == 3
    assert any("items" in v for v in violations)
    assert any("bytes" in v for v in violations)
    assert any("sql_queries" in v for v in violations)
