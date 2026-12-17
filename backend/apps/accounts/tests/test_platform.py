from secrets import token_urlsafe

import pyotp
import pytest
from django.test import Client

from ..models import User

pytestmark = pytest.mark.django_db
ADMIN = "/api/v1/staff/console/admin"
SUPPORT = "/api/v1/staff/console/support"
AUDIT = "/api/v1/staff/console/audit"


def platform(email, **permissions):
    password = token_urlsafe()
    person = User.objects.create_user(email, password, is_verified=True, language="en")
    grant = person.grants.create(role="platform", **permissions)
    client = Client()

    def post(path, **data):
        return client.post(f"/api/v1/{path}", data, content_type="application/json")

    assert post("auth/login", email=email, password=password).status_code == 200
    assert client.get(ADMIN).status_code == 403
    secret = post("auth/mfa/enroll").json()["secret"]
    assert post("auth/mfa/verify", code=pyotp.TOTP(secret).now()).status_code == 200
    assert post("workspace/select", grant_id=grant.pk).status_code == 200
    return client, grant, password


def test_only_authorized_staff_can_open_their_console_pages():
    admin, _, _ = platform("admin@example.com", can_manage=True)
    assert admin.get(ADMIN).status_code == 200
    assert admin.get(AUDIT).status_code == 200
    assert admin.get(SUPPORT).status_code == 403
    finance, grant, _ = platform("finance@example.com", finance=True)
    for url in (ADMIN, AUDIT, SUPPORT):
        assert finance.get(url).status_code == 403
        if url != AUDIT:
            assert finance.post(url, {"grant_id": grant.pk}).status_code == 403


def test_support_finds_only_exact_customer_matches_and_masks_private_details():
    staff, grant, _ = platform("agent@example.com", support=True)
    customer = User.objects.create_user(
        "pat@example.com", is_verified=True, name="Pat Customer", phone="1234567890"
    )
    customer.grants.create(role="customer")
    assert staff.get(ADMIN).status_code == 403
    assert staff.get(AUDIT).status_code == 403
    assert staff.get(SUPPORT).status_code == 200

    def lookup(query):
        return staff.post(SUPPORT, {"grant_id": grant.pk, "query": query})

    for key in (customer.pk, customer.email.upper()):
        result = lookup(key)
        assert result.status_code == 200
        html = result.content.decode()
        assert f"Customer #{customer.pk}" in html
        assert "p***@***" in html
        assert "***90" in html
        assert all(value not in html for value in [customer.name, customer.email, customer.phone])
    assert lookup("pat").status_code == 400
    assert lookup("agent@example.com").status_code == 404
    assert (
        staff.post(SUPPORT, {"grant_id": grant.pk + 1, "query": customer.email}).status_code == 403
    )


def test_admin_changes_platform_permissions_and_requires_fresh_login():
    admin, operator, _ = platform("admin@example.com", can_manage=True)
    staff, target, password = platform("staff@example.com", finance=True)
    payload = {
        "grant_id": operator.pk,
        "target": target.pk,
        "revision": 1,
        "action": "permissions",
        "support": "on",
        "reason": "Help desk rotation",
    }
    assert admin.post(ADMIN, payload | {"target": operator.pk}).status_code == 403
    assert admin.post(ADMIN, payload | {"reason": " "}).status_code == 400
    assert staff.get("/api/v1/auth/session").status_code == 200
    assert admin.post(ADMIN, payload).status_code == 200
    assert admin.post(ADMIN, payload | {"finance": "on"}).status_code == 409
    assert staff.get("/api/v1/auth/session").status_code == 401
    user = staff.post(
        "/api/v1/auth/login",
        {"email": target.user.email, "password": password},
        content_type="application/json",
    ).json()
    assert not user["mfa_verified"]
    grant = user["grants"][0]
    assert grant["support"] and not grant["finance"] and not grant["can_manage"]
    assert staff.get(SUPPORT).status_code == 403


def test_suspension_and_restoration_affect_platform_access_only():
    admin, operator, _ = platform("admin@example.com", can_manage=True)
    staff, target, password = platform("staff@example.com", operations=True)
    customer = target.user.grants.create(role="customer")
    payload = {
        "grant_id": operator.pk,
        "target": target.pk,
        "reason": "Temporary leave",
        "revision": 1,
    }

    def roles():
        return staff.post(
            "/api/v1/auth/login",
            {"email": target.user.email, "password": password},
            content_type="application/json",
        ).json()["grants"]

    assert (
        admin.post(ADMIN, payload | {"action": "suspend", "target": customer.pk}).status_code == 403
    )
    assert admin.post(ADMIN, payload | {"action": "suspend"}).status_code == 200
    assert staff.get("/api/v1/auth/session").status_code == 401
    assert [g["role"] for g in roles()] == ["customer"]
    assert admin.post(ADMIN, payload | {"action": "restore", "revision": 2}).status_code == 200
    assert staff.get("/api/v1/auth/session").status_code == 401
    assert next(g for g in roles() if g["role"] == "platform")["operations"]


def test_audit_links_changes_and_lookups_to_ids_without_contact_details():
    admin, operator, _ = platform("admin@example.com", can_manage=True)
    staff, target, _ = platform("staff@example.com", support=True)
    customer = User.objects.create_user("private@example.com", is_verified=True)
    customer.grants.create(role="customer")
    assert staff.post(SUPPORT, {"grant_id": target.pk, "query": customer.email}).status_code == 200
    change = {
        "grant_id": operator.pk,
        "target": target.pk,
        "revision": 1,
        "action": "permissions",
        "reason": "Rotation completed",
        "finance": "on",
    }
    assert admin.post(ADMIN, change).status_code == 200
    history = admin.get(AUDIT)
    html = history.content.decode()
    assert "platform_permissions" in html and "Rotation completed" in html
    assert "support = True" in html and "support = False" in html
    assert "customer_lookup" in html and f"User #{customer.pk}" in html
    assert customer.email not in html and target.user.email not in html
    assert "no-store" in history.headers["Cache-Control"]
