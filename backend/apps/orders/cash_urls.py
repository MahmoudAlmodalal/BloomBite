from django.urls import path

from .cash import cash_console

urlpatterns = [path("staff/console/cash-reimbursements", cash_console)]
