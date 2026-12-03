from django.conf import settings
from django.db import models
from django.utils import timezone


class AdminAuditEvent(models.Model):
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name='admin_audit_events')
    actor_label = models.CharField(max_length=120)
    area = models.CharField(max_length=24)
    action = models.CharField(max_length=24)
    target_type = models.CharField(max_length=100)
    target_id = models.CharField(max_length=64, blank=True)
    source = models.CharField(max_length=16, choices=[('api', 'پنل سایت'), ('django_admin', 'مدیریت Django')])
    method = models.CharField(max_length=6, blank=True)
    http_status = models.PositiveSmallIntegerField(null=True)
    legacy_log_id = models.PositiveBigIntegerField(null=True, unique=True)
    created_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        ordering = ['-id']
        indexes = [
            models.Index(fields=['actor', '-id'], name='admin_audit_actor_idx'),
            models.Index(fields=['area', '-id'], name='admin_audit_area_idx'),
        ]
