import pytest
from django.test import Client

CONFIRM = "/api/v1/delivery/confirm"
ENTRY = {
    "address": " 12 Olive Road ",
    "instructions": "Use the side entrance",
    "latitude": "31.508",
    "longitude": "34.410937",
}


def test_guest_can_confirm_a_manual_pin_without_a_saved_session(caplog):
    web = Client(enforce_csrf_checks=True)
    assert web.post(CONFIRM, ENTRY, content_type="application/json").status_code == 403
    csrf = web.get("/api/v1/auth/csrf").json()["csrfToken"]
    response = web.post(CONFIRM, ENTRY, content_type="application/json", HTTP_X_CSRFTOKEN=csrf)
    assert response.status_code == 200
    destination = response.json()["destination"]
    token = destination.pop("confirmation")
    assert token
    assert destination == {**ENTRY, "address": "12 Olive Road", "latitude": "31.508000"}
    assert "no-store" in response["Cache-Control"]
    assert not response.cookies
    for value in destination.values():
        assert value not in token
        assert value not in caplog.text


@pytest.mark.parametrize(
    ("field", "bad_value"),
    [
        ("latitude", "90.000001"),
        ("latitude", "-91"),
        ("longitude", "-180.01"),
        ("longitude", "181"),
        ("latitude", "31.1234567"),
        ("longitude", "1e2"),
        ("latitude", "NaN"),
        ("longitude", "Infinity"),
        ("latitude", None),
        ("longitude", False),
        ("latitude", []),
    ],
)
def test_incorrect_pin_can_be_corrected_and_retried_on_native(field, bad_value):
    native = Client(enforce_csrf_checks=True, HTTP_X_BLOOMBITE_NATIVE="1")
    response = native.post(CONFIRM, {**ENTRY, field: bad_value}, content_type="application/json")
    assert response.status_code == 400
    assert response.json() == {"error": "invalid_coordinates"}
    response = native.post(CONFIRM, ENTRY, content_type="application/json")
    assert response.status_code == 200
    assert response.json()["destination"]["latitude"] == "31.508000"


@pytest.mark.parametrize(
    ("field", "bad_value"),
    [("address", " "), ("address", "a" * 251), ("instructions", 0), ("instructions", "x" * 501)],
)
def test_invalid_directions_are_never_confirmed(client, field, bad_value):
    response = client.post(CONFIRM, {**ENTRY, field: bad_value}, content_type="application/json")
    assert response.status_code == 400
    assert response.json() == {"error": f"invalid_{field}"}


@pytest.mark.parametrize(
    "contents",
    [
        '[["31.508","34.411"],["bad","34.5"]]',
        '[["bad","34.5"],["31.508","34.411"]]',
    ],
)
def test_invalid_access_index_never_partially_confirms(client, tmp_path, settings, contents):
    settings.DELIVERY_ACCESS_FILE = tmp_path / "access.json"
    settings.DELIVERY_ACCESS_FILE.write_text(contents)
    response = client.post(CONFIRM, ENTRY, content_type="application/json")
    assert response.status_code == 503
    assert response.json() == {"error": "validation_unavailable"}


def test_unreachable_pin_is_different_from_access_index_outage(client, tmp_path, settings, caplog):
    index = tmp_path / "access.json"
    settings.DELIVERY_ACCESS_FILE = index
    index.write_text('[["31.508", "34.411"]]')
    assert client.post(CONFIRM, ENTRY, content_type="application/json").status_code == 200
    far = {**ENTRY, "longitude": "34.425"}
    response = client.post(CONFIRM, far, content_type="application/json")
    assert response.status_code == 400
    assert response.json() == {"error": "unroutable_point"}
    index.unlink()
    response = client.post(CONFIRM, far, content_type="application/json")
    assert response.status_code == 503
    assert response.json() == {"error": "validation_unavailable"}
    assert "34.425" not in caplog.text
    index.write_text('[["31.508", "34.425"]]')
    assert client.post(CONFIRM, far, content_type="application/json").status_code == 200
