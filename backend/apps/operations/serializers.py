from rest_framework import serializers
from django.utils import timezone
from apps.content.publication import PUBLICATION_CHOICES, publication_state
from urllib.parse import urlsplit
from apps.content.models import Article, EducationalVideo, FrequentlyAskedQuestion
from apps.catalog.models import VehicleListing
from .models import HomepageBanner, Notification, NotificationBroadcast, OrganizationCase, OrganizationPermit, SiteSettings


class UploadValidationMixin:
    def validate(self, attrs):
        attrs = super().validate(attrs)
        for key in ("image", "thumbnail", "cover_image", "social_image", "video"):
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


SEO_FIELDS = ('meta_title', 'meta_description', 'canonical_url', 'image_alt', 'robots_noindex', 'robots_nofollow', 'og_title', 'og_description', 'social_image')


class SeoEditorMixin:
    def validate_canonical_url(self, value):
        if value:
            url = urlsplit(value)
            if url.scheme not in ('http', 'https') or not url.netloc or url.username or url.password or url.fragment:
                raise serializers.ValidationError('آدرس کامل HTTP یا HTTPS بدون رمز، نام کاربری و بخش # وارد کنید.')
        return value


class PublicationRepresentation:
    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['publication_state'] = publication_state(instance)
        return data


class PublicationEditor(PublicationRepresentation, serializers.ModelSerializer):
    publication_state = serializers.ChoiceField(choices=PUBLICATION_CHOICES, required=False, write_only=True)

    def validate(self, attrs):
        attrs = super().validate(attrs)
        state = attrs.pop('publication_state', None)
        now = timezone.now()
        date = attrs.get('published_at', getattr(self.instance, 'published_at', None))
        if state is not None:
            attrs['is_archived'] = state == 'archived'
            attrs['is_published'] = state in ('published', 'scheduled')
            if state == 'scheduled':
                if date is None or date <= now:
                    raise serializers.ValidationError({'published_at': 'برای انتشار زمان‌بندی‌شده، تاریخ و ساعت آینده را انتخاب کنید.'})
                attrs['published_at'] = date
            elif state == 'published':
                # Ordinary edits preserve the original date of an already public item.
                was_public = self.instance is not None and publication_state(self.instance, now) == 'published'
                attrs['published_at'] = date if was_public and date is not None and date <= now else now
        archived = attrs.get('is_archived', getattr(self.instance, 'is_archived', False))
        if archived:
            attrs['is_published'] = False
        elif attrs.get('is_published', getattr(self.instance, 'is_published', False)) and attrs.get('published_at', getattr(self.instance, 'published_at', None)) is None:
            attrs['published_at'] = now
        return attrs


PUBLICATION_FIELDS = ('is_published', 'is_archived', 'published_at', 'publication_state')


class ArticleEditor(SeoEditorMixin, UploadValidationMixin, PublicationEditor):
    class Meta:
        model = Article
        fields = ("id", "title", "slug", "summary", "content", "category", "author", "read_time", "cover_image", *SEO_FIELDS, *PUBLICATION_FIELDS, "sort_order")


class VideoEditor(SeoEditorMixin, UploadValidationMixin, PublicationEditor):
    class Meta:
        model = EducationalVideo
        fields = ("id", "title", "slug", "description", "content", "category", "author", "duration", "thumbnail", "video", *SEO_FIELDS, *PUBLICATION_FIELDS, "sort_order")


class FAQEditor(PublicationEditor):
    class Meta:
        model = FrequentlyAskedQuestion
        fields = ("id", "question", "answer", "category", *PUBLICATION_FIELDS, "sort_order")


class ArticleAdminList(PublicationRepresentation, serializers.ModelSerializer):
    class Meta:
        model = Article
        fields = ('id', 'title', 'slug', 'category', 'author', 'is_published', 'is_archived', 'published_at', 'sort_order', 'robots_noindex')


class VideoAdminList(PublicationRepresentation, serializers.ModelSerializer):
    class Meta:
        model = EducationalVideo
        fields = ArticleAdminList.Meta.fields


class FAQAdminList(PublicationRepresentation, serializers.ModelSerializer):
    class Meta:
        model = FrequentlyAskedQuestion
        fields = ('id', 'question', 'category', 'is_published', 'is_archived', 'published_at', 'sort_order')


class BannerAdminList(PublicationRepresentation, serializers.ModelSerializer):
    has_image = serializers.SerializerMethodField()
    has_video = serializers.SerializerMethodField()

    def get_has_image(self, item):
        return bool(item.image)

    def get_has_video(self, item):
        return bool(item.video)

    class Meta:
        model = HomepageBanner
        fields = ('id', 'title', 'target_path', 'is_published', 'is_archived', 'published_at', 'sort_order', 'has_image', 'has_video')


class BannerEditor(UploadValidationMixin, PublicationEditor):
    remove_video = serializers.BooleanField(write_only=True, required=False, default=False)

    class Meta:
        model = HomepageBanner
        fields = ("id", "title", "image", "image_alt", "video", "remove_video", "target_path", *PUBLICATION_FIELDS, "sort_order")

    def validate(self, attrs):
        attrs = super().validate(attrs)
        remove_video = attrs.pop("remove_video", False)
        if remove_video and attrs.get("video"):
            raise serializers.ValidationError({"video": "برای جایگزینی ویدیو، گزینهٔ حذف ویدیوی قبلی را خاموش کنید."})
        if remove_video:
            attrs["video"] = ""
        image = attrs.get("image", getattr(self.instance, "image", None))
        video = attrs.get("video", getattr(self.instance, "video", None))
        if not image and not video:
            raise serializers.ValidationError({"image": "برای اسلاید، عکس یا ویدیو انتخاب کنید."})
        return attrs

    def validate_video(self, upload):
        if upload.size > 25 * 1024 * 1024:
            raise serializers.ValidationError("حجم ویدیوی اسلاید نباید بیشتر از ۲۵ مگابایت باشد.")
        return upload

    def validate_target_path(self, value):
        if not value.startswith("/") or value.startswith("//") or "\\" in value or any(ord(c) < 32 for c in value):
            raise serializers.ValidationError("فقط مسیر داخلی سایت مجاز است.")
        return value


class SettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = SiteSettings
        fields = (
            "site_name", "support_phone", "support_email", "announcement", "newsletter_enabled",
            "referral_inviter_points", "referral_invitee_points", "profile_completion_points",
            "point_boost_cost", "point_listing_credit_cost",
            "auction_purchase_points", "auction_sale_points",
        )


class NotificationSerializer(serializers.ModelSerializer):
    listing_id = serializers.SerializerMethodField()

    def get_listing_id(self, obj):
        publication = obj.listing_publication
        return publication.listing_id if publication and publication.listing.status == 'active' else None

    class Meta:
        model = Notification
        fields = ("id", "title", "is_read", "created_at", "auction_id", 'listing_id')
        read_only_fields = ("id", "title", "created_at", "auction_id")


class NotificationDetailSerializer(NotificationSerializer):
    service_request = serializers.SerializerMethodField()

    class Meta(NotificationSerializer.Meta):
        fields = (*NotificationSerializer.Meta.fields, "body", "service_request")
        read_only_fields = fields

    def get_service_request(self, obj):
        if not obj.service_event_id:
            return None
        item = obj.service_event.service_request
        if item.requester_id != obj.user_id:
            return None
        from apps.service_requests.serializers import ServiceRequestSerializer
        return ServiceRequestSerializer(item).data


class CaseSerializer(serializers.ModelSerializer):
    listing = serializers.PrimaryKeyRelatedField(queryset=VehicleListing.objects.filter(status="active"), required=False, allow_null=True)

    class Meta:
        model = OrganizationCase
        fields = ("id", "listing", "subject", "description", "status", "response", "created_at", "updated_at")
        read_only_fields = ("status", "response", "created_at", "updated_at")


class CaseReviewerListSerializer(CaseSerializer):
    requester_id = serializers.IntegerField(read_only=True)
    requester_name = serializers.CharField(source="requester.get_full_name", read_only=True)

    class Meta(CaseSerializer.Meta):
        fields = (*CaseSerializer.Meta.fields, "requester_id", "requester_name")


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
