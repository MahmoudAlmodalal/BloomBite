from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier

import pyotp
import pytest
from django.db import connections
from django.test import Client
from django.utils import timezone

from apps.catalog.models import Restaurant

from ..models.core import User
from ..models.lifecycle import OperatorEvent

pytestmark = pytest.mark.django_db

PASSWORD = "Lake-Sailing-84215!"
RECIPIENT = "employee@example.com"


def post(client, route, **data):
    return client.post(f"/api/v1/{route}", data, content_type="application/json")


def login(client, email):
    response = post(client, "auth/login", email=email, password=PASSWORD)
    assert response.status_code == 200
    return response.json()


def employee(email=RECIPIENT, role="customer", **kwargs):
    user = User.objects.create_user(email, PASSWORD, is_verified=True)
    user.grants.create(role=role, **kwargs)
    return user


def admin_login(client, *, can_manage=True):
    user = employee("manager@example.com", "platform", can_manage=can_manage)
    grant = login(client, user.email)["grants"][0]
    assert post(client, "staff/suspend", user_id=user.pk).status_code == 403
    secret = post(client, "auth/mfa/enroll").json()["secret"]
    assert post(client, "auth/mfa/verify", code=pyotp.TOTP(secret).now()).status_code == 200
    assert post(client, "workspace/select", grant_id=grant["id"]).status_code == 200
    return user


@pytest.fixture
def admin(client):
    admin_login(client)
    return client


@pytest.fixture
def invitation(admin, mailoutbox):
    restaurant = Restaurant.objects.create(
        slug="bar", name_ar="مطعم", name_en="Bar", description_ar="مطعم", description_en="Bar"
    )
    response = post(
        admin, "staff/invite", email=RECIPIENT, role="restaurant", restaurant_id=str(restaurant.pk)
    )
    assert response.status_code < 300
    assert mailoutbox[-1].to == [RECIPIENT]
    return mailoutbox[-1].body.splitlines()[-1], str(restaurant.pk)


def test_new_recipient_can_join_only_assigned_restaurant(invitation, caplog):
    token, restaurant_id = invitation
    client = Client()
    data = {"token": token, "email": RECIPIENT, "password": PASSWORD}
    assert (
        post(client, "auth/invite/register", **(data | {"token": token + "x"})).status_code == 400
    )
    assert (
        post(client, "auth/invite/register", **(data | {"email": "wrong@example.com"})).status_code
        == 400
    )
    assert post(client, "auth/invite/register", **data).status_code < 300
    assert post(client, "auth/invite/register", **data).status_code == 400
    grants = login(client, RECIPIENT)["grants"]
    assert [(g["role"], g["restaurant_id"]) for g in grants] == [("restaurant", restaurant_id)]
    assert not grants[0]["can_manage"]
    assert token not in caplog.text


def test_existing_recipient_keeps_customer_grant(invitation):
    token, _ = invitation
    user = employee()
    client = Client()
    assert (
        post(
            client, "auth/invite/register", email=user.email, token=token, password=PASSWORD
        ).status_code
        == 400
    )
    login(client, employee("other@example.com").email)
    assert post(client, "auth/invite/accept", token=token).status_code == 400
    client = Client()
    login(client, user.email)
    assert post(client, "auth/invite/accept", token=token).status_code < 300
    assert post(client, "auth/invite/accept", token=token).status_code == 400
    account = client.get("/api/v1/auth/session").json()
    assert account["id"] == user.pk
    assert sorted(g["role"] for g in account["grants"]) == ["customer", "restaurant"]


def test_expired_invitation(invitation, monkeypatch):
    token, _ = invitation
    tomorrow = timezone.now() + timedelta(days=2)
    monkeypatch.setattr(timezone, "now", lambda: tomorrow)
    assert (
        post(
            Client(), "auth/invite/register", email=RECIPIENT, token=token, password=PASSWORD
        ).status_code
        == 400
    )


def test_unauthorized_operator_actions(client, mailoutbox):
    target = employee()
    admin_login(client, can_manage=False)
    assert post(client, "staff/invite", email=RECIPIENT, role="platform").status_code == 403
    assert not mailoutbox
    assert post(client, "staff/sessions", user_id=target.pk).status_code == 403
    assert post(client, "staff/revoke", session_id=1).status_code == 403
    assert post(client, "staff/suspend", user_id=target.pk).status_code == 403
    login(Client(), target.email)


def test_selective_revocation_then_suspension(admin):
    user = employee()
    web = Client()
    login(web, user.email)
    native = Client()
    token = post(native, "auth/native-login", email=user.email, password=PASSWORD).json()["token"]
    native.defaults["HTTP_AUTHORIZATION"] = f"Bearer {token}"
    sessions = post(admin, "staff/sessions", user_id=user.pk).json()["sessions"]
    assert len(sessions) == 2
    session_id = next(s["id"] for s in sessions if s["native"])
    assert post(admin, "staff/revoke", session_id=session_id).status_code < 300
    assert native.get("/api/v1/auth/session").status_code == 401
    assert web.get("/api/v1/auth/session").status_code == 200
    assert post(admin, "staff/suspend", user_id=user.pk).status_code < 300
    assert web.get("/api/v1/auth/session").status_code == 401
    assert post(Client(), "auth/login", email=user.email, password=PASSWORD).status_code == 401
    events = OperatorEvent.objects.filter(target_user_id=user.pk, status__lt=300)
    assert events.filter(action="revoke", target_session_id=session_id).exists()
    assert events.filter(
        action="suspend", operator_id=admin.get("/api/v1/auth/session").json()["id"]
    ).exists()


def test_no_escalation_or_stale_authority(admin, invitation, mailoutbox):
    token, _ = invitation
    assert (
        post(admin, "staff/invite", email=RECIPIENT, role="platform", can_manage=True).status_code
        == 400
    )
    assert len(mailoutbox) == 1
    user = employee()
    client = Client()
    login(client, user.email)
    assert post(client, "auth/invite/accept", token=token, role="platform").status_code == 400
    manager = admin.get("/api/v1/auth/session").json()["id"]
    assert post(admin, "staff/suspend", user_id=manager).status_code == 200
    assert post(client, "auth/invite/accept", token=token).status_code == 400
    grants = client.get("/api/v1/auth/session").json()["grants"]
    assert [g["role"] for g in grants] == ["customer"]


@pytest.mark.django_db(transaction=True)
def test_simultaneous_redemption_has_one_winner(invitation):
    token, _ = invitation
    user = employee()
    clients = [Client(), Client()]
    for client in clients:
        login(client, user.email)
    start = Barrier(2)

    def redeem(client):
        try:
            start.wait(timeout=5)
            return post(client, "auth/invite/accept", token=token).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        winner, loser = sorted(pool.map(redeem, clients))
    assert winner == 200
    assert loser in (400, 409)


@pytest.mark.parametrize("reactivate", [False, True])
def test_platform_invitation_requires_fresh_login(admin, mailoutbox, reactivate):
    user = employee()
    if reactivate:
        user.grants.create(role="platform", active=False, can_manage=True)
    client = Client()
    login(client, user.email)
    native = Client()
    token = post(native, "auth/native-login", email=user.email, password=PASSWORD).json()["token"]
    native.defaults["HTTP_AUTHORIZATION"] = f"Bearer {token}"
    assert post(admin, "staff/invite", email=user.email, role="platform").status_code == 200
    invitation_code = mailoutbox[-1].body.splitlines()[-1]
    accepted = post(client, "auth/invite/accept", token=invitation_code)
    assert accepted.json() == {"reauthenticate": True}
    for device in (client, native):
        assert post(device, "auth/mfa/enroll").status_code == 401
    grants = login(client, user.email)["grants"]
    platform = next(grant for grant in grants if grant["role"] == "platform")
    assert not platform["can_manage"]
    assert post(client, "auth/mfa/enroll").status_code == 200


def test_invitation_registration_password_limits(invitation):
    token, _ = invitation
    for size in (7, 129, 128):
        response = post(
            Client(),
            "auth/invite/register",
            email=RECIPIENT,
            token=token,
            password="Ap!2" + "z" * (size - 4),
        )
        assert response.status_code == (200 if size == 128 else 400)
