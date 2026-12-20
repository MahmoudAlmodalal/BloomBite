from django.apps import AppConfig


class SupportConfig(AppConfig):
    default_auto_field = "django.db.models.AutoField"
    name = "apps.support"

    def ready(self):
        from .notifications import register_notification_kinds

        register_notification_kinds()
