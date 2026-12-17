from django.urls import path

from ..views.catalog import RestaurantDetail, RestaurantList

urlpatterns = [
    path("restaurants", RestaurantList.as_view(), name="listRestaurants"),
    # Validate after path decoding so malformed slugs return the documented 400.
    path("restaurants/<str:slug>", RestaurantDetail.as_view(), name="getRestaurant"),
]
