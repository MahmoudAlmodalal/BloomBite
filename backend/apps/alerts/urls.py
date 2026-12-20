from django.urls import path

from .views import driver_alerts, kitchen_alerts, open_driver_alert, open_kitchen_alert

urlpatterns = [
    path("workspace/alerts", kitchen_alerts),
    path("workspace/alerts/open", open_kitchen_alert),
    path("delivery/alerts", driver_alerts),
    path("delivery/alerts/open", open_driver_alert),
]
