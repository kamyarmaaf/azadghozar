from datetime import timedelta
from apps.accounts.models import User
from apps.accounts.search_utils import normalize_search, text_query

from django.db import IntegrityError, transaction
from django.db.models import (
    BigIntegerField,
    Count,
    IntegerField,
    OuterRef,
    Q,
    Subquery,
    Sum,
)
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import AllowAny, IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.businesses.models import (
    BusinessMembership,
    BusinessProfile,
    BusinessSubscription,
)
from apps.businesses.pagination import (
    BusinessCursorPagination,
    BusinessListingCursorPagination,
    BusinessMemberCursorPagination,
)
from apps.businesses.permissions import accessible_business, owned_business
from apps.businesses.serializers import (
    BusinessMembershipCreateSerializer,
    BusinessMembershipSerializer,
    BusinessProfileSerializer,
    BusinessReviewSerializer,
    BusinessSubscriptionCreateSerializer,
    BusinessSubscriptionSerializer,
    PublicBusinessSerializer,
    SubscriptionReviewSerializer,
)
from apps.catalog.models import VehicleListing, VehicleListingImage
from apps.catalog.serializers import VehicleListingSummarySerializer


def public_businesses():
    active_listings = VehicleListing.objects.filter(
        business_id=OuterRef("pk"),
        status=VehicleListing.Status.ACTIVE,
    ).values("business_id")
    return (
        BusinessProfile.objects.filter(
            verification_status=BusinessProfile.VerificationStatus.VERIFIED
        )
        .select_related("owner")
        .annotate(
            listing_count=Coalesce(
                Subquery(
                    active_listings.annotate(total=Count("id"))
                    .values("total")[:1],
                    output_field=IntegerField(),
                ),
                0,
            ),
            total_views=Coalesce(
                Subquery(
                    active_listings.annotate(total=Sum("view_count"))
                    .values("total")[:1],
                    output_field=BigIntegerField(),
                ),
                0,
                output_field=BigIntegerField(),
            ),
        )
    )


class PublicBusinessListView(generics.ListAPIView):
    permission_classes = (AllowAny,)
    serializer_class = PublicBusinessSerializer
    pagination_class = BusinessCursorPagination

    def get_queryset(self):
        queryset = public_businesses()
        kind = self.request.query_params.get("kind")
        if kind in {BusinessProfile.Kind.GALLERY, BusinessProfile.Kind.AGENCY}:
            queryset = queryset.filter(kind=kind)
        city = self.request.query_params.get("city", "").strip()
        if city:
            queryset = queryset.filter(city__iexact=city)
        query = self.request.query_params.get("q", "").strip()[:100]
        if query:
            queryset = queryset.filter(
                Q(name__icontains=query)
                | Q(city__icontains=query)
                | Q(description__icontains=query)
            )
        return queryset.order_by("-verified_at", "-id")


class PublicBusinessDetailView(generics.RetrieveAPIView):
    permission_classes = (AllowAny,)
    serializer_class = PublicBusinessSerializer
    lookup_field = "slug"

    def get_queryset(self):
        queryset = public_businesses()
        kind = self.request.query_params.get("kind")
        if kind in BusinessProfile.Kind.values:
            queryset = queryset.filter(kind=kind)
        return queryset

    def get_serializer_context(self) -> dict:
        context = super().get_serializer_context()
        context["include_brands"] = True
        return context


class PublicBusinessListingView(generics.ListAPIView):
    permission_classes = (AllowAny,)
    serializer_class = VehicleListingSummarySerializer
    pagination_class = BusinessListingCursorPagination

    def get_queryset(self):
        business_filters = {
            "slug": self.kwargs["slug"],
            "verification_status": BusinessProfile.VerificationStatus.VERIFIED,
        }
        kind = self.request.query_params.get("kind")
        if kind in BusinessProfile.Kind.values:
            business_filters["kind"] = kind
        business = get_object_or_404(
            BusinessProfile,
            **business_filters,
        )
        first_image = VehicleListingImage.objects.filter(
            listing_id=OuterRef("pk")
        ).order_by("sort_order", "id")
        return VehicleListing.objects.filter(
            Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now()),
            business=business,
            status=VehicleListing.Status.ACTIVE,
        ).annotate(
            cover_image_path=Subquery(first_image.values("file")[:1])
        ).order_by('-created_at', '-id')


class MyBusinessView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        business = accessible_business(request.user)
        return Response(BusinessProfileSerializer(business).data)

    @transaction.atomic
    def patch(self, request):
        from apps.accounts.models import User
        business = owned_business(request.user)
        business = BusinessProfile.objects.select_for_update().get(pk=business.pk)
        business.owner = User.objects.select_for_update().get(pk=request.user.pk)
        serializer = BusinessProfileSerializer(
            business,
            data=request.data,
            partial=True,
        )
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)


class BusinessDashboardView(APIView):
    permission_classes = (IsAuthenticated,)

    def get(self, request):
        business = accessible_business(request.user)
        stats = business.listings.aggregate(
            listing_count=Count("id"),
            active_listing_count=Count(
                "id", filter=Q(status=VehicleListing.Status.ACTIVE)
            ),
            pending_listing_count=Count(
                "id", filter=Q(status=VehicleListing.Status.PENDING)
            ),
            sold_listing_count=Count(
                "id", filter=Q(status=VehicleListing.Status.SOLD)
            ),
            total_views=Coalesce(Sum("view_count"), 0),
        )
        stats["member_count"] = business.memberships.filter(
            status=BusinessMembership.Status.ACTIVE
        ).count()
        subscription = business.subscriptions.filter(
            status__in=(
                BusinessSubscription.Status.PENDING,
                BusinessSubscription.Status.ACTIVE,
            )
        ).first()
        return Response(
            {
                "business": BusinessProfileSerializer(business).data,
                "stats": stats,
                "subscription": (
                    BusinessSubscriptionSerializer(subscription).data
                    if subscription
                    else None
                ),
            }
        )


class MyBusinessListingView(generics.ListAPIView):
    permission_classes = (IsAuthenticated,)
    serializer_class = VehicleListingSummarySerializer
    pagination_class = BusinessListingCursorPagination

    def get_queryset(self):
        business = accessible_business(
            self.request.user,
            manage_listings=True,
        )
        first_image = VehicleListingImage.objects.filter(
            listing_id=OuterRef("pk")
        ).order_by("sort_order", "id")
        queryset = business.listings.annotate(
            cover_image_path=Subquery(first_image.values("file")[:1])
        )
        listing_status = self.request.query_params.get("status")
        if listing_status in VehicleListing.Status.values:
            queryset = queryset.filter(status=listing_status)
        return queryset.order_by("-created_at", "-id")


def locked_member_business(user):
    business = accessible_business(user, manage_members=True)
    business = BusinessProfile.objects.select_for_update().get(pk=business.pk)
    if accessible_business(user, manage_members=True).pk != business.pk:
        raise PermissionDenied("دسترسی کسب‌وکار تغییر کرده است؛ دوباره تلاش کنید.")
    return business


class BusinessMemberListCreateView(generics.ListCreateAPIView):
    permission_classes = (IsAuthenticated,)
    pagination_class = BusinessMemberCursorPagination

    def get_business(self) -> BusinessProfile:
        return accessible_business(self.request.user, manage_members=True)

    def get_queryset(self):
        queryset = self.get_business().memberships.select_related("user")
        query = self.request.query_params.get('q', '').strip()
        if len(query) > 100:
            raise ValidationError({'q': 'عبارت جست‌وجو نباید بیش از ۱۰۰ نویسه باشد.'})
        if query:
            queryset = queryset.filter(text_query(['user__first_name', 'user__last_name', 'user__username', 'user__phone_number'], normalize_search(query)))
        return queryset.order_by(
            "-created_at", "-id"
        )

    def get_serializer_class(self):
        if self.request.method == "POST":
            return BusinessMembershipCreateSerializer
        return BusinessMembershipSerializer

    def get_serializer_context(self) -> dict:
        context = super().get_serializer_context()
        context["business"] = self.get_business()
        return context

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        locked_member_business(request.user)
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        membership = serializer.save()
        return Response(
            BusinessMembershipSerializer(membership).data,
            status=status.HTTP_201_CREATED,
        )


class BusinessMemberDetailView(generics.RetrieveUpdateDestroyAPIView):
    permission_classes = (IsAuthenticated,)
    serializer_class = BusinessMembershipSerializer
    lookup_url_kwarg = "member_id"

    def get_queryset(self):
        business = accessible_business(self.request.user, manage_members=True)
        return business.memberships.select_related("user")

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        locked_member_business(request.user)
        member = self.get_object()
        # Serialize activation checks across businesses for the same user.
        from apps.accounts.models import User
        User.objects.select_for_update().get(pk=member.user_id)
        return super().update(request, *args, **kwargs)

    @transaction.atomic
    def destroy(self, request, *args, **kwargs):
        locked_member_business(request.user)
        return super().destroy(request, *args, **kwargs)


class BusinessSubscriptionListCreateView(generics.ListCreateAPIView):
    permission_classes = (IsAuthenticated,)
    pagination_class = BusinessMemberCursorPagination

    def get_business(self) -> BusinessProfile:
        return owned_business(self.request.user)

    def get_queryset(self):
        return self.get_business().subscriptions.select_related("business")

    def get_serializer_class(self):
        if self.request.method == "POST":
            return BusinessSubscriptionCreateSerializer
        return BusinessSubscriptionSerializer

    def get_serializer_context(self) -> dict:
        context = super().get_serializer_context()
        context["business"] = self.get_business()
        return context

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            subscription = serializer.save()
        except IntegrityError as exc:
            raise ValidationError(
                {"detail": "یک درخواست یا اشتراک باز از قبل وجود دارد."}
            ) from exc
        return Response(
            BusinessSubscriptionSerializer(subscription).data,
            status=status.HTTP_201_CREATED,
        )


class AdminBusinessListView(generics.ListAPIView):
    permission_classes = (IsAdminUser,)
    serializer_class = BusinessProfileSerializer
    pagination_class = BusinessMemberCursorPagination

    def get_queryset(self):
        queryset = BusinessProfile.objects.select_related("owner")
        verification_status = self.request.query_params.get("status")
        if verification_status in BusinessProfile.VerificationStatus.values:
            queryset = queryset.filter(verification_status=verification_status)
        kind = self.request.query_params.get("kind")
        if kind in BusinessProfile.Kind.values:
            queryset = queryset.filter(kind=kind)
        query = self.request.query_params.get("q", "").strip()[:100]
        if query:
            queryset = queryset.filter(Q(name__icontains=query) | Q(city__icontains=query))
        return queryset.order_by("-created_at", "-id")


class AdminBusinessDetailView(generics.RetrieveAPIView):
    permission_classes = (IsAdminUser,)
    serializer_class = BusinessProfileSerializer
    queryset = BusinessProfile.objects.select_related("owner")


class AdminBusinessReviewView(APIView):
    permission_classes = (IsAdminUser,)

    @transaction.atomic
    def post(self, request, pk: int):
        serializer = BusinessReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        business = get_object_or_404(
            BusinessProfile.objects.select_for_update(), pk=pk
        )
        action = serializer.validated_data["action"]
        if action == "verify":
            profile_serializer = BusinessProfileSerializer(
                business,
                data={},
                partial=True,
            )
            profile_serializer.is_valid(raise_exception=True)
        status_by_action = {
            "verify": BusinessProfile.VerificationStatus.VERIFIED,
            "reject": BusinessProfile.VerificationStatus.REJECTED,
            "suspend": BusinessProfile.VerificationStatus.SUSPENDED,
        }
        previous_status = business.verification_status
        if previous_status == status_by_action[action]:
            raise ValidationError({"action": "این وضعیت قبلاً ثبت شده است. اطلاعات را تازه کنید."})
        business.verification_status = status_by_action[action]
        business.verification_note = serializer.validated_data.get("note", "")
        business.reviewed_by = request.user
        business.verified_at = timezone.now() if action == "verify" else None
        business.save(
            update_fields=(
                "verification_status",
                "verification_note",
                "reviewed_by",
                "verified_at",
                "updated_at",
            )
        )
        from apps.operations.models import Notification
        Notification.objects.create(
            user_id=business.owner_id,
            title=f"کسب‌وکار {business.name}: {business.get_verification_status_display()}"[:240],
            body=business.verification_note,
        )
        return Response(BusinessProfileSerializer(business).data)


class AdminSubscriptionListView(generics.ListAPIView):
    permission_classes = (IsAdminUser,)
    serializer_class = BusinessSubscriptionSerializer
    pagination_class = BusinessMemberCursorPagination

    def get_queryset(self):
        queryset = BusinessSubscription.objects.select_related("business")
        subscription_status = self.request.query_params.get("status")
        if subscription_status in BusinessSubscription.Status.values:
            queryset = queryset.filter(status=subscription_status)
        kind = self.request.query_params.get("kind")
        if kind in BusinessProfile.Kind.values:
            queryset = queryset.filter(business__kind=kind)
        return queryset.order_by("-created_at", "-id")


class AdminSubscriptionReviewView(APIView):
    permission_classes = (IsAdminUser,)

    @transaction.atomic
    def post(self, request, pk: int):
        serializer = SubscriptionReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        subscription = get_object_or_404(
            BusinessSubscription.objects.select_for_update(of=('self',)).select_related(
                "business__owner"
            ),
            pk=pk,
        )
        action = serializer.validated_data["action"]
        now = timezone.now()
        if action == "approve":
            User.objects.select_for_update().get(pk=subscription.business.owner_id)
            subscription.business = BusinessProfile.objects.select_for_update().get(pk=subscription.business_id)
            if (
                subscription.status
                != BusinessSubscription.Status.PENDING
            ):
                raise ValidationError(
                    {"detail": "فقط درخواست در انتظار قابل تأیید است."}
                )
            if (
                subscription.business.verification_status
                != BusinessProfile.VerificationStatus.VERIFIED
            ):
                raise ValidationError(
                    {
                        "detail": (
                            "ابتدا باید پروفایل کسب‌وکار تأیید شود؛ "
                            "سپس درخواست اشتراک را تأیید کنید."
                        )
                    }
                )
            subscription.status = BusinessSubscription.Status.ACTIVE
            if subscription.business.kind == 'gallery' and subscription.plan.startswith('agency_'):
                from .models import GalleryPlan
                if GalleryPlan.objects.filter(business=subscription.business, ends_at__gt=now, starts_at__lte=now).exists():
                    raise ValidationError({'detail': 'تغییر به نمایندگی تا پایان اشتراک فعلی ممکن نیست.'})
                business = BusinessProfile.objects.select_for_update().get(pk=subscription.business_id)
                business.kind = 'agency'
                business.verification_status = BusinessProfile.VerificationStatus.PENDING
                business.verified_at = None
                business.verification_note = 'درخواست نمایندگی پذیرفته شد؛ مدارک ویژه نمایندگی باید تکمیل و توسط مدیر تأیید شوند.'
                business.save(update_fields=['kind', 'verification_status', 'verified_at', 'verification_note', 'updated_at'])
                owner = business.owner
                owner.role = 'agency'
                owner.save(update_fields=['role'])
                from apps.operations.models import Notification
                Notification.objects.create(user=owner, title='درخواست نمایندگی پذیرفته شد', body=business.verification_note)
            subscription.starts_at = now
            duration = 365 if subscription.plan.endswith("yearly") else 30
            subscription.ends_at = now + timedelta(days=duration)
        elif action == "reject":
            subscription.status = BusinessSubscription.Status.REJECTED
        else:
            subscription.status = BusinessSubscription.Status.CANCELLED
        subscription.admin_note = serializer.validated_data.get("note", "")
        subscription.reviewed_by = request.user
        subscription.reviewed_at = now
        subscription.save(
            update_fields=(
                "status",
                "starts_at",
                "ends_at",
                "admin_note",
                "reviewed_by",
                "reviewed_at",
                "updated_at",
            )
        )
        return Response(BusinessSubscriptionSerializer(subscription).data)
