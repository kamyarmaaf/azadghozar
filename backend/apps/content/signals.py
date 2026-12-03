import logging

from django.db import transaction
from django.conf import settings
from django.db.models.signals import post_save
from django.dispatch import receiver
from kombu.exceptions import OperationalError

from apps.content.models import SupportMessage, SupportReplySms
from apps.content.tasks import send_support_reply_sms, support_reply_recipient, support_reply_sms_enabled


logger = logging.getLogger(__name__)


@receiver(post_save, sender=SupportMessage)
def schedule_support_reply_sms(sender, instance, created, raw, using, **kwargs):
    if raw or not created or instance.sender != SupportMessage.Sender.SUPPORT:
        return

    statuses = SupportReplySms.Status
    deliveries = SupportReplySms.objects.using(using)
    recipient = support_reply_recipient(instance) if support_reply_sms_enabled() else ""
    deliveries.create(
        message=instance,
        phone_number=recipient,
        status=statuses.PENDING if recipient else statuses.SKIPPED,
    )
    if not recipient:
        return

    def enqueue():
        if not settings.CELERY_ENABLED:
            return  # Pending deliveries are picked up by hosting_jobs.
        try:
            send_support_reply_sms.delay(instance.pk, using)
        except OperationalError:
            deliveries.filter(message=instance, status=statuses.PENDING).update(status=statuses.FAILED)
            logger.warning("Could not queue SMS for support reply %s", instance.pk)

    transaction.on_commit(enqueue, using=using)
