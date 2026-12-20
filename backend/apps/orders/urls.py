from django.urls import include, path

from apps.accounts.core import endpoint

from .cancellation import cancel_order, request_cancellation
from .cases import report_case
from .console_views import order_timeline_console, orders_console
from .customer_views import handle_list_orders, order_detail
from .delivery import complete_delivery
from .dispatch import merchant_dispatch, platform_dispatch
from .kitchen_views import accept_order, advance_stage, decline_order, list_kitchen_orders
from .offers import respond
from .pickup import pickup
from .placement import handle_place_order
from .reorder import reorder_order


@endpoint(("GET", "POST"), access="customer")
def orders_collection(request):
    if request.method == "GET":
        return handle_list_orders(request)
    return handle_place_order(request)


urlpatterns = [
    path("", include("apps.orders.cash_urls")),
    path("", include("apps.orders.hosted_urls")),
    path("", include("apps.orders.refund_urls")),
    path("", include("apps.orders.saved")),
    path("", include("apps.orders.reconcile_urls")),
    path("account/orders", orders_collection),
    path("account/orders/<uuid:order_id>", order_detail),
    path("account/orders/<uuid:order_id>/cancel", cancel_order),
    path("account/orders/<uuid:order_id>/cancel-request", request_cancellation),
    path("account/orders/<uuid:order_id>/reorder", reorder_order),
    path("staff/console/dispatch", platform_dispatch),
    path("workspace/dispatch", merchant_dispatch),
    path("delivery/offers", respond),
    path("delivery/pickup", pickup),
    path("delivery/cases", report_case),
    path("delivery/complete", complete_delivery),
    path("workspace/orders", list_kitchen_orders),
    path("workspace/orders/<uuid:order_id>/accept", accept_order),
    path("workspace/orders/<uuid:order_id>/decline", decline_order),
    path("workspace/orders/<uuid:order_id>/stage", advance_stage),
    path("staff/console/orders", orders_console),
    path("staff/console/orders/<uuid:order_id>/timeline", order_timeline_console),
]
