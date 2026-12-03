from datetime import timedelta
from django.db import transaction
from django.db.models import Count, Max, Q, OuterRef, Subquery
from django.contrib.auth import get_user_model
from django.db.models.functions import TruncDate
from django.core.cache import cache
from django.utils import timezone
from django.utils.crypto import salted_hmac
from rest_framework import serializers, status, mixins
from rest_framework.decorators import api_view, permission_classes, throttle_classes, action
from rest_framework.permissions import AllowAny, IsAdminUser, IsAuthenticated, BasePermission
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle
from rest_framework.viewsets import ModelViewSet, GenericViewSet
from rest_framework.exceptions import ValidationError
from django.shortcuts import get_object_or_404
from apps.catalog.access import can_manage_listing, managed_listing_q
from apps.catalog.models import VehicleListing, VehicleListingImage
from apps.catalog.serializers import VehicleListingSummarySerializer
from apps.businesses.models import BusinessProfile
from apps.service_requests.providers import capabilities
from .models import ListingActivity, Notification, NotificationBroadcast, NewsletterSubscriber, SiteSettings, HomepageBanner, OrganizationCase
from .serializers import ArticleEditor, VideoEditor, FAQEditor, BannerEditor, SettingsSerializer, NotificationSerializer, CaseSerializer, CaseReviewSerializer, CaseReviewerListSerializer, PermitSerializer, BroadcastCreateSerializer, BroadcastSerializer
from .serializers import NotificationDetailSerializer
from .case_filters import PrivateCaseListMixin, filter_cases
from .content_filters import filter_content
from .serializers import ArticleAdminList, VideoAdminList, FAQAdminList, BannerAdminList
from apps.content.publication import public_content_q


class Pages(PageNumberPagination):
    page_size = 20


class PublicWriteThrottle(AnonRateThrottle):
    rate = "10/hour"

    def get_cache_key(self, request, view):
        identity = f"user:{request.user.pk}" if request.user.is_authenticated else self.get_ident(request)
        return self.cache_format % {"scope": "operations-public-write", "ident": identity}


class IsOrganization(BasePermission):
    def has_permission(self, request, view):
        return request.user.is_authenticated and (request.user.is_staff or request.user.role in {"org", "free_zone_supervisor"})


class EditorViewSet(ModelViewSet):
    permission_classes = [IsAdminUser]
    pagination_class = Pages
    http_method_names = ["get", "post", "patch", "head", "options"]
    content_kind = None
    list_serializer_class = None

    def get_serializer_class(self):
        return self.list_serializer_class if self.action == 'list' and self.list_serializer_class else super().get_serializer_class()

    def get_queryset(self):
        queryset = self.serializer_class.Meta.model.objects.order_by('-pk')
        if self.action == 'list' and self.content_kind:
            queryset = filter_content(queryset, self.request.query_params, self.content_kind)
            queryset = queryset.only(*self.list_serializer_class.Meta.fields) if self.content_kind != 'banners' else queryset.only('id', 'title', 'target_path', 'is_published', 'is_archived', 'published_at', 'sort_order', 'image', 'video')
        return queryset

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response

    def retrieve(self, request, *args, **kwargs):
        response = super().retrieve(request, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response


class ArticleViewSet(EditorViewSet):
    serializer_class = ArticleEditor
    list_serializer_class = ArticleAdminList
    content_kind = 'articles'


class VideoViewSet(EditorViewSet):
    serializer_class = VideoEditor
    list_serializer_class = VideoAdminList
    content_kind = 'videos'


class FAQViewSet(EditorViewSet):
    serializer_class = FAQEditor
    list_serializer_class = FAQAdminList
    content_kind = 'faqs'


class BannerViewSet(EditorViewSet):
    serializer_class = BannerEditor
    list_serializer_class = BannerAdminList
    content_kind = 'banners'


@api_view(["GET"])
@permission_classes([AllowAny])
def public_configuration(request):
    from .public_cache import cached_public_configuration
    def build():
        settings = SiteSettings.objects.filter(pk=1).first() or SiteSettings()
        return {
            "settings": dict(SettingsSerializer(settings).data),
            "banners": [dict(item) for item in BannerEditor(HomepageBanner.objects.filter(public_content_q()).exclude(image="", video="")[:12], many=True, context={"request": request}).data],
            "stats": {
                "active_listings": VehicleListing.objects.filter(status="active").count(),
                "verified_businesses": BusinessProfile.objects.filter(verification_status="verified").count(),
            },
            "providers": capabilities(),
        }
    response = Response(cached_public_configuration(request.build_absolute_uri('/'), build))
    # Keep the server-side cache, but revalidate public publication transitions.
    response['Cache-Control'] = 'public, no-cache, must-revalidate'
    return response


@api_view(["GET", "PATCH"])
@permission_classes([IsAdminUser])
def site_settings(request):
    item, _ = SiteSettings.objects.get_or_create(pk=1)
    if request.method == "PATCH":
        serializer = SettingsSerializer(item, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
    return Response(SettingsSerializer(item).data)


class SubscribeSerializer(serializers.Serializer):
    email = serializers.EmailField()
    consent = serializers.BooleanField()

    def validate_consent(self, value):
        if not value:
            raise serializers.ValidationError("رضایت برای عضویت لازم است.")
        return value


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([PublicWriteThrottle])
def newsletter(request):
    settings = SiteSettings.objects.filter(pk=1).first()
    if settings and not settings.newsletter_enabled:
        return Response({"detail": "عضویت خبرنامه موقتاً غیرفعال است."}, status=409)
    serializer = SubscribeSerializer(data=request.data)
    serializer.is_valid(raise_exception=True)
    NewsletterSubscriber.objects.get_or_create(email=serializer.validated_data["email"].lower())
    # Do not reveal existing membership or reactivate someone unsubscribed by a third party.
    return Response({"detail": "درخواست عضویت دریافت شد."}, status=202)


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([PublicWriteThrottle])
def unsubscribe(request, token):
    NewsletterSubscriber.objects.filter(unsubscribe_token=token).update(is_active=False)
    return Response({"detail": "عضویت خبرنامه لغو شد."})


def record_activity(request, listing, kind):
    if can_manage_listing(request.user, listing):
        return
    # Deduplicate anonymous repeats without database sessions or storing IPs.
    if request.user.is_authenticated:
        identity = f"u{request.user.pk}"
    else:
        identity = salted_hmac("listing-visitor", f"{request.META.get('REMOTE_ADDR', '')}:{request.META.get('HTTP_USER_AGENT', '')}").hexdigest()
    if cache.add(f"listing-event:{identity}:{listing.pk}:{kind}", True, timeout=1800):
        ListingActivity.objects.create(listing=listing, user=request.user if request.user.is_authenticated else None, kind=kind)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def contact_event(request, pk):
    listing = get_object_or_404(VehicleListing, pk=pk, status="active")
    record_activity(request, listing, "contact")
    return Response(status=204)


class HistoryViewSet(mixins.ListModelMixin, GenericViewSet):
    permission_classes = [IsAuthenticated]
    pagination_class = Pages
    serializer_class = VehicleListingSummarySerializer

    def get_queryset(self):
        return VehicleListing.objects.filter(listingactivity__user=self.request.user, listingactivity__kind="view", status="active").annotate(last_seen=Max("listingactivity__created_at"), cover_image_path=Subquery(VehicleListingImage.objects.filter(listing_id=OuterRef("pk")).order_by("sort_order", "pk").values("file")[:1])).order_by("-last_seen", "-id")

    @action(detail=False, methods=["delete"])
    def clear(self, request):
        ListingActivity.objects.filter(user=request.user, kind="view").update(user=None)
        return Response(status=204)


class NotificationsViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin, GenericViewSet):
    permission_classes = [IsAuthenticated]
    pagination_class = Pages
    serializer_class = NotificationSerializer
    http_method_names = ["get", "patch", "head", "options"]

    def get_queryset(self):
        queryset = Notification.objects.filter(user=self.request.user).select_related('listing_publication__listing')
        if self.action == "retrieve":
            queryset = queryset.select_related(
                "service_event__service_request__requester",
                "service_event__service_request__assigned_expert",
                "service_event__service_request__listing",
            )
        return queryset

    def get_serializer_class(self):
        return NotificationDetailSerializer if self.action == "retrieve" else NotificationSerializer

    @action(detail=False, methods=["get"], url_path="unread-count")
    def unread_count(self, request):
        return Response({"unread_count": self.get_queryset().filter(is_read=False).count()})

    @action(detail=False, methods=["patch"], url_path="read-all")
    def read_all(self, request):
        field = serializers.IntegerField(min_value=1)
        through = field.run_validation(request.data.get("up_to_id"))
        updated = self.get_queryset().filter(pk__lte=through, is_read=False).update(is_read=True)
        return Response({"updated": updated, "unread_count": self.get_queryset().filter(is_read=False).count()})


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def analytics(request):
    listings = VehicleListing.objects.filter(managed_listing_q(request.user)).values("pk")
    start = timezone.now() - timedelta(days=30)
    events = ListingActivity.objects.filter(listing_id__in=listings, created_at__gte=start)
    days = list(events.annotate(day=TruncDate("created_at")).values("day").annotate(views=Count("pk", filter=Q(kind="view")), contacts=Count("pk", filter=Q(kind="contact"))).order_by("day"))
    return Response({"days": days, "since": start, "totals": events.aggregate(views=Count("pk", filter=Q(kind="view")), contacts=Count("pk", filter=Q(kind="contact")))})


class CaseViewSet(PrivateCaseListMixin, mixins.CreateModelMixin, mixins.ListModelMixin, GenericViewSet):
    permission_classes = [IsAuthenticated]
    pagination_class = Pages
    serializer_class = CaseSerializer

    def get_queryset(self):
        return filter_cases(OrganizationCase.objects.filter(requester=self.request.user), self.request.query_params, reviewer=False)

    def perform_create(self, serializer):
        serializer.save(requester=self.request.user)


class OrganizationViewSet(PrivateCaseListMixin, mixins.ListModelMixin, mixins.UpdateModelMixin, GenericViewSet):
    permission_classes = [IsOrganization]
    pagination_class = Pages
    queryset = OrganizationCase.objects.select_related("requester")
    http_method_names = ["get", "patch", "head", "options"]

    def get_queryset(self):
        queryset = super().get_queryset()
        return filter_cases(queryset, self.request.query_params, reviewer=True) if self.action == 'list' else queryset

    def get_serializer_class(self):
        return CaseReviewSerializer if self.action == "partial_update" else CaseReviewerListSerializer

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        instance = OrganizationCase.objects.select_for_update().get(pk=instance.pk)
        serializer = self.get_serializer(instance, data=request.data, partial=kwargs.get("partial", False))
        serializer.is_valid(raise_exception=True)
        self.perform_update(serializer)
        return Response(serializer.data)

    def perform_update(self, serializer):
        previous = (serializer.instance.status, serializer.instance.response)
        item = serializer.save(reviewed_by=self.request.user)
        if previous != (item.status, item.response):
            Notification.objects.create(
                user=item.requester, title=f"پرونده {item.subject}: {item.get_status_display()}"[:250],
                body=item.response,
            )

    @action(detail=False, methods=["get"])
    def summary(self, request):
        return Response({"cases": OrganizationCase.objects.count(), "open_cases": OrganizationCase.objects.exclude(status="resolved").count(), "active_listings": VehicleListing.objects.filter(status="active").count(), "verified_businesses": BusinessProfile.objects.filter(verification_status="verified").count()})

    @action(detail=False, methods=["get"])
    def businesses(self, request):
        # Only fields required to review business records, not owner identities/documents.
        from .organization_directory import businesses
        response = self.get_paginated_response(self.paginate_queryset(businesses(request.query_params)))
        response['Cache-Control'] = 'private, no-store'
        return response

    @action(detail=False, methods=["get"])
    def listings(self, request):
        from .organization_directory import listings
        response = self.get_paginated_response(self.paginate_queryset(listings(request.query_params)))
        response['Cache-Control'] = 'private, no-store'
        return response


class PermitViewSet(EditorViewSet):
    permission_classes = [IsOrganization]
    serializer_class = PermitSerializer

    def perform_create(self, serializer):
        serializer.save(reviewed_by=self.request.user)

    def perform_update(self, serializer):
        serializer.save(reviewed_by=self.request.user)


class NotificationBroadcastViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, GenericViewSet):
    permission_classes = [IsAdminUser]
    pagination_class = Pages
    serializer_class = BroadcastSerializer
    queryset = NotificationBroadcast.objects.all()
    http_method_names = ["get", "post", "head", "options"]

    @action(detail=False, methods=["get"])
    def audience(self, request):
        return Response({"active_users": get_user_model().objects.filter(is_active=True).count()})

    def create(self, request):
        serializer = BroadcastCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        audience = get_user_model().objects.filter(is_active=True).aggregate(total=Count("pk"), upper=Max("pk"))
        item, created = NotificationBroadcast.objects.get_or_create(
            request_key=serializer.validated_data["request_key"],
            defaults={"created_by": request.user, "title": serializer.validated_data["title"],
                      "audience_count": audience["total"], "upper_user_id": audience["upper"] or 0},
        )
        if item.created_by_id != request.user.pk or item.title != serializer.validated_data["title"]:
            return Response({"detail": "این شناسه قبلاً برای ارسال دیگری استفاده شده است."}, status=409)
        if created or item.status in {"queued", "failed"}:
            return self._enqueue(item.pk)
        return Response(self.get_serializer(item).data, status=200)

    def _enqueue(self, pk):
        from .tasks import enqueue_broadcast
        with transaction.atomic():
            item = NotificationBroadcast.objects.select_for_update().get(pk=pk)
            if item.status == "completed":
                return Response(self.get_serializer(item).data)
            try:
                enqueue_broadcast(item.pk)
            except Exception:
                item.status = "failed"
                item.last_error = "اتصال به صف ارسال برقرار نشد؛ دوباره تلاش کنید."
                item.save(update_fields=["status", "last_error", "updated_at"])
                return Response({"detail": item.last_error, "broadcast": self.get_serializer(item).data}, status=503)
            item.status = "queued"
            item.last_error = ""
            item.save(update_fields=["status", "last_error", "updated_at"])
            return Response(self.get_serializer(item).data, status=202)

    @action(detail=True, methods=["post"])
    def retry(self, request, pk=None):
        item = self.get_object()
        if item.status != "failed":
            return Response({"detail": "فقط ارسال متوقف‌شده قابل ادامه است."}, status=409)
        return self._enqueue(item.pk)
