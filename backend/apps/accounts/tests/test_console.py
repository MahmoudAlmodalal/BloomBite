import re

import pytest

from .test_lifecycle import admin_login, employee, login

pytestmark = pytest.mark.django_db
CONSOLE = "/api/v1/staff/console"


def test_only_operations_can_open_the_restaurant_queue(client):
    assert client.get(CONSOLE).status_code == 401
    login(client, employee().email)
    assert client.get(CONSOLE).status_code == 403
    admin_login(client, can_manage=False)
    assert client.get(CONSOLE).status_code == 403


def test_arabic_queue_is_private_and_frame_protected(client):
    admin_login(client)
    response = client.get(CONSOLE)
    assert response.status_code == 200
    assert "no-store" in response.headers["Cache-Control"]
    assert "frame-ancestors 'none'" in response.headers["Content-Security-Policy"]
    html = response.content.decode()
    assert 'dir="rtl"' in html
    assert "إنشاء مسودة" in html
    assert 'name="csrfmiddlewaretoken"' in html


@pytest.fixture
def operator(client):
    user = admin_login(client)
    user.language = "en"
    user.save()
    return client.get("/api/v1/auth/session").json()["grant_id"]


def test_create_private_restaurant_and_resume_from_queue(client, operator):
    create = {"action": "create", "slug": "olive-cafe", "grant_id": operator}
    response = client.post(CONSOLE, create)
    assert response.status_code == 200
    assert "Invite owner" in response.content.decode()
    assert "No active owner" in response.content.decode()
    assert client.get("/api/v1/restaurants/olive-cafe").status_code == 404
    queue = client.get(CONSOLE).content.decode()
    assert "olive-cafe" in queue
    assert "Draft" in queue
    conflict = client.post(CONSOLE, create)
    assert conflict.status_code == 409
    assert "already in use" in conflict.content.decode()


def fields(response):
    html = response.content.decode()
    return {
        name: re.search(rf'name="{name}" value="([^"]+)"', html)[1]
        for name in ("grant_id", "restaurant_id", "revision")
    }


def test_invite_an_owner_from_platform(client, operator, mailoutbox):
    draft = client.post(CONSOLE, {"action": "create", "slug": "pie", "grant_id": operator})
    data = {**fields(draft), "action": "invite_owner", "email": "abby@example.com"}
    assert client.post(CONSOLE, {**data, "grant_id": operator + 1}).status_code == 403
    assert not mailoutbox
    result = client.post(CONSOLE, data)
    assert result.status_code == 200
    assert "Invitation sent." in result.content.decode()
    assert mailoutbox[-1].to == ["abby@example.com"]


def test_operator_can_save_submit_review_and_publish_without_an_owner(client, operator):
    draft = client.post(CONSOLE, {"action": "create", "slug": "pie", "grant_id": operator})
    assert 'name="description_ar"' in draft.content.decode()
    assert 'value="publish"' not in draft.content.decode()
    profile = {
        **fields(draft),
        "action": "save",
        "name_ar": "فطيرة",
        "name_en": "Pie",
        "description_ar": "فطيرة بالجبن",
        "description_en": "Cheese & tomato",
        "phone": "0123456789",
        "email": "pie@example.com",
    }
    invalid = client.post(CONSOLE, {**profile, "phone": "abc"})
    assert invalid.status_code == 400
    assert "Check the phone number" in invalid.content.decode()
    assert "Cheese &amp; tomato" in invalid.content.decode()
    saved = client.post(CONSOLE, profile)
    submitted = client.post(CONSOLE, {**fields(saved), "action": "submit"})
    assert 'value="approve"' in submitted.content.decode()
    assert 'value="save"' not in submitted.content.decode()
    assert "/pie" in client.get(CONSOLE, {"state": "submitted"}).content.decode()
    assert "/pie" not in client.get(CONSOLE, {"state": "draft"}).content.decode()
    decision = {**fields(submitted), "action": "approve"}
    assert client.post(CONSOLE, decision).status_code == 400
    approved = client.post(CONSOLE, {**decision, "reason": "Profile verified"})
    assert "Profile verified" in client.get(CONSOLE + "/audit").content.decode()
    assert 'value="publish"' in approved.content.decode()
    assert client.get("/api/v1/restaurants/pie").status_code == 404
    published = client.post(CONSOLE, {**fields(approved), "action": "publish"})
    assert 'value="unpublish"' in published.content.decode()
    assert client.get("/api/v1/restaurants/pie").status_code == 200
