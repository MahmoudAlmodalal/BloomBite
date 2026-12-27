from django.db import DatabaseError, connection
from django.http import JsonResponse
from django.urls import include, path
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_safe

from .readiness import configured


@never_cache
@require_safe
def readiness(request):
    if not configured():
        return JsonResponse({"ready": False}, status=503)
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except DatabaseError:
        return JsonResponse({"ready": False}, status=503)
    return JsonResponse({"ready": True})


urlpatterns = [
    path("health/ready", readiness),
    path("api/v1/", include("apps.catalog.urls.public")),
    path("api/v1/", include("apps.accounts.menu")),
    path("api/v1/", include("apps.accounts.dish_photos")),
    path("api/v1/", include("apps.accounts.operations")),
    path("api/v1/", include("apps.accounts.urls")),
    path("api/v1/", include("apps.delivery.urls")),
    path("api/v1/", include("apps.cart.urls")),
    path("api/v1/", include("apps.rollout.api")),
    path("api/v1/", include("apps.cart.quotes")),
    path("api/v1/", include("apps.orders.urls")),
    path("api/v1/", include("apps.orders.order_search_api")),
    path("api/v1/", include("apps.orders.order_actions_api")),
    path("api/v1/", include("apps.delivery.dispatch_api")),
    path("api/v1/", include("apps.delivery.roster_api")),
    path("api/v1/", include("apps.orders.reconciliation_api")),
    path("api/v1/", include("apps.orders.refunds_api")),
    path("api/v1/", include("apps.orders.cash_reimbursements_api")),
    path("api/v1/", include("apps.support.case_queue_api")),
    path("api/v1/", include("apps.reports.review_reports_api")),
    path("api/v1/", include("apps.finance.urls")),
    path("api/v1/", include("apps.finance.batches_api")),
    path("api/v1/", include("apps.finance.payouts_api")),
    path("api/v1/", include("apps.finance.ledger_history_api")),
    path("api/v1/", include("apps.finance.terms_api")),
    path("api/v1/", include("apps.finance.adjustments_api")),
    path("api/v1/", include("apps.finance.handovers_api")),
    path("api/v1/", include("apps.finance.provider_api")),
    path("api/v1/", include("apps.notifications.urls")),
    path("api/v1/", include("apps.reviews.urls")),
    path("api/v1/", include("apps.support.urls")),
    path("api/v1/", include("apps.alerts.urls")),
    path("api/v1/", include("apps.push.urls")),
    path("api/v1/", include("apps.replies.urls")),
    path("api/v1/", include("apps.reports.urls")),
    path("api/v1/", include("apps.promotions.urls")),
]
