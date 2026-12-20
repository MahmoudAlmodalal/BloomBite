from django.urls import include, path

from .views import campaigns

urlpatterns = [
    path("", include("apps.promotions.dashboard")),
    path("", include("apps.promotions.discovery")),
    path("", include("apps.promotions.monitor")),
    path("workspace/promotions", campaigns),
]
