from django.apps import AppConfig


class NotificationsConfig(AppConfig):
    default_auto_field = "django.db.models.AutoField"
    name = "apps.notifications"

    def ready(self):
        from .signals import register_signals

        register_signals()
