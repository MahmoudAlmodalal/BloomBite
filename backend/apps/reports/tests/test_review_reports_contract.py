"""OpenAPI contract, auth/MFA/CSRF, privacy, concurrency, and public-view tests for /api/v1/staff/review-reports."""

from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from django.db import close_old_connections
from django.test import Client
from jsonschema import Draft202012Validator, FormatChecker

from apps.accounts.models import OperatorEvent
from apps.catalog.tests.api.helpers import SPEC
from apps.reports.models import ModerationDecision, ReviewReport
from apps.reports.tests.test_reports import (
    MODERATION_CONSOLE,
    PUBLIC_RATINGS,
    PUBLIC_REVIEWS,
    REPORT_SUBMIT,
    _make_restaurant,
    _make_review,
    _make_user,
    _native_platform_client,
    _platform_client,
    _login_web,
)
from apps.reviews.models import Review

REVIEW_REPORTS = "/api/v1/staff/review-reports"

pytestmark = [pytest.mark.django_db]


@pytest.fixture(autouse=True)
def _fast_hashers(settings):
    settings.PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]


def _check_schema(payload, schema):
    Draft202012Validator(
        {"components": SPEC["components"], **schema}, format_checker=FormatChecker()
    ).validate(payload)


def _validate_response(response, method, status):
    assert response.status_code == status, response.content
    assert response["Content-Type"] == "application/json", response["Content-Type"]
    assert {"private", "no-store"} <= set(response["Cache-Control"].split(", "))
    definition = SPEC["paths"]["/staff/review-reports"][method]["responses"][str(status)]
    data = response.json()
    _check_schema(data, definition["content"]["application/json"]["schema"])
    return data


def _validate_request(payload):
    schema = SPEC["paths"]["/staff/review-reports"]["post"]["requestBody"]["content"][
        "application/json"
    ]["schema"]
    _check_schema(payload, schema)


def _post_json(client, payload, **headers):
    return client.post(REVIEW_REPORTS, payload, content_type="application/json", **headers)


def test_review_reports_enforces_auth_mfa_role_native_csrf_and_methods():
    cafe = _make_restaurant("rr-auth-cafe")
    author, _ = _make_user("rr-auth-author@example.test", name="Hidden Author", phone="+970599111222")
    reporter, reporter_pw = _make_user(
        "rr-auth-reporter@example.test", name="Hidden Reporter", phone="+970599333444"
    )
    reporter.grants.create(role="customer")
    review = _make_review(cafe, author, rating=3, text="Questionable phrasing")
    rep_client = _login_web(reporter, reporter_pw)
    report_id = rep_client.post(
        REPORT_SUBMIT,
        {"review_id": str(review.pk), "reason": "inappropriate", "details": "Needs check"},
        content_type="application/json",
    ).json()["report"]["id"]

    # Anonymous denied.
    anon = Client()
    assert _validate_response(anon.get(REVIEW_REPORTS), "get", 401) == {"error": "unauthorized"}
    assert _validate_response(_post_json(anon, {}), "post", 401) == {"error": "unauthorized"}

    # Customer denied.
    assert _validate_response(rep_client.get(REVIEW_REPORTS), "get", 403) == {"error": "forbidden"}
    assert _validate_response(
        _post_json(
            rep_client,
            {"report_id": report_id, "decision": "hide", "rationale": "Self moderate"},
        ),
        "post",
        403,
    ) == {"error": "forbidden"}

    # Restaurant owner denied.
    owner, owner_pw = _make_user("rr-auth-owner@example.test")
    owner_grant = owner.grants.create(role="restaurant", restaurant=cafe, member_role="owner")
    owner_client = _login_web(owner, owner_pw, grant=owner_grant)
    assert _validate_response(owner_client.get(REVIEW_REPORTS), "get", 403) == {"error": "forbidden"}

    # Platform support without MFA denied.
    no_mfa, _, no_mfa_grant = _platform_client("rr-nomfa@example.test", mfa=False, support=True)
    assert _validate_response(no_mfa.get(REVIEW_REPORTS), "get", 403) == {"error": "forbidden"}
    assert _validate_response(
        _post_json(
            no_mfa,
            {
                "grant_id": no_mfa_grant.pk,
                "report_id": report_id,
                "decision": "hide",
                "rationale": "No MFA",
            },
        ),
        "post",
        403,
    ) == {"error": "forbidden"}

    # Other platform capabilities with MFA denied.
    for idx, cap in enumerate(("can_manage", "operations", "finance")):
        other, _, other_grant = _platform_client(f"rr-other-{idx}@example.test", **{cap: True})
        assert _validate_response(other.get(REVIEW_REPORTS), "get", 403) == {"error": "forbidden"}
        assert _validate_response(
            _post_json(
                other,
                {
                    "grant_id": other_grant.pk,
                    "report_id": report_id,
                    "decision": "hide",
                    "rationale": "Wrong capability",
                },
            ),
            "post",
            403,
        ) == {"error": "forbidden"}

    # Native bearer session blocked from browser-only staff API.
    native, _, native_grant, native_headers = _native_platform_client(
        "rr-native@example.test", support=True
    )
    assert _validate_response(native.get(REVIEW_REPORTS, **native_headers), "get", 403) == {
        "error": "forbidden"
    }
    assert _validate_response(
        _post_json(
            native,
            {
                "grant_id": native_grant.pk,
                "report_id": report_id,
                "decision": "hide",
                "rationale": "Native attempt",
            },
            **native_headers,
        ),
        "post",
        403,
    ) == {"error": "forbidden"}

    # Authorized moderator with mismatched X-Identity-ID -> 401.
    mod, mod_user, mod_grant = _platform_client("rr-mod@example.test", support=True)
    assert _validate_response(
        mod.get(REVIEW_REPORTS, HTTP_X_IDENTITY_ID=str(mod_user.pk + 999)),
        "get",
        401,
    ) == {"error": "unauthorized"}

    # Unsupported HTTP methods -> 405.
    assert _validate_response(mod.put(REVIEW_REPORTS), "get", 405) == {
        "error": "method_not_allowed"
    }
    assert _validate_response(mod.delete(REVIEW_REPORTS), "get", 405) == {
        "error": "method_not_allowed"
    }
    assert _validate_response(mod.patch(REVIEW_REPORTS), "get", 405) == {
        "error": "method_not_allowed"
    }

    # Missing or wrong grant_id on POST -> 403.
    assert _validate_response(
        _post_json(mod, {"report_id": report_id, "decision": "hide", "rationale": "Missing grant"}),
        "post",
        403,
    ) == {"error": "forbidden"}
    assert _validate_response(
        _post_json(
            mod,
            {
                "grant_id": mod_grant.pk + 999,
                "report_id": report_id,
                "decision": "hide",
                "rationale": "Wrong grant",
            },
        ),
        "post",
        403,
    ) == {"error": "forbidden"}

    # CSRF enforced on browser POST.
    csrf_client = Client(enforce_csrf_checks=True)
    csrf_client.cookies["bb_session"] = mod.cookies["bb_session"].value
    assert (
        _post_json(
            csrf_client,
            {
                "grant_id": mod_grant.pk,
                "report_id": report_id,
                "decision": "retain",
                "rationale": "Missing CSRF",
            },
        ).status_code
        == 403
    )
    token = csrf_client.get("/api/v1/auth/csrf").json()["csrfToken"]
    payload = {
        "grant_id": mod_grant.pk,
        "report_id": report_id,
        "decision": "retain",
        "rationale": "CSRF verified retain",
    }
    _validate_request(payload)
    ok = _post_json(
        csrf_client,
        payload,
        HTTP_X_CSRFTOKEN=token,
        HTTP_X_IDENTITY_ID=str(mod_user.pk),
    )
    data = _validate_response(ok, "post", 200)
    assert data["decision"]["decision"] == "retained"
    assert data["decision"]["actor_id"] == mod_user.pk


def test_review_reports_list_filters_pagination_and_protects_reporter_identity():
    cafe = _make_restaurant("rr-list-cafe", name_en="List Cafe", name_ar="مقهى القائمة")
    author, _ = _make_user("rr-list-author@example.test", name="Author Secret", phone="+970599555666")
    reporter, reporter_pw = _make_user(
        "rr-list-reporter@example.test", name="Reporter Secret", phone="+970599777888"
    )
    reporter.grants.create(role="customer")
    rep_client = _login_web(reporter, reporter_pw)
    anon = Client()

    created_ids = []
    for idx in range(4):
        review = _make_review(cafe, author, rating=3, text=f"Review item {idx}")
        client = rep_client if idx % 2 == 0 else anon
        resp = client.post(
            REPORT_SUBMIT,
            {"review_id": str(review.pk), "reason": "spam", "details": f"Private note {idx}"},
            content_type="application/json",
        )
        assert resp.status_code == 201
        created_ids.append(resp.json()["report"]["id"])

    mod, _, mod_grant = _platform_client("rr-list-mod@example.test", support=True)

    # Reject invalid / duplicate / unexpected query params.
    for query in (
        {"email": "rr-list-reporter@example.test"},
        {"status": "pending"},
        {"page": "0"},
        {"page": "abc"},
        {"page_size": "51"},
        {"page_size": "0"},
        "status=open&status=all",
    ):
        resp = mod.get(f"{REVIEW_REPORTS}?{query}" if isinstance(query, str) else REVIEW_REPORTS,
                       {} if isinstance(query, str) else query)
        _validate_response(resp, "get", 400)

    # Default open queue with page_size=2.
    page1 = _validate_response(mod.get(REVIEW_REPORTS, {"page_size": "2"}), "get", 200)
    assert page1["status"] == "open"
    assert page1["page"] == 1
    assert page1["page_size"] == 2
    assert page1["total_count"] == 4
    assert page1["total_pages"] == 2
    assert page1["has_next"] is True
    assert page1["has_previous"] is False
    assert len(page1["items"]) == 2
    page1_ids = [item["id"] for item in page1["items"]]

    page2 = _validate_response(mod.get(REVIEW_REPORTS, {"page": "2", "page_size": "2"}), "get", 200)
    assert page2["has_next"] is False
    assert page2["has_previous"] is True
    page2_ids = [item["id"] for item in page2["items"]]
    assert set(page1_ids).isdisjoint(page2_ids)
    assert set(page1_ids + page2_ids) == set(created_ids)

    # Reporter identity protection: no reporter_id, email, name, phone, or author id.
    all_open = _validate_response(mod.get(REVIEW_REPORTS, {"status": "open"}), "get", 200)
    reporter_types = {item["reporter_type"] for item in all_open["items"]}
    assert reporter_types == {"registered", "anonymous"}
    serialized = str(all_open)
    for forbidden in (
        "reporter_id",
        "rr-list-reporter@example.test",
        "Reporter Secret",
        "+970599777888",
        "rr-list-author@example.test",
        "Author Secret",
        "+970599555666",
    ):
        assert forbidden not in serialized

    # Resolve one item and verify status filters.
    target_id = created_ids[0]
    _validate_response(
        _post_json(
            mod,
            {
                "grant_id": mod_grant.pk,
                "report_id": target_id,
                "decision": "retain",
                "rationale": "Looks legitimate.",
            },
        ),
        "post",
        200,
    )
    open_after = _validate_response(mod.get(REVIEW_REPORTS, {"status": "open"}), "get", 200)
    resolved_after = _validate_response(mod.get(REVIEW_REPORTS, {"status": "resolved"}), "get", 200)
    all_after = _validate_response(mod.get(REVIEW_REPORTS, {"status": "all"}), "get", 200)
    assert open_after["total_count"] == 3
    assert resolved_after["total_count"] == 1
    assert resolved_after["items"][0]["id"] == target_id
    assert resolved_after["items"][0]["resolution"] == "retained"
    assert all_after["total_count"] == 4
    assert len(all_after["decisions"]) == 1


def test_review_reports_retain_and_hide_update_public_views_audit_and_reject_repeats():
    cafe = _make_restaurant("rr-dec-cafe")
    author_a, _ = _make_user("rr-a@example.test")
    author_b, _ = _make_user("rr-b@example.test")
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
        {"review_id": str(one_star.pk), "reason": "harassment", "details": "Abuse"},
        content_type="application/json",
    ).json()["report"]["id"]
    second_hidden_report_id = visitor.post(
        REPORT_SUBMIT,
        {"review_id": str(one_star.pk), "reason": "spam"},
        content_type="application/json",
    ).json()["report"]["id"]

    mod, mod_user, mod_grant = _platform_client("rr-dec-mod@example.test", support=True)

    # Non-JSON rejected with 400.
    non_json = mod.post(
        REVIEW_REPORTS,
        {
            "grant_id": mod_grant.pk,
            "report_id": retained_report_id,
            "decision": "retain",
            "rationale": "Bad content type",
        },
    )
    _validate_response(non_json, "post", 400)

    # Extra key, bad decision, blank rationale, overlong rationale -> 400.
    for bad in (
        {
            "grant_id": mod_grant.pk,
            "report_id": retained_report_id,
            "decision": "retain",
            "rationale": "Valid",
            "extra": "nope",
        },
        {
            "grant_id": mod_grant.pk,
            "report_id": retained_report_id,
            "decision": "delete",
            "rationale": "Invalid decision",
        },
        {
            "grant_id": mod_grant.pk,
            "report_id": retained_report_id,
            "decision": "retain",
            "rationale": "   ",
        },
        {
            "grant_id": mod_grant.pk,
            "report_id": retained_report_id,
            "decision": "retain",
            "rationale": "x" * 501,
        },
        {
            "grant_id": mod_grant.pk,
            "report_id": retained_report_id,
            "decision": "retain",
            "rationale": "bad\x07text",
        },
    ):
        _validate_response(_post_json(mod, bad), "post", 400)

    # Unknown and malformed UUID -> 404.
    for missing_id in (str(uuid4()), "not-a-uuid"):
        _validate_response(
            _post_json(
                mod,
                {
                    "grant_id": mod_grant.pk,
                    "report_id": missing_id,
                    "decision": "retain",
                    "rationale": "Missing",
                },
            ),
            "post",
            404,
        )

    # Retain 5-star review.
    retain_payload = {
        "grant_id": mod_grant.pk,
        "report_id": retained_report_id,
        "decision": "retain",
        "rationale": "Relevant food feedback.",
    }
    _validate_request(retain_payload)
    retain_data = _validate_response(_post_json(mod, retain_payload), "post", 200)
    assert retain_data["decision"]["decision"] == "retained"
    assert retain_data["decision"]["previous_status"] == "published"
    assert retain_data["decision"]["resulting_status"] == "published"
    assert retain_data["decision"]["actor_id"] == mod_user.pk

    # Repeated retain -> 409 already_decided.
    assert _validate_response(_post_json(mod, retain_payload), "post", 409) == {
        "error": "already_decided"
    }
    assert ModerationDecision.objects.count() == 1

    # Hide 1-star review resolves both open reports and updates public views.
    hide_payload = {
        "grant_id": mod_grant.pk,
        "report_id": hidden_report_id,
        "decision": "hide",
        "rationale": "Confirmed harassment violation.",
    }
    _validate_request(hide_payload)
    hide_data = _validate_response(_post_json(mod, hide_payload), "post", 200)
    assert hide_data["decision"]["decision"] == "hidden"
    assert hide_data["decision"]["previous_status"] == "published"
    assert hide_data["decision"]["resulting_status"] == "hidden"

    one_star.refresh_from_db()
    assert one_star.status == "hidden"
    assert ReviewReport.objects.get(pk=hidden_report_id).status == "resolved"
    assert ReviewReport.objects.get(pk=second_hidden_report_id).status == "resolved"
    assert ReviewReport.objects.get(pk=second_hidden_report_id).resolution == "hidden"

    # Repeated decision on second report -> 409.
    assert _validate_response(
        _post_json(
            mod,
            {
                "grant_id": mod_grant.pk,
                "report_id": second_hidden_report_id,
                "decision": "hide",
                "rationale": "Duplicate hide.",
            },
        ),
        "post",
        409,
    ) == {"error": "already_decided"}

    # Public reviews and ratings exclude hidden review.
    after = visitor.get(PUBLIC_REVIEWS, {"slug": "rr-dec-cafe"}).json()
    assert after["summary"]["count"] == 1
    assert after["summary"]["average"] == 5.0
    assert [row["id"] for row in after["reviews"]] == [str(five_star.pk)]
    assert "Abusive spam content" not in str(after)
    ratings_items = visitor.get(PUBLIC_RATINGS).json()["items"]
    cafe_summary = next(item for item in ratings_items if item["slug"] == "rr-dec-cafe")
    assert cafe_summary["count"] == 1
    assert cafe_summary["average"] == 5.0

    # New report on hidden review -> 404.
    assert (
        visitor.post(
            REPORT_SUBMIT,
            {"review_id": str(one_star.pk), "reason": "spam"},
            content_type="application/json",
        ).status_code
        == 404
    )

    # Audit trail persisted in both ModerationDecision and OperatorEvent.
    assert ModerationDecision.objects.count() == 2
    events = list(
        OperatorEvent.objects.filter(action__startswith="review_report_").order_by("created_at")
    )
    assert [event.action for event in events] == ["review_report_retained", "review_report_hidden"]
    assert all(event.operator_id == mod_user.pk and event.restaurant_id == cafe.pk for event in events)

    # Legacy HTML console redirects to Next.js instead of serving retired HTML.
    legacy = mod.get(f"{MODERATION_CONSOLE}?status=resolved")
    assert legacy.status_code == 302
    assert legacy["Location"] == "/admin/reports?status=resolved"
    assert {"private", "no-store"} <= {d.strip() for d in legacy["Cache-Control"].split(",")}
    assert "Accept" in legacy["Vary"] and "Cookie" in legacy["Vary"]


@pytest.mark.django_db(transaction=True)
def test_review_reports_concurrent_decisions_record_once():
    cafe = _make_restaurant("rr-race-cafe")
    author, _ = _make_user("rr-race-author@example.test")
    review = _make_review(cafe, author, rating=2, text="Disputed review")
    report = ReviewReport.objects.create(review=review, reason="spam")
    mod_a, _, grant_a = _platform_client("rr-race-a@example.test", support=True)
    mod_b, _, grant_b = _platform_client("rr-race-b@example.test", support=True)
    barrier = Barrier(2)

    def act(client, grant_id, decision, rationale):
        close_old_connections()
        barrier.wait()
        try:
            resp = _post_json(
                client,
                {
                    "grant_id": grant_id,
                    "report_id": str(report.pk),
                    "decision": decision,
                    "rationale": rationale,
                },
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
