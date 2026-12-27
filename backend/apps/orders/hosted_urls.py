from django.urls import path

from .hosted_customer import payment
from .hosted_simulator import callback, simulator

urlpatterns = [
    path("account/orders/<uuid:order_id>/payment", payment),
    path("payments/callback", callback),
    path("payments/simulator/<uuid:attempt_id>", simulator),
    path("payments/simulator/<uuid:attempt_id>/session", simulator, {"api": True}),
]
