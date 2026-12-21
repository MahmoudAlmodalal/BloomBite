from django.urls import include, path

urlpatterns = [
    path("", include("apps.accounts.core")),
    path("", include("apps.accounts.verification")),
    path("", include("apps.accounts.profile")),
    path("", include("apps.accounts.staff")),
    path("", include("apps.accounts.lifecycle")),
    path("", include("apps.accounts.team")),
    path("", include("apps.accounts.onboarding")),
    path("", include("apps.accounts.console")),
    path("", include("apps.accounts.overview")),
    path("", include("apps.accounts.restaurants_api")),
    path("", include("apps.accounts.platform")),
    path("", include("apps.accounts.destinations")),
    path("", include("apps.accounts.geocoding")),
    path("", include("apps.accounts.addresses")),
    path("", include("apps.accounts.favorites")),
]
