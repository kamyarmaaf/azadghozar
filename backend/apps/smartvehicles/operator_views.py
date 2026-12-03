from datetime import timedelta
from django.contrib.auth import get_user_model
from django.db import transaction
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from apps.accounts.search_utils import normalize_search, text_query
from .models import VehicleRecord, OperatorGrant, OperatorReview
from .serializers import VehicleSerializer, ServiceSerializer, DocumentSerializer
from .views import PrivatePagination, UUID_PATTERN, request_key, history


def display_name(user):
    return user.get_full_name().strip() or f'کاربر {user.pk}'


class GrantSerializer(serializers.ModelSerializer):
    operator_name = serializers.SerializerMethodField()
    owner_name = serializers.SerializerMethodField()
    vehicle_label = serializers.SerializerMethodField()
    active = serializers.SerializerMethodField()

    def get_operator_name(self, obj):
        return display_name(obj.operator)

    def get_owner_name(self, obj):
        return display_name(obj.vehicle.owner)

    def get_vehicle_label(self, obj):
        return f'{obj.vehicle.brand} {obj.vehicle.model} · {obj.vehicle.year}'

    def get_active(self, obj):
        return not obj.revoked_at and obj.expires_at > timezone.now() and obj.operator.is_active and obj.operator.role == 'smart_id_operator'

    class Meta:
        model = OperatorGrant
        fields = ['id', 'vehicle', 'vehicle_label', 'owner_name', 'operator', 'operator_name', 'allow_services', 'allow_documents', 'expires_at', 'revoked_at', 'reviewed_at', 'created_at', 'active']
        read_only_fields = fields


class ReviewSerializer(serializers.ModelSerializer):
    class Meta:
        model = OperatorReview
        fields = ['id', 'body', 'vehicle_version', 'created_at']
        read_only_fields = ['id', 'vehicle_version', 'created_at']


class GrantInput(serializers.Serializer):
    operator = serializers.IntegerField(min_value=1, max_value=9223372036854775807)
    days = serializers.IntegerField(min_value=1, max_value=90)
    allow_services = serializers.BooleanField(default=False)
    allow_documents = serializers.BooleanField(default=False)
    confirmed = serializers.BooleanField()

    def validate_confirmed(self, value):
        if not value:
            raise serializers.ValidationError('رضایت صریح مالک لازم است.')
        return value


class PrivateViewSet(viewsets.GenericViewSet):
    permission_classes = [IsAuthenticated]
    pagination_class = PrivatePagination
    lookup_value_regex = UUID_PATTERN
    http_method_names = ['get', 'post', 'head', 'options']

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        response['X-Content-Type-Options'] = 'nosniff'
        return response

    def page(self, query, serializer):
        return self.get_paginated_response(serializer(self.paginate_queryset(query), many=True).data)


class OwnerGrantViewSet(PrivateViewSet):
    """Every operation is scoped to the authenticated owner, including staff."""
    def vehicle(self, lock=False):
        query = VehicleRecord.objects.filter(owner=self.request.user)
        return get_object_or_404(query.select_for_update() if lock else query, pk=self.kwargs['vehicle_id'])

    def get_queryset(self):
        return self.vehicle().operator_grants.select_related('operator', 'vehicle__owner')

    def list(self, request, vehicle_id=None):
        return self.page(self.get_queryset(), GrantSerializer)

    @action(detail=False, methods=['get'], url_path='operator-preview')
    def operator_preview(self, request, vehicle_id=None):
        self.vehicle()
        field = serializers.IntegerField(min_value=1, max_value=9223372036854775807)
        operator_id = field.run_validation(request.query_params.get('operator'))
        operator = get_object_or_404(get_user_model(), pk=operator_id, role='smart_id_operator', is_active=True)
        return Response({'id': operator.pk, 'name': display_name(operator)})

    @transaction.atomic
    def create(self, request, vehicle_id=None):
        vehicle = self.vehicle(lock=True)
        data = GrantInput(data=request.data)
        data.is_valid(raise_exception=True)
        values = data.validated_data
        key = request_key(request)
        previous = vehicle.operator_grants.select_related('operator', 'vehicle__owner').filter(request_id=key).first()
        if previous:
            # A retry must not silently grant a different person or scope.
            if previous.operator_id != values['operator'] or any(getattr(previous, name) != values[name] for name in ['allow_services', 'allow_documents']) or previous.expires_at - previous.created_at > timedelta(days=values['days'], seconds=5) or previous.expires_at - previous.created_at < timedelta(days=values['days'], seconds=-5):
                return Response({'detail': 'شناسه درخواست برای مجوز دیگری استفاده شده است.'}, status=409)
            return Response(GrantSerializer(previous).data)
        operator = get_object_or_404(get_user_model(), pk=values['operator'], role='smart_id_operator', is_active=True)
        if operator.pk == request.user.pk:
            raise ValidationError('اپراتور باید شخص دیگری باشد.')
        active = vehicle.operator_grants.filter(revoked_at__isnull=True, expires_at__gt=timezone.now())
        if active.filter(operator=operator).exists():
            raise ValidationError('این اپراتور مجوز فعال دارد؛ برای تغییر دسترسی ابتدا مجوز قبلی را لغو کنید.')
        if active.count() >= 10:
            raise PermissionDenied('حداکثر ۱۰ مجوز فعال برای هر خودرو مجاز است.')
        grant = OperatorGrant.objects.create(vehicle=vehicle, operator=operator, request_id=key,
            allow_services=values['allow_services'], allow_documents=values['allow_documents'], expires_at=timezone.now() + timedelta(days=values['days']))
        history(vehicle, 'operator_granted', 'مجوز بررسی اپراتور صادر شد', {'operator': operator.pk, 'allow_services': grant.allow_services, 'allow_documents': grant.allow_documents, 'expires_at': grant.expires_at.isoformat()})
        return Response(GrantSerializer(grant).data, status=201)

    @action(detail=True, methods=['post'])
    @transaction.atomic
    def revoke(self, request, vehicle_id=None, pk=None):
        vehicle = self.vehicle(lock=True)
        grant = get_object_or_404(vehicle.operator_grants.select_for_update(), pk=pk)
        if not grant.revoked_at:
            grant.revoked_at = timezone.now()
            grant.save(update_fields=['revoked_at'])
            history(vehicle, 'operator_revoked', 'مجوز اپراتور لغو شد', {'operator': grant.operator_id})
        return Response(GrantSerializer(grant).data)

    @action(detail=True, methods=['get'])
    def reviews(self, request, vehicle_id=None, pk=None):
        return self.page(self.get_object().reviews.all(), ReviewSerializer)


class OperatorRecordViewSet(PrivateViewSet):
    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.user.role != 'smart_id_operator':
            raise PermissionDenied('دسترسی اپراتور شناسنامه لازم است.')

    def get_queryset(self):
        return OperatorGrant.objects.filter(operator=self.request.user, operator__is_active=True,
            revoked_at__isnull=True, expires_at__gt=timezone.now()).select_related('operator', 'vehicle__owner')

    def list(self, request):
        query = self.get_queryset()
        q = request.query_params.get('q', '').strip()
        if len(q) > 100:
            raise ValidationError('عبارت جست‌وجو حداکثر ۱۰۰ نویسه است.')
        if q:
            query = query.filter(text_query(['vehicle__brand', 'vehicle__model'], normalize_search(q)))
        state = request.query_params.get('status', '')
        if state not in ['', 'pending', 'reviewed']:
            raise ValidationError('وضعیت معتبر نیست.')
        if state:
            query = query.filter(reviewed_at__isnull=state == 'pending')
        return self.page(query, GrantSerializer)

    def retrieve(self, request, pk=None):
        grant = self.get_object()
        return Response({'grant': GrantSerializer(grant).data, 'vehicle': VehicleSerializer(grant.vehicle).data})

    def scoped(self, scope):
        grant = self.get_object()
        if not getattr(grant, scope):
            raise PermissionDenied('مالک اجازه دسترسی به این بخش را نداده است.')
        return grant

    @action(detail=True, methods=['get'])
    def services(self, request, pk=None):
        return self.page(self.scoped('allow_services').vehicle.services.all(), ServiceSerializer)

    @action(detail=True, methods=['get'])
    def documents(self, request, pk=None):
        return self.page(self.scoped('allow_documents').vehicle.documents.all(), DocumentSerializer)

    @action(detail=True, methods=['get'], url_path=f'documents/(?P<document_id>{UUID_PATTERN})/download')
    def download(self, request, pk=None, document_id=None):
        grant = self.scoped('allow_documents')
        doc = get_object_or_404(grant.vehicle.documents, pk=document_id)
        try:
            stream = doc.file.open('rb')
        except FileNotFoundError:
            return Response({'detail': 'فایل در دسترس نیست.'}, status=404)
        try:
            history(grant.vehicle, 'operator_document_read', 'مدرک توسط اپراتور دریافت شد', {'operator': request.user.pk, 'title': doc.title})
        except Exception:
            stream.close()
            raise
        return FileResponse(stream, as_attachment=True, filename=doc.original_name, content_type=doc.content_type)

    @action(detail=True, methods=['get', 'post'])
    def reviews(self, request, pk=None):
        if request.method == 'GET':
            return self.page(self.get_object().reviews.all(), ReviewSerializer)
        with transaction.atomic():
            grant = self.get_object()
            # Same lock order as owner revoke/delete: vehicle, then consent.
            vehicle = get_object_or_404(VehicleRecord.objects.select_for_update(), pk=grant.vehicle_id)
            grant = get_object_or_404(self.get_queryset().select_for_update(of=('self',)), pk=pk)
            key = request_key(request)
            serializer = ReviewSerializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            previous = grant.reviews.filter(request_id=key).first()
            if previous:
                if previous.body != serializer.validated_data['body']:
                    return Response({'detail': 'شناسه درخواست برای گزارش دیگری استفاده شده است.'}, status=409)
                return Response(ReviewSerializer(previous).data)
            if grant.reviews.count() >= 20:
                raise PermissionDenied('حداکثر ۲۰ گزارش برای هر مجوز مجاز است.')
            review = serializer.save(grant=grant, request_id=key, vehicle_version=vehicle.version)
            grant.reviewed_at = timezone.now()
            grant.save(update_fields=['reviewed_at'])
            history(vehicle, 'operator_reviewed', 'گزارش بررسی اپراتور ثبت شد', {'operator': request.user.pk, 'review': str(review.pk)})
            return Response(ReviewSerializer(review).data, status=201)
