"""Shared fixtures for promotion tests: restaurant owners, reviewers and offer payloads."""

from datetime import timedelta

import pyotp
from django.test import Client
from django.utils import timezone

from apps.accounts.models import User
from apps.catalog.models import MenuItem, MenuSection, Restaurant

PASSWORD = "[REDACTED:API key param]"


def make_restaurant(slug):
    return Restaurant.objects.create(
        slug=slug,
        name_ar="مطعم",
        name_en=slug.replace("-", " ").title(),
        description_ar="وصف",
        description_en="Description",
    )


def make_user(email, *, language="en"):
    return User.objects.create_user(email, PASSWORD, is_verified=True, language=language)


def make_item(restaurant, name="Falafel"):
    section = MenuSection.objects.create(
        restaurant=restaurant, name_ar=name, name_en=name, sort_order=1
    )
    return MenuItem.objects.create(
        section=section,
        name_ar=name,
        name_en=name,
        description_ar="وصف",
        description_en="Description",
        price_amount="12.00",
        currency="ILS",
    )


def login(client, email):
    response = client.post(
        "/api/v1/auth/login",
        {"email": email, "password": PASSWORD},
        content_type="application/json",
    )
    assert response.status_code == 200, response.content
    return response.json()


def workspace_client(*, restaurant, member_role="owner", email=None, language="en"):
    """A fresh web session scoped to one restaurant grant."""
    user = make_user(email or f"{member_role}-{restaurant.slug}@example.test", language=language)
    grant = user.grants.create(role="restaurant", restaurant=restaurant, member_role=member_role)
    client = Client()
    login(client, user.email)
    response = client.post(
        "/api/v1/workspace/select", {"grant_id": grant.pk}, content_type="application/json"
    )
    assert response.status_code == 200, response.content
    return client, user, grant


def reviewer_client(*, email="reviewer@example.test", can_manage=True):
    """A platform operator with operations access and a verified MFA session."""
    user = make_user(email)
    grant = user.grants.create(role="platform", can_manage=can_manage)
    client = Client()
    login(client, user.email)
    secret = client.post("/api/v1/auth/mfa/enroll", {}, content_type="application/json").json()[
        "secret"
    ]
    verified = client.post(
        "/api/v1/auth/mfa/verify",
        {"code": pyotp.TOTP(secret).now()},
        content_type="application/json",
    )
    assert verified.status_code == 200, verified.content
    selected = client.post(
        "/api/v1/workspace/select", {"grant_id": grant.pk}, content_type="application/json"
    )
    assert selected.status_code == 200, selected.content
    return client, user, grant


def offer(code="WELCOME10", **overrides):
    now = timezone.now()
    data = {
        "code": code,
        "title_en": "Welcome offer",
        "title_ar": "عرض ترحيبي",
        "terms_en": "10 off orders over 50",
        "terms_ar": "خصم ١٠ على الطلبات فوق ٥٠",
        "active_from": (now - timedelta(hours=1)).isoformat(),
        "active_until": (now + timedelta(days=7)).isoformat(),
        "min_spend": "50.00",
        "currency": "ILS",
        "benefit_type": "fixed",
        "benefit_value": "10.00",
        "benefit_cap": "",
        "budget": "500.00",
        "max_uses": "100",
        "per_account_limit": "2",
        "platform_funding_percent": "40.00",
        "restaurant_funding_percent": "60.00",
        "eligible_restaurant_ids": [],
        "eligible_item_ids": [],
    }
    data.update(overrides)
    return data


def post_offer(client, grant, payload, *, action="create", campaign_id=None, revision=None):
    body = {"grant_id": grant.pk, "action": action, **payload}
    if campaign_id is not None:
        body["campaign_id"] = campaign_id
    if revision is not None:
        body["revision"] = revision
    return client.post("/api/v1/workspace/promotions", body, content_type="application/json")
