from django.contrib.admin.models import LogEntry
from django.core.management.base import BaseCommand
from apps.operations.audit import import_logs
from apps.operations.models import AdminAuditEvent


class Command(BaseCommand):
    help = 'Import existing Django admin logs without object_repr or change_message.'

    def handle(self, **options):
        entries = LogEntry.objects.exclude(pk__in=AdminAuditEvent.objects.filter(legacy_log_id__isnull=False).values('legacy_log_id')).select_related('user', 'content_type').order_by('pk')
        count = import_logs(entries)
        self.stdout.write(f'Processed {count} sanitized admin log entries.')
