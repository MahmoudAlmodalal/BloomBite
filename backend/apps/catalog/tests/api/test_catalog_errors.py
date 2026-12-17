import json
from uuid import UUID

import pytest
from django.db import InterfaceError, OperationalError, connection
from rest_framework.exceptions import APIException

from ...models import MenuItem, MenuSection, Restaurant
from .helpers import DETAIL, LIST, read


def logged_request_id(caplog, url, status):
    (entry,) = [json.loads(record.message) for record in caplog.records if record.name == "catalog"]
    assert entry["endpoint"] == ("listRestaurants" if url == LIST else "getRestaurant")
    assert entry["status"] == status
    assert UUID(entry["request_id"])
    return entry["request_id"]


def check_error(client, caplog, url, status, code):
    data = read(client, url, status)
    request_id = logged_request_id(caplog, url, status)
    assert data == {"error": {"code": code, "request_id": request_id}}
    return request_id


def catalog_rows():
    return {
        model: list(model.objects.order_by("pk").values())
        for model in (Restaurant, MenuSection, MenuItem)
    }


@pytest.mark.parametrize("url", [LIST, DETAIL])
def test_allowed_methods_keep_content_negotiation(client, seeded, url):
    assert client.head(url).status_code == 200
    assert client.options(url).status_code == 200
    assert client.get(url, HTTP_ACCEPT="text/html").status_code == 406


@pytest.mark.parametrize("url", [LIST, DETAIL])
@pytest.mark.parametrize("method", ["POST", "PUT", "PATCH", "DELETE"])
@pytest.mark.parametrize("accept", ["application/json", "text/html"])
def test_read_only(client, seeded, caplog, url, method, accept):
    seeded.sections.filter(name_en="Sides").update(is_visible=False)
    original = catalog_rows()
    response = client.generic(
        method,
        url,
        data='{"name_en":"Changed"}',
        content_type="application/json",
        HTTP_ACCEPT=accept,
    )

    assert response.status_code == 405
    assert response.json() == {"detail": f'Method "{method}" not allowed.'}
    assert set(response["Allow"].split(", ")) == {"GET", "HEAD", "OPTIONS"}
    assert response["Cache-Control"] == "no-store"
    logged_request_id(caplog, url, 405)
    assert catalog_rows() == original


@pytest.mark.django_db
@pytest.mark.parametrize("url", [LIST, DETAIL])
@pytest.mark.parametrize(
    "exception, status, code",
    [
        (OperationalError, 503, "catalog_unavailable"),
        (InterfaceError, 503, "catalog_unavailable"),
        (RuntimeError, 500, "internal_error"),
        (APIException, 500, "internal_error"),
    ],
)
def test_safe_errors(client, caplog, url, exception, status, code):
    def fail(*args):
        raise exception("sensitive connection details")

    with connection.execute_wrapper(fail):
        check_error(client, caplog, url, status, code)
    assert "sensitive" not in caplog.text


@pytest.mark.parametrize(
    "slug", ["Upper", "a--b", "-x", "x-", "no_way", "x%20", "%41bc", "x%0A", "x" * 81, "مطعم"]
)
def test_invalid_slugs(client, caplog, slug):
    check_error(client, caplog, f"{LIST}/{slug}", 400, "invalid_slug")


@pytest.mark.django_db
@pytest.mark.parametrize("slug", ["a", "x" * 80])
def test_valid_slug_length_reaches_lookup(client, caplog, slug):
    check_error(client, caplog, f"{LIST}/{slug}", 404, "restaurant_not_found")


def test_hidden_and_missing_restaurants_are_indistinguishable(client, seeded, caplog):
    seeded.is_visible = False
    seeded.save(update_fields=["is_visible"])
    hidden_id = check_error(client, caplog, DETAIL, 404, "restaurant_not_found")
    caplog.clear()
    missing_id = check_error(client, caplog, f"{LIST}/missing", 404, "restaurant_not_found")
    assert hidden_id != missing_id
