"""Run bounded durable work on a WSGI host without Celery (Cron once/minute)."""
import json
import os
import time
from datetime import datetime, timezone as dt_timezone
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import close_old_connections
from django.utils import timezone
from django.db.models import Q
from apps.operations.job_status import read_job_status, write_job_status


class Command(BaseCommand):
    help = 'Process a bounded batch of hosting jobs; safe for once-a-minute Cron.'

    def add_arguments(self, parser):
        parser.add_argument('--seconds', type=int, default=40)

    def handle(self, *args, **options):
        if not getattr(settings, 'HOSTING_MODE', False) or settings.CELERY_ENABLED:
            raise CommandError('Use hosting_jobs only with settings_hosting and CELERY_ENABLED=0.')
        import fcntl
        temporary = settings.BASE_DIR / 'tmp'
        temporary.mkdir(mode=0o700, parents=True, exist_ok=True)
        with (temporary / 'hosting-jobs.lock').open('a') as lock:
            os.chmod(lock.name, 0o600)
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                self.stdout.write('Another hosting job is running; skipped.')
                return
            if (temporary / 'hosting-maintenance').exists():
                self.stdout.write('Deployment in progress; skipped.')
                return
            started_at = timezone.now().isoformat()
            started_clock = time.monotonic()
            previous = read_job_status()
            write_job_status({'state': 'running', 'started_at': started_at, 'finished_at': previous['finished_at'], 'counts': {}, 'errors': []})
            deadline = started_clock + max(5, min(options['seconds'], 50))
            from apps.catalog.auction_results import finalize_due_auctions
            from apps.catalog.listing_plans import expire_free_listings
            from apps.operations.models import NotificationBroadcast, ListingAlertPublication, NewsletterCampaign
            from apps.operations.tasks import process_broadcast_batch
            from apps.operations.listing_alerts import process_alert_batch
            from apps.operations.newsletter import process_newsletter, readiness
            from apps.content.models import SupportReplySms
            from apps.content.tasks import send_support_reply_sms
            counts = {}; errors = []

            def attempt(name, action):
                if time.monotonic() >= deadline:
                    return False
                try:
                    close_old_connections()
                    action()
                    counts[name] = counts.get(name, 0) + 1
                except Exception:
                    # Never copy provider responses or private data into a public log.
                    errors.append(name)
                    self.stderr.write(f'{name}: failed; retained for inspection/retry.')
                return True

            attempt('expire_listings', expire_free_listings)
            attempt('finalize_auctions', lambda: finalize_due_auctions(limit=20))
            jobs = [
                ('broadcast', NotificationBroadcast.objects.filter(status__in=['queued', 'sending']).order_by('pk'), lambda pk: process_broadcast_batch(pk, batch_size=100)),
                ('listing_alert', ListingAlertPublication.objects.filter(completed=False).order_by('pk'), lambda pk: process_alert_batch(pk, batch_size=100)),
                ('support_sms', SupportReplySms.objects.filter(status='pending').order_by('pk'), lambda pk: send_support_reply_sms(SupportReplySms.objects.get(pk=pk).message_id)),
            ]
            if readiness()['ready']:
                jobs.append(('newsletter', NewsletterCampaign.objects.filter(status__in=['queued', 'sending']).filter(Q(lease_until__isnull=True) | Q(lease_until__lt=timezone.now())).order_by('pk'), lambda pk: process_newsletter(pk, batch_size=5)))
            for name, query, action in jobs:
                for pk in list(query.values_list('pk', flat=True)[:10]):
                    if not attempt(name, lambda pk=pk, action=action: action(pk)):
                        break
            status = {'state': 'finished', 'started_at': started_at, 'finished_at': datetime.now(dt_timezone.utc).isoformat(),
                'duration_seconds': round(time.monotonic()-started_clock, 2), 'counts': counts, 'errors': errors,
                'budget_exhausted': time.monotonic() >= deadline}
            write_job_status(status)
            self.stdout.write(json.dumps(status))
