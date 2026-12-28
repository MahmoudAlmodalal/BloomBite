from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.db import connections
from django.test import Client

from apps.catalog.models import Restaurant

from .test_lifecycle import PASSWORD, admin_login, employee, login, post

pytestmark = pytest.mark.django_db


def restaurant(slug):
    return Restaurant.objects.create(
        slug=slug, name_ar="مطعم", name_en=slug, description_ar="وصف", description_en="Description"
    )


def member(email, restaurant, role):
    user = employee(email, role="restaurant", restaurant=restaurant, member_role=role)
    return user, select(user)


def select(user):
    client = Client()
    grant = next(g for g in login(client, user.email)["grants"] if g["role"] == "restaurant")
    assert post(client, "workspace/select", grant_id=grant["id"]).status_code == 200
    return client, grant["id"]


def test_team_is_limited_to_selected_owner():
    first = restaurant("first")
    owner, (client, grant) = member("owner@example.com", first, "owner")
    other = owner.grants.create(
        role="restaurant", restaurant=restaurant("second"), member_role="owner"
    )
    manager, (staff, staff_grant) = member("manager@example.com", first, "manager")
    team = "/api/v1/workspace/team"
    assert client.get(team, {"grant_id": grant}).json() == {
        "members": [
            {"id": grant, "email": owner.email, "revision": 1, "member_role": "owner"},
            {"id": staff_grant, "email": manager.email, "revision": 1, "member_role": "manager"},
        ]
    }
    assert staff.get(team, {"grant_id": staff_grant}).status_code == 403
    assert client.get(team, {"grant_id": other.pk}).status_code == 403
    assert (
        client.get(team, {"grant_id": grant, "restaurant_id": other.restaurant_id}).status_code
        >= 400
    )


@pytest.mark.parametrize("role", ["kitchen", "manager"])
def test_owner_invitation_is_scoped_and_cannot_elevate(role, mailoutbox):
    place = restaurant("here")
    _, (client, grant) = member("owner@example.com", place, "owner")
    email = "cook@example.com"
    url = "workspace/team/invite"
    data = {"grant_id": grant, "email": email, "member_role": role}
    assert post(client, url, **(data | {"member_role": "owner"})).status_code == 403
    assert post(client, url, **(data | {"member_role": "platform"})).status_code == 403
    assert post(client, url, **(data | {"restaurant_id": str(place.pk)})).status_code == 400
    assert not mailoutbox
    assert post(client, url, **data).status_code == 200
    code = mailoutbox[-1].body.splitlines()[-1]
    staff = Client()
    credentials = {"email": email, "password": PASSWORD, "token": code}
    assert post(staff, "auth/invite/register", **credentials).status_code == 200
    (assigned,) = login(staff, email)["grants"]
    assert assigned["restaurant_id"] == str(place.pk)
    assert assigned["member_role"] == role
    assert post(staff, "workspace/select", grant_id=assigned["id"]).status_code == 200
    assert post(staff, url, **(data | {"grant_id": assigned["id"]})).status_code == 403
    assert len(mailoutbox) == 1


def test_team_removal_cannot_cross_scope_or_affect_other_grants(mailoutbox):
    place = restaurant("main")
    _, (owner, grant) = member("owner@example.com", place, "owner")
    staff, (client, staff_id) = member("cook@example.com", place, "kitchen")
    staff.grants.create(role="customer")
    other = staff.grants.create(role="restaurant", restaurant=restaurant("other"))
    remove = "workspace/team/remove"
    for member_id in [grant, other.pk]:
        assert (
            post(owner, remove, grant_id=grant, member_id=member_id, member_revision=1).status_code
            == 403
        )
    assert (
        post(client, remove, grant_id=staff_id, member_id=staff_id, member_revision=1).status_code
        == 403
    )
    assert client.get("/api/v1/workspace").status_code == 200
    assert (
        post(owner, remove, grant_id=grant, member_id=staff_id, member_revision=1).status_code
        == 200
    )
    assert client.get("/api/v1/workspace").status_code == 401
    surviving = login(client, staff.email)["grants"]
    assert {g["role"] for g in surviving} == {"customer", "restaurant"}
    assert any(g["id"] == other.pk for g in surviving)
    assert (
        post(
            owner, "workspace/team/invite", grant_id=grant, email=staff.email, member_role="manager"
        ).status_code
        == 200
    )
    token = mailoutbox[-1].body.splitlines()[-1]
    assert post(client, "auth/invite/accept", token=token).status_code == 200
    grants = client.get("/api/v1/auth/session").json()["grants"]
    assert next(g for g in grants if g["id"] == staff_id)["member_role"] == "manager"
    assert (
        post(owner, remove, grant_id=grant, member_id=staff_id, member_revision=1).status_code
        == 409
    )


@pytest.mark.parametrize("deactivate", ["suspend", "close"])
def test_replacement_owner_required_for_every_restaurant(deactivate):
    first, second = restaurant("first"), restaurant("second")
    user = employee("former@example.com")
    for place in (first, second):
        user.grants.create(role="restaurant", restaurant=place, member_role="owner")
    client = Client()
    login(client, user.email)
    operator = Client()
    admin_login(operator)

    def deactivate_user():
        if deactivate == "suspend":
            return post(operator, "staff/suspend", user_id=user.pk)
        return post(client, "account/close", password=PASSWORD)

    member("primary@example.com", first, "owner")
    assert deactivate_user().json() == {"error": "last_owner"}
    assert client.get("/api/v1/auth/session").status_code == 200
    member("replacement@example.com", second, "owner")
    assert deactivate_user().status_code == 200
    assert client.get("/api/v1/auth/session").status_code == 401


@pytest.mark.django_db(transaction=True)
def test_simultaneous_owner_departures_leave_one_owner():
    place = restaurant("here")
    clients = [Client(), Client()]
    for i, client in enumerate(clients):
        user = employee(f"{i}@example.com")
        user.grants.create(role="restaurant", restaurant=place, member_role="owner")
        login(client, user.email)
    start = Barrier(2)

    def depart(client):
        try:
            start.wait(timeout=5)
            return post(client, "account/close", password=PASSWORD).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(depart, clients)) == [200, 409]
    assert sorted(c.get("/api/v1/auth/session").status_code for c in clients) == [200, 401]


def test_owner_transfer_requires_acceptance_and_revokes_old_invites(mailoutbox):
    place = restaurant("here")
    _, (previous, old_grant) = member("owner@example.com", place, "owner")
    admin = Client()
    operator = admin_login(admin)
    owners = "/api/v1/staff/restaurants/owners"
    data = {"grant_id": operator.grants.get().pk, "restaurant_id": str(place.pk)}
    replacement = employee("new@example.com")
    new = Client()
    login(new, replacement.email)
    assert (
        admin.post(
            owners,
            {**data, "action": "invite_owner", "email": replacement.email},
            content_type="application/json",
        ).status_code
        == 200
    )
    owner_token = mailoutbox[-1].body.splitlines()[-1]
    remove = {**data, "action": "remove_owner", "member_id": old_grant, "member_revision": 1}
    assert admin.post(owners, remove, content_type="application/json").status_code == 409
    assert (
        post(
            previous,
            "workspace/team/invite",
            grant_id=old_grant,
            email="cook@example.com",
            member_role="kitchen",
        ).status_code
        == 200
    )
    cook_token = mailoutbox[-1].body.splitlines()[-1]
    assert post(new, "auth/invite/accept", token=owner_token).status_code == 200
    assert admin.post(owners, remove, content_type="application/json").status_code == 200
    assert previous.get("/api/v1/workspace").status_code == 401
    assert (
        post(
            Client(),
            "auth/invite/register",
            email="cook@example.com",
            password=PASSWORD,
            token=cook_token,
        ).status_code
        == 400
    )
    selected, grant = select(replacement)
    assert selected.get("/api/v1/workspace/team", {"grant_id": grant}).json()["members"] == [
        {"id": grant, "member_role": "owner", "email": replacement.email, "revision": 1},
    ]


def test_staff_without_another_grant_can_rejoin_with_their_own_password(mailoutbox):
    place = restaurant("rejoin")
    _, (owner, grant) = member("owner@example.com", place, "owner")
    staff, (client, staff_id) = member("solo@example.com", place, "kitchen")
    other_device = Client()
    assert login(other_device, staff.email)["grant_id"] is None
    assert (
        post(
            owner, "workspace/team/remove", grant_id=grant, member_id=staff_id, member_revision=1
        ).status_code
        == 200
    )
    assert (
        post(
            owner, "workspace/team/invite", grant_id=grant, email=staff.email, member_role="manager"
        ).status_code
        == 200
    )
    token = mailoutbox[-1].body.splitlines()[-1]
    data = {"email": staff.email, "token": token}
    assert post(client, "auth/invite/register", password=PASSWORD + "x", **data).status_code == 400
    assert post(client, "auth/invite/register", password=PASSWORD, **data).status_code == 200
    assert other_device.get("/api/v1/auth/session").status_code == 401
    assert login(client, staff.email)["grants"][0]["member_role"] == "manager"


def test_operator_can_invite_existing_kitchen_staff_to_accept_ownership(mailoutbox):
    listing = restaurant("legacy")
    person, (staff, grant_id) = member("original@example.com", listing, "kitchen")
    admin = Client()
    operator = admin_login(admin)
    response = admin.post(
        "/api/v1/staff/restaurants/owners",
        {
            "grant_id": operator.grants.get().pk,
            "restaurant_id": str(listing.pk),
            "action": "invite_owner",
            "email": person.email,
        },
        content_type="application/json",
    )
    assert response.status_code == 200
    assert staff.get("/api/v1/workspace").json()["member_role"] == "kitchen"
    token = mailoutbox[-1].body.splitlines()[-1]
    assert post(staff, "auth/invite/accept", token=token).json() == {"reauthenticate": True}
    assert staff.get("/api/v1/workspace").status_code == 401
    grant = login(staff, person.email)["grants"][0]
    assert grant["id"] == grant_id and grant["member_role"] == "owner"
