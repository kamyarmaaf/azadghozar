from pathlib import Path
from uuid import UUID
from django.contrib.auth import get_user_model
from django.db import transaction
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError, PermissionDenied
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from .models import VehicleRecord, ServiceRecord, VehicleDocument, VehicleHistory
from .serializers import VehicleSerializer, ServiceSerializer, DocumentSerializer, HistorySerializer
from .storage import private_storage
from .creation_requests import creation_fingerprint, require_matching_creation

UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'


def request_key(request):
    try:
        return UUID(request.headers.get('Idempotency-Key', ''))
    except (ValueError, TypeError):
        raise ValidationError({'detail': 'شناسه درخواست معتبر نیست؛ صفحه را دوباره باز کنید.'})


def history(vehicle, action, title, changes=None):
    VehicleHistory.objects.create(vehicle=vehicle, action=action, title=title, changes=changes or {})
    VehicleRecord.objects.filter(pk=vehicle.pk).update(updated_at=timezone.now())


class PrivatePagination(PageNumberPagination):
    page_size = 12


class VehicleViewSet(viewsets.ModelViewSet):
    lookup_value_regex = UUID_PATTERN
    serializer_class = VehicleSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = PrivatePagination
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        # Staff/operator roles do not grant access to a customer's private file.
        return VehicleRecord.objects.filter(owner=self.request.user)

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        response['X-Content-Type-Options'] = 'nosniff'
        return response

    def locked_vehicle(self):
        return get_object_or_404(self.get_queryset().select_for_update(), pk=self.kwargs['pk'])

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        # Per-owner lock bounds quota and serializes retries from multiple tabs.
        get_user_model().objects.select_for_update().get(pk=request.user.pk)
        key = request_key(request)
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        fingerprint = creation_fingerprint(serializer.validated_data)
        prior = self.get_queryset().filter(request_id=key).first()
        if prior:
            require_matching_creation(prior, fingerprint)
            return Response(self.get_serializer(prior).data)
        if self.get_queryset().count() >= 20:
            raise PermissionDenied('حداکثر ۲۰ خودرو در گاراژ شخصی قابل ثبت است.')
        vehicle = serializer.save(owner=request.user, request_id=key, creation_fingerprint=fingerprint)
        history(vehicle, 'vehicle_created', 'پرونده خودرو ایجاد شد')
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @transaction.atomic
    def partial_update(self, request, *args, **kwargs):
        vehicle = self.locked_vehicle()
        if request.data.get('version') != vehicle.version:
            return Response({'detail': 'این پرونده تغییر کرده است؛ نسخهٔ تازه را دریافت کنید و تغییراتتان را دوباره بررسی کنید.', 'code': 'vehicle_version_conflict'}, status=409)
        serializer = self.get_serializer(vehicle, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        changes = {field: {'before': getattr(vehicle, field), 'after': value}
                   for field, value in serializer.validated_data.items() if getattr(vehicle, field) != value}
        if changes:
            serializer.save(version=vehicle.version + 1)
            history(vehicle, 'vehicle_updated', 'مشخصات خودرو ویرایش شد', changes)
        return Response(serializer.data)

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        vehicle = self.locked_vehicle()
        # Deleting the complete private file is intentional; no permanent PII log.
        vehicle.delete()
        return Response(status=204)

    def page(self, queryset, serializer):
        return self.get_paginated_response(serializer(self.paginate_queryset(queryset), many=True).data)

    @action(detail=True, methods=['get', 'post'])
    def services(self, request, pk=None):
        if request.method == 'GET':
            return self.page(self.get_object().services.all(), ServiceSerializer)
        with transaction.atomic():
            vehicle = self.locked_vehicle()
            key = request_key(request)
            prior = vehicle.services.filter(request_id=key).first()
            if prior:
                return Response(ServiceSerializer(prior).data)
            serializer = ServiceSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            service = serializer.save(vehicle=vehicle, request_id=key)
            history(vehicle, 'service_created', 'سابقه خدمات ثبت شد', {'title': service.title, 'performed_on': str(service.performed_on)})
            return Response(serializer.data, status=201)

    @action(detail=True, methods=['patch', 'delete'], url_path=f'services/(?P<service_id>{UUID_PATTERN})')
    @transaction.atomic
    def service(self, request, pk=None, service_id=None):
        vehicle = self.locked_vehicle()
        service = get_object_or_404(vehicle.services, pk=service_id)
        if request.method == 'DELETE':
            history(vehicle, 'service_deleted', 'سابقه خدمات حذف شد', {'title': service.title})
            service.delete()
            return Response(status=204)
        serializer = ServiceSerializer(service, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        changes = {field: {'before': str(getattr(service, field)), 'after': str(value)}
                   for field, value in serializer.validated_data.items() if getattr(service, field) != value}
        serializer.save()
        if changes:
            history(vehicle, 'service_updated', 'سابقه خدمات ویرایش شد', changes)
        return Response(serializer.data)

    @action(detail=True, methods=['get', 'post'])
    def documents(self, request, pk=None):
        if request.method == 'GET':
            return self.page(self.get_object().documents.all(), DocumentSerializer)
        # Lock owner before vehicle, shared across upload/create quota checks.
        with transaction.atomic():
            get_user_model().objects.select_for_update().get(pk=request.user.pk)
            vehicle = self.locked_vehicle()
            key = request_key(request)
            prior = vehicle.documents.filter(request_id=key).first()
            if prior:
                return Response(DocumentSerializer(prior).data)
            if vehicle.documents.count() >= 30 or VehicleDocument.objects.filter(vehicle__owner=request.user).count() >= 100:
                raise PermissionDenied('سقف مدارک: ۳۰ مدرک برای هر خودرو و ۱۰۰ مدرک برای هر کاربر.')
            serializer = DocumentSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            upload = serializer.validated_data['file']
            doc = VehicleDocument(vehicle=vehicle, request_id=key, title=serializer.validated_data['title'],
                                  original_name=(Path(upload.name).stem[:180] + {'application/pdf': '.pdf', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp'}[upload.verified_content_type]),
                                  size=upload.size, content_type=upload.verified_content_type)
            try:
                doc.file.save(upload.name, upload, save=False)
                doc.save()
                history(vehicle, 'document_created', 'مدرک به پرونده افزوده شد', {'title': doc.title})
                return Response(DocumentSerializer(doc).data, status=201)
            except Exception:
                if doc and doc.file.name:
                    private_storage.delete(doc.file.name)
                raise

    @action(detail=True, methods=['delete'], url_path=f'documents/(?P<document_id>{UUID_PATTERN})')
    @transaction.atomic
    def document(self, request, pk=None, document_id=None):
        vehicle = self.locked_vehicle()
        doc = get_object_or_404(vehicle.documents, pk=document_id)
        history(vehicle, 'document_deleted', 'مدرک از پرونده حذف شد', {'title': doc.title})
        doc.delete()
        return Response(status=204)

    @action(detail=True, methods=['get'], url_path=f'documents/(?P<document_id>{UUID_PATTERN})/download')
    def download(self, request, pk=None, document_id=None):
        doc = get_object_or_404(self.get_object().documents, pk=document_id)
        try:
            stream = doc.file.open('rb')
        except FileNotFoundError:
            return Response({'detail': 'فایل در دسترس نیست؛ با پشتیبانی تماس بگیرید.'}, status=404)
        return FileResponse(stream, as_attachment=True, filename=doc.original_name, content_type=doc.content_type)

    @action(detail=True, methods=['get'], url_path='history')
    def records_history(self, request, pk=None):
        return self.page(self.get_object().history.all(), HistorySerializer)
