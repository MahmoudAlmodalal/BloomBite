from django.urls import path

from . import views

urlpatterns = [
    path("staff/console/terms", views.terms_console),
    path("staff/console/terms/list", views.terms_list),
    path("staff/console/terms/create", views.terms_create),
    path("staff/console/terms/update", views.terms_update),
    path("staff/console/terms/sign-off", views.terms_sign_off),
    path("staff/console/terms/approve", views.terms_approve),
    path("staff/console/terms/orders", views.terms_orders),
    path("staff/console/terms/settlement-check", views.terms_settlement_check),
]
