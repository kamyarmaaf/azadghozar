from uuid import uuid4
from django.conf import settings
from django.db import models
from .storage import private_storage, document_path


class VehicleRecord(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='private_vehicles')
    request_id = models.UUIDField(default=uuid4)
    creation_fingerprint = models.CharField(max_length=64, blank=True, default='', editable=False)
    brand = models.CharField(max_length=80)
    model = models.CharField(max_length=100)
    year = models.PositiveSmallIntegerField()
    mileage = models.PositiveIntegerField(default=0)
    color = models.CharField(max_length=60, blank=True)
    fuel = models.CharField(max_length=60, blank=True)
    transmission = models.CharField(max_length=60, blank=True)
    body_type = models.CharField(max_length=60, blank=True)
    notes = models.TextField(max_length=3000, blank=True)
    version = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['owner', '-created_at', '-id'])]
        constraints = [models.UniqueConstraint(fields=['owner', 'request_id'], name='private_vehicle_request_unique')]


class ServiceRecord(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    vehicle = models.ForeignKey(VehicleRecord, on_delete=models.CASCADE, related_name='services')
    request_id = models.UUIDField(default=uuid4)
    title = models.CharField(max_length=150)
    performed_on = models.DateField()
    mileage = models.PositiveIntegerField(null=True, blank=True)
    cost = models.PositiveBigIntegerField(null=True, blank=True)
    notes = models.TextField(max_length=3000, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-performed_on', '-created_at', '-id']
        constraints = [models.UniqueConstraint(fields=['vehicle', 'request_id'], name='private_service_request_unique')]


class VehicleDocument(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    vehicle = models.ForeignKey(VehicleRecord, on_delete=models.CASCADE, related_name='documents')
    request_id = models.UUIDField(default=uuid4)
    title = models.CharField(max_length=150)
    file = models.FileField(storage=private_storage, upload_to=document_path, max_length=255)
    original_name = models.CharField(max_length=200)
    content_type = models.CharField(max_length=40)
    size = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']
        constraints = [models.UniqueConstraint(fields=['vehicle', 'request_id'], name='private_document_request_unique')]


class VehicleHistory(models.Model):
    id = models.BigAutoField(primary_key=True)
    vehicle = models.ForeignKey(VehicleRecord, on_delete=models.CASCADE, related_name='history')
    action = models.CharField(max_length=40)
    title = models.CharField(max_length=200)
    changes = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-id']


class OperatorGrant(models.Model):
    """An owner's time-limited, individually scoped consent; never a public file."""
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    vehicle = models.ForeignKey(VehicleRecord, on_delete=models.CASCADE, related_name='operator_grants')
    operator = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='vehicle_grants')
    request_id = models.UUIDField(default=uuid4)
    allow_services = models.BooleanField(default=False)
    allow_documents = models.BooleanField(default=False)
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['operator', '-created_at', '-id'], name='smart_grant_operator_idx')]
        constraints = [models.UniqueConstraint(fields=['vehicle', 'request_id'], name='smart_grant_request_unique')]


class OperatorReview(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    grant = models.ForeignKey(OperatorGrant, on_delete=models.CASCADE, related_name='reviews')
    request_id = models.UUIDField(default=uuid4)
    body = models.TextField(max_length=3000)
    vehicle_version = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at', '-id']
        constraints = [models.UniqueConstraint(fields=['grant', 'request_id'], name='smart_review_request_unique')]
