from datetime import date, datetime, time, timedelta
import re
from uuid import UUID

from django.db import IntegrityError, transaction
from django.db.models import CharField, Q
from django.db.models.functions import Cast
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.permissions import AllowAny, IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView

from apps.accounts.models import User
from apps.accounts.services.otp import normalize_phone_number
from apps.businesses.models import BusinessMembership
from apps.catalog.models import VehicleListing
from apps.service_requests.models import ListingVisitRequest, ServiceRequest
from apps.service_requests.pagination import (
    ExpertCursorPagination,
    ServiceRequestCursorPagination,
)
from apps.service_requests.permissions import IsExpertOrAdmin
from apps.service_requests.serializers import (
    AdminServiceRequestUpdateSerializer,
    ExpertOptionSerializer,
    ExpertServiceRequestUpdateSerializer,
    ListingVisitRequestCreateSerializer,
    ListingVisitRequestOwnerUpdateSerializer,
    ListingVisitRequestSerializer,
    ServiceRequestCreateSerializer,
    ServiceRequestSerializer,
    ServiceRequestTrackingInputSerializer,
    ServiceRequestTrackingSerializer,
)


def service_request_queryset():
    return ServiceRequest.objects.select_related(
        "requester",
        "listing",
        "assigned_expert",
    )


class ServiceRequestCreateView(generics.CreateAPIView):
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "service_request_create"
    serializer_class = ServiceRequestCreateSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        requester = request.user if request.user.is_authenticated else None
        instance = serializer.save(requester=requester)
        output = ServiceRequestSerializer(instance)
        return Response(output.data, status=status.HTTP_201_CREATED)


def filter_by_tracking_code(queryset, code):
    if isinstance(code, UUID):
        return queryset.filter(public_id=code)
    return queryset.alias(tracking_code=Cast("public_id", CharField())).filter(tracking_code__startswith=code)


class ServiceRequestTrackingView(APIView):
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "service_request_track"

    def post(self, request):
        form = ServiceRequestTrackingInputSerializer(data=request.data)
        form.is_valid(raise_exception=True)
        data = form.validated_data
        queryset = ServiceRequest.objects.filter(contact_phone=data["contact_phone"])
        candidates = list(filter_by_tracking_code(queryset, data["tracking_code"]).order_by("pk")[:2])
        if len(candidates) != 1:
            raise NotFound("درخواست پیدا نشد. کد کامل و شمارهٔ ثبت‌شده را بررسی کنید.")
        return Response(ServiceRequestTrackingSerializer(candidates[0]).data, headers={"Cache-Control": "no-store"})


class MyServiceRequestListView(generics.ListAPIView):
    permission_classes = (IsAuthenticated,)
    serializer_class = ServiceRequestSerializer
    pagination_class = ServiceRequestCursorPagination

    def get_queryset(self):
        queryset = service_request_queryset().filter(
            requester=self.request.user
        )
        service_type = self.request.query_params.get("service_type")
        if service_type in ServiceRequest.ServiceType.values:
            queryset = queryset.filter(service_type=service_type)
        return queryset.order_by("-created_at", "-id")


class AdminServiceRequestListView(generics.ListAPIView):
    permission_classes = (IsAdminUser,)
    serializer_class = ServiceRequestSerializer
    pagination_class = ServiceRequestCursorPagination

    def get_queryset(self):
        queryset = service_request_queryset()
        service_type = self.request.query_params.get("service_type")
        if service_type in ServiceRequest.ServiceType.values:
            queryset = queryset.filter(service_type=service_type)
        request_status = self.request.query_params.get("status")
        if request_status in ServiceRequest.Status.values:
            queryset = queryset.filter(status=request_status)
        priority = self.request.query_params.get("priority")
        if priority in ServiceRequest.Priority.values:
            queryset = queryset.filter(priority=priority)
        query = self.request.query_params.get("q", "").strip()[:100]
        if query:
            try:
                tracking_code = UUID(query)
            except ValueError:
                tracking_code = query.lower() if re.fullmatch(r"[0-9a-fA-F]{8}", query) else None
            if tracking_code is not None:
                return filter_by_tracking_code(queryset, tracking_code).order_by("-created_at", "-id")
            try:
                phone_number = normalize_phone_number(query)
            except ValidationError:
                queryset = queryset.filter(contact_name__icontains=query)
            else:
                queryset = queryset.filter(contact_phone=phone_number)
        return queryset.order_by("-created_at", "-id")


class AdminServiceRequestDetailView(generics.RetrieveUpdateAPIView):
    permission_classes = (IsAdminUser,)
    lookup_field = "public_id"
    lookup_url_kwarg = "request_id"

    def get_queryset(self):
        return service_request_queryset()

    def get_serializer_class(self):
        if self.request.method in {"PUT", "PATCH"}:
            return AdminServiceRequestUpdateSerializer
        return ServiceRequestSerializer

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(
            instance,
            data=request.data,
            partial=partial,
        )
        serializer.is_valid(raise_exception=True)
        updated = serializer.save()
        return Response(ServiceRequestSerializer(updated).data)


class ExpertServiceRequestListView(generics.ListAPIView):
    permission_classes = (IsExpertOrAdmin,)
    serializer_class = ServiceRequestSerializer
    pagination_class = ServiceRequestCursorPagination

    def get_queryset(self):
        queryset = service_request_queryset()
        if not self.request.user.is_staff:
            queryset = queryset.filter(assigned_expert=self.request.user)
        request_status = self.request.query_params.get("status")
        if request_status in ServiceRequest.Status.values:
            queryset = queryset.filter(status=request_status)
        return queryset.order_by("-created_at", "-id")


class ExpertServiceRequestDetailView(generics.RetrieveUpdateAPIView):
    permission_classes = (IsExpertOrAdmin,)
    lookup_field = "public_id"
    lookup_url_kwarg = "request_id"

    def get_queryset(self):
        queryset = service_request_queryset()
        if not self.request.user.is_staff:
            queryset = queryset.filter(assigned_expert=self.request.user)
        return queryset

    def get_serializer_class(self):
        if self.request.method in {"PUT", "PATCH"}:
            return ExpertServiceRequestUpdateSerializer
        return ServiceRequestSerializer

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(
            instance,
            data=request.data,
            partial=partial,
        )
        serializer.is_valid(raise_exception=True)
        updated = serializer.save()
        return Response(ServiceRequestSerializer(updated).data)


class AdminExpertListView(generics.ListAPIView):
    permission_classes = (IsAdminUser,)
    serializer_class = ExpertOptionSerializer
    pagination_class = ExpertCursorPagination

    def get_queryset(self):
        queryset = User.objects.filter(
            role=User.Role.EXPERT,
            is_active=True,
        )
        query = self.request.query_params.get("q", "").strip()[:100]
        if query:
            queryset = queryset.filter(
                Q(first_name__icontains=query)
                | Q(last_name__icontains=query)
                | Q(phone_number__icontains=query)
            )
        return queryset.order_by("-id")


def managed_listing_filter(user) -> Q:
    managed_businesses = BusinessMembership.objects.filter(
        user=user,
        status=BusinessMembership.Status.ACTIVE,
        can_manage_listings=True,
    ).values("business_id")
    return (
        Q(listing__owner=user)
        | Q(listing__business__owner=user)
        | Q(listing__business_id__in=managed_businesses)
    )


def visit_request_queryset():
    return ListingVisitRequest.objects.select_related(
        "listing",
        "listing__owner",
        "listing__business",
        "requester",
    )


class ListingVisitAvailabilityView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        try:
            listing_id = int(request.query_params.get("listing", ""))
            requested_date = date.fromisoformat(request.query_params.get("date", ""))
        except (TypeError, ValueError):
            raise ValidationError("آگهی و تاریخ معتبر ارسال کنید.")
        if not VehicleListing.objects.filter(
            pk=listing_id,
            status=VehicleListing.Status.ACTIVE,
        ).exists():
            raise NotFound("آگهی فعال پیدا نشد.")

        today = timezone.localdate()
        if requested_date < today or requested_date > today + timedelta(days=60):
            raise ValidationError("تاریخ باید در بازه ۶۰ روز آینده باشد.")
        tz = timezone.get_current_timezone()
        start = timezone.make_aware(datetime.combine(requested_date, time.min), tz)
        end = start + timedelta(days=1)
        unavailable_hours = list(
            ListingVisitRequest.objects.filter(
                listing_id=listing_id,
                scheduled_for__gte=start,
                scheduled_for__lt=end,
                status__in=(
                    ListingVisitRequest.Status.PENDING,
                    ListingVisitRequest.Status.CONFIRMED,
                ),
            )
            .order_by("scheduled_for")
            .values_list("scheduled_for", flat=True)
        )
        return Response(
            {
                "date": requested_date.isoformat(),
                "unavailable_hours": [timezone.localtime(value).hour for value in unavailable_hours],
            }
        )


class ListingVisitRequestCreateView(generics.CreateAPIView):
    permission_classes = (AllowAny,)
    throttle_classes = (ScopedRateThrottle,)
    throttle_scope = "visit_request_create"
    serializer_class = ListingVisitRequestCreateSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        requester = request.user if request.user.is_authenticated else None
        try:
            instance = serializer.save(requester=requester)
        except IntegrityError as exc:
            raise ValidationError({"scheduled_for": "این ساعت همین حالا رزرو شد؛ ساعت دیگری انتخاب کنید."}) from exc
        return Response(
            ListingVisitRequestSerializer(instance).data,
            status=status.HTTP_201_CREATED,
        )


class MyListingVisitRequestListView(generics.ListAPIView):
    permission_classes = (IsAuthenticated,)
    serializer_class = ListingVisitRequestSerializer
    pagination_class = ServiceRequestCursorPagination

    def get_queryset(self):
        return visit_request_queryset().filter(requester=self.request.user)


class MyListingVisitRequestCancelView(APIView):
    permission_classes = (IsAuthenticated,)

    @transaction.atomic
    def post(self, request, request_id):
        instance = visit_request_queryset().select_for_update(of=("self",)).filter(
            public_id=request_id,
            requester=request.user,
        ).first()
        if instance is None:
            raise NotFound("درخواست بازدید پیدا نشد.")
        if instance.status not in {
            ListingVisitRequest.Status.PENDING,
            ListingVisitRequest.Status.CONFIRMED,
        }:
            raise ValidationError("این درخواست دیگر قابل لغو نیست.")
        instance.status = ListingVisitRequest.Status.CANCELLED
        instance.save(update_fields=("status", "updated_at"))
        return Response(ListingVisitRequestSerializer(instance).data)


class ManagedListingVisitRequestListView(generics.ListAPIView):
    permission_classes = (IsAuthenticated,)
    serializer_class = ListingVisitRequestSerializer
    pagination_class = ServiceRequestCursorPagination

    def get_queryset(self):
        queryset = visit_request_queryset().filter(
            managed_listing_filter(self.request.user)
        )
        request_status = self.request.query_params.get("status", "").strip()
        if request_status in ListingVisitRequest.Status.values:
            queryset = queryset.filter(status=request_status)
        return queryset


class ManagedListingVisitRequestDetailView(generics.UpdateAPIView):
    permission_classes = (IsAuthenticated,)
    serializer_class = ListingVisitRequestOwnerUpdateSerializer
    lookup_field = "public_id"
    lookup_url_kwarg = "request_id"

    def get_queryset(self):
        return visit_request_queryset().filter(managed_listing_filter(self.request.user))

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        instance = ListingVisitRequest.objects.select_for_update().get(pk=instance.pk)
        serializer = self.get_serializer(instance, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        updated = serializer.save()
        return Response(ListingVisitRequestSerializer(updated).data)
