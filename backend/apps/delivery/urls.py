from django.urls import path

from .console import delivery_console
from .owner import delivery_options

urlpatterns = [
    path("staff/console/delivery", delivery_console),
    path("workspace/delivery", delivery_options),
]
