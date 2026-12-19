from django.urls import path

from .console import delivery_console

urlpatterns = [path("staff/console/delivery", delivery_console)]
