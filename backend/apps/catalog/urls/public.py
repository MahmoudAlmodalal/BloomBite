from django.urls import include, path

from ..views.catalog import RestaurantDetail, RestaurantList
from ..views.discovery import DiscoverySearch
from ..views.products import CalculateProduct, MenuAvailability, ProductDetail

urlpatterns = [
    path("", include("apps.catalog.views.categories")),
    path("", include("apps.catalog.views.placements")),
    path("discovery/search", DiscoverySearch.as_view(), name="searchDiscovery"),
    path("restaurants", RestaurantList.as_view(), name="listRestaurants"),
    path(
        "restaurants/<uuid:restaurant_id>/availability",
        MenuAvailability.as_view(),
        name="getMenuAvailability",
    ),
    path(
        "restaurants/<uuid:restaurant_id>/products/<uuid:item_id>",
        ProductDetail.as_view(),
        name="getProduct",
    ),
    path(
        "restaurants/<uuid:restaurant_id>/products/<uuid:item_id>/calculate",
        CalculateProduct.as_view(),
        name="calculateProduct",
    ),
    # Validate after path decoding so malformed slugs return the documented 400.
    path("restaurants/<str:slug>", RestaurantDetail.as_view(), name="getRestaurant"),
]
