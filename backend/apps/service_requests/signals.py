import logging
from django.db import transaction
from django.db.models.signals import post_delete
from django.dispatch import receiver
from .models import ServiceReportAttachment


@receiver(post_delete, sender=ServiceReportAttachment)
def remove_report_file(sender, instance, using, **kwargs):
    storage, name = instance.file.storage, instance.file.name
    def cleanup():
        try:
            storage.delete(name)
        except OSError:
            logging.getLogger(__name__).warning('Private report file cleanup failed.')
    if name:
        transaction.on_commit(cleanup, using=using)
