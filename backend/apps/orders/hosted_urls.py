from django.urls import path

from .hosted_simulator import callback, simulator

urlpatterns = [
    path("payments/callback", callback),
    path("payments/simulator/<uuid:attempt_id>", simulator),
]
