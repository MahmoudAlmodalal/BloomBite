from django.urls import path

from .finance import (
    customer_case_refunds,
    staff_refund_decision,
    staff_refunds,
)
from .finance_console import finance_refunds_console, support_refunds_console

urlpatterns = [
    path("account/support/cases/refunds", customer_case_refunds),
    path("staff/support/refunds", staff_refunds),
    path("staff/support/refunds/decision", staff_refund_decision),
    path("staff/console/support-refunds", support_refunds_console),
    path("staff/console/finance-refunds", finance_refunds_console),
]
