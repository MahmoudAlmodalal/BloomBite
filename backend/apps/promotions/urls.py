from django.urls import include, path

from .views import campaigns

urlpatterns = [
    path("", include("apps.promotions.dashboard")),
    path("", include("apps.promotions.discovery")),
    path("workspace/promotions", campaigns),
]
