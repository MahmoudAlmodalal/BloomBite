from django.urls import include, path

from . import ledger_views, views

urlpatterns = [
    path("staff/console/finance-history", ledger_views.history),
    path("staff/console/ledger", ledger_views.ledger_console),
    path("staff/console/terms", views.terms_console),
    path("staff/console/terms/list", views.terms_list),
    path("staff/console/terms/create", views.terms_create),
    path("staff/console/terms/update", views.terms_update),
    path("staff/console/terms/sign-off", views.terms_sign_off),
    path("staff/console/terms/approve", views.terms_approve),
    path("staff/console/terms/orders", views.terms_orders),
    path("staff/console/terms/settlement-check", views.terms_settlement_check),
    path("", include("apps.finance.adjustments")),
    path("", include("apps.finance.handovers")),
    path("", include("apps.finance.provider")),
    path("", include("apps.finance.statements")),
    path("", include("apps.finance.batches")),
    path("", include("apps.finance.payouts")),
    path("", include("apps.finance.performance")),
    path("", include("apps.finance.refund_allocations")),
]
