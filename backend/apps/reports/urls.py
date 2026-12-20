from django.urls import path

from .views import moderation_console, submit_review_report

urlpatterns = [
    path("account/review-reports", submit_review_report),
    path("staff/console/review-reports", moderation_console),
]
