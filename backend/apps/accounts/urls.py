from django.urls import include, path

urlpatterns = [
    path("", include("apps.accounts.core")),
    path("", include("apps.accounts.verification")),
    path("", include("apps.accounts.profile")),
    path("", include("apps.accounts.staff")),
    path("", include("apps.accounts.lifecycle")),
]
