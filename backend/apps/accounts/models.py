import secrets
from pathlib import Path
from uuid import uuid4

from django.contrib.auth.models import AbstractUser
from django.db import models
from django.db.models import Q
from django.db.models.functions import Trim, Upper
from django.utils.crypto import salted_hmac


REFERRAL_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def generate_referral_code() -> str:
    """Return a short, URL-safe code; database uniqueness is the final guard."""

    random_part = "".join(
        secrets.choice(REFERRAL_ALPHABET)
        for _ in range(8)
    )
    return f"AZ-{random_part}"


def business_logo_upload_to(instance, filename: str) -> str:
    suffix = Path(filename).suffix.lower()
    return f"businesses/{instance.pk}/logo/{uuid4().hex}{suffix}"


def business_cover_upload_to(instance, filename: str) -> str:
    suffix = Path(filename).suffix.lower()
    return f"businesses/{instance.pk}/cover/{uuid4().hex}{suffix}"


def profile_photo_upload_to(instance, filename: str) -> str:
    return f"users/{instance.pk}/profile/{uuid4().hex}.webp"


class User(AbstractUser):
    access_revision = models.PositiveIntegerField(default=0, editable=False)
    class Role(models.TextChoices):
        BUYER = "buyer", "خریدار"
        SELLER = "seller", "فروشنده شخصی"
        GALLERY = "gallery", "نمایشگاه‌دار"
        AGENCY = "agency", "نمایندگی"
        EXPERT = "expert", "کارشناس خودرو"
        ADMIN = "admin", "مدیر سامانه"
        ORG = "org", "مدیریت سازمان منطقه آزاد"
        FREE_ZONE_SUPERVISOR = (
            "free_zone_supervisor",
            "پنل نظارت منطقه آزاد",
        )
        SMART_ID_OPERATOR = (
            "smart_id_operator",
            "اپراتور شناسنامه هوشمند",
        )

    PUBLIC_SIGNUP_ROLES = {
        Role.BUYER,
        Role.SELLER,
        Role.GALLERY,
        Role.AGENCY,
    }

    class PreferredContactMethod(models.TextChoices):
        PHONE = "phone", "تماس تلفنی"
        CHAT = "chat", "پیام در آزادگذر"
        BOTH = "both", "تماس و پیام"

    role = models.CharField(
        max_length=32,
        choices=Role.choices,
        null=True,
        blank=True,
        verbose_name="نقش",
    )

    phone_number = models.CharField(
        max_length=16,
        unique=True,
        null=True,
        blank=True,
        verbose_name="Phone number",
    )

    is_phone_verified = models.BooleanField(
        default=False,
        verbose_name="Phone verified",
    )

    referral_code = models.CharField(
        max_length=16,
        unique=True,
        default=generate_referral_code,
        editable=False,
        verbose_name="کد دعوت",
    )

    referred_by = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="referred_users",
        verbose_name="دعوت‌شده توسط",
    )

    referral_credit = models.PositiveBigIntegerField(
        default=0,
        verbose_name="اعتبار قابل استفاده",
    )

    referral_earnings = models.PositiveBigIntegerField(
        default=0,
        verbose_name="مجموع پاداش دعوت",
    )

    terms_accepted_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="زمان پذیرش قوانین",
    )

    profile_completed_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="زمان تکمیل پروفایل",
    )

    province = models.CharField(
        max_length=64,
        blank=True,
        verbose_name="استان",
    )

    city = models.CharField(
        max_length=64,
        blank=True,
        verbose_name="شهر",
    )

    address = models.TextField(
        blank=True,
        verbose_name="آدرس",
    )

    preferred_contact_method = models.CharField(
        max_length=16,
        choices=PreferredContactMethod.choices,
        default=PreferredContactMethod.BOTH,
        verbose_name="روش تماس ترجیحی",
    )

    profile_photo = models.ImageField(
        upload_to=profile_photo_upload_to,
        blank=True,
        verbose_name="عکس پروفایل شخصی",
    )

    business_name = models.CharField(
        max_length=200,
        blank=True,
        verbose_name="نام کسب‌وکار",
    )

    business_phone = models.CharField(
        max_length=20,
        blank=True,
        verbose_name="تلفن ثابت کسب‌وکار",
    )

    business_description = models.TextField(
        blank=True,
        verbose_name="معرفی کسب‌وکار",
    )

    business_logo = models.ImageField(
        upload_to=business_logo_upload_to,
        blank=True,
        verbose_name="لوگوی کسب‌وکار",
    )

    business_cover = models.ImageField(
        upload_to=business_cover_upload_to,
        blank=True,
        verbose_name="تصویر کاور کسب‌وکار",
    )

    class Meta:
        verbose_name = "user"
        verbose_name_plural = "users"
        constraints = [
            models.CheckConstraint(
                condition=Q(referral_code=Upper(Trim("referral_code"))) & ~Q(referral_code=""),
                name="account_referral_code_canonical",
            ),
        ]
        indexes = [
            models.Index(
                fields=("role", "is_active", "id"),
                name="account_role_active_idx",
            )
        ]

    @property
    def display_name(self) -> str:
        return (
            self.get_full_name().strip()
            or self.phone_number
            or self.username
        )

    def save(self, *args, **kwargs) -> None:
        if self.is_superuser and not self.role:
            self.role = self.Role.ADMIN
            update_fields = kwargs.get("update_fields")
            if update_fields is not None:
                kwargs["update_fields"] = {
                    *update_fields,
                    "role",
                }
        super().save(*args, **kwargs)

    def _get_session_auth_hash(self, secret=None):
        original = super()._get_session_auth_hash(secret=secret)
        if self.access_revision == 0:
            return original
        return salted_hmac('accounts.User.access_revision', f'{original}:{self.access_revision}', secret=secret, algorithm='sha256').hexdigest()

    def __str__(self) -> str:
        return self.display_name


class OtpChallenge(models.Model):
    class Purpose(models.TextChoices):
        SIGNUP = "signup", "ثبت‌نام"
        LOGIN = "login", "ورود"
        PASSWORD_RESET = "password_reset", "بازیابی رمز"
        SERVICE_REPORT = "service_report", "دریافت گزارش خدمات"
        PHONE_CHANGE_CURRENT = "phone_change_current", "تأیید شماره فعلی"
        PHONE_CHANGE_NEW = "phone_change_new", "تأیید شماره جدید"
        PRIVACY_REQUEST = "privacy_request", "تأیید درخواست اطلاعات حساب"

    phone_number = models.CharField(max_length=16)
    purpose = models.CharField(
        max_length=20,
        choices=Purpose.choices,
    )
    code_hash = models.CharField(max_length=64)
    metadata = models.JSONField(default=dict, blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    expires_at = models.DateTimeField()
    cooldown_until = models.DateTimeField()
    request_window_started_at = models.DateTimeField()
    request_count = models.PositiveSmallIntegerField(default=1)
    consumed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("phone_number", "purpose"),
                name="acct_otp_phone_purpose_uniq",
            ),
        ]
        indexes = [
            models.Index(
                fields=("expires_at",),
                name="acct_otp_expiry_idx",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.phone_number} ({self.purpose})"


class Referral(models.Model):
    class RewardType(models.TextChoices):
        POINTS = "points", "امتیاز"
        CREDIT = "credit", "اعتبار"
        DISCOUNT = "discount", "تخفیف"
        GIFT = "gift", "هدیه"

    referrer = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="referral_rewards",
        verbose_name="دعوت‌کننده",
    )
    referee = models.OneToOneField(
        User,
        on_delete=models.CASCADE,
        related_name="referral_origin",
        verbose_name="کاربر دعوت‌شده",
    )
    code = models.CharField(
        max_length=16,
        verbose_name="کد استفاده‌شده",
    )
    reward_type = models.CharField(
        max_length=16,
        choices=RewardType.choices,
        default=RewardType.CREDIT,
        verbose_name="نوع پاداش",
    )
    reward_value = models.PositiveBigIntegerField(
        default=500_000,
        verbose_name="مبلغ پاداش",
    )
    reward_claimed = models.BooleanField(
        default=False,
        verbose_name="دریافت‌شده",
    )
    claimed_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="زمان دریافت",
    )
    created_at = models.DateTimeField(
        auto_now_add=True,
        verbose_name="زمان ایجاد",
    )

    class Meta:
        ordering = ("-created_at", "-id")
        indexes = [
            models.Index(
                fields=("referrer", "reward_claimed"),
                name="account_referral_claim_idx",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.referrer} -> {self.referee}"


class RoleChangeRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "در انتظار بررسی"
        APPROVED = "approved", "تأییدشده"
        REJECTED = "rejected", "ردشده"

    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="role_change_requests",
        verbose_name="کاربر",
    )
    from_role = models.CharField(
        max_length=32,
        choices=User.Role.choices,
        verbose_name="نقش فعلی",
    )
    to_role = models.CharField(
        max_length=32,
        choices=User.Role.choices,
        verbose_name="نقش درخواستی",
    )
    reason = models.TextField(verbose_name="دلیل درخواست")
    status = models.CharField(
        max_length=16,
        choices=Status.choices,
        default=Status.PENDING,
        verbose_name="وضعیت",
    )
    admin_note = models.TextField(
        blank=True,
        verbose_name="یادداشت مدیر",
    )
    reviewed_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reviewed_role_changes",
        verbose_name="بررسی‌شده توسط",
    )
    reviewed_at = models.DateTimeField(
        null=True,
        blank=True,
        verbose_name="زمان بررسی",
    )
    created_at = models.DateTimeField(
        auto_now_add=True,
        verbose_name="زمان ایجاد",
    )
    updated_at = models.DateTimeField(
        auto_now=True,
        verbose_name="زمان به‌روزرسانی",
    )

    class Meta:
        ordering = ("-created_at", "-id")
        constraints = [
            models.UniqueConstraint(
                fields=("user",),
                condition=Q(status="pending"),
                name="account_one_pending_role",
            ),
        ]
        indexes = [
            models.Index(
                fields=("status", "created_at"),
                name="account_role_status_idx",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.user}: {self.from_role} -> {self.to_role}"


class ReferralPointEntry(models.Model):
    class Reason(models.TextChoices):
        INVITER = "inviter", "دعوت موفق"
        INVITEE = "invitee", "ثبت‌نام با کد دعوت"
        PROFILE = "profile", "تکمیل پروفایل"
        AUCTION_PURCHASE = "auction_purchase", "خرید تأییدشده در مزایده"
        AUCTION_SALE = "auction_sale", "فروش تأییدشده در مزایده"

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="referral_points")
    referral = models.ForeignKey(Referral, on_delete=models.PROTECT, related_name="point_entries", null=True, blank=True)
    auction_result = models.ForeignKey("catalog.AuctionResult", on_delete=models.PROTECT, related_name="point_entries", null=True, blank=True)
    reason = models.CharField(max_length=16, choices=Reason.choices)
    points = models.PositiveIntegerField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("-id",)
        constraints = [
            models.UniqueConstraint(fields=("user", "referral", "reason"), name="unique_referral_point_award"),
            models.UniqueConstraint(fields=("auction_result", "reason"), name="unique_auction_point_award"),
            models.UniqueConstraint(fields=("user",), condition=Q(reason="profile"), name="unique_profile_point_award"),
            models.CheckConstraint(
                condition=(
                    Q(reason__in=("inviter", "invitee"), referral__isnull=False, auction_result__isnull=True)
                    | Q(reason="profile", referral__isnull=True, auction_result__isnull=True)
                    | Q(reason__in=("auction_purchase", "auction_sale"), referral__isnull=True, auction_result__isnull=False)
                ),
                name="account_point_award_source",
            ),
        ]
        indexes = [models.Index(fields=("user", "-id"), name="account_point_history_idx")]


class PointRedemption(models.Model):
    class Kind(models.TextChoices):
        BOOST = 'boost', 'یک بوست آگهی'
        LISTING_CREDIT = 'listing_credit', 'یک اعتبار اضافه ثبت آگهی'

    id = models.BigAutoField(primary_key=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='point_redemptions')
    request_id = models.UUIDField()
    kind = models.CharField(max_length=20, choices=Kind.choices)
    cost = models.PositiveIntegerField()
    listing = models.ForeignKey('catalog.VehicleListing', null=True, blank=True, on_delete=models.SET_NULL)
    listing_label = models.CharField(max_length=250, blank=True)
    target_listing_id = models.PositiveBigIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-id']
        indexes = [models.Index(fields=['user', '-id'], name='point_redemption_user_idx')]
        constraints = [models.UniqueConstraint(fields=['user', 'request_id'], name='point_redemption_request_unique'),
            models.CheckConstraint(condition=Q(cost__gt=0), name='point_redemption_cost_positive')]


class PointListingCredit(models.Model):
    """A personal, non-transferable extra listing; requires an active base plan."""
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='point_listing_credits')
    redemption = models.OneToOneField(PointRedemption, on_delete=models.CASCADE, related_name='credit')
    listing = models.OneToOneField('catalog.VehicleListing', null=True, blank=True, on_delete=models.SET_NULL, related_name='point_credit')
    consumed = models.BooleanField(default=False)
    free_period = models.ForeignKey('catalog.FreeListingPeriod', null=True, blank=True, on_delete=models.SET_NULL)
    gallery_cycle = models.ForeignKey('businesses.GalleryCycle', null=True, blank=True, on_delete=models.SET_NULL)

    class Meta:
        indexes = [models.Index(fields=['user', 'consumed'], name='point_credit_user_idx')]


class AuthSession(models.Model):
    """One login's JWT family; never persist the raw access/refresh tokens."""
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='auth_sessions')
    refresh_jti = models.CharField(max_length=255, unique=True, editable=False)
    auth_hash = models.CharField(max_length=64, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(db_index=True)
    revoked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=['user', 'revoked_at'], name='auth_session_user_state')]


class PhoneNumberChange(models.Model):
    """A short-lived, account/session-bound phone change; never stores plain OTPs."""
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='phone_number_changes')
    session = models.ForeignKey(AuthSession, on_delete=models.CASCADE, related_name='phone_number_changes')
    old_phone = models.CharField(max_length=16, blank=True)
    new_phone = models.CharField(max_length=16)
    current_verified_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    cancelled_at = models.DateTimeField(null=True, blank=True)
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=['user', '-created_at'], name='phone_change_user_created')]


class PrivacyRequest(models.Model):
    class Kind(models.TextChoices):
        EXPORT = 'export', 'دریافت اطلاعات شخصی'
        DELETION = 'deletion', 'درخواست حذف حساب'

    class Status(models.TextChoices):
        VERIFYING = 'verifying', 'منتظر تأیید شماره'
        PENDING = 'pending', 'ثبت‌شده'
        REVIEWING = 'reviewing', 'در حال بررسی'
        APPROVED = 'approved', 'تأیید درخواست؛ منتظر اجرای حذف'
        REJECTED = 'rejected', 'ردشده'
        CANCELLED = 'cancelled', 'لغوشده'
        READY = 'ready', 'آماده دریافت'
        EXPIRED = 'expired', 'منقضی‌شده'

    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name='privacy_requests')
    session = models.ForeignKey(AuthSession, on_delete=models.SET_NULL, null=True)
    client_request_id = models.UUIDField()
    kind = models.CharField(max_length=12, choices=Kind.choices)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.VERIFYING)
    phone_number = models.CharField(max_length=16)
    reason = models.TextField(max_length=1000, blank=True)
    reply = models.TextField(max_length=2000, blank=True)
    expires_at = models.DateTimeField()
    verified_at = models.DateTimeField(null=True, blank=True)
    downloaded_at = models.DateTimeField(null=True, blank=True)
    reviewed_by = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, related_name='+')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['user', '-created_at', '-id'], name='privacy_user_feed_idx'), models.Index(fields=['kind', 'status', '-created_at'], name='privacy_queue_idx')]
        constraints = [models.UniqueConstraint(fields=['user', 'client_request_id'], name='privacy_request_replay_unique'), models.UniqueConstraint(fields=['user'], condition=Q(kind='deletion', status__in=['verifying', 'pending', 'reviewing', 'approved']), name='privacy_one_open_deletion')]


class PrivacyRequestEvent(models.Model):
    request = models.ForeignKey(PrivacyRequest, on_delete=models.CASCADE, related_name='events')
    status = models.CharField(max_length=12, choices=PrivacyRequest.Status.choices)
    message = models.TextField(max_length=2000, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['id']
