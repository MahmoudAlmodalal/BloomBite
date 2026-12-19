import json

import pytest
from django.test import Client

SEARCH = "/api/v1/delivery/search"
PLACES = [
    {"label": "Olive Road, West", "latitude": "31.5", "longitude": "34.42"},
    {"label": "Olive Road, East", "latitude": "31.500532", "longitude": "34.5201"},
    {"label": "Garden Square", "latitude": "31.7", "longitude": "34.45"},
]


def test_guest_can_choose_between_matches_without_confirming_one(settings, tmp_path, caplog):
    places = tmp_path / "places.json"
    places.write_text(json.dumps(PLACES), encoding="utf-8")
    settings.DELIVERY_PLACES_FILE = str(places)
    web = Client(enforce_csrf_checks=True)
    csrf = web.get("/api/v1/auth/csrf").json()["csrfToken"]
    response = web.post(
        SEARCH, {"query": "  olive road  "}, content_type="application/json", HTTP_X_CSRFTOKEN=csrf
    )
    assert response.status_code == 200
    assert response.json() == {
        "results": [
            {"label": "Olive Road, West", "latitude": "31.500000", "longitude": "34.420000"},
            {"label": "Olive Road, East", "latitude": "31.500532", "longitude": "34.520100"},
        ]
    }
    assert "no-store" in response["Cache-Control"]
    assert "31.500532" not in caplog.text
    assert "olive road" not in caplog.text.lower()


def unavailable(query):
    raise TimeoutError(f"{query}: 31.500532")


def recovered(query):
    return [{"label": query, "latitude": "31.5", "longitude": "34.5", "provider_id": "private"}]


def test_native_provider_timeout_is_retryable_and_private(settings, caplog):
    native = Client(enforce_csrf_checks=True, HTTP_X_BLOOMBITE_NATIVE="1")
    payload = {"query": "شارع الزيتون"}
    settings.DELIVERY_GEOCODER = f"{__name__}.unavailable"
    response = native.post(SEARCH, payload, content_type="application/json")
    assert response.status_code == 503
    assert response.json() == {"error": "lookup_unavailable"}
    assert "31.500532" not in caplog.text
    assert "شارع الزيتون" not in caplog.text
    settings.DELIVERY_GEOCODER = f"{__name__}.recovered"
    retry = native.post(SEARCH, payload, content_type="application/json")
    assert retry.json() == {
        "results": [{"label": "شارع الزيتون", "latitude": "31.500000", "longitude": "34.500000"}]
    }


@pytest.mark.parametrize("query", ["   ", "x" * 251, None, False, []])
def test_invalid_input_does_not_report_an_outage(client, query):
    response = client.post(SEARCH, {"query": query}, content_type="application/json")
    assert response.status_code == 400
    assert response.json() == {"error": "invalid_query"}


@pytest.mark.parametrize("bad", [{"label": " "}, {"latitude": "91"}, {"longitude": "-200"}])
def test_malformed_place_is_not_an_empty_search(client, settings, tmp_path, bad):
    places = tmp_path / "places.json"
    settings.DELIVERY_PLACES_FILE = str(places)
    places.write_text(json.dumps([{**PLACES[0], **bad}]), encoding="utf-8")
    response = client.post(SEARCH, {"query": "Olive Road"}, content_type="application/json")
    assert response.status_code == 503
    places.write_text("[]", encoding="utf-8")
    retry = client.post(SEARCH, {"query": "Olive Road"}, content_type="application/json")
    assert retry.json() == {"results": []}
