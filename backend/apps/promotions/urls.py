from django.urls import include, path

from .views import campaigns

urlpatterns = [
    path("", include("apps.promotions.dashboard")),
    path("workspace/promotions", campaigns),
]
