from django.urls import path

from .views import cases_collection, faqs

urlpatterns = [
    path("account/support/faqs", faqs),
    path("account/support/cases", cases_collection),
]
