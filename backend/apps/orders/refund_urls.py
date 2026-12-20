from django.urls import path

from .refund_console import refund_console

urlpatterns = [path("staff/console/refunds", refund_console)]
