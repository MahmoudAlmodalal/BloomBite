from django.urls import path

from .views import device, device_remove, open_push, preferences, test_push

urlpatterns = [
    path("account/push/preferences", preferences),
    path("account/push/device", device),
    path("account/push/device/remove", device_remove),
    path("account/push/open", open_push),
    path("account/push/test", test_push),
]
