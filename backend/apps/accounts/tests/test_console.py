import pytest

from apps.catalog.models import Restaurant

from .test_lifecycle import admin_login, employee, login

pytestmark = pytest.mark.django_db
CONSOLE = "/api/v1/staff/console"


def test_only_operations_can_open_the_restaurant_queue(client):
    assert client.get(CONSOLE).status_code == 401
    login(client, employee().email)
    assert client.get(CONSOLE).status_code == 403
    admin_login(client, can_manage=False)
    assert client.get(CONSOLE).status_code == 403


def test_queue_redirects_privately_with_no_store(client):
    admin_login(client)
    response = client.get(CONSOLE)
    assert response.status_code == 302
    assert response["Location"] == "/admin/restaurants"
    assert "private" in response.headers["Cache-Control"]
    assert "no-store" in response.headers["Cache-Control"]
    vary = {part.strip() for part in response.headers["Vary"].split(",")}
    assert {"Accept", "Cookie"} <= vary
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert response.headers["Referrer-Policy"] == "same-origin"


@pytest.fixture
def operator(client):
    user = admin_login(client)
    user.language = "en"
    user.save()
    return client.get("/api/v1/auth/session").json()["grant_id"]


def test_legacy_create_is_retired_without_mutation(client, operator):
    response = client.post(CONSOLE, {"action": "create", "slug": "olive-cafe", "grant_id": operator})
    assert response.status_code == 410
    assert response.json() == {"error": "legacy_html_retired"}
    assert "no-store" in response.headers["Cache-Control"]
    assert not Restaurant.objects.filter(slug="olive-cafe").exists()
    assert client.get("/api/v1/restaurants/olive-cafe").status_code == 404


def test_legacy_invite_owner_enforces_scope_and_returns_410(client, operator, mailoutbox):
    restaurant = Restaurant.objects.create(slug="pie", is_visible=False)
    data = {
        "grant_id": operator,
        "restaurant_id": str(restaurant.pk),
        "revision": "1",
        "action": "invite_owner",
        "email": "abby@example.com",
    }
    assert client.post(CONSOLE, {**data, "grant_id": operator + 1}).status_code == 403
    assert not mailoutbox
    result = client.post(CONSOLE, data)
    assert result.status_code == 410
    assert result.json() == {"error": "legacy_html_retired"}
    assert "no-store" in result.headers["Cache-Control"]
    assert not mailoutbox


def test_legacy_restaurant_workflow_posts_return_410_without_mutation(client, operator):
    restaurant = Restaurant.objects.create(slug="pie", is_visible=False)
    base = {"grant_id": operator, "restaurant_id": str(restaurant.pk), "revision": "1"}
    for payload in (
        {**base, "action": "save", "name_en": "Changed", "phone": "0123456789"},
        {**base, "action": "submit"},
        {**base, "action": "approve", "reason": "Profile verified"},
        {**base, "action": "publish"},
    ):
        response = client.post(CONSOLE, payload)
        assert response.status_code == 410
        assert response.json() == {"error": "legacy_html_retired"}
        assert "no-store" in response.headers["Cache-Control"]
    restaurant.refresh_from_db()
    assert restaurant.name_en == ""
    assert restaurant.is_visible is False
    detail = client.get(CONSOLE, {"restaurant_id": str(restaurant.pk)})
    assert detail.status_code == 302
    assert detail["Location"] == f"/admin/restaurants/{restaurant.pk}"
    audit = client.get(CONSOLE + "/audit")
    assert audit.status_code == 302
    assert audit["Location"] == "/admin/audit"
