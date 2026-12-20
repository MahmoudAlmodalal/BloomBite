"""Reusable PostgreSQL HTTP fixtures and helpers for finance terms workflows."""

from secrets import token_urlsafe
from uuid import uuid4

import pyotp
from django.test import Client

from apps.accounts.models import User

TERMS_CONSOLE_URL = "/api/v1/staff/console/terms"
TERMS_LIST_URL = "/api/v1/staff/console/terms/list"
TERMS_CREATE_URL = "/api/v1/staff/console/terms/create"
TERMS_UPDATE_URL = "/api/v1/staff/console/terms/update"
TERMS_SIGN_OFF_URL = "/api/v1/staff/console/terms/sign-off"
TERMS_APPROVE_URL = "/api/v1/staff/console/terms/approve"
TERMS_ORDERS_URL = "/api/v1/staff/console/terms/orders"
TERMS_SETTLEMENT_CHECK_URL = "/api/v1/staff/console/terms/settlement-check"

CART_URL = "/api/v1/account/cart"
QUOTE_URL = "/api/v1/account/quote"
REVIEW_URL = "/api/v1/account/quote/review"
ORDERS_URL = "/api/v1/account/orders"


def post_json(client, url, payload):
    return client.post(url, payload, content_type="application/json")


def staff_cookie_client(
    email,
    *,
    role="platform",
    restaurant=None,
    member_role="",
    language="en",
    mfa=True,
    native=False,
    **permissions,
):
    """Create a verified user and sign them in via the real HTTP auth + optional MFA flow."""
    password = token_urlsafe()
    user = User.objects.create_user(
        email=email, password=password, is_verified=True, language=language
    )
    grant_kwargs = {"role": role, **permissions}
    if role == "restaurant":
        grant_kwargs["restaurant"] = restaurant
        grant_kwargs["member_role"] = member_role or "owner"
    grant = user.grants.create(**grant_kwargs)
    client = Client()

    if native:
        login_resp = post_json(
            client, "/api/v1/auth/native-login", {"email": email, "password": password}
        )
        assert login_resp.status_code == 200, login_resp.content
        token = login_resp.json()["token"]
        headers = {"HTTP_AUTHORIZATION": f"Bearer {token}"}
        if mfa and role == "platform":
            enroll = client.post(
                "/api/v1/auth/mfa/enroll", {}, content_type="application/json", **headers
            )
            assert enroll.status_code == 200, enroll.content
            secret = enroll.json()["secret"]
            verify = client.post(
                "/api/v1/auth/mfa/verify",
                {"code": pyotp.TOTP(secret).now()},
                content_type="application/json",
                **headers,
            )
            assert verify.status_code == 200, verify.content
        selected = client.post(
            "/api/v1/workspace/select",
            {"grant_id": grant.pk},
            content_type="application/json",
            **headers,
        )
        assert selected.status_code == 200, selected.content
        return client, user, grant, headers

    login_resp = post_json(client, "/api/v1/auth/login", {"email": email, "password": password})
    assert login_resp.status_code == 200, login_resp.content
    if role == "platform" and mfa:
        enroll = post_json(client, "/api/v1/auth/mfa/enroll", {})
        assert enroll.status_code == 200, enroll.content
        secret = enroll.json()["secret"]
        verify = post_json(client, "/api/v1/auth/mfa/verify", {"code": pyotp.TOTP(secret).now()})
        assert verify.status_code == 200, verify.content
        selected = post_json(client, "/api/v1/workspace/select", {"grant_id": grant.pk})
        assert selected.status_code == 200, selected.content
    elif role != "customer" and role != "platform":
        selected = post_json(client, "/api/v1/workspace/select", {"grant_id": grant.pk})
        assert selected.status_code == 200, selected.content
    return client, user, grant


def finance_staff_client(email="finance@example.test", *, language="en", mfa=True, **extra):
    return staff_cookie_client(
        email, role="platform", language=language, mfa=mfa, finance=True, **extra
    )


def create_terms_draft_via_http(
    client,
    grant,
    restaurant,
    *,
    currency="ILS",
    commission_basis="merchandise_subtotal",
    commission_rate_percent="10.0000",
    delivery_responsibility="merchant",
    fee_allocation="delivery_owner",
    discount_funding="restaurant",
    discount_platform_share_percent="0.0000",
    rounding_policy="HALF_EVEN",
    effective_from=None,
    effective_to=None,
    effective_immediately=False,
    payout_evidence_ref="",
    payout_evidence_note="",
    reason="Initial draft terms",
):
    payload = {
        "grant_id": grant.pk,
        "restaurant_id": str(restaurant.pk),
        "currency": currency,
        "commission_basis": commission_basis,
        "commission_rate_percent": commission_rate_percent,
        "delivery_responsibility": delivery_responsibility,
        "fee_allocation": fee_allocation,
        "discount_funding": discount_funding,
        "discount_platform_share_percent": discount_platform_share_percent,
        "rounding_policy": rounding_policy,
        "effective_immediately": effective_immediately,
        "payout_evidence_ref": payout_evidence_ref,
        "payout_evidence_note": payout_evidence_note,
        "reason": reason,
    }
    if effective_from is not None:
        payload["effective_from"] = effective_from
    if effective_to is not None:
        payload["effective_to"] = effective_to
    return post_json(client, TERMS_CREATE_URL, payload)


def approve_terms_via_http(
    client,
    grant,
    restaurant,
    *,
    currency="ILS",
    commission_basis="merchandise_subtotal",
    commission_rate_percent="10.0000",
    delivery_responsibility="merchant",
    fee_allocation="delivery_owner",
    discount_funding="restaurant",
    discount_platform_share_percent="0.0000",
    rounding_policy="HALF_EVEN",
    effective_from=None,
    effective_to=None,
    effective_immediately=True,
    payout_evidence_ref="EVD-BANK-001",
    payout_evidence_note="Verified payout mandate",
    reason="Approved standard agreement",
):
    """Create a draft, record finance payout evidence sign-off, and activate terms via HTTP."""
    if effective_from is not None:
        effective_immediately = False
    created = create_terms_draft_via_http(
        client,
        grant,
        restaurant,
        currency=currency,
        commission_basis=commission_basis,
        commission_rate_percent=commission_rate_percent,
        delivery_responsibility=delivery_responsibility,
        fee_allocation=fee_allocation,
        discount_funding=discount_funding,
        discount_platform_share_percent=discount_platform_share_percent,
        rounding_policy=rounding_policy,
        effective_from=effective_from,
        effective_to=effective_to,
        effective_immediately=effective_immediately,
        payout_evidence_ref=payout_evidence_ref,
        payout_evidence_note=payout_evidence_note,
        reason=reason,
    )
    assert created.status_code == 201, created.content
    draft = created.json()["terms"]

    signed = post_json(
        client,
        TERMS_SIGN_OFF_URL,
        {
            "grant_id": grant.pk,
            "terms_id": draft["id"],
            "revision": draft["revision"],
            "payout_evidence_ref": payout_evidence_ref,
            "payout_evidence_note": payout_evidence_note,
            "reason": f"Signed off {payout_evidence_ref}",
        },
    )
    assert signed.status_code == 200, signed.content
    draft = signed.json()["terms"]

    approved = post_json(
        client,
        TERMS_APPROVE_URL,
        {
            "grant_id": grant.pk,
            "terms_id": draft["id"],
            "revision": draft["revision"],
            "reason": reason,
        },
    )
    assert approved.status_code == 200, approved.content
    return approved.json()["terms"]


def place_order_via_http(
    customer_client,
    restaurant,
    item,
    *,
    address,
    quantity=1,
    selections=(),
    payment_method="cash_on_delivery",
    submission_key=None,
    notes="",
):
    """Add an item to the cart, quote, review, and place an order via HTTP."""
    cart_resp = customer_client.get(CART_URL)
    assert cart_resp.status_code == 200, cart_resp.content
    cart = cart_resp.json()
    line = {
        "restaurant_id": str(restaurant.pk),
        "item_id": str(item.pk),
        "quantity": quantity,
        "selections": list(selections),
    }
    updated = post_json(
        customer_client,
        CART_URL,
        {
            "revision": cart["revision"],
            "mutation_id": f"m-{uuid4().hex[:12]}",
            "lines": [line],
        },
    )
    assert updated.status_code == 200, updated.content
    quote = post_json(
        customer_client,
        QUOTE_URL,
        {
            "revision": updated.json()["revision"],
            "address_id": address["id"],
            "address_revision": address["revision"],
        },
    )
    assert quote.status_code == 200, quote.content
    reviewed = post_json(customer_client, REVIEW_URL, {"quote_id": quote.json()["quote_id"]})
    assert reviewed.status_code == 200, reviewed.content
    placed = post_json(
        customer_client,
        ORDERS_URL,
        {
            "quote_id": reviewed.json()["quote_id"],
            "payment_method": payment_method,
            "submission_key": submission_key or f"ord-{uuid4().hex[:12]}",
            "notes": notes,
        },
    )
    return placed
