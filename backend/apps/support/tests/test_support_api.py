import re
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from django.db import connections
from django.test import Client

from apps.accounts.models import User
from apps.accounts.tests import test_addresses
from apps.accounts.tests.test_addresses import create, post
from apps.catalog.models import MenuItem
from apps.catalog.tests import conftest as catalog_conftest
from apps.catalog.tests.api.test_choices import extras
from apps.delivery.tests.test_coverage import area
from apps.support.models import SupportCase, SupportMessage

devices = test_addresses.devices
seeded = catalog_conftest.seeded

FAQS_URL = "/api/v1/account/support/faqs"
CASES_URL = "/api/v1/account/support/cases"
CART = "/api/v1/account/cart"
QUOTE = "/api/v1/account/quote"
ORDERS = "/api/v1/account/orders"
CASE_REF_RE = re.compile(r"^SC-[A-F0-9]{8}$")


def _customer_client(email, password="private sample"):
    user = User.objects.create_user(email=email, password=password, is_verified=True)
    user.grants.create(role="customer")
    client = Client()
    resp = post(client, "/api/v1/auth/login", email=email, password=password)
    assert resp.status_code == 200
    return user, client


def _place_order(client, seeded, home, *, item, group, submission_key):
    line = {
        "item_id": str(item.pk),
        "restaurant_id": str(seeded.pk),
        "quantity": 1,
        "selections": [{"group_id": group["id"], "choice_id": group["choices"][0]["id"]}],
    }
    cart_resp = post(client, CART, revision=0, mutation_id=f"mut-{submission_key}", lines=[line])
    if cart_resp.status_code != 200:
        rev = client.get(CART).json()["revision"]
        cart_resp = post(
            client, CART, revision=rev, mutation_id=f"mut-{submission_key}", lines=[line]
        )
    assert cart_resp.status_code == 200
    quote_resp = post(
        client,
        QUOTE,
        revision=cart_resp.json()["revision"],
        address_id=home["id"],
        address_revision=home["revision"],
    )
    assert quote_resp.status_code == 200
    review_resp = post(client, "/api/v1/account/quote/review", quote_id=quote_resp.json()["quote_id"])
    assert review_resp.status_code == 200
    order_resp = post(
        client,
        ORDERS,
        quote_id=review_resp.json()["quote_id"],
        payment_method="cash_on_delivery",
        submission_key=submission_key,
        notes="",
    )
    assert order_resp.status_code == 201
    return order_resp.json()


@pytest.fixture
def support_setup(devices, seeded):
    web, native = devices
    (home,) = create(web)
    area(seeded, fee="5.00")
    payload = web.get("/api/v1/restaurants/samboro-ramen").json()
    item = MenuItem.objects.get(pk=payload["sections"][0]["items"][0]["id"])
    group = extras()
    item.groups = [group]
    item.save()
    order = _place_order(web, seeded, home, item=item, group=group, submission_key="sup-ord-1")
    return web, native, seeded, item, group, order


def test_faqs_returns_localized_entries_and_rejects_invalid_locale():
    client = Client()

    default_resp = client.get(FAQS_URL)
    assert default_resp.status_code == 200
    assert "no-store" in default_resp["Cache-Control"]
    default_body = default_resp.json()
    assert default_body["locale"] == "ar"
    assert len(default_body["faqs"]) >= 5
    assert any(faq["topic"] == "missing_item" for faq in default_body["faqs"])
    assert any(faq["topic"] == "delivery_issue" for faq in default_body["faqs"])
    assert all(
        faq["id"]
        and faq["question"]
        and faq["answer"]
        and isinstance(faq["relevant_statuses"], list)
        for faq in default_body["faqs"]
    )
    assert len(default_body["topics"]) == 6

    en_resp = client.get(FAQS_URL, {"locale": "en"})
    assert en_resp.status_code == 200
    en_body = en_resp.json()
    assert en_body["locale"] == "en"
    assert [faq["id"] for faq in en_body["faqs"]] == [faq["id"] for faq in default_body["faqs"]]
    assert en_body["faqs"][0]["question"] != default_body["faqs"][0]["question"]

    assert client.get(FAQS_URL, {"locale": "fr"}).status_code == 400
    assert client.get(f"{FAQS_URL}?locale=en&locale=ar").status_code == 400
    assert client.post(FAQS_URL).status_code == 405


def test_create_case_persists_initial_message_and_replays_idempotently(support_setup, caplog):
    web, _, _, _, _, order = support_setup
    assert post(Client(), CASES_URL, order_id=order["id"]).status_code == 401

    secret_body = "Private note: missing soup cup 42"
    payload = {
        "order_id": order["id"],
        "topic": "missing_item",
        "subject": "Soup missing",
        "message": f"  {secret_body}  ",
        "submission_key": "case-key-1",
        "locale": "en",
    }
    first = post(web, CASES_URL, **payload)
    assert first.status_code == 201
    assert "no-store" in first["Cache-Control"]
    data = first.json()
    assert CASE_REF_RE.match(data["reference"])
    assert data["status"] == "open"
    assert data["topic"] == "missing_item"
    assert data["subject"] == "Soup missing"
    assert data["locale"] == "en"
    assert data["replayed"] is False
    assert data["resolved_at"] is None
    assert data["order"]["id"] == order["id"]
    assert data["order"]["reference"] == order["reference"]
    assert data["order"]["total"] == order["total"]
    assert data["order"]["currency"] == order["currency"]
    assert data["initial_message"]["author_role"] == "customer"
    assert data["initial_message"]["body"] == secret_body
    assert data["messages"] == [data["initial_message"]]
    assert secret_body not in caplog.text

    replay = post(web, CASES_URL, **payload)
    assert replay.status_code == 200
    replay_data = replay.json()
    assert replay_data["replayed"] is True
    assert replay_data["id"] == data["id"]
    assert replay_data["reference"] == data["reference"]
    assert SupportCase.objects.count() == 1
    assert SupportMessage.objects.count() == 1

    conflict = post(web, CASES_URL, **(payload | {"message": "Different description"}))
    assert conflict.status_code == 409
    assert SupportCase.objects.count() == 1


def test_create_case_rejects_foreign_orders_non_customers_and_invalid_payloads(support_setup):
    web, _, _, _, _, order = support_setup
    _, other_client = _customer_client("other-support@example.test")

    foreign = post(
        other_client,
        CASES_URL,
        order_id=order["id"],
        topic="missing_item",
        message="Trying to open foreign order case",
        submission_key="foreign-try-1",
        locale="en",
    )
    assert foreign.status_code == 404
    assert foreign.json() == {"error": "order_not_found"}

    missing = post(
        web,
        CASES_URL,
        order_id=str(uuid4()),
        topic="other",
        message="Missing order test",
        submission_key="missing-try-1",
    )
    assert missing.status_code == 404
    assert missing.json() == {"error": "order_not_found"}

    driver_client = Client()
    driver_login = post(
        driver_client,
        "/api/v1/auth/login",
        email="sam@example.test",
        password="private sample",
        workspace="driver",
    )
    assert driver_login.status_code == 200
    assert (
        post(
            driver_client,
            CASES_URL,
            order_id=order["id"],
            topic="other",
            message="Driver workspace attempt",
            submission_key="driver-try-1",
        ).status_code
        == 403
    )

    base = {
        "order_id": order["id"],
        "topic": "quality",
        "message": "Cold dish",
        "submission_key": "bad-try",
    }
    for bad in (
        {"order_id": "not-a-uuid"},
        {"topic": "unknown"},
        {"message": "   "},
        {"message": "x" * 2001},
        {"message": 123},
        {"subject": "s" * 161},
        {"locale": "fr"},
        {"submission_key": "bad key with spaces"},
        {"reference": "SC-AAAAAAAA"},
        {"status": "resolved"},
        {"visibility": "internal"},
    ):
        assert post(web, CASES_URL, **(base | bad)).status_code == 400
    assert SupportCase.objects.count() == 0


@pytest.mark.django_db(transaction=True)
def test_concurrent_duplicate_submission_creates_one_case(support_setup):
    web, _, _, _, _, order = support_setup
    payload = {
        "order_id": order["id"],
        "topic": "delivery_issue",
        "message": "Order arrived late",
        "submission_key": "concurrent-case-1",
        "locale": "en",
    }
    barrier = Barrier(2, timeout=10)

    def submit(_):
        client = Client(**web.defaults)
        client.cookies.update(web.cookies)
        try:
            barrier.wait()
            return post(client, CASES_URL, **payload).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = list(pool.map(submit, range(2)))

    assert 201 in statuses
    assert set(statuses) <= {200, 201, 409}
    assert SupportCase.objects.count() == 1
    assert SupportMessage.objects.count() == 1


def test_list_and_lookup_cases_enforce_ownership_and_hide_internal_notes(support_setup):
    web, native, _, _, _, order = support_setup
    assert Client().get(CASES_URL).status_code == 401

    created_en = post(
        web,
        CASES_URL,
        order_id=order["id"],
        topic="missing_item",
        subject="Missing cup",
        message="Missing lentil soup",
        submission_key="hist-1",
        locale="en",
    )
    assert created_en.status_code == 201
    case_en = created_en.json()

    created_ar = post(
        web,
        CASES_URL,
        order_id=order["id"],
        topic="delivery_issue",
        message="الطلب تأخر كثيرًا",
        submission_key="hist-2",
        locale="ar",
    )
    assert created_ar.status_code == 201
    case_ar = created_ar.json()

    # Add an internal staff note and a public reply to simulate #112/#113 threads.
    case_obj = SupportCase.objects.get(pk=case_en["id"])
    SupportMessage.objects.create(
        case=case_obj,
        author_role=SupportMessage.AuthorRole.SUPPORT,
        visibility=SupportMessage.Visibility.INTERNAL,
        body="Internal escalation secret",
    )
    SupportMessage.objects.create(
        case=case_obj,
        author_role=SupportMessage.AuthorRole.SUPPORT,
        visibility=SupportMessage.Visibility.PUBLIC,
        body="We are reviewing your order now.",
    )

    listed = native.get(CASES_URL)
    assert listed.status_code == 200
    assert "no-store" in listed["Cache-Control"]
    cases = listed.json()["cases"]
    assert [row["reference"] for row in cases] == [case_ar["reference"], case_en["reference"]]
    assert cases[0]["initial_message"]["body"] == "الطلب تأخر كثيرًا"
    assert cases[1]["initial_message"]["body"] == "Missing lentil soup"
    assert "Internal escalation secret" not in listed.content.decode()
    assert [msg["body"] for msg in cases[1]["messages"]] == [
        "Missing lentil soup",
        "We are reviewing your order now.",
    ]

    by_ref = web.get(CASES_URL, {"reference": f"  {case_en['reference'].lower()}  "})
    assert by_ref.status_code == 200
    assert "no-store" in by_ref["Cache-Control"]
    detail = by_ref.json()
    assert detail["reference"] == case_en["reference"]
    assert detail["order"]["reference"] == order["reference"]
    assert detail["initial_message"]["body"] == "Missing lentil soup"
    assert "Internal escalation secret" not in by_ref.content.decode()

    by_order = web.get(CASES_URL, {"order": order["id"]})
    assert by_order.status_code == 200
    assert len(by_order.json()["cases"]) == 2

    _, other_client = _customer_client("intruder@example.test")
    assert other_client.get(CASES_URL).json() == {"cases": []}
    foreign_ref = other_client.get(CASES_URL, {"reference": case_en["reference"]})
    assert foreign_ref.status_code == 404
    assert foreign_ref.json() == {"error": "case_not_found"}
    foreign_order = other_client.get(CASES_URL, {"order": order["id"]})
    assert foreign_order.status_code == 404
    assert foreign_order.json() == {"error": "order_not_found"}

    assert web.get(CASES_URL, {"reference": "SC-00000000"}).status_code == 404
    assert web.get(CASES_URL, {"reference": "bad-ref"}).status_code == 404
    assert web.get(CASES_URL, {"order": "bad-uuid"}).status_code == 400
    assert web.get(f"{CASES_URL}?reference={case_en['reference']}&order={order['id']}").status_code == 400
    assert web.get(f"{CASES_URL}?reference=SC-AAAAAAAA&reference=SC-BBBBBBBB").status_code == 400
    assert web.get(f"{CASES_URL}?order={order['id']}&order={order['id']}").status_code == 400

    driver_client = Client()
    assert (
        post(
            driver_client,
            "/api/v1/auth/login",
            email="sam@example.test",
            password="private sample",
            workspace="driver",
        ).status_code
        == 200
    )
    assert driver_client.get(CASES_URL).status_code == 403
