from django.urls import path

from .views import account_reviews

urlpatterns = [
    path("account/reviews", account_reviews),
]
