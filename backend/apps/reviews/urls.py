from django.urls import include, path

from .views import account_reviews

urlpatterns = [
    path("", include("apps.reviews.public")),
    path("account/reviews", account_reviews),
]
