"""HTTP contract shared by the web proxy and direct Flutter clients."""

import pytest
from django.http import HttpResponse
from django.test import Client

from apps.accounts.models import Grant, LoginSession, User
from apps.catalog.tests.api.helpers import SPEC, check_schema

SESSION = "/api/v1/auth/session"


def validate_session(response, status):
    assert response.status_code == status
    assert response["Content-Type"] == "application/json"
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    operation = SPEC["paths"]["/auth/session"]["get"]
    schema = operation["responses"][str(status)]["content"]["application/json"]["schema"]
    data = response.json()
    check_schema(data, schema)
    return data


@pytest.mark.django_db
@pytest.mark.parametrize("native", [False, True])
def test_session_contract(native):
    credentials = {"email": "buyer@example.test", "password": "Sample-Password!"}
    user = User.objects.create_user(**credentials, is_verified=True)
    grant = Grant.objects.create(user=user, role="customer")
    client = Client(enforce_csrf_checks=True)
    if native:
        login = client.post(
            "/api/v1/auth/native-login", credentials, content_type="application/json"
        )
        client = Client(HTTP_AUTHORIZATION="Bearer " + login.json()["token"])
    else:
        csrf = client.get("/api/v1/auth/csrf").json()["csrfToken"]
        login = client.post(
            "/api/v1/auth/login",
            credentials,
            content_type="application/json",
            HTTP_X_CSRFTOKEN=csrf,
        )
        assert login.status_code == 200
    data = validate_session(client.get(SESSION), 200)
    assert data["grant_id"] == grant.pk
    assert data["grants"][0]["restaurant_id"] is None
    assert data["email"] == credentials["email"]
    denied = validate_session(client.get(SESSION, HTTP_X_IDENTITY_ID="invalid"), 401)
    assert denied == {"error": "unauthorized"}


@pytest.mark.django_db
def test_platform_session_requires_mfa(client):
    credentials = {"email": "staff@example.test", "password": "Sample-Password!"}
    user = User.objects.create_user(**credentials, is_verified=True)
    platform = Grant.objects.create(user=user, role="platform")
    assert (
        client.post("/api/v1/auth/login", credentials, content_type="application/json").status_code
        == 200
    )
    assert validate_session(client.get(SESSION), 200)["grant_id"] is None
    # Simulate a selected platform session whose MFA is no longer valid.
    LoginSession.objects.filter(user=user).update(grant=platform, mfa_verified=False)
    assert validate_session(client.get(SESSION), 403) == {"error": "forbidden"}


def test_html_cannot_substitute_for_json():
    with pytest.raises(AssertionError, match="text/html"):
        validate_session(HttpResponse("<html>Login</html>"), 200)
