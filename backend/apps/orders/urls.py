from django.urls import path

from apps.accounts.core import endpoint

from .placement import handle_place_order


@endpoint(("POST",), access="customer")
def orders_collection(request):
    return handle_place_order(request)


urlpatterns = [
    path("account/orders", orders_collection),
]
