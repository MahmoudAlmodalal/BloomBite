from concurrent.futures import ThreadPoolExecutor
from secrets import token_urlsafe
from threading import Barrier
from uuid import uuid4

import pyotp
import pytest
from django.db import close_old_connections
from django.test import Client
from django.urls import include, path
from django.utils import timezone

from apps.accounts.models import OperatorEvent, User
from apps.catalog.models import Restaurant
from apps.orders.models import Order
from apps.reports.models import ModerationDecision, ReviewReport
from apps.reviews.models import Review

REPORT_SUBMIT = "/api/v1/account/review-reports"
MODERATION_CONSOLE = "/api/v1/staff/console/review-reports"
REVIEW_REPORTS = "/api/v1/staff/review-reports"
PUBLIC_RATINGS = "/api/v1/account/public-ratings"
PUBLIC_REVIEWS = "/api/v1/account/public-reviews"

urlpatterns = [
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/", include("apps.reviews.urls")),
    path("api/v1/", include("apps.reports.urls")),
    path("api/v1/", include("apps.reports.review_reports_api")),
]

pytestmark = [pytest.mark.django_db, pytest.mark.urls(__name__)]


@pytest.fixture(autouse=True)
def _fast_hashers(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


def _make_restaurant(slug="mod-cafe", name_en="Mod Cafe", name_ar="مقهى الإشراف", **kwargs):
    return Restaurant.objects.create(
        slug=slug,
        name_en=name_en,
        name_ar=name_ar,
        description_en=f"{name_en} description",
        description_ar=f"وصف {name_ar}",
        is_visible=kwargs.pop("is_visible", True),
        suspended=kwargs.pop("suspended", False),
        **kwargs,
    )


def _make_user(email, password=None, *, name="Private Person", phone="+970599123456", lang="en"):
    secret = password or token_urlsafe()
    user = User.objects.create_user(
        email=email,
        password=secret,
        is_verified=True,
        name=name,
        phone=phone,
        language=lang,
    )
    return user, secret


def _make_review(restaurant, customer, *, rating=5, text="Great lunch", status="published"):
    token = uuid4().hex
    order = Order.objects.create(
        customer=customer,
        restaurant=restaurant,
        submission_key=f"sub-{token}",
        request_fingerprint=token.ljust(64, "0")[:64],
        quote_digest=uuid4().hex + uuid4().hex,
        payment_method="cash_on_delivery",
        order_status="delivered",
        delivery_status="delivered",
        payment_status="paid",
        restaurant_name={"en": restaurant.name_en, "ar": restaurant.name_ar},
        restaurant_slug=restaurant.slug,
        lines=[
            {
                "restaurant_id": str(restaurant.pk),
                "restaurant_slug": restaurant.slug,
                "item_id": str(uuid4()),
                "quantity": 1,
                "selections": [],
                "name": {"en": "Lentil Soup", "ar": "شوربة عدس"},
                "choice_names": [],
                "currency": "ILS",
                "amount": "51.25",
            }
        ],
        destination={
            "address_id": 1,
            "name": "Home",
            "address": "10 Olive Street",
            "instructions": "Ring bell",
            "latitude": "31.500000",
            "longitude": "34.500000",
        },
        fulfillment_mode="merchant",
        subtotal="51.25",
        fee="5.00",
        discount="0.00",
        total="56.25",
        minimum_subtotal="40.00",
        currency="ILS",
    )
    return Review.objects.create(
        order=order,
        customer=customer,
        restaurant=restaurant,
        rating=rating,
        text=text,
        status=status,
        published_at=timezone.now() if status == "published" else None,
    )


def _login_web(user, password, *, grant=None, mfa=False):
    client = Client()

    def post(route, **data):
        return client.post(f"/api/v1/{route}", data, content_type="application/json")

    resp = post("auth/login", email=user.email, password=password)
    assert resp.status_code == 200, resp.content
    if mfa:
        secret = post("auth/mfa/enroll").json()["secret"]
        assert post("auth/mfa/verify", code=pyotp.TOTP(secret).now()).status_code == 200
    if grant is not None:
        sel = post("workspace/select", grant_id=grant.pk)
        assert sel.status_code == 200, sel.content
    return client


def _platform_client(email, *, mfa=True, lang="en", **permissions):
    user, password = _make_user(email, lang=lang)
    grant = user.grants.create(role="platform", **permissions)
    client = _login_web(user, password, grant=grant if mfa else None, mfa=mfa)
    return client, user, grant


def _native_platform_client(email, **permissions):
    user, password = _make_user(email)
    grant = user.grants.create(role="platform", **permissions)
    client = Client()
    resp = client.post(
        "/api/v1/auth/native-login",
        {"email": user.email, "password": password},
        content_type="application/json",
    )
    assert resp.status_code == 200, resp.content
    headers = {"HTTP_AUTHORIZATION": f"Bearer {resp.json()['token']}"}
    secret = client.post(
        "/api/v1/auth/mfa/enroll", {}, content_type="application/json", **headers
    ).json()["secret"]
    verify = client.post(
        "/api/v1/auth/mfa/verify",
        {"code": pyotp.TOTP(secret).now()},
        content_type="application/json",
        **headers,
    )
    assert verify.status_code == 200, verify.content
    sel = client.post(
        "/api/v1/workspace/select",
        {"grant_id": grant.pk},
        content_type="application/json",
        **headers,
    )
    assert sel.status_code == 200, sel.content
    return client, user, grant, headers


def test_anonymous_and_signed_in_visitors_can_report_published_reviews_privately():
    cafe = _make_restaurant("privacy-cafe")
    author, _ = _make_user("author@example.test", name="Author Secret", phone="+970599000001")
    reporter, reporter_pw = _make_user(
        "reporter@example.test", name="Reporter Secret", phone="+970599000002"
    )
    reporter.grants.create(role="customer")
    review = _make_review(cafe, author, rating=4, text="Fresh herbs and warm pita")

    # Anonymous report captures review + reason without reporter.
    anon = Client()
    assert anon.get(REPORT_SUBMIT).status_code == 405
    anon_resp = anon.post(
        REPORT_SUBMIT,
        {
            "review_id": str(review.pk),
            "reason": "spam",
            "details": "Promotional link inside review.",
        },
        content_type="application/json",
    )
    assert anon_resp.status_code == 201, anon_resp.content
    anon_body = anon_resp.json()
    assert set(anon_body.keys()) == {"report"}
    assert set(anon_body["report"].keys()) == {"id", "review_id", "reason", "status", "created_at"}
    assert anon_body["report"]["review_id"] == str(review.pk)
    assert anon_body["report"]["reason"] == "spam"
    assert anon_body["report"]["status"] == "open"
    stored_anon = ReviewReport.objects.get(pk=anon_body["report"]["id"])
    assert stored_anon.reporter is None
    assert stored_anon.details == "Promotional link inside review."

    # Signed-in report attaches reporter privately and rejects duplicate open report.
    signed = _login_web(reporter, reporter_pw)
    signed_resp = signed.post(
        REPORT_SUBMIT,
        {
            "review_id": str(review.pk),
            "reason": "harassment",
            "details": "PRIVATE_REPORTER_NOTE_XYZ",
        },
        content_type="application/json",
    )
    assert signed_resp.status_code == 201, signed_resp.content
    stored_signed = ReviewReport.objects.get(pk=signed_resp.json()["report"]["id"])
    assert stored_signed.reporter_id == reporter.pk

    dup_resp = signed.post(
        REPORT_SUBMIT,
        {"review_id": str(review.pk), "reason": "off_topic"},
        content_type="application/json",
    )
    assert dup_resp.status_code == 409
    assert dup_resp.json() == {"error": "already_reported"}

    # Public endpoints never expose reporter details, report counts, reasons, or notes.
    public_reviews_resp = anon.get(PUBLIC_REVIEWS, {"slug": "privacy-cafe"})
    public_ratings_resp = anon.get(PUBLIC_RATINGS)
    assert public_reviews_resp.status_code == 200
    assert public_ratings_resp.status_code == 200
    public_text = public_reviews_resp.content.decode() + public_ratings_resp.content.decode()
    for secret_value in (
        "reporter@example.test",
        "Reporter Secret",
        "+970599000002",
        "PRIVATE_REPORTER_NOTE_XYZ",
        "Promotional link inside review.",
        "harassment",
        "spam",
        str(stored_anon.pk),
        str(stored_signed.pk),
    ):
        assert secret_value not in public_text
    assert public_reviews_resp.json()["summary"]["count"] == 1
    assert public_reviews_resp.json()["summary"]["average"] == 4.0


def test_report_submission_validates_payload_and_published_visibility():
    visible_cafe = _make_restaurant("visible-cafe")
    hidden_cafe = _make_restaurant("hidden-cafe", is_visible=False)
    suspended_cafe = _make_restaurant("suspended-cafe", suspended=True)
    author, _ = _make_user("author2@example.test")
    published = _make_review(visible_cafe, author, rating=5, status="published")
    already_hidden = _make_review(visible_cafe, author, rating=2, status="hidden")
    hidden_rest_review = _make_review(hidden_cafe, author, rating=3, status="published")
    suspended_rest_review = _make_review(suspended_cafe, author, rating=3, status="published")

    client = Client()
    # Non-JSON payload rejected.
    assert (
        client.post(REPORT_SUBMIT, {"review_id": str(published.pk), "reason": "spam"}).status_code
        == 400
    )
    # Extra field, missing/bad review_id, bad reason, overlong details rejected.
    for payload in (
        {"review_id": str(published.pk), "reason": "spam", "extra": "nope"},
        {"review_id": "not-a-uuid", "reason": "spam"},
        {"reason": "spam"},
        {"review_id": str(published.pk), "reason": "unknown"},
        {"review_id": str(published.pk), "reason": "other", "details": "x" * 501},
        {"review_id": str(published.pk), "reason": "other", "details": "bad\x07text"},
        {"review_id": str(published.pk), "reason": "other", "details": 123},
    ):
        resp = client.post(REPORT_SUBMIT, payload, content_type="application/json")
        assert resp.status_code == 400, (payload, resp.content)

    # Non-existent, hidden, and non-visible restaurant reviews return 404.
    for target_id in (
        uuid4(),
        already_hidden.pk,
        hidden_rest_review.pk,
        suspended_rest_review.pk,
    ):
        resp = client.post(
            REPORT_SUBMIT,
            {"review_id": str(target_id), "reason": "spam"},
            content_type="application/json",
        )
        assert resp.status_code == 404, (target_id, resp.content)

    assert ReviewReport.objects.count() == 0

    # Browser CSRF is enforced when submitting without a token.
    csrf_client = Client(enforce_csrf_checks=True)
    assert (
        csrf_client.post(
            REPORT_SUBMIT,
            {"review_id": str(published.pk), "reason": "spam"},
            content_type="application/json",
        ).status_code
        == 403
    )
    token = csrf_client.get("/api/v1/auth/csrf").json()["csrfToken"]
    ok_resp = csrf_client.post(
        REPORT_SUBMIT,
        {"review_id": str(published.pk), "reason": "spam"},
        content_type="application/json",
        HTTP_X_CSRFTOKEN=token,
    )
    assert ok_resp.status_code == 201


def test_only_mfa_support_moderators_can_inspect_and_decide_reports():
    cafe = _make_restaurant("auth-cafe")
    author, _ = _make_user("auth-author@example.test")
    reporter, reporter_pw = _make_user(
        "auth-reporter@example.test", name="Hidden Reporter", phone="+970599888777"
    )
    reporter.grants.create(role="customer")
    review = _make_review(cafe, author, rating=3, text="Questionable wording")
    rep_client = _login_web(reporter, reporter_pw)
    report_id = rep_client.post(
        REPORT_SUBMIT,
        {"review_id": str(review.pk), "reason": "inappropriate", "details": "Needs review"},
        content_type="application/json",
    ).json()["report"]["id"]

    # Anonymous denied.
    anon = Client()
    assert anon.get(MODERATION_CONSOLE).status_code == 401
    assert anon.post(MODERATION_CONSOLE, {"report_id": report_id}).status_code == 401

    # Customer denied.
    assert rep_client.get(MODERATION_CONSOLE).status_code == 403
    assert (
        rep_client.post(
            MODERATION_CONSOLE,
            {"report_id": report_id, "decision": "hide", "rationale": "Self mod"},
        ).status_code
        == 403
    )

    # Restaurant owner denied.
    owner, owner_pw = _make_user("auth-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=cafe, member_role="owner")
    owner_client = _login_web(owner, owner_pw, grant=owner_grant)
    assert owner_client.get(MODERATION_CONSOLE).status_code == 403

    # Platform support without MFA denied.
    no_mfa, _, no_mfa_grant = _platform_client(
        "nomfa-mod@example.test", mfa=False, support=True
    )
    assert no_mfa.get(MODERATION_CONSOLE).status_code == 403
    assert (
        no_mfa.post(
            MODERATION_CONSOLE,
            {
                "grant_id": no_mfa_grant.pk,
                "report_id": report_id,
                "decision": "hide",
                "rationale": "No MFA",
            },
        ).status_code
        == 403
    )

    # Other platform capabilities with MFA denied.
    for idx, cap in enumerate(("can_manage", "operations", "finance")):
        other_client, _, other_grant = _platform_client(f"other-{idx}@example.test", **{cap: True})
        assert other_client.get(MODERATION_CONSOLE).status_code == 403
        assert (
            other_client.post(
                MODERATION_CONSOLE,
                {
                    "grant_id": other_grant.pk,
                    "report_id": report_id,
                    "decision": "hide",
                    "rationale": "Wrong role",
                },
            ).status_code
            == 403
        )

    # Native bearer session blocked from browser-only staff console.
    native_mod, _, native_grant, native_headers = _native_platform_client(
        "native-mod@example.test", support=True
    )
    assert native_mod.get(MODERATION_CONSOLE, **native_headers).status_code == 403
    assert (
        native_mod.post(
            MODERATION_CONSOLE,
            {
                "grant_id": native_grant.pk,
                "report_id": report_id,
                "decision": "hide",
                "rationale": "Native attempt",
            },
            **native_headers,
        ).status_code
        == 403
    )

    # Authorized moderator with wrong/missing grant_id denied on POST.
    mod, _, mod_grant = _platform_client("review-moderator@example.test", support=True)
    assert (
        mod.post(
            MODERATION_CONSOLE,
            {"report_id": report_id, "decision": "hide", "rationale": "Missing grant"},
        ).status_code
        == 403
    )
    assert (
        mod.post(
            MODERATION_CONSOLE,
            {
                "grant_id": mod_grant.pk + 999,
                "report_id": report_id,
                "decision": "hide",
                "rationale": "Wrong grant",
            },
        ).status_code
        == 403
    )

    # Legacy console GET redirects unconditionally after auth/MFA/permission checks.
    redirect = mod.get(MODERATION_CONSOLE)
    assert redirect.status_code == 302
    assert redirect["Location"] == "/admin/reports"
    assert {"private", "no-store"} <= {d.strip() for d in redirect["Cache-Control"].split(",")}
    assert "Accept" in redirect["Vary"] and "Cookie" in redirect["Vary"]

    # Authorized JSON GET succeeds with strict headers and hides raw reporter contact info.
    page = mod.get(REVIEW_REPORTS)
    assert page.status_code == 200
    assert "no-store" in page.headers["Cache-Control"]
    body = page.content.decode()
    assert "Questionable wording" in body
    assert "Needs review" in body
    assert '"reporter_type": "registered"' in body
    for secret_value in (
        "auth-reporter@example.test",
        "Hidden Reporter",
        "+970599888777",
        "auth-author@example.test",
    ):
        assert secret_value not in body

    assert Review.objects.get(pk=review.pk).status == "published"
    assert ModerationDecision.objects.count() == 0


def test_moderation_retain_and_hide_update_public_ratings_and_audit_history():
    cafe = _make_restaurant("decision-cafe")
    author_a, _ = _make_user("a@example.test")
    author_b, _ = _make_user("b@example.test")
    five_star = _make_review(cafe, author_a, rating=5, text="Wonderful broth")
    one_star = _make_review(cafe, author_b, rating=1, text="Abusive spam content")

    visitor = Client()
    retained_report_id = visitor.post(
        REPORT_SUBMIT,
        {"review_id": str(five_star.pk), "reason": "off_topic", "details": "Dispute"},
        content_type="application/json",
    ).json()["report"]["id"]
    hidden_report_id = visitor.post(
        REPORT_SUBMIT,
        {"review_id": str(one_star.pk), "reason": "harassment", "details": "Contains abuse"},
        content_type="application/json",
    ).json()["report"]["id"]
    # Second open report on the same review resolves together when hidden.
    second_hidden_report_id = visitor.post(
        REPORT_SUBMIT,
        {"review_id": str(one_star.pk), "reason": "spam"},
        content_type="application/json",
    ).json()["report"]["id"]

    mod, mod_user, mod_grant = _platform_client("mod-decisions@example.test", support=True)

    # Validation errors.
    assert (
        mod.post(
            REVIEW_REPORTS,
            {
                "grant_id": mod_grant.pk,
                "report_id": retained_report_id,
                "decision": "delete",
                "rationale": "Invalid decision",
            },
            content_type="application/json",
        ).status_code
        == 400
    )
    assert (
        mod.post(
            REVIEW_REPORTS,
            {
                "grant_id": mod_grant.pk,
                "report_id": retained_report_id,
                "decision": "retain",
                "rationale": "   ",
            },
            content_type="application/json",
        ).status_code
        == 400
    )
    assert (
        mod.post(
            REVIEW_REPORTS,
            {
                "grant_id": mod_grant.pk,
                "report_id": str(uuid4()),
                "decision": "retain",
                "rationale": "Missing report",
            },
            content_type="application/json",
        ).status_code
        == 404
    )

    # Baseline summary: 2 reviews (5 and 1) -> avg 3.0.
    before = visitor.get(PUBLIC_REVIEWS, {"slug": "decision-cafe"}).json()
    assert before["summary"]["count"] == 2
    assert before["summary"]["average"] == 3.0

    # Retain five-star review: stays visible, totals unchanged, audit recorded.
    retain_resp = mod.post(
        REVIEW_REPORTS,
        {
            "grant_id": mod_grant.pk,
            "report_id": retained_report_id,
            "decision": "retain",
            "rationale": "Relevant feedback about food quality.",
        },
        content_type="application/json",
    )
    assert retain_resp.status_code == 200
    assert "Relevant feedback about food quality." in retain_resp.content.decode()
    assert retain_resp.json()["decision"]["actor_id"] == mod_user.pk
    five_star.refresh_from_db()
    assert five_star.status == "published"
    after_retain = visitor.get(PUBLIC_REVIEWS, {"slug": "decision-cafe"}).json()
    assert after_retain["summary"]["count"] == 2
    assert after_retain["summary"]["average"] == 3.0
    assert {r["id"] for r in after_retain["reviews"]} == {str(five_star.pk), str(one_star.pk)}

    # Repeated decision on the retained report returns 409 without duplicating audit.
    repeat_retain = mod.post(
        REVIEW_REPORTS,
        {
            "grant_id": mod_grant.pk,
            "report_id": retained_report_id,
            "decision": "retain",
            "rationale": "Duplicate submit.",
        },
        content_type="application/json",
    )
    assert repeat_retain.status_code == 409
    assert ModerationDecision.objects.count() == 1

    # Hide one-star review: hidden publicly, filters/counts/averages updated, all open resolved.
    hide_resp = mod.post(
        REVIEW_REPORTS,
        {
            "grant_id": mod_grant.pk,
            "report_id": hidden_report_id,
            "decision": "hide",
            "rationale": "Confirmed harassment policy violation.",
        },
        content_type="application/json",
    )
    assert hide_resp.status_code == 200
    assert "Confirmed harassment policy violation." in hide_resp.content.decode()

    one_star.refresh_from_db()
    assert one_star.status == "hidden"
    assert ReviewReport.objects.get(pk=hidden_report_id).status == "resolved"
    assert ReviewReport.objects.get(pk=hidden_report_id).resolution == "hidden"
    assert ReviewReport.objects.get(pk=second_hidden_report_id).status == "resolved"
    assert ReviewReport.objects.get(pk=second_hidden_report_id).resolution == "hidden"

    # Repeated hide on either resolved report returns 409 and never skews totals.
    assert (
        mod.post(
            REVIEW_REPORTS,
            {
                "grant_id": mod_grant.pk,
                "report_id": second_hidden_report_id,
                "decision": "hide",
                "rationale": "Stale second click.",
            },
            content_type="application/json",
        ).status_code
        == 409
    )

    # Hidden review can no longer be reported.
    assert (
        visitor.post(
            REPORT_SUBMIT,
            {"review_id": str(one_star.pk), "reason": "spam"},
            content_type="application/json",
        ).status_code
        == 404
    )

    # Public visibility, filters, counts, and averages reflect hidden decision.
    after_hide = visitor.get(PUBLIC_REVIEWS, {"slug": "decision-cafe"}).json()
    assert after_hide["summary"]["count"] == 1
    assert after_hide["summary"]["average"] == 5.0
    assert after_hide["summary"]["distribution"] == {"1": 0, "2": 0, "3": 0, "4": 0, "5": 1}
    assert [r["id"] for r in after_hide["reviews"]] == [str(five_star.pk)]
    assert "Abusive spam content" not in str(after_hide)

    one_star_filter = visitor.get(PUBLIC_REVIEWS, {"slug": "decision-cafe", "rating": 1}).json()
    assert one_star_filter["filtered_count"] == 0
    assert one_star_filter["reviews"] == []

    ratings_items = visitor.get(PUBLIC_RATINGS).json()["items"]
    cafe_summary = next(item for item in ratings_items if item["slug"] == "decision-cafe")
    assert cafe_summary["count"] == 1
    assert cafe_summary["average"] == 5.0

    # Audit records in both ModerationDecision and OperatorEvent.
    decisions = list(ModerationDecision.objects.order_by("created_at", "id"))
    assert len(decisions) == 2
    assert decisions[0].decision == "retained"
    assert decisions[0].actor_id == mod_user.pk
    assert decisions[0].previous_status == "published"
    assert decisions[0].resulting_status == "published"
    assert decisions[0].rationale == "Relevant feedback about food quality."
    assert decisions[0].created_at is not None

    assert decisions[1].decision == "hidden"
    assert decisions[1].actor_id == mod_user.pk
    assert decisions[1].previous_status == "published"
    assert decisions[1].resulting_status == "hidden"
    assert decisions[1].rationale == "Confirmed harassment policy violation."
    assert decisions[1].created_at is not None

    events = list(
        OperatorEvent.objects.filter(action__startswith="review_report_").order_by("created_at")
    )
    assert [e.action for e in events] == ["review_report_retained", "review_report_hidden"]
    assert all(e.operator_id == mod_user.pk and e.restaurant_id == cafe.pk for e in events)

    # Arabic moderator sees resolved audit history via JSON API; legacy console redirects.
    ar_mod, _, _ = _platform_client("ar-mod@example.test", lang="ar", support=True)
    ar_redirect = ar_mod.get(MODERATION_CONSOLE + "?status=resolved")
    assert ar_redirect.status_code == 302
    assert ar_redirect["Location"] == "/admin/reports?status=resolved"
    ar_page = ar_mod.get(REVIEW_REPORTS + "?status=resolved")
    assert ar_page.status_code == 200
    assert "Confirmed harassment policy violation." in ar_page.content.decode()


@pytest.mark.django_db(transaction=True)
def test_concurrent_moderation_decisions_record_once():
    cafe = _make_restaurant("race-cafe")
    author, _ = _make_user("race-author@example.test")
    review = _make_review(cafe, author, rating=2, text="Disputed review")
    report = ReviewReport.objects.create(review=review, reason="spam")
    mod_a, _, grant_a = _platform_client("race-mod-a@example.test", support=True)
    mod_b, _, grant_b = _platform_client("race-mod-b@example.test", support=True)
    barrier = Barrier(2)

    def act(client, grant_id, decision, rationale):
        close_old_connections()
        barrier.wait()
        try:
            resp = client.post(
                REVIEW_REPORTS,
                {
                    "grant_id": grant_id,
                    "report_id": str(report.pk),
                    "decision": decision,
                    "rationale": rationale,
                },
                content_type="application/json",
            )
            return resp.status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(
            pool.map(
                lambda args: act(*args),
                [
                    (mod_a, grant_a.pk, "hide", "First moderator hides review."),
                    (mod_b, grant_b.pk, "retain", "Second moderator retains review."),
                ],
            )
        )

    assert sorted(results) == [200, 409]
    assert ModerationDecision.objects.count() == 1
    decision = ModerationDecision.objects.get()
    review.refresh_from_db()
    assert review.status == decision.resulting_status
    summary = Client().get(PUBLIC_REVIEWS, {"slug": "race-cafe"}).json()["summary"]
    expected_count = 0 if decision.resulting_status == "hidden" else 1
    assert summary["count"] == expected_count
