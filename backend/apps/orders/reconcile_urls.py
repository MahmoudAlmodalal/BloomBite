from django.urls import path

from .reconcile import payment_console

urlpatterns = [path("staff/console/payments", payment_console)]
