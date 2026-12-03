"""Public article media; only staff may upload or browse the bounded library."""
from io import BytesIO
from pathlib import Path

from django.db.models import Q
from PIL import Image
from rest_framework import mixins, serializers
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAdminUser
from rest_framework.throttling import UserRateThrottle
from rest_framework.viewsets import GenericViewSet

from apps.content.models import ArticleImage
from apps.image_processing import InvalidImageUpload, compress_uploaded_image


class ArticleImageSerializer(serializers.ModelSerializer):
    image = serializers.FileField(write_only=True)
    url = serializers.SerializerMethodField()

    class Meta:
        model = ArticleImage
        fields = ('id', 'image', 'url', 'original_name', 'alt_text', 'width', 'height', 'size', 'created_at')
        read_only_fields = ('id', 'url', 'original_name', 'width', 'height', 'size', 'created_at')

    def get_url(self, item):
        return item.image.url

    def validate_image(self, upload):
        original_name = Path(upload.name.replace('\\', '/')).name[:180]
        try:
            processed = compress_uploaded_image(upload, max_input_bytes=5 * 1024 * 1024,
                target_bytes=500 * 1024, max_dimension=1800, preserve_transparency=True)
        except InvalidImageUpload as exc:
            raise serializers.ValidationError('تصویر معتبر JPEG، PNG یا WebP با حداکثر حجم ۵ مگابایت انتخاب کنید.') from exc
        processed.original_name = original_name
        return processed

    def create(self, data):
        upload = data['image']
        with Image.open(BytesIO(upload.read())) as image:
            data.update(width=image.width, height=image.height, size=upload.size, original_name=upload.original_name)
        upload.seek(0)
        return super().create(data)


class ArticleImagePages(PageNumberPagination):
    page_size = 20


class ArticleImageUploadThrottle(UserRateThrottle):
    scope = 'article-image-upload'
    rate = '60/hour'


class ArticleImageViewSet(mixins.ListModelMixin, mixins.CreateModelMixin, GenericViewSet):
    permission_classes = [IsAdminUser]
    serializer_class = ArticleImageSerializer
    pagination_class = ArticleImagePages
    http_method_names = ['get', 'post', 'head', 'options']

    def get_throttles(self):
        return [ArticleImageUploadThrottle()] if self.action == 'create' else []

    def get_queryset(self):
        query = self.request.query_params.get('q', '').strip()
        if len(query) > 100 or len(query.split()) > 8:
            raise serializers.ValidationError({'q': 'جست‌وجو حداکثر ۱۰۰ نویسه و ۸ واژه باشد.'})
        return ArticleImage.objects.filter(Q(original_name__icontains=query) | Q(alt_text__icontains=query)).order_by('-id')

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response
