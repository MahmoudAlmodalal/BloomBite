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
    assert admin.get(ADMIN).status_code == 302
    assert admin.get(AUDIT).status_code == 302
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
    support_get = staff.get(SUPPORT)
    assert support_get.status_code == 302
    assert support_get["Location"] == "/admin/customers"

    retired = staff.post(SUPPORT, {"grant_id": grant.pk, "query": customer.email})
    assert retired.status_code == 410
    assert retired.json() == {"error": "legacy_html_retired"}
    assert "no-store" in retired.headers["Cache-Control"]
    assert (
        staff.post(SUPPORT, {"grant_id": grant.pk + 1, "query": customer.email}).status_code == 403
    )


def test_admin_changes_platform_permissions_and_requires_fresh_login():
    admin, operator, _ = platform("admin@example.com", can_manage=True)
    staff, target, _ = platform("staff@example.com", finance=True)
    payload = {
        "grant_id": operator.pk,
        "target": target.pk,
        "revision": 1,
        "action": "permissions",
        "support": "on",
        "reason": "Help desk rotation",
    }
    retired = admin.post(ADMIN, payload)
    assert retired.status_code == 410
    assert retired.json() == {"error": "legacy_html_retired"}
    assert "no-store" in retired.headers["Cache-Control"]
    target.refresh_from_db()
    assert target.finance and not target.support and target.revision == 1
    assert staff.get("/api/v1/auth/session").status_code == 200


def test_suspension_and_restoration_affect_platform_access_only():
    admin, operator, _ = platform("admin@example.com", can_manage=True)
    staff, target, _ = platform("staff@example.com", operations=True)
    payload = {
        "grant_id": operator.pk,
        "target": target.pk,
        "reason": "Temporary leave",
        "revision": 1,
    }
    retired = admin.post(ADMIN, payload | {"action": "suspend"})
    assert retired.status_code == 410
    assert retired.json() == {"error": "legacy_html_retired"}
    assert "no-store" in retired.headers["Cache-Control"]
    target.refresh_from_db()
    assert target.active and target.operations and target.revision == 1
    assert staff.get("/api/v1/auth/session").status_code == 200


def test_audit_links_changes_and_lookups_to_ids_without_contact_details():
    admin, operator, _ = platform("admin@example.com", can_manage=True)
    staff, target, _ = platform("staff@example.com", support=True)
    customer = User.objects.create_user("private@example.com", is_verified=True)
    customer.grants.create(role="customer")
    assert staff.post(SUPPORT, {"grant_id": target.pk, "query": customer.email}).status_code == 410
    change = {
        "grant_id": operator.pk,
        "target": target.pk,
        "revision": 1,
        "action": "permissions",
        "reason": "Rotation completed",
        "finance": "on",
    }
    assert admin.post(ADMIN, change).status_code == 410
    history = admin.get(AUDIT)
    assert history.status_code == 302
    assert history["Location"] == "/admin/audit"
    assert "no-store" in history.headers["Cache-Control"]
