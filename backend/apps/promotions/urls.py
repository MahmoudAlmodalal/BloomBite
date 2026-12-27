from django.urls import include, path

from .banners import banner_board
from .board import owner_board, staff_board
from .views import campaigns

urlpatterns = [
    path("", include("apps.promotions.dashboard")),
    path("", include("apps.promotions.discovery")),
    path("", include("apps.promotions.monitor")),
    path("workspace/promotions", campaigns),
    path("workspace/promotions/board", owner_board),
    path("staff/promotions", staff_board),
    path("staff/banners", banner_board),
]
