import uuid

from django.conf import settings
from django.db import models
from django.core.validators import MaxValueValidator


class ListingActivity(models.Model):
    listing = models.ForeignKey("catalog.VehicleListing", on_delete=models.CASCADE)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    kind = models.CharField(max_length=12, choices=(("view", "بازدید"), ("contact", "کلیک تماس")))
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["listing", "created_at"]), models.Index(fields=["user", "-created_at"])]


class NotificationBroadcast(models.Model):
    class Status(models.TextChoices):
        QUEUED = "queued", "در صف"
        SENDING = "sending", "در حال ارسال"
        COMPLETED = "completed", "تکمیل شده"
        FAILED = "failed", "نیازمند تلاش مجدد"

    request_key = models.UUIDField(unique=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    title = models.CharField(max_length=250)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.QUEUED)
    upper_user_id = models.PositiveBigIntegerField(default=0)
    last_user_id = models.PositiveBigIntegerField(default=0)
    audience_count = models.PositiveBigIntegerField(default=0)
    delivered_count = models.PositiveBigIntegerField(default=0)
    last_error = models.CharField(max_length=250, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]


class Notification(models.Model):
    broadcast = models.ForeignKey(NotificationBroadcast, null=True, blank=True, on_delete=models.SET_NULL)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    title = models.CharField(max_length=250)
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]
        constraints = [models.UniqueConstraint(fields=["broadcast", "user"], name="notice_broadcast_user_unique")]
        indexes = [models.Index(fields=["user", "-id"])]


class NewsletterSubscriber(models.Model):
    email = models.EmailField(unique=True)
    is_active = models.BooleanField(default=True)
    consent_at = models.DateTimeField(auto_now_add=True)
    unsubscribe_token = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)


class SiteSettings(models.Model):
    site_name = models.CharField(max_length=100, default="آزادگذر")
    support_phone = models.CharField(max_length=25, blank=True)
    support_email = models.EmailField(blank=True)
    announcement = models.CharField(max_length=300, blank=True)
    newsletter_enabled = models.BooleanField(default=True)
    referral_inviter_points = models.PositiveIntegerField(default=3, validators=[MaxValueValidator(1000)])
    referral_invitee_points = models.PositiveIntegerField(default=3, validators=[MaxValueValidator(1000)])
    updated_at = models.DateTimeField(auto_now=True)


class HomepageBanner(models.Model):
    title = models.CharField(max_length=150)
    image = models.ImageField(upload_to="content/banners/")
    target_path = models.CharField(max_length=200, default="/cars")
    is_published = models.BooleanField(default=False)
    sort_order = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["sort_order", "id"]


class OrganizationCase(models.Model):
    class Status(models.TextChoices):
        NEW = "new", "جدید"
        REVIEWING = "reviewing", "در حال بررسی"
        RESOLVED = "resolved", "رسیدگی‌شده"
    requester = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    listing = models.ForeignKey("catalog.VehicleListing", on_delete=models.SET_NULL, null=True, blank=True)
    subject = models.CharField(max_length=180)
    description = models.TextField(max_length=3000)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.NEW)
    response = models.TextField(blank=True, max_length=3000)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="reviewed_org_cases")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-id"]


class OrganizationPermit(models.Model):
    """Internal register of manually reviewed documents, not official issuance."""
    business = models.ForeignKey("businesses.BusinessProfile", on_delete=models.PROTECT)
    reference = models.CharField(max_length=100, unique=True)
    issuer = models.CharField(max_length=200)
    expires_on = models.DateField(null=True, blank=True)
    status = models.CharField(max_length=16, choices=(("reviewing", "در حال بررسی"), ("recorded", "ثبت بررسی"), ("rejected", "ردشده")), default="reviewing")
    note = models.TextField(blank=True, max_length=3000)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-id"]
