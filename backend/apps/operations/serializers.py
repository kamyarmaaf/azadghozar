from rest_framework import serializers
from apps.content.models import Article, EducationalVideo, FrequentlyAskedQuestion
from apps.catalog.models import VehicleListing
from .models import HomepageBanner, Notification, NotificationBroadcast, OrganizationCase, OrganizationPermit, SiteSettings


class UploadValidationMixin:
    def validate(self, attrs):
        attrs = super().validate(attrs)
        for key in ("image", "thumbnail", "cover_image", "video"):
            upload = attrs.get(key)
            if upload and upload.size > (150 if key == "video" else 10) * 1024 * 1024:
                raise serializers.ValidationError({key: "حجم فایل بیش از حد مجاز است."})
            if key == "video" and upload:
                extension = upload.name.lower().rsplit(".", 1)[-1]
                if extension not in {"mp4", "webm"}:
                    raise serializers.ValidationError({key: "فقط ویدیوی MP4 یا WebM مجاز است."})
                header = upload.read(32)
                upload.seek(0)
                valid_header = header[4:8] == b"ftyp" if extension == "mp4" else header[:4] == b"\x1a\x45\xdf\xa3"
                if not valid_header:
                    raise serializers.ValidationError({key: "ساختار فایل با قالب ویدیوی انتخاب‌شده سازگار نیست."})
        return attrs


class ArticleEditor(UploadValidationMixin, serializers.ModelSerializer):
    class Meta:
        model = Article
        fields = ("id", "title", "slug", "summary", "content", "category", "author", "read_time", "cover_image", "meta_title", "meta_description", "is_published", "sort_order")


class VideoEditor(UploadValidationMixin, serializers.ModelSerializer):
    class Meta:
        model = EducationalVideo
        fields = ("id", "title", "slug", "description", "content", "category", "author", "duration", "thumbnail", "video", "is_published", "sort_order")


class FAQEditor(serializers.ModelSerializer):
    class Meta:
        model = FrequentlyAskedQuestion
        fields = ("id", "question", "answer", "category", "is_published", "sort_order")


class BannerEditor(UploadValidationMixin, serializers.ModelSerializer):
    class Meta:
        model = HomepageBanner
        fields = ("id", "title", "image", "target_path", "is_published", "sort_order")

    def validate_target_path(self, value):
        if not value.startswith("/") or value.startswith("//") or "\\" in value or any(ord(c) < 32 for c in value):
            raise serializers.ValidationError("فقط مسیر داخلی سایت مجاز است.")
        return value


class SettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = SiteSettings
        fields = ("site_name", "support_phone", "support_email", "announcement", "newsletter_enabled", "referral_inviter_points", "referral_invitee_points")


class NotificationSerializer(serializers.ModelSerializer):
    class Meta:
        model = Notification
        fields = ("id", "title", "is_read", "created_at")
        read_only_fields = ("id", "title", "created_at")


class CaseSerializer(serializers.ModelSerializer):
    listing = serializers.PrimaryKeyRelatedField(queryset=VehicleListing.objects.filter(status="active"), required=False, allow_null=True)

    class Meta:
        model = OrganizationCase
        fields = ("id", "listing", "subject", "description", "status", "response", "created_at", "updated_at")
        read_only_fields = ("status", "response", "created_at", "updated_at")


class CaseReviewSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrganizationCase
        fields = ("status", "response")

    def validate(self, attrs):
        if attrs.get("status") == "resolved" and not attrs.get("response", self.instance.response).strip():
            raise serializers.ValidationError({"response": "نتیجه رسیدگی را وارد کنید."})
        return attrs


class PermitSerializer(serializers.ModelSerializer):
    business_name = serializers.CharField(source="business.name", read_only=True)

    class Meta:
        model = OrganizationPermit
        fields = ("id", "business", "business_name", "reference", "issuer", "expires_on", "status", "note", "updated_at")
        read_only_fields = ("updated_at",)

    def validate(self, attrs):
        if attrs.get("status") == "rejected" and not attrs.get("note", self.instance.note if self.instance else "").strip():
            raise serializers.ValidationError({"note": "علت رد را وارد کنید."})
        return attrs


class BroadcastCreateSerializer(serializers.Serializer):
    request_key = serializers.UUIDField()
    title = serializers.CharField(max_length=250, trim_whitespace=True, allow_blank=False)


class BroadcastSerializer(serializers.ModelSerializer):
    status_label = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = NotificationBroadcast
        fields = ("id", "request_key", "title", "status", "status_label", "audience_count", "delivered_count", "last_error", "created_at")
        read_only_fields = fields
