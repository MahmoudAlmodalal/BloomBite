from django.apps import AppConfig


class PushConfig(AppConfig):
    default_auto_field = "django.db.models.AutoField"
    name = "apps.push"

    def ready(self):
        from .signals import register_signals

        register_signals()
