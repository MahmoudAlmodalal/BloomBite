from datetime import datetime, timedelta
from decimal import Decimal
from unittest.mock import patch

import pytest
from django.test import Client
from django.utils import timezone

from apps.accounts.models import LoginSession, User
from apps.accounts.tests import test_addresses
from apps.accounts.tests.test_addresses import BOOK, CONFIRM, ENTRY, create, post
from apps.cart.models import Cart
from apps.catalog.models import MenuItem, OrderingPause, ServiceHours, SoldOut
from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.helpers import read
from apps.catalog.tests.api.test_choices import extras
from apps.delivery.models import DeliveryOption, DeliveryZone
from apps.delivery.tests.test_coverage import area

devices = test_addresses.devices
seeded = catalog_conftest.seeded

CART = "/api/v1/account/cart"
QUOTE = "/api/v1/account/quote"
REVIEW = "/api/v1/account/quote/review"


@pytest.fixture
def checkout(devices, seeded):
    web, _ = devices
    (home,) = create(web)
    option = area(seeded, fee="5.00")
    line = {"item_id": read(web)["sections"][0]["items"][0]["id"], "restaurant_id": str(seeded.pk)}
    group = extras()
    item = MenuItem.objects.get(pk=line["item_id"])
    item.groups = [group]
    item.save()
    line["selections"] = [{"group_id": group["id"], "choice_id": group["choices"][0]["id"]}]
    line["quantity"] = 2
    assert post(web, CART, revision=0, mutation_id="two", lines=[line]).status_code == 200
    return {"revision": 1, "address_id": home["id"], "address_revision": home["revision"]}, item, option


def test_quote_for_web_cart_totals_two_configured_dishes_and_delivery_on_phone(devices, checkout):
    web, phone = devices
    reference, _, _ = checkout
    cart = web.get(CART).json()
    response = post(phone, QUOTE, **reference)
    assert response.status_code == 200
    assert "no-store" in response["Cache-Control"]
    quote = response.json()
    assert datetime.fromisoformat(quote.pop("expires_at")) > timezone.now()
    assert quote.pop("quote_id")
    assert quote == {
        **reference,
        "restaurant_id": cart["lines"][0]["restaurant_id"],
        "lines": cart["lines"],
        "mode": "merchant",
        "subtotal": "102.50",
        "fee": "5.00",
        "discount": "0.00",
        "total": "107.50",
        "minimum_subtotal": "30.00",
        "shortfall": "0.00",
        "currency": "ILS",
        "changed": False,
        "reasons": [],
        "reviewed": False,
    }
    # Check no Order model exists / quoting created no side-effect on cart
    assert web.get(CART).json() == cart


def test_quote_rejects_empty_tampered_unauthorized_hidden_and_currency_mismatch(devices, checkout, settings):
    web, phone = devices
    reference, item, option = checkout
    assert Client().post(QUOTE, {}, content_type="application/json").status_code == 401
    # Altered amounts / extra fields rejected
    assert post(web, QUOTE, **reference, total="1.00").status_code == 400
    assert post(web, QUOTE, **reference, fee="0.00").status_code == 400
    assert post(web, QUOTE, **reference, mode="platform").status_code == 400
    assert post(web, QUOTE, revision=0, address_id=reference["address_id"], address_revision=1).status_code == 409

    # Unauthorized address belonging to another user
    creds = {"email": "stranger@example.test", "password": "private sample"}
    User.objects.create_user(**creds, is_verified=True).grants.create(role="customer")
    stranger = Client()
    assert post(stranger, "/api/v1/auth/login", **creds).status_code == 200
    assert post(stranger, QUOTE, **reference).status_code == 400
    (stranger_addr,) = create(stranger)
    assert post(web, QUOTE, revision=1, address_id=stranger_addr["id"], address_revision=1).status_code == 404

    # Mixed currencies rejected
    settings.CATALOG_CURRENCIES = ["ILS", "USD"]
    DeliveryOption.objects.filter(pk=option.pk).update(currency="USD")
    assert post(web, QUOTE, **reference).status_code == 409
    DeliveryOption.objects.filter(pk=option.pk).update(currency="ILS")
    settings.CATALOG_CURRENCIES = ["ILS"]

    # Hidden / sold out / paused / closed rejected
    MenuItem.objects.filter(pk=item.pk).update(is_visible=False)
    assert post(web, QUOTE, **reference).status_code == 409
    MenuItem.objects.filter(pk=item.pk).update(is_visible=True)
    sold = SoldOut.objects.create(item=item)
    assert post(web, QUOTE, **reference).status_code == 409
    sold.delete()
    paused = OrderingPause.objects.create(restaurant=item.section.restaurant)
    assert post(web, QUOTE, **reference).status_code == 409
    paused.delete()
    hours = ServiceHours.objects.create(restaurant=item.section.restaurant, timezone="UTC", weekly=[None] * 7)
    assert post(web, QUOTE, **reference).status_code == 409
    hours.delete()

    # Empty cart rejected
    assert post(phone, CART, revision=1, mutation_id="empty", lines=[]).status_code == 200
    assert post(phone, QUOTE, revision=2, address_id=reference["address_id"], address_revision=1).status_code == 400


def test_quote_exposes_minimum_shortfall_and_unsupported_destination(devices, checkout):
    web, _ = devices
    reference, _item, option = checkout
    DeliveryOption.objects.filter(pk=option.pk).update(minimum_subtotal=Decimal("120.00"))
    resp = post(web, QUOTE, **reference)
    assert resp.status_code == 200
    data = resp.json()
    assert data["minimum_subtotal"] == "120.00"
    assert data["shortfall"] == "17.50"
    assert post(web, REVIEW, quote_id=data["quote_id"]).status_code == 409
    assert post(web, REVIEW, quote_id=data["quote_id"]).json()["error"] == "minimum_not_met"

    DeliveryZone.objects.filter(pk=option.zone_id).update(enabled=False)
    unsupported = post(web, QUOTE, **reference)
    assert unsupported.status_code == 409
    assert unsupported.json()["error"] == "unsupported_destination"


def test_review_rejects_expired_and_stale_quotes_and_accepts_current(devices, checkout):
    web, phone = devices
    reference, item, option = checkout
    initial = post(web, QUOTE, **reference).json()
    token = initial["quote_id"]

    # Current valid quote passes review
    reviewed = post(phone, REVIEW, quote_id=token)
    assert reviewed.status_code == 200
    assert reviewed.json()["reviewed"] is True

    # Cross-user token rejected
    creds = {"email": "eve@example.test", "password": "private sample"}
    User.objects.create_user(**creds, is_verified=True).grants.create(role="customer")
    eve = Client()
    assert post(eve, "/api/v1/auth/login", **creds).status_code == 200
    assert post(eve, REVIEW, quote_id=token).status_code == 400

    # Expired quote rejected
    future = timezone.now() + timedelta(minutes=11)
    with patch("apps.cart.quotes.timezone.now", return_value=future):
        exp = post(web, REVIEW, quote_id=token)
    assert exp.status_code == 409
    assert exp.json()["error"] == "quote_expired"

    # Price change detected with replacement quote
    MenuItem.objects.filter(pk=item.pk).update(price_amount=Decimal("55.00"))
    stale = post(web, REVIEW, quote_id=token)
    assert stale.status_code == 409
    assert stale.json()["error"] == "quote_stale"
    assert "price_changed" in stale.json()["reasons"]
    assert stale.json()["replacement"]["subtotal"] == "114.50"
    assert stale.json()["replacement"]["reviewed"] is False
    replacement_token = stale.json()["replacement"]["quote_id"]
    assert post(web, REVIEW, quote_id=replacement_token).status_code == 200

    # Fee / mode change detected
    DeliveryOption.objects.filter(pk=option.pk).update(fee=Decimal("9.00"))
    fee_stale = post(web, REVIEW, quote_id=replacement_token)
    assert fee_stale.status_code == 409
    assert "fee_changed" in fee_stale.json()["reasons"]
    replacement_token = fee_stale.json()["replacement"]["quote_id"]

    # Coverage loss detected
    DeliveryZone.objects.filter(pk=option.zone_id).update(enabled=False)
    cov_stale = post(web, REVIEW, quote_id=replacement_token)
    assert cov_stale.status_code == 409
    assert "coverage_changed" in cov_stale.json()["reasons"]
    DeliveryZone.objects.filter(pk=option.zone_id).update(enabled=True)

    # Sold out detected
    sold = SoldOut.objects.create(item=item)
    sold_stale = post(web, REVIEW, quote_id=replacement_token)
    assert sold_stale.status_code == 409
    assert "stock_changed" in sold_stale.json()["reasons"]
    sold.delete()

    # Cross-device cart edit detected
    cart = web.get(CART).json()
    single = dict(cart["lines"][0], quantity=1)
    single = {k: single[k] for k in ("restaurant_id", "item_id", "quantity", "selections")}
    assert post(phone, CART, revision=1, mutation_id="edit", lines=[single]).status_code == 200
    cart_stale = post(web, REVIEW, quote_id=replacement_token)
    assert cart_stale.status_code == 409
    assert "cart_changed" in cart_stale.json()["reasons"]
    assert cart_stale.json()["replacement"]["revision"] == 2


def test_review_address_edit_and_deletion_mark_quote_stale(devices, checkout):
    web, _ = devices
    reference, _, _ = checkout
    token = post(web, QUOTE, **reference).json()["quote_id"]

    # Address edit bumps revision
    destination = post(web, CONFIRM, **{**ENTRY, "instructions": "Blue gate"}).json()["destination"]
    updated = post(
        web,
        BOOK,
        action="update",
        id=reference["address_id"],
        revision=reference["address_revision"],
        name="Home",
        destination=destination,
    )
    assert updated.status_code == 200
    edited = post(web, REVIEW, quote_id=token)
    assert edited.status_code == 409
    assert edited.json() == {"error": "quote_stale", "reasons": ["address_changed"]}

    # Address deletion
    removed = post(
        web,
        BOOK,
        action="remove",
        id=reference["address_id"],
        revision=reference["address_revision"] + 1,
    )
    assert removed.status_code == 200
    deleted = post(web, REVIEW, quote_id=token)
    assert deleted.status_code == 409
    assert deleted.json() == {"error": "quote_stale", "reasons": ["address_changed"]}


def test_review_options_change_and_cart_selection_change(devices, checkout):
    web, phone = devices
    reference, item, _ = checkout
    token = post(web, QUOTE, **reference).json()["quote_id"]

    # Catalog choice rule change makes existing selection invalid -> options_changed
    original_groups = item.groups
    unavailable_groups = [
        {
            **original_groups[0],
            "choices": [{**original_groups[0]["choices"][0], "available": False}],
        }
    ]
    MenuItem.objects.filter(pk=item.pk).update(groups=unavailable_groups)
    rule_stale = post(web, REVIEW, quote_id=token)
    assert rule_stale.status_code == 409
    assert rule_stale.json() == {"error": "quote_stale", "reasons": ["options_changed"]}
    MenuItem.objects.filter(pk=item.pk).update(groups=original_groups)

    # Cart line selection change without revision bump -> options_changed
    cart_obj = Cart.objects.get(owner__email="sam@example.test")
    original_lines = cart_obj.lines
    Cart.objects.filter(pk=cart_obj.pk).update(
        lines=[{**original_lines[0], "selections": []}]
    )
    sel_stale = post(web, REVIEW, quote_id=token)
    assert sel_stale.status_code == 409
    assert sel_stale.json()["reasons"] == ["options_changed"]
    assert sel_stale.json()["replacement"]["lines"][0]["selections"] == []
    Cart.objects.filter(pk=cart_obj.pk).update(lines=original_lines)

    # Normal cart selection edit via API bumps revision -> cart_changed with new selections
    updated_line = {
        "restaurant_id": original_lines[0]["restaurant_id"],
        "item_id": original_lines[0]["item_id"],
        "quantity": 2,
        "selections": [],
    }
    assert post(phone, CART, revision=1, mutation_id="no-extras", lines=[updated_line]).status_code == 200
    cart_stale = post(web, REVIEW, quote_id=token)
    assert cart_stale.status_code == 409
    assert "cart_changed" in cart_stale.json()["reasons"]
    assert cart_stale.json()["replacement"]["lines"][0]["selections"] == []


def test_review_restaurant_pause_and_closed_hours_return_restaurant_unavailable(devices, checkout):
    web, _ = devices
    reference, item, _ = checkout
    token = post(web, QUOTE, **reference).json()["quote_id"]

    paused = OrderingPause.objects.create(restaurant=item.section.restaurant)
    pause_resp = post(web, REVIEW, quote_id=token)
    assert pause_resp.status_code == 409
    assert pause_resp.json() == {"error": "quote_stale", "reasons": ["restaurant_unavailable"]}
    paused.delete()

    hours = ServiceHours.objects.create(
        restaurant=item.section.restaurant, timezone="UTC", weekly=[None] * 7
    )
    closed_resp = post(web, REVIEW, quote_id=token)
    assert closed_resp.status_code == 409
    assert closed_resp.json() == {"error": "quote_stale", "reasons": ["restaurant_unavailable"]}
    hours.delete()


def test_review_mode_and_minimum_subtotal_changes(devices, checkout):
    web, _ = devices
    reference, _, option = checkout
    token = post(web, QUOTE, **reference).json()["quote_id"]

    # Fulfillment mode change
    DeliveryOption.objects.filter(pk=option.pk).update(mode="platform")
    DeliveryZone.objects.filter(pk=option.zone_id).update(selected_mode="platform", revision=2)
    mode_resp = post(web, REVIEW, quote_id=token)
    assert mode_resp.status_code == 409
    assert "mode_changed" in mode_resp.json()["reasons"]
    assert mode_resp.json()["replacement"]["mode"] == "platform"
    token = mode_resp.json()["replacement"]["quote_id"]

    # minimum_subtotal change
    DeliveryOption.objects.filter(pk=option.pk).update(minimum_subtotal=Decimal("50.00"))
    min_resp = post(web, REVIEW, quote_id=token)
    assert min_resp.status_code == 409
    assert "minimum_changed" in min_resp.json()["reasons"]
    assert min_resp.json()["replacement"]["minimum_subtotal"] == "50.00"


def test_mid_request_session_revocation_returns_401_on_cart_and_review_quote(devices, checkout):
    from apps.cart import services as cart_services

    web, _ = devices
    reference, _, _ = checkout
    token = post(web, QUOTE, **reference).json()["quote_id"]

    real_check = cart_services.require_active_customer

    def revoke_then_real_check(request):
        LoginSession.objects.filter(pk=request.login_session.pk).update(revoked_at=timezone.now())
        return real_check(request)

    # Cart GET revoked mid-request (using real DB revocation before query)
    with patch("apps.cart.urls.require_active_customer", side_effect=revoke_then_real_check):
        resp = web.get(CART)
        assert resp.status_code == 401
        assert resp.json() == {"error": "unauthorized"}

    LoginSession.objects.update(revoked_at=None)

    # Cart POST revoked mid-request (using real DB revocation before query)
    with patch("apps.cart.urls.require_active_customer", side_effect=revoke_then_real_check):
        resp = post(web, CART, revision=1, mutation_id="revoked-post", lines=[])
        assert resp.status_code == 401
        assert resp.json() == {"error": "unauthorized"}

    # Restore session for review_quote checks
    LoginSession.objects.update(revoked_at=None)

    # review_quote revoked mid-request at saved_destination boundary (must NOT become 409)
    with patch("apps.cart.quotes.saved_destination", side_effect=ValueError("unauthorized")):
        rev_resp = post(web, REVIEW, quote_id=token)
        assert rev_resp.status_code == 401
        assert rev_resp.json() == {"error": "unauthorized"}

    # review_quote revoked mid-request before atomic session re-check
    with patch("apps.cart.quotes.require_active_customer", side_effect=revoke_then_real_check):
        rev_resp = post(web, REVIEW, quote_id=token)
        assert rev_resp.status_code == 401
        assert rev_resp.json() == {"error": "unauthorized"}


def test_non_price_metadata_change_does_not_flag_price_changed(devices, checkout):
    web, _ = devices
    reference, item, _ = checkout
    initial = post(web, QUOTE, **reference).json()
    assert initial["changed"] is False
    assert initial["reasons"] == []

    # Rename dish in catalog (non-price metadata)
    MenuItem.objects.filter(pk=item.pk).update(name_en="Renamed Ramen", name_ar="رامن جديد")
    renamed_quote = post(web, QUOTE, **reference)
    assert renamed_quote.status_code == 200
    body = renamed_quote.json()
    assert body["changed"] is False
    assert body["reasons"] == []
    assert body["lines"][0]["name"] == {"en": "Renamed Ramen", "ar": "رامن جديد"}

    # Previous quote token still passes review without false-positive price_changed
    reviewed = post(web, REVIEW, quote_id=initial["quote_id"])
    assert reviewed.status_code == 200
    assert reviewed.json()["reviewed"] is True
