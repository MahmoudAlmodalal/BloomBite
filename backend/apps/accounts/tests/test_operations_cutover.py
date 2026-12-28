"""Verify permission checks precede browser redirection on real legacy GETs."""

import pytest
from django.test import Client

from apps.catalog.tests import conftest
from apps.finance.tests.fixtures import staff_cookie_client
from apps.finance.tests.journeys import use_fast_hasher

seeded = conftest.seeded


@pytest.mark.django_db
@pytest.mark.parametrize(
    "group,permission,source,destination",
    [
        ("orders", "operations", "orders", "orders"),
        ("delivery", "operations", "dispatch", "delivery"),
        ("delivery", "operations", "drivers", "drivers"),
        ("delivery", "operations", "delivery", "delivery"),
        ("payments_ops", "finance", "refunds", "refunds"),
        ("payments_ops", "finance", "cash-reimbursements", "cash-reimbursements"),
        ("support", "support", "cases?escalated=1", "support?escalated=1"),
        ("reports", "support", "review-reports?status=open", "reports?status=open"),
    ],
)
def test_legacy_operator_cutover(settings, seeded, group, permission, source, destination):
    use_fast_hasher(settings)
    settings.PLATFORM_DRIVERS_ENABLED = True
    if source == "delivery":
        source += f"?restaurant_id={seeded.id}"
        destination += f"?restaurant_id={seeded.id}"
    settings.DASHBOARD_ROLLOUT_GROUPS = group
    path = "/api/v1/staff/console/" + source
    assert Client().get(path).status_code == 401
    denied, _, _ = staff_cookie_client("denied@example.test", mfa=False, **{permission: True})
    assert denied.get(path).status_code == 403
    operator, _, grant = staff_cookie_client("operator@example.test", **{permission: True})
    response = operator.get(path)
    assert response.status_code == 302
    assert response["Location"] == "/admin/" + destination
    assert "no-store" in response["Cache-Control"]
    fallback = operator.get(path + ("&" if "?" in source else "?") + "legacy=1")
    assert fallback.status_code == 302
    assert fallback["Location"] == "/admin/" + destination
    assert "no-store" in fallback["Cache-Control"]
    csrf = operator.get("/api/v1/auth/csrf").json()["csrfToken"]
    retired = operator.post(path, {"grant_id": grant.pk}, HTTP_X_CSRFTOKEN=csrf)
    if source.startswith("cases"):
        assert retired.status_code == 405
    else:
        assert retired.status_code == 410, (source, retired.content)
        assert retired.json() == {"error": "legacy_html_retired"}
    assert "no-store" in retired["Cache-Control"]
    assert not retired.has_header("Location")
    settings.DASHBOARD_ROLLOUT_GROUPS = ""
    still_redirected = operator.get(path)
    assert still_redirected.status_code == 302
    assert still_redirected["Location"] == "/admin/" + destination
