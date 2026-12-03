from django.apps import AppConfig


class SmartVehiclesConfig(AppConfig):
    default_auto_field = 'django.db.models.BigAutoField'
    name = 'apps.smartvehicles'
    verbose_name = 'پرونده خصوصی خودرو'

    def ready(self):
        from . import signals  # noqa: F401
