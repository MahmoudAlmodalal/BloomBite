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
    operator, _, _ = staff_cookie_client("operator@example.test", **{permission: True})
    response = operator.get(path)
    assert response.status_code == 302
    assert response["Location"] == "/admin/" + destination
    assert "no-store" in response["Cache-Control"]
    fallback = operator.get(path + ("&" if "?" in source else "?") + "legacy=1")
    assert fallback.status_code == 200
    assert fallback["Content-Type"].startswith("text/html")
    assert not operator.post(path, {}).has_header("Location")
    settings.DASHBOARD_ROLLOUT_GROUPS = ""
    assert operator.get(path)["Content-Type"].startswith("text/html")
