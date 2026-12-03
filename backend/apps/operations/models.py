import uuid

from django.conf import settings
from django.db import models
from django.core.validators import MaxValueValidator
from django.utils import timezone


class ListingActivity(models.Model):
    listing = models.ForeignKey("catalog.VehicleListing", null=True, on_delete=models.SET_NULL)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    kind = models.CharField(max_length=12, choices=(("view", "بازدید"), ("contact", "کلیک تماس")))
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["listing", "created_at"]), models.Index(fields=["user", "-created_at"]), models.Index(fields=['created_at', 'kind'], name='activity_time_kind_idx')]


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
    listing_publication = models.ForeignKey('ListingAlertPublication', null=True, blank=True, on_delete=models.SET_NULL, related_name='notifications')
    broadcast = models.ForeignKey(NotificationBroadcast, null=True, blank=True, on_delete=models.SET_NULL)
    auction = models.ForeignKey("catalog.VehicleAuction", null=True, blank=True, on_delete=models.SET_NULL)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    title = models.CharField(max_length=250)
    body = models.TextField(blank=True, default="")
    service_event = models.ForeignKey("service_requests.ServiceRequestEvent", null=True, blank=True, on_delete=models.SET_NULL)
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-id"]
        constraints = [models.UniqueConstraint(fields=["broadcast", "user"], name="notice_broadcast_user_unique"), models.UniqueConstraint(fields=['listing_publication', 'user'], name='notice_listing_user_unique')]
        indexes = [models.Index(fields=["user", "-id"])]


class ListingAlert(models.Model):
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='listing_alerts')
    client_request_id = models.UUIDField()
    name = models.CharField(max_length=100)
    enabled = models.BooleanField(default=True)
    brand_name = models.CharField(max_length=100, blank=True)
    model_name = models.CharField(max_length=120, blank=True)
    city = models.CharField(max_length=100, blank=True)
    plate_type = models.CharField(max_length=20, blank=True)
    min_price = models.PositiveBigIntegerField(null=True, blank=True)
    max_price = models.PositiveBigIntegerField(null=True, blank=True)
    min_year = models.PositiveSmallIntegerField(null=True, blank=True)
    max_mileage = models.PositiveIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-id']
        indexes = [models.Index(fields=['user', 'enabled', '-id'])]
        constraints = [
            models.UniqueConstraint(fields=['user', 'client_request_id'], name='listing_alert_request_unique'),
            models.CheckConstraint(condition=models.Q(min_price__isnull=True) | models.Q(max_price__isnull=True) | models.Q(max_price__gte=models.F('min_price')), name='listing_alert_price_range'),
        ]


class ListingAlertPublication(models.Model):
    """Durable first-publication outbox; one notification per recipient/listing."""
    listing = models.OneToOneField('catalog.VehicleListing', on_delete=models.CASCADE)
    snapshot = models.JSONField(default=dict)
    upper_alert_id = models.PositiveBigIntegerField(default=0)
    last_user_id = models.PositiveBigIntegerField(default=0)
    completed = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)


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
    profile_completion_points = models.PositiveIntegerField(default=5, validators=[MaxValueValidator(1000)])
    auction_purchase_points = models.PositiveIntegerField(default=20, validators=[MaxValueValidator(1000)])
    auction_sale_points = models.PositiveIntegerField(default=15, validators=[MaxValueValidator(1000)])
    point_boost_cost = models.PositiveIntegerField(default=0, validators=[MaxValueValidator(1000000)])
    point_listing_credit_cost = models.PositiveIntegerField(default=0, validators=[MaxValueValidator(1000000)])
    updated_at = models.DateTimeField(auto_now=True)


class HomepageBanner(models.Model):
    is_archived = models.BooleanField(default=False, verbose_name="بایگانی شده")
    published_at = models.DateTimeField(default=timezone.now, null=True, blank=True, verbose_name="زمان انتشار")
    title = models.CharField(max_length=150)
    image_alt = models.CharField(max_length=250, blank=True, verbose_name='متن جایگزین تصویر')
    image = models.ImageField(upload_to="content/banners/", blank=True)
    video = models.FileField(upload_to="content/banners/videos/", blank=True)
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


class NewsletterCampaign(models.Model):
    request_key = models.UUIDField(unique=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    subject = models.CharField(max_length=180)
    body = models.TextField(max_length=20000)
    status = models.CharField(max_length=16, default="queued", choices=[
        ("queued", "در صف"), ("sending", "در حال ارسال"),
        ("completed", "تکمیل شده"), ("review", "تکمیل با موارد نیازمند بررسی"), ("failed", "متوقف شده"),
    ])
    upper_subscriber_id = models.PositiveBigIntegerField(default=0)
    last_subscriber_id = models.PositiveBigIntegerField(default=0)
    audience_count = models.PositiveBigIntegerField(default=0)
    last_error = models.CharField(max_length=250, blank=True)
    lease_until = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-id"]


class NewsletterDelivery(models.Model):
    campaign = models.ForeignKey(NewsletterCampaign, on_delete=models.CASCADE, related_name="deliveries")
    subscriber = models.ForeignKey(NewsletterSubscriber, on_delete=models.PROTECT)
    status = models.CharField(max_length=16, choices=[
        ("sending", "در حال ارسال"), ("sent", "پذیرفته شده توسط سرور ایمیل"),
        ("skipped", "لغو عضویت"), ("uncertain", "نتیجه نامشخص؛ ارسال مجدد خودکار ندارد"),
    ])
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["campaign", "subscriber"], name="newsletter_delivery_unique")]
        indexes = [models.Index(fields=["campaign", "status"])]

class Wallet(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    initial_credit = models.PositiveBigIntegerField(default=20_000_000)
    sandbox_credit = models.PositiveBigIntegerField(default=0)

    @property
    def total(self):
        return self.initial_credit + self.sandbox_credit


class PaymentGateway(models.Model):
    class Provider(models.TextChoices):
        PARSIAN = "parsian", "پارسیان"
        MELLAT = "mellat", "ملت"
        SAMAN = "saman", "سامان"

    provider = models.CharField(max_length=12, choices=Provider.choices, primary_key=True)
    enabled = models.BooleanField(default=False)
    priority = models.PositiveSmallIntegerField(default=10)

    class Meta:
        ordering = ("priority", "provider")

    def __str__(self):
        return self.get_provider_display()


class WalletTopUp(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "در انتظار"
        SUCCEEDED = "succeeded", "موفق"
        CANCELLED = "cancelled", "لغو شده"
        EXPIRED = "expired", "منقضی"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    wallet = models.ForeignKey(Wallet, on_delete=models.PROTECT, related_name="topups")
    gateway = models.ForeignKey(PaymentGateway, on_delete=models.PROTECT)
    amount = models.PositiveBigIntegerField()
    request_id = models.UUIDField()
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True)

    class Meta:
        ordering = ("-created_at", "-id")
        indexes = [models.Index(fields=("wallet", "-created_at"))]
        constraints = [
            models.UniqueConstraint(fields=("wallet", "request_id"), name="wallet_topup_request_uniq"),
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="wallet_topup_positive_amount"),
        ]


class AuctionDeposit(models.Model):
    wallet = models.ForeignKey(Wallet, on_delete=models.PROTECT, related_name="deposits")
    auction = models.ForeignKey("catalog.VehicleAuction", on_delete=models.PROTECT)
    amount = models.PositiveBigIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=("wallet", "auction"), name="wallet_auction_deposit_uniq"),
            models.CheckConstraint(condition=models.Q(amount__gt=0), name="wallet_deposit_positive_amount"),
        ]

from .report_models import AdminAuditEvent  # noqa: E402,F401
