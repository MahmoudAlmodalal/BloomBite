from django.urls import path

from apps.accounts.core import endpoint

from .customer_views import handle_list_orders, order_detail
from .placement import handle_place_order


@endpoint(("GET", "POST"), access="customer")
def orders_collection(request):
    if request.method == "GET":
        return handle_list_orders(request)
    return handle_place_order(request)


urlpatterns = [
    path("account/orders", orders_collection),
    path("account/orders/<uuid:order_id>", order_detail),
]
