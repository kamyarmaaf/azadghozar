"""Durable, bounded fan-out. Progress and each batch commit together."""
import logging
from django.conf import settings
from celery import shared_task
from django.contrib.auth import get_user_model
from django.db import transaction
from .models import Notification, NotificationBroadcast

logger = logging.getLogger(__name__)


def process_broadcast_batch(broadcast_id, batch_size=500):
    with transaction.atomic():
        item = NotificationBroadcast.objects.select_for_update().get(pk=broadcast_id)
        if item.status == NotificationBroadcast.Status.COMPLETED:
            return True
        recipients = list(get_user_model().objects.filter(
            is_active=True, pk__gt=item.last_user_id, pk__lte=item.upper_user_id,
        ).order_by("pk").values_list("pk", flat=True)[:batch_size])
        if not recipients:
            item.status = NotificationBroadcast.Status.COMPLETED
        else:
            Notification.objects.bulk_create([
                Notification(user_id=user_id, broadcast=item, title=item.title)
                for user_id in recipients
            ], batch_size=batch_size)
            item.last_user_id = recipients[-1]
            item.delivered_count += len(recipients)
            item.status = NotificationBroadcast.Status.SENDING
        item.last_error = ""
        item.save(update_fields=["last_user_id", "delivered_count", "status", "last_error", "updated_at"])
        return item.status == NotificationBroadcast.Status.COMPLETED


@shared_task(acks_late=True, reject_on_worker_lost=True, autoretry_for=(Exception,), retry_backoff=True, retry_kwargs={"max_retries": 3})
def deliver_notification_broadcast(broadcast_id):
    try:
        while not process_broadcast_batch(broadcast_id):
            pass
    except Exception:
        NotificationBroadcast.objects.filter(pk=broadcast_id).exclude(status="completed").update(
            status="failed", last_error="پردازش ارسال متوقف شد؛ ادامه ارسال قابل تلاش مجدد است.",
        )
        logger.exception("Notification broadcast %s failed", broadcast_id)
        raise


def enqueue_broadcast(broadcast_id):
    if not settings.CELERY_ENABLED:
        return  # Durable queued row is processed by hosting_jobs.
    # No synchronous fan-out in the HTTP request, even if the broker is unavailable.
    with deliver_notification_broadcast.app.connection_for_write(connect_timeout=3) as connection:
        deliver_notification_broadcast.app.send_task(deliver_notification_broadcast.name, args=[broadcast_id], connection=connection, retry=False)

from .newsletter import deliver_newsletter  # noqa: F401: Celery task registration
from .listing_alerts import deliver_listing_alerts, recover_listing_alerts  # noqa: F401
