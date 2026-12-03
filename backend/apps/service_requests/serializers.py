from datetime import timedelta
import re
from uuid import UUID

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from apps.accounts.models import User
from apps.accounts.services.otp import normalize_phone_number
from apps.catalog.access import can_manage_listing
from apps.catalog.models import VehicleListing
from apps.service_requests.models import (
    ListingVisitRequest,
    ServiceRequest,
    ServiceRequestEvent,
)
from apps.service_requests.services import update_service_request
from .models import ServiceReportAttachment


class ServiceRequestCreateSerializer(serializers.ModelSerializer):
    details = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=3000,
    )
    listing = serializers.PrimaryKeyRelatedField(
        queryset=VehicleListing.objects.filter(
            status=VehicleListing.Status.ACTIVE
        ),
        required=False,
        allow_null=True,
    )

    class Meta:
        model = ServiceRequest
        fields = (
            "service_type",
            "contact_name",
            "contact_phone",
            "vehicle_type",
            "details",
            "listing",
        )

    def validate_contact_name(self, value: str) -> str:
        return value.strip()

    def validate_contact_phone(self, value: str) -> str:
        return normalize_phone_number(value)

    @transaction.atomic
    def create(self, validated_data: dict) -> ServiceRequest:
        service_request = ServiceRequest.objects.create(**validated_data)
        ServiceRequestEvent.objects.create(
            service_request=service_request,
            actor=service_request.requester,
            from_status="",
            to_status=ServiceRequest.Status.NEW,
            note="Service request created.",
        )
        return service_request


class ServiceRequestTrackingInputSerializer(serializers.Serializer):
    tracking_code = serializers.CharField(max_length=36)
    contact_phone = serializers.CharField(max_length=20)

    def validate_tracking_code(self, value):
        if re.fullmatch(r"[0-9a-fA-F]{8}", value):
            return value.lower()
        try:
            return UUID(value)
        except ValueError as exc:
            raise serializers.ValidationError("کد پیگیری معتبر وارد کنید.") from exc

    def validate_contact_phone(self, value):
        try:
            return normalize_phone_number(value)
        except serializers.ValidationError as exc:
            raise serializers.ValidationError("شماره موبایل معتبر وارد کنید.") from exc


class ServiceRequestTrackingSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(source="public_id")
    service_type_label = serializers.CharField(source="get_service_type_display")
    status_label = serializers.CharField(source="get_status_display")
    report_available = serializers.BooleanField(source='has_final_report', read_only=True)
    guest_report_allowed = serializers.SerializerMethodField()

    def get_guest_report_allowed(self, obj):
        return obj.requester_id is None

    class Meta:
        model = ServiceRequest
        fields = ("id", "service_type_label", "status", "status_label", "scheduled_for", "admin_note", "created_at", "updated_at", "report_available", "guest_report_allowed")
        read_only_fields = fields


class ReportAttachmentSerializer(serializers.ModelSerializer):
    class Meta:
        model = ServiceReportAttachment
        fields = ('id', 'original_name', 'content_type', 'size', 'created_at')
        read_only_fields = fields


class GuestServiceReportSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(source='public_id')
    service_type_label = serializers.CharField(source='get_service_type_display')
    assigned_expert_name = serializers.CharField(source='assigned_expert.display_name', default='')
    report_attachments = ReportAttachmentSerializer(many=True, read_only=True)

    class Meta:
        model = ServiceRequest
        fields = ('id', 'service_type_label', 'vehicle_type', 'assigned_expert_name', 'expert_note', 'admin_note', 'completed_at', 'created_at', 'report_attachments')
        read_only_fields = fields


class ServiceRequestSerializer(serializers.ModelSerializer):
    report_attachments = ReportAttachmentSerializer(many=True, read_only=True)
    id = serializers.UUIDField(source="public_id", read_only=True)
    service_type_label = serializers.CharField(
        source="get_service_type_display",
        read_only=True,
    )
    status_label = serializers.CharField(
        source="get_status_display",
        read_only=True,
    )
    priority_label = serializers.CharField(
        source="get_priority_display",
        read_only=True,
    )
    requester_name = serializers.SerializerMethodField()
    assigned_expert_name = serializers.SerializerMethodField()
    listing_title = serializers.SerializerMethodField()

    class Meta:
        model = ServiceRequest
        fields = (
            "id",
            "service_type",
            "service_type_label",
            "contact_name",
            "contact_phone",
            "vehicle_type",
            "details",
            "listing",
            "listing_title",
            "requester_name",
            "assigned_expert",
            "assigned_expert_name",
            "status",
            "status_label",
            "priority",
            "priority_label",
            "scheduled_for",
            "admin_note",
            "expert_note",
            "report_attachments",
            "completed_at",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_requester_name(self, obj: ServiceRequest) -> str:
        return obj.requester.display_name if obj.requester else obj.contact_name

    def get_assigned_expert_name(self, obj: ServiceRequest) -> str:
        return obj.assigned_expert.display_name if obj.assigned_expert else ""

    def get_listing_title(self, obj: ServiceRequest) -> str:
        return str(obj.listing) if obj.listing else ""


class AdminServiceRequestUpdateSerializer(serializers.ModelSerializer):
    assigned_expert = serializers.PrimaryKeyRelatedField(
        queryset=User.objects.filter(role=User.Role.EXPERT, is_active=True),
        required=False,
        allow_null=True,
    )
    admin_note = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=3000,
    )

    class Meta:
        model = ServiceRequest
        fields = (
            "status",
            "priority",
            "assigned_expert",
            "scheduled_for",
            "admin_note",
        )

    def update(
        self,
        instance: ServiceRequest,
        validated_data: dict,
    ) -> ServiceRequest:
        return update_service_request(
            request_id=instance.pk,
            changes=validated_data,
            actor=self.context["request"].user,
        )


class ExpertServiceRequestUpdateSerializer(serializers.ModelSerializer):
    files = serializers.ListField(child=serializers.FileField(), max_length=5, required=False, write_only=True)
    status = serializers.ChoiceField(
        choices=(
            ServiceRequest.Status.IN_PROGRESS,
            ServiceRequest.Status.COMPLETED,
        ),
    )
    expert_note = serializers.CharField(
        required=False,
        allow_blank=True,
        max_length=5000,
    )

    class Meta:
        model = ServiceRequest
        fields = ("status", "expert_note", "files")

    def validate(self, attrs):
        if attrs.get('files'):
            if attrs.get('status') != ServiceRequest.Status.COMPLETED:
                raise serializers.ValidationError({'files': 'پیوست همراه گزارش نهایی ثبت می‌شود.'})
            from apps.smartvehicles.serializers import DocumentSerializer
            for file in attrs['files']:
                DocumentSerializer().validate_file(file)
        if attrs.get("status") == ServiceRequest.Status.COMPLETED:
            note = attrs.get("expert_note", self.instance.expert_note).strip()
            if not note:
                raise serializers.ValidationError({"expert_note": "گزارش کارشناسی را پیش از تکمیل مأموریت وارد کنید."})
        return attrs

    def update(
        self,
        instance: ServiceRequest,
        validated_data: dict,
    ) -> ServiceRequest:
        files = validated_data.pop('files', [])
        stored = []
        try:
            with transaction.atomic():
                locked = ServiceRequest.objects.select_for_update().get(pk=instance.pk)
                if files and (locked.status != ServiceRequest.Status.IN_PROGRESS or locked.report_attachments.exists()):
                    raise serializers.ValidationError({'files': 'گزارش نهایی قبلاً ثبت شده یا مأموریت در حال انجام نیست.'})
                updated = update_service_request(request_id=instance.pk, changes=validated_data, actor=self.context['request'].user)
                for file in files:
                    attachment = ServiceReportAttachment(service_request=updated,
                        original_name=re.sub(r'[\x00-\x1f\x7f]', '', file.name.replace('\\', '/').split('/')[-1])[:180] or 'report',
                        content_type=file.verified_content_type, size=file.size)
                    attachment.file.save(file.name, file, save=False)
                    stored.append(attachment.file)
                    attachment.save()
                return updated
        except Exception:
            for file in stored:
                file.delete(save=False)
            raise


class ExpertOptionSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source="display_name", read_only=True)

    class Meta:
        model = User
        fields = ("id", "name", "phone_number")
        read_only_fields = fields


VISIT_HOURS = (9, 10, 11, 13, 14, 15, 16, 17)


class ListingVisitRequestCreateSerializer(serializers.ModelSerializer):
    listing = serializers.PrimaryKeyRelatedField(
        queryset=VehicleListing.objects.filter(status=VehicleListing.Status.ACTIVE)
    )

    class Meta:
        model = ListingVisitRequest
        fields = (
            "listing",
            "contact_name",
            "contact_phone",
            "scheduled_for",
            "requester_note",
        )

    def validate_contact_name(self, value: str) -> str:
        value = value.strip()
        if len(value) < 3:
            raise serializers.ValidationError("نام و نام خانوادگی را کامل وارد کنید.")
        return value

    def validate_contact_phone(self, value: str) -> str:
        return normalize_phone_number(value)

    def validate_scheduled_for(self, value):
        now = timezone.now()
        if value <= now:
            raise serializers.ValidationError("زمان بازدید باید در آینده باشد.")
        local_value = timezone.localtime(value)
        if local_value.date() > timezone.localdate() + timedelta(days=60):
            raise serializers.ValidationError("زمان بازدید حداکثر تا ۶۰ روز آینده قابل انتخاب است.")
        if local_value.weekday() == 4:
            raise serializers.ValidationError("ثبت بازدید در روز جمعه امکان‌پذیر نیست.")
        if local_value.hour not in VISIT_HOURS or local_value.minute != 0 or local_value.second != 0 or local_value.microsecond != 0:
            raise serializers.ValidationError("بازه زمانی انتخاب‌شده معتبر نیست.")
        return value

    def validate(self, attrs: dict) -> dict:
        listing = attrs["listing"]
        request = self.context["request"]
        if can_manage_listing(request.user, listing, allow_staff=False):
            raise serializers.ValidationError("برای آگهی خودتان نمی‌توانید درخواست بازدید ثبت کنید.")
        if ListingVisitRequest.objects.filter(
            listing=listing,
            scheduled_for=attrs["scheduled_for"],
            status__in=(
                ListingVisitRequest.Status.PENDING,
                ListingVisitRequest.Status.CONFIRMED,
            ),
        ).exists():
            raise serializers.ValidationError({"scheduled_for": "این ساعت قبلاً رزرو شده است."})
        return attrs


    @transaction.atomic
    def create(self, validated_data):
        listing = VehicleListing.objects.select_for_update().get(pk=validated_data["listing"].pk)
        if listing.status != VehicleListing.Status.ACTIVE:
            raise serializers.ValidationError({"listing": "این آگهی دیگر فعال نیست."})
        return ListingVisitRequest.objects.create(**validated_data)


class ListingVisitRequestSerializer(serializers.ModelSerializer):
    id = serializers.UUIDField(source="public_id", read_only=True)
    listing_id = serializers.IntegerField(source="listing.id", read_only=True)
    listing_title = serializers.SerializerMethodField()
    listing_city = serializers.CharField(source="listing.city", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = ListingVisitRequest
        fields = (
            "id",
            "listing_id",
            "listing_title",
            "listing_city",
            "contact_name",
            "contact_phone",
            "scheduled_for",
            "requester_note",
            "owner_note",
            "status",
            "status_label",
            "responded_at",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_listing_title(self, obj: ListingVisitRequest) -> str:
        return f"{obj.listing.brand_name} {obj.listing.model_name} {obj.listing.trim_name}".strip()


class ListingVisitRequestOwnerUpdateSerializer(serializers.ModelSerializer):
    status = serializers.ChoiceField(
        choices=(
            ListingVisitRequest.Status.CONFIRMED,
            ListingVisitRequest.Status.REJECTED,
            ListingVisitRequest.Status.CANCELLED,
            ListingVisitRequest.Status.COMPLETED,
        )
    )
    owner_note = serializers.CharField(required=False, allow_blank=True, max_length=1000)

    class Meta:
        model = ListingVisitRequest
        fields = ("status", "owner_note")

    def validate_status(self, value: str) -> str:
        transitions = {
            ListingVisitRequest.Status.PENDING: {
                ListingVisitRequest.Status.CONFIRMED,
                ListingVisitRequest.Status.REJECTED,
                ListingVisitRequest.Status.CANCELLED,
            },
            ListingVisitRequest.Status.CONFIRMED: {
                ListingVisitRequest.Status.COMPLETED,
                ListingVisitRequest.Status.CANCELLED,
            },
        }
        if value not in transitions.get(self.instance.status, set()):
            raise serializers.ValidationError("تغییر وضعیت درخواست در این مرحله مجاز نیست.")
        if value == ListingVisitRequest.Status.CONFIRMED and self.instance.scheduled_for <= timezone.now():
            raise serializers.ValidationError("زمان این نوبت گذشته است؛ درخواست جدید ثبت شود.")
        if value == ListingVisitRequest.Status.COMPLETED and self.instance.scheduled_for > timezone.now():
            raise serializers.ValidationError("زمان بازدید هنوز نرسیده است.")
        return value

    def validate(self, attrs: dict) -> dict:
        if (
            attrs.get("status") == ListingVisitRequest.Status.REJECTED
            and not attrs.get("owner_note", "").strip()
        ):
            raise serializers.ValidationError(
                {"owner_note": "برای رد درخواست، علت را وارد کنید."}
            )
        return attrs

    def update(self, instance: ListingVisitRequest, validated_data: dict) -> ListingVisitRequest:
        instance.status = validated_data.get("status", instance.status)
        instance.owner_note = validated_data.get("owner_note", instance.owner_note).strip()
        if instance.status in {
            ListingVisitRequest.Status.CONFIRMED,
            ListingVisitRequest.Status.REJECTED,
        }:
            instance.responded_at = timezone.now()
        instance.save(update_fields=("status", "owner_note", "responded_at", "updated_at"))
        return instance
