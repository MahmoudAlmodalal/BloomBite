import pyotp
import pytest
from django.core.management import CommandError, call_command

from apps.accounts.models.core import Grant, User
from apps.accounts.models.staff import BootstrapAttempt
from apps.catalog.models import Restaurant
from apps.delivery.models import Driver

pytestmark = pytest.mark.django_db

PASSWORD = "A-robust-test-password!42"


def post(client, path, **data):
    return client.post(f"/api/v1/{path}", data, content_type="application/json")


def sign_in(client, user):
    result = post(client, "auth/login", email=user.email, password=PASSWORD)
    assert result.status_code == 200
    return result.json()


@pytest.fixture
def customer():
    user = User.objects.create_user("customer@example.com", PASSWORD, is_verified=True)
    Grant.objects.create(user=user, role="customer")
    return user


def test_first_operator_requires_verified_identity_and_only_grants_once(customer):
    other = User.objects.create_user("other@example.com", PASSWORD, is_verified=False)
    with pytest.raises(CommandError):
        call_command("bootstrap_platform", other.email, operator="operator")
    call_command("bootstrap_platform", customer.email, operator="operator")
    other.is_verified = True
    other.save()
    for target in (customer, other):
        with pytest.raises(CommandError):
            call_command("bootstrap_platform", target.email, operator="another")
    assert list(
        BootstrapAttempt.objects.order_by("id").values_list("operator", "email", "succeeded")
    ) == [
        ("operator", other.email, False),
        ("operator", customer.email, True),
        ("another", customer.email, False),
        ("another", other.email, False),
    ]


def test_platform_requires_a_fresh_factor_after_logout(client, customer):
    sign_in(client, customer)
    assert post(client, "auth/mfa/enroll").status_code == 403
    call_command("bootstrap_platform", customer.email, operator="operator")
    assert post(client, "auth/mfa/enroll").status_code == 401
    session = sign_in(client, customer)
    grant_id = next(g["id"] for g in session["grants"] if g["role"] == "platform")

    def select():
        return post(client, "workspace/select", grant_id=grant_id)

    assert select().status_code == 403
    secret = post(client, "auth/mfa/enroll").json()["secret"]
    assert post(client, "auth/mfa/verify", code="bad").status_code == 400
    assert select().status_code == 403
    code = pyotp.TOTP(secret).now()
    assert post(client, "auth/mfa/verify", code=code).json()["mfa_verified"]
    assert select().status_code == 200
    assert client.get("/api/v1/workspace").json()["role"] == "platform"
    assert post(client, "auth/mfa/enroll").status_code == 409
    post(client, "auth/logout")
    assert client.get("/api/v1/workspace").status_code == 401
    sign_in(client, customer)
    assert select().status_code == 403
    assert post(client, "auth/mfa/verify", code=code).status_code == 400
    assert select().status_code == 403


def test_membership_does_not_authorize_cross_restaurant_reads(client, customer):
    def membership(name, member):
        restaurant = Restaurant.objects.create(
            slug=name, name_ar=name, name_en=name, description_ar=name, description_en=name
        )
        return Grant.objects.create(user=member, role="restaurant", restaurant=restaurant)

    local = membership("local", customer)
    other = membership("other", User.objects.create_user("other@example.com", PASSWORD))
    driver = Grant.objects.create(user=customer, role="driver")
    Driver.objects.create(grant=driver, approved=True)
    grants = sign_in(client, customer)["grants"]
    assert {g["role"] for g in grants} == {"customer", "restaurant", "driver"}
    assert post(client, "workspace/select", grant_id=other.pk).status_code == 403
    assert post(client, "workspace/select", grant_id=local.pk, role="platform").status_code == 400
    assert post(client, "workspace/select", grant_id=local.pk).status_code == 200
    result = client.get("/api/v1/workspace")
    assert result.json()["restaurant_id"] == str(local.restaurant_id)
    assert result.json()["member_count"] == 1
    assert (
        client.get("/api/v1/workspace", {"restaurant_id": other.restaurant_id}).status_code == 403
    )
    assert post(client, "workspace/select", grant_id=driver.pk).status_code == 200
    assert "member_count" not in client.get("/api/v1/workspace").json()
    post(client, "workspace/select", grant_id=local.pk)
    local.active = False
    local.save()
    assert client.get("/api/v1/workspace").status_code in (401, 403)


def test_pending_enrollment_is_session_bound_and_attempt_limited(client, customer):
    from django.test import Client

    call_command("bootstrap_platform", customer.email, operator="operator")
    sign_in(client, customer)
    secret = post(client, "auth/mfa/enroll").json()["secret"]
    second = Client()
    sign_in(second, customer)
    assert post(second, "auth/mfa/verify", code=pyotp.TOTP(secret).now()).status_code == 403
    for _ in range(5):
        assert post(client, "auth/mfa/verify", code="invalid").status_code == 400
    assert post(client, "auth/mfa/verify", code=pyotp.TOTP(secret).now()).status_code == 429


def test_bootstrap_revokes_preexisting_native_and_web_sessions(client, customer):
    token = post(client, "auth/native-login", email=customer.email, password=PASSWORD).json()[
        "token"
    ]
    sign_in(client, customer)
    call_command("bootstrap_platform", customer.email, operator="operator")
    assert client.get("/api/v1/auth/session").status_code == 401
    assert (
        client.get("/api/v1/auth/session", HTTP_AUTHORIZATION=f"Bearer {token}").status_code == 401
    )
    sign_in(client, customer)
    with pytest.raises(CommandError):
        call_command("bootstrap_platform", customer.email, operator="operator")
    assert client.get("/api/v1/auth/session").status_code == 200
