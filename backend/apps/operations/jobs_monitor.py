"""Read-only operational snapshot: bounded aggregates, never sends or retries work."""
from datetime import timedelta
import time
from django.conf import settings
from django.db.models import Count, Min, Q
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from apps.catalog.models import VehicleAuction, VehicleListing
from apps.content.models import SupportReplySms
from apps.content.tasks import support_reply_sms_enabled
from .models import NotificationBroadcast, ListingAlertPublication, NewsletterCampaign, NewsletterDelivery
from .newsletter import readiness
from .job_status import read_job_status, MAX_AGE_SECONDS
from .health import bounded_probe

_worker_sample = (0.0, False)


def queue_snapshot(key, title, queryset, date_field, now, failed=0, uncertain=0, enabled=True):
    cutoff = now - timedelta(seconds=MAX_AGE_SECONDS)
    values = queryset.aggregate(pending=Count('pk'), overdue=Count('pk', filter=Q(**{date_field+'__lt': cutoff})), oldest=Min(date_field))
    oldest = values.pop('oldest')
    values.update(key=key, title=title, failed=failed, uncertain=uncertain, enabled=enabled,
        oldest_at=oldest.isoformat() if oldest else None,
        oldest_age_seconds=max(0, int((now-oldest).total_seconds())) if oldest else None)
    values['state'] = 'attention' if values['overdue'] or failed or uncertain or not enabled and values['pending'] else 'disabled' if not enabled else 'pending' if values['pending'] else 'ok'
    return values


def worker_responding():
    # Cache only this bounded network probe; database queue metrics stay fresh.
    global _worker_sample
    if _worker_sample[0] > time.monotonic():
        return _worker_sample[1]
    from config.celery import app
    result = bool(bounded_probe('admin-job-monitor-worker', lambda: bool(app.control.inspect(timeout=1).ping()), timeout=2))
    _worker_sample = (time.monotonic()+15, result)
    return result


@api_view(['GET'])
@permission_classes([IsAdminUser])
def jobs_monitor(request):
    now = timezone.now()
    mode = 'celery' if settings.CELERY_ENABLED else 'cron' if getattr(settings, 'HOSTING_MODE', False) else 'disabled'
    cron = read_job_status(now) if mode == 'cron' else {'status': 'not_required', 'started_at': None, 'finished_at': None, 'age_seconds': None, 'counts': {}, 'errors': [], 'budget_exhausted': False}
    email_ready = readiness()['ready']
    sms_ready = support_reply_sms_enabled()
    queues = [
        queue_snapshot('broadcast', 'اعلان همگانی', NotificationBroadcast.objects.filter(status__in=['queued', 'sending']), 'created_at', now, failed=NotificationBroadcast.objects.filter(status='failed').count()),
        queue_snapshot('listing_alert', 'هشدار خودرو', ListingAlertPublication.objects.filter(completed=False), 'created_at', now),
        queue_snapshot('finalize_auctions', 'مزایده‌های پایان‌یافته بدون نتیجه', VehicleAuction.objects.filter(published=True, ends_at__lte=now, result__isnull=True), 'ends_at', now),
        queue_snapshot('expire_listings', 'آگهی‌های سررسیدشده و هنوز فعال', VehicleListing.objects.filter(status='active', expires_at__lte=now), 'expires_at', now),
        queue_snapshot('newsletter', 'ارسال خبرنامه', NewsletterCampaign.objects.filter(status__in=['queued', 'sending']), 'created_at', now,
            failed=NewsletterCampaign.objects.filter(status='failed').count(),
            uncertain=NewsletterDelivery.objects.filter(status='uncertain').count(), enabled=email_ready),
        queue_snapshot('support_sms', 'پیامک پاسخ پشتیبان', SupportReplySms.objects.filter(status__in=['pending', 'sending']), 'message__created_at', now,
            failed=SupportReplySms.objects.filter(status='failed').count(),
            uncertain=SupportReplySms.objects.filter(status='sending', message__created_at__lt=now-timedelta(seconds=MAX_AGE_SECONDS)).count(), enabled=sms_ready),
    ]
    worker = worker_responding() if mode == 'celery' else None
    attention = mode == 'disabled' or mode == 'cron' and cron['status'] not in ('ok', 'running') or mode == 'celery' and not worker or any(row['state'] == 'attention' for row in queues)
    return Response({'collected_at': now.isoformat(), 'mode': mode, 'status': 'attention' if attention else 'ok',
        'warning_after_seconds': MAX_AGE_SECONDS, 'cron': cron, 'worker_responding': worker, 'queues': queues},
        headers={'Cache-Control': 'private, no-store'})
