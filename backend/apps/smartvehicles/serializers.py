from zoneinfo import ZoneInfo
from io import BytesIO
from PIL import Image, UnidentifiedImageError
from rest_framework import serializers
from django.utils import timezone
from .models import VehicleRecord, ServiceRecord, VehicleDocument, VehicleHistory


class VehicleSerializer(serializers.ModelSerializer):
    year = serializers.IntegerField(min_value=1300, max_value=2200)
    mileage = serializers.IntegerField(min_value=0, max_value=10000000)

    class Meta:
        model = VehicleRecord
        fields = ['id', 'brand', 'model', 'year', 'mileage', 'color', 'fuel', 'transmission', 'body_type', 'notes', 'version', 'created_at', 'updated_at']
        read_only_fields = ['id', 'version', 'created_at', 'updated_at']


class ServiceSerializer(serializers.ModelSerializer):
    mileage = serializers.IntegerField(min_value=0, max_value=10000000, allow_null=True, required=False)
    cost = serializers.IntegerField(min_value=0, max_value=1000000000000, allow_null=True, required=False)

    def validate_performed_on(self, value):
        if value > timezone.localdate(timezone=ZoneInfo('Asia/Tehran')):
            raise serializers.ValidationError('تاریخ انجام سرویس نمی‌تواند در آینده باشد.')
        return value

    class Meta:
        model = ServiceRecord
        fields = ['id', 'title', 'performed_on', 'mileage', 'cost', 'notes', 'created_at']
        read_only_fields = ['id', 'created_at']


class DocumentSerializer(serializers.ModelSerializer):
    file = serializers.FileField(write_only=True)

    def validate_file(self, value):
        if value.size > 5 * 1024 * 1024:
            raise serializers.ValidationError('حجم هر مدرک حداکثر ۵ مگابایت است.')
        data = value.read()
        value.seek(0)
        mime = None
        if data.startswith(b'%PDF-') and b'%%EOF' in data[-1024:]:
            mime = 'application/pdf'
        else:
            try:
                with Image.open(BytesIO(data)) as image:
                    if image.width * image.height > 25000000:
                        raise serializers.ValidationError('ابعاد تصویر بیش از حد مجاز است.')
                    candidate = {'JPEG': 'image/jpeg', 'PNG': 'image/png', 'WEBP': 'image/webp'}.get(image.format)
                    image.verify()
                    mime = candidate
            except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
                pass
        if not mime:
            raise serializers.ValidationError('فقط فایل معتبر PDF، JPG، PNG یا WebP پذیرفته می‌شود.')
        value.verified_content_type = mime
        return value

    class Meta:
        model = VehicleDocument
        fields = ['id', 'title', 'file', 'original_name', 'content_type', 'size', 'created_at']
        read_only_fields = ['id', 'original_name', 'content_type', 'size', 'created_at']


class HistorySerializer(serializers.ModelSerializer):
    class Meta:
        model = VehicleHistory
        fields = ['id', 'action', 'title', 'changes', 'created_at']
