from django.urls import path

from .views import inbox, mark_read

urlpatterns = [
    path("account/inbox", inbox),
    path("account/inbox/read", mark_read),
]
