from django.urls import path

from .views import owner_reviews, submit_reply

urlpatterns = [
    path("workspace/reviews", owner_reviews),
    path("workspace/review-replies", submit_reply),
]
