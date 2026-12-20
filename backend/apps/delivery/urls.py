from django.urls import include, path

from apps.orders.location import share_location

from .console import delivery_console
from .drivers import availability, roster
from .owner import delivery_options

urlpatterns = [
    path("staff/console/drivers", roster),
    path("delivery/driver", availability),
    path("delivery/location", share_location),
    path("staff/console/delivery", delivery_console),
    path("workspace/delivery", delivery_options),
    path("", include("apps.delivery.coverage")),
]
