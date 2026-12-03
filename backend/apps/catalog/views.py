from typing import cast
from uuid import UUID
from .listing_plans import require_period, current_period, attach_period

from django.db import IntegrityError, transaction
from django.db.models import (
    Avg,
    Sum,
    Case,
    Count,
    Exists,
    F,
    IntegerField,
    OuterRef,
    Q,
    Subquery,
    Value,
    When,
)
from django.db.models.functions import Coalesce
from django.db.models.deletion import ProtectedError
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import status
from rest_framework.exceptions import APIException, PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.decorators import action
from rest_framework import mixins
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework.viewsets import GenericViewSet, ModelViewSet

from apps.accounts.models import User
from apps.businesses.models import BusinessMembership, BusinessProfile
from apps.businesses.services import ensure_business_profile
from apps.catalog.models import (
    Brand,
    BodyType,
    ListingFavorite,
    VehicleListing,
    VehicleListingImage,
    VehicleModel,
    VehicleTrim,
)
from apps.catalog.pagination import (
    AdminPendingListingPagination,
    AdminManagedListingPagination,
    CatalogPagination,
    ComparisonCandidatePagination,
    FavoritePagination,
)
from apps.catalog.permissions import IsListingOwnerOrReadOnly, IsStaffOrReadOnly
from apps.catalog.access import can_manage_listing, managed_listing_q
from apps.catalog.visibility import public_listing_q
from apps.catalog.auction_listing_lock import require_unbid_listing, with_auction_edit_lock
from apps.catalog.publication import approve_listing
from apps.catalog.listing_lifetime import require_unexpired_publication
from apps.catalog.listing_moderation import require_listing_version, stop_listing, requeue_listing, unsettled_auctions
from apps.catalog.selectors import (
    get_brands_queryset,
    get_vehicle_models_queryset,
    get_vehicle_trims_queryset,
)
from apps.catalog.serializers import (
    AdminPendingListingSerializer,
    AdminManagedListingSerializer,
    BrandSerializer,
    BodyTypeSerializer,
    ListingFavoriteSerializer,
    VehicleModelSerializer,
    VehicleListingCandidateSerializer,
    VehicleListingComparisonSerializer,
    VehicleListingSerializer,
    VehicleListingSummarySerializer,
    VehicleTrimSerializer,
)


def listing_brand_filter(values):
    """Match both names of a catalog brand in old and new listings."""
    result = Q()
    for value in values:
        value = value.strip()
        result |= Q(brand_name__iexact=value)
        aliases = Brand.objects.filter(
            Q(name__iexact=value) | Q(name_fa__iexact=value),
            is_active=True,
        ).values_list("name", "name_fa")
        for name, name_fa in aliases:
            result |= Q(brand_name__iexact=name)
            if name_fa:
                result |= Q(brand_name__iexact=name_fa)
    return result


class CatalogEditConflict(APIException):
    status_code = 409
    default_detail = 'این رکورد هم‌زمان ویرایش شده است؛ اطلاعات تازه را دریافت کنید.'


class CatalogModelViewSet(ModelViewSet):
    permission_classes = (IsStaffOrReadOnly,)
    pagination_class = CatalogPagination
    lookup_field = "slug"

    def filter_queryset(self, queryset):
        queryset = super().filter_queryset(queryset)
        if self.action != 'list':
            return queryset
        query = self.request.query_params.get('q', '').strip()
        if len(query) > 100 or len(query.split()) > 8:
            raise ValidationError({'q': 'جست‌وجو حداکثر ۱۰۰ نویسه و ۸ واژه باشد.'})
        active = self.request.query_params.get('active', '')
        if active:
            if active not in ('true', 'false'):
                raise ValidationError({'active': 'وضعیت باید فعال یا غیرفعال باشد.'})
            queryset = queryset.filter(is_active=active == 'true')
        ordering = self.request.query_params.get('ordering', '')
        if ordering:
            if ordering not in ('newest', 'oldest', 'display'):
                raise ValidationError({'ordering': 'ترتیب فهرست معتبر نیست.'})
            if ordering != 'display':
                queryset = queryset.order_by('-id' if ordering == 'newest' else 'id')
        return queryset

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        if request.user.is_authenticated and request.user.is_staff:
            response['Cache-Control'] = 'private, no-store'
        return response

    def _include_inactive(self) -> bool:
        return bool(
            self.request.user.is_authenticated
            and self.request.user.is_staff
        )

    def perform_create(self, serializer) -> None:
        try:
            with transaction.atomic():
                serializer.save()
        except IntegrityError as exc:
            raise ValidationError(
                {"detail": "A conflicting catalog record already exists."}
            ) from exc

    def perform_update(self, serializer) -> None:
        try:
            with transaction.atomic():
                current = type(serializer.instance).objects.select_for_update().get(pk=serializer.instance.pk)
                expected = self.request.data.get('expected_updated_at')
                if expected is not None:
                    try:
                        parsed = parse_datetime(str(expected))
                    except (ValueError, TypeError):
                        parsed = None
                    if parsed is None or timezone.is_naive(parsed):
                        raise ValidationError({'expected_updated_at': 'نسخهٔ رکورد معتبر نیست.'})
                    if parsed != current.updated_at:
                        raise CatalogEditConflict()
                from .catalog_editing import protect_catalog_update
                protect_catalog_update(current, serializer.validated_data)
                serializer.instance = current
                serializer.save()
        except IntegrityError as exc:
            raise ValidationError(
                {"detail": "A conflicting catalog record already exists."}
            ) from exc

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        try:
            with transaction.atomic():
                self.perform_destroy(instance)
        except ProtectedError as exc:
            raise ValidationError(
                {
                    "detail": (
                        "This catalog record is referenced by child records "
                        "and cannot be deleted. Deactivate it instead."
                    )
                }
            ) from exc
        return Response(status=status.HTTP_204_NO_CONTENT)


class BrandViewSet(CatalogModelViewSet):
    serializer_class = BrandSerializer
    parser_classes = (MultiPartParser, FormParser, JSONParser)

    def get_queryset(self):
        active_listing_count_by_name = (
            VehicleListing.objects.filter(
                status=VehicleListing.Status.ACTIVE,
                brand_name__iexact=OuterRef("name"),
            )
            .values("brand_name")
            .annotate(total=Count("id"))
            .values("total")[:1]
        )
        active_listing_count_by_fa_name = (
            VehicleListing.objects.filter(
                status=VehicleListing.Status.ACTIVE,
                brand_name__iexact=OuterRef("name_fa"),
            )
            .values("brand_name")
            .annotate(total=Count("id"))
            .values("total")[:1]
        )
        queryset = get_brands_queryset(
            include_inactive=self._include_inactive()
        ).annotate(
            listing_count=Coalesce(
                Subquery(active_listing_count_by_name, output_field=IntegerField()),
                Value(0),
            )
            + Coalesce(
                Case(
                    When(name_fa=F("name"), then=Value(0)),
                    default=Subquery(
                        active_listing_count_by_fa_name,
                        output_field=IntegerField(),
                    ),
                    output_field=IntegerField(),
                ),
                Value(0),
            )
        )
        query = self.request.query_params.get("q", "").strip()
        if query:
            queryset = queryset.filter(
                Q(name__icontains=query)
                | Q(name_fa__icontains=query)
            )
        return queryset


class BodyTypeViewSet(CatalogModelViewSet):
    serializer_class = BodyTypeSerializer
    queryset = BodyType.objects.all()
    lookup_field = "pk"

    def get_queryset(self):
        queryset = self.queryset
        if not self._include_inactive():
            queryset = queryset.filter(is_active=True)
        query = self.request.query_params.get('q', '').strip()
        if query:
            queryset = queryset.filter(name__icontains=query)
        return queryset


class VehicleModelViewSet(CatalogModelViewSet):
    serializer_class = VehicleModelSerializer

    def get_queryset(self):
        return get_vehicle_models_queryset(
            include_inactive=self._include_inactive(),
            brand=self.request.query_params.get("brand"),
            query=self.request.query_params.get("q"),
        )


class VehicleTrimViewSet(CatalogModelViewSet):
    serializer_class = VehicleTrimSerializer

    def get_queryset(self):
        return get_vehicle_trims_queryset(
            include_inactive=self._include_inactive(),
            vehicle_model=self.request.query_params.get("model"),
            query=self.request.query_params.get("q"),
        )


class VehicleListingViewSet(ModelViewSet):
    serializer_class = VehicleListingSerializer

    def perform_destroy(self, instance):
        try:
            with transaction.atomic():
                if instance.business_id:
                    BusinessProfile.objects.select_for_update().get(pk=instance.business_id)
                self.check_object_permissions(self.request, instance)
                super().perform_destroy(instance)
        except ProtectedError as exc:
            if instance.auctions.exists():
                raise ValidationError({"detail": "این آگهی به مزایده متصل است و حذف آن ممکن نیست."}) from exc
            raise
    permission_classes = (IsListingOwnerOrReadOnly,)
    parser_classes = (MultiPartParser, FormParser, JSONParser)
    pagination_class = CatalogPagination

    @staticmethod
    def _managed_listings(queryset, user):
        return queryset.filter(managed_listing_q(user))

    @action(detail=False, methods=["get"], permission_classes=[IsAuthenticated], url_path="mine-summary")
    def mine_summary(self, request):
        # Independent of list filters/pagination; aggregate only, no listing payload.
        queryset = self._managed_listings(VehicleListing.objects.all(), request.user)
        return Response(queryset.aggregate(
            total=Count("pk"),
            active=Count("pk", filter=(Q(status=VehicleListing.Status.ACTIVE) & (Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now())))),
            pending=Count("pk", filter=(Q(status=VehicleListing.Status.PENDING) & (Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now())))),
            views=Coalesce(Sum("view_count"), 0),
            average_price=Avg("price"),
        ))

    @staticmethod
    def _with_cover_image(queryset):
        first_image = VehicleListingImage.objects.filter(
            listing_id=OuterRef("pk")
        ).order_by("sort_order", "id")
        return queryset.annotate(
            cover_image_path=Subquery(first_image.values("file")[:1])
        )

    @staticmethod
    def _parse_listing_ids(raw_values: list[str]) -> list[int]:
        if sum(len(value) for value in raw_values) > 100:
            raise ValidationError(
                {"ids": "Provide one to four valid listing IDs."}
            )
        values: list[str] = []
        for raw_value in raw_values:
            values.extend(part.strip() for part in raw_value.split(","))
        if not values or any(not value.isdigit() for value in values):
            raise ValidationError(
                {"ids": "Provide one to four valid listing IDs."}
            )
        ids = list(dict.fromkeys(int(value) for value in values))
        if len(ids) > 4 or any(value < 1 for value in ids):
            raise ValidationError(
                {"ids": "Provide one to four valid listing IDs."}
            )
        return ids

    def list(self, request, *args, **kwargs):
        if self.get_serializer_class() is not VehicleListingSummarySerializer:
            return super().list(request, *args, **kwargs)
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        items = list(page if page is not None else queryset)
        # Resolve covers only AFTER pagination. A correlated cover in the OFFSET
        # query otherwise runs for every skipped row on deep numbered pages.
        if items:
            covers = dict(self._with_cover_image(VehicleListing.objects.filter(
                pk__in=[item.pk for item in items],
            )).values_list("pk", "cover_image_path"))
            for item in items:
                item.cover_image_path = covers.get(item.pk)
        data = self.get_serializer(items, many=True).data
        return self.get_paginated_response(data) if page is not None else Response(data)

    def get_serializer_class(self):
        if (
            self.action == "list"
            and self.request.query_params.get("summary") == "true"
            and self.request.query_params.get("mine") != "true"
        ):
            return VehicleListingSummarySerializer
        return VehicleListingSerializer

    def get_queryset(self):
        summary = (
            self.action == "list"
            and self.request.query_params.get("summary") == "true"
            and self.request.query_params.get("mine") != "true"
        )
        if summary:
            queryset = VehicleListing.objects.all()
        else:
            queryset = VehicleListing.objects.select_related(
                "owner", "business"
            ).prefetch_related("images")
            queryset = with_auction_edit_lock(queryset)
        user = self.request.user
        mine = self.request.query_params.get("mine") == "true"
        if mine:
            if not user.is_authenticated:
                return queryset.none()
            queryset = self._managed_listings(queryset, user)
        elif user.is_authenticated and user.is_staff:
            pass
        elif user.is_authenticated:
            queryset = queryset.filter(
                public_listing_q()
                | managed_listing_q(user)
            )
        else:
            queryset = queryset.filter(public_listing_q())

        query = self.request.query_params.get("q", "").strip()[:100]
        for term in query.split()[:8]:
            queryset = queryset.filter(
                Q(brand_name__icontains=term) | Q(model_name__icontains=term)
                | Q(trim_name__icontains=term) | Q(city__icontains=term)
            )

        campaign = self.request.query_params.get("campaign", "").strip().lower()
        if campaign:
            campaign_filters = {
                "regular": {
                    "is_instant_sale": False,
                    "is_special_sale": False,
                },
                "instant": {
                    "is_instant_sale": True,
                },
                "special": {
                    "is_special_sale": True,
                },
            }
            if campaign not in campaign_filters:
                raise ValidationError(
                    {"campaign": "Choose regular, instant, or special."}
                )
            queryset = queryset.filter(
                status=VehicleListing.Status.ACTIVE,
                **campaign_filters[campaign],
            )

        exact_filters = {
            "status": "status",
            "plate_type": "plate_type",
            "model": "model_name__icontains",
            "body_type": "body_type__iexact",
            "color": "color__iexact",
            "transmission": "transmission",
            "fuel_type": "fuel_type",
            "condition": "condition",
            "is_instant_sale": "is_instant_sale",
            "is_special_sale": "is_special_sale",
            "is_inspected": "is_inspected",
        }
        for parameter, lookup in exact_filters.items():
            value = self.request.query_params.get(parameter)
            if value not in (None, ""):
                if parameter.startswith("is_"):
                    normalized = value.lower()
                    if normalized not in {"true", "false", "1", "0"}:
                        raise ValidationError({parameter: "Use true or false."})
                    value = normalized in {"true", "1"}
                queryset = queryset.filter(**{lookup: value})

        brand = self.request.query_params.get("brand", "").strip()
        if brand:
            if len(brand) > 80:
                raise ValidationError({"brand": "Brand must be at most 80 characters."})
            queryset = queryset.filter(listing_brand_filter([brand]))

        for parameter, lookup in (
            ("brands", "brand_name__iexact"),
            ("body_types", "body_type__iexact"),
        ):
            values = self.request.query_params.getlist(parameter)
            if values:
                if len(values) > 20 or any(
                    not value.strip() or len(value) > 80 for value in values
                ):
                    raise ValidationError({parameter: "Provide 1 to 20 short values."})
                choices = listing_brand_filter(values) if parameter == "brands" else Q()
                if parameter != "brands":
                    for value in values:
                        choices |= Q(**{lookup: value.strip()})
                queryset = queryset.filter(choices)

        city = self.request.query_params.get("city", "").strip()
        if city:
            if len(city) > 80:
                raise ValidationError({"city": "City must be at most 80 characters."})
            queryset = queryset.filter(city__iexact=city)

        range_filters = {
            "year_min": "production_year__gte",
            "year_max": "production_year__lte",
            "price_min": "price__gte",
            "price_max": "price__lte",
            "mileage_min": "mileage__gte",
            "mileage_max": "mileage__lte",
        }
        bounds = {}
        for parameter, lookup in range_filters.items():
            value = self.request.query_params.get(parameter)
            if value not in (None, ""):
                value = value.strip()
                if not value.isdecimal() or len(value) > 19 or int(value) > 9223372036854775807:
                    raise ValidationError({parameter: "Enter a non-negative integer."})
                bounds[parameter] = int(value)
                queryset = queryset.filter(**{lookup: int(value)})
        for prefix in ("year", "price", "mileage"):
            low, high = bounds.get(f"{prefix}_min"), bounds.get(f"{prefix}_max")
            if low is not None and high is not None and low > high:
                raise ValidationError({f"{prefix}_max": "حداکثر بازه نباید از حداقل کمتر باشد."})

        seller_type = self.request.query_params.get("seller_type")
        if seller_type == "personal":
            queryset = queryset.filter(
                business__isnull=True,
                owner__role=User.Role.SELLER,
            )
        elif seller_type in {User.Role.GALLERY, User.Role.AGENCY}:
            queryset = queryset.filter(
                business__kind=seller_type,
                business__verification_status=(
                    BusinessProfile.VerificationStatus.VERIFIED
                ),
            )

        business_slug = self.request.query_params.get("business", "").strip()
        if business_slug:
            queryset = queryset.filter(
                business__slug=business_slug,
                business__verification_status=(
                    BusinessProfile.VerificationStatus.VERIFIED
                ),
            )

        ordering = {
            "newest": ("-created_at", "-id"),
            "cheapest": (F("price").asc(nulls_last=True), "-created_at", "-id"),
            "priciest": (F("price").desc(nulls_last=True), "-created_at", "-id"),
            "lowest-mileage": ("mileage", "-created_at", "-id"),
        }.get(self.request.query_params.get("ordering", "newest"))
        if summary:
            queryset = queryset.only(
                "id",
                "brand_name",
                "model_name",
                "trim_name",
                "production_year",
                "plate_type",
                "city",
                "transmission",
                "mileage",
                "price_type",
                "price",
                "original_price",
                "is_instant_sale",
                "is_special_sale",
                "is_inspected",
                "pinned_until",
                "created_at",
            )
        if self.request.query_params.get("ordering", "newest") == "newest" and not mine:
            queryset = queryset.alias(feed_at=Coalesce("boosted_at", "created_at"))
            ordering = ("-feed_at", "-id")
        return queryset.order_by(*(ordering or ("-created_at", "-id")))

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        key = request.headers.get("Idempotency-Key")
        if key:
            try:
                key = UUID(key)
            except (ValueError, TypeError):
                raise ValidationError({"detail": "شناسه ثبت معتبر نیست."})
            User.objects.select_for_update().get(pk=request.user.pk)
            existing = VehicleListing.objects.filter(owner=request.user, client_submission_id=key).first()
            if existing:
                if not can_manage_listing(request.user, existing):
                    raise PermissionDenied("دسترسی مدیریت این آگهی دیگر فعال نیست.")
                return Response(self.get_serializer(existing).data, status=status.HTTP_200_OK)
        self.plan_period = require_period(request.user)
        self.submission_key = key or None
        return super().create(request, *args, **kwargs)

    @transaction.atomic
    def update(self, request, *args, **kwargs):
        instance = self.get_object()
        require_unbid_listing(instance.pk)
        if not request.user.is_staff:
            require_unexpired_publication(instance)
            period = require_period(instance.owner, instance)
            attach_period(period, instance)
        # Entitlement checks may wait for another transaction; do not keep a
        # team permission that was revoked while this request was waiting.
        self.check_object_permissions(request, instance)
        locked = VehicleListing.objects.select_for_update().get(pk=instance.pk)
        require_unbid_listing(instance.pk)
        if not request.user.is_staff:
            # The deadline may pass while entitlement waits on another request.
            require_unexpired_publication(locked)
        return super().update(request, *args, **kwargs)

    def perform_create(self, serializer) -> None:
        user = cast(User, self.request.user)
        user_role = user.role
        business = None
        if user_role in {User.Role.GALLERY, User.Role.AGENCY}:
            business = ensure_business_profile(user)
        else:
            membership = (
                BusinessMembership.objects.filter(
                    user=user,
                    status=BusinessMembership.Status.ACTIVE,
                    can_manage_listings=True,
                )
                .select_related("business")
                .first()
            )
            if membership is not None:
                business = membership.business
        if (
            business is not None
            and business.verification_status
            != BusinessProfile.VerificationStatus.VERIFIED
        ):
            # The free personal plan is available to every account; it never
            # grants an unverified business permission to advertise as a business.
            business = None
        listing = serializer.save(owner=user, business=business, client_submission_id=getattr(self, "submission_key", None))
        attach_period(self.plan_period, listing)

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        if instance.status == VehicleListing.Status.ACTIVE and not can_manage_listing(request.user, instance):
            VehicleListing.objects.filter(pk=instance.pk).update(
                view_count=F("view_count") + 1
            )
            instance.refresh_from_db(fields=["view_count"])
            from apps.operations.views import record_activity
            record_activity(request, instance, "view")
        response = Response(self.get_serializer(instance).data)
        if request.user.is_authenticated and request.user.is_staff:
            response['Cache-Control'] = 'private, no-store'
        return response

    @action(
        detail=False,
        methods=("get",),
        url_path="pending-queue",
        permission_classes=(IsAdminUser,),
        pagination_class=AdminPendingListingPagination,
    )
    def pending_queue(self, request):
        queryset = self._with_cover_image(
            VehicleListing.objects.filter(
                status=VehicleListing.Status.PENDING,
            ).filter(Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now())).select_related("owner")
        ).only(
            "id",
            "owner_id",
            "owner__username",
            "owner__first_name",
            "owner__last_name",
            "owner__phone_number",
            "requested_instant_sale",
            "custom_title",
            "brand_name",
            "model_name",
            "trim_name",
            "production_year",
            "price",
            "created_at",
        ).order_by("-created_at", "-id")
        page = self.paginate_queryset(queryset)
        serializer = AdminPendingListingSerializer(
            page,
            many=True,
            context=self.get_serializer_context(),
        )
        return self.get_paginated_response(serializer.data)

    @action(detail=False, methods=['get'], url_path='admin-list', permission_classes=[IsAdminUser], pagination_class=AdminManagedListingPagination)
    def admin_list(self, request):
        state = request.query_params.get('status', '').strip()
        if state and state not in VehicleListing.Status.values:
            raise ValidationError({'status': 'وضعیت آگهی معتبر نیست.'})
        ordering = request.query_params.get('ordering', 'newest')
        if ordering not in ('newest', 'oldest'):
            raise ValidationError({'ordering': 'ترتیب آگهی معتبر نیست.'})
        queryset = VehicleListing.objects.select_related('owner', 'business').only(
            'id', 'owner_id', 'business_id', 'owner__username', 'owner__first_name',
            'owner__last_name', 'owner__phone_number', 'business__name', 'status',
            'requested_instant_sale', 'custom_title', 'brand_name', 'model_name', 'trim_name',
            'production_year', 'price', 'created_at', 'updated_at', 'published_at', 'expires_at',
            'view_count', 'rejection_reason', 'is_instant_sale', 'is_special_sale', 'city',
        )
        if state:
            queryset = queryset.filter(status=state)
        query = request.query_params.get('q', '').strip()[:100].translate(str.maketrans('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'))
        for word in query.split()[:8]:
            matches = (Q(brand_name__icontains=word) | Q(model_name__icontains=word)
                       | Q(trim_name__icontains=word) | Q(city__icontains=word)
                       | Q(owner__first_name__icontains=word) | Q(owner__last_name__icontains=word)
                       | Q(owner__username__icontains=word) | Q(owner__phone_number__icontains=word)
                       | Q(business__name__icontains=word))
            if word.isascii() and word.isdigit() and len(word) <= 18:
                matches |= Q(pk=int(word))
            queryset = queryset.filter(matches)
        queryset = self._with_cover_image(queryset).annotate(
            has_unsettled_auction=Exists(unsettled_auctions().filter(listing_id=OuterRef('pk'))),
        )
        page = self.paginate_queryset(queryset)
        response = self.get_paginated_response(AdminManagedListingSerializer(page, many=True, context=self.get_serializer_context()).data)
        response['Cache-Control'] = 'private, no-store'
        return response

    @action(detail=True, methods=['post'], permission_classes=[IsAdminUser])
    def stop(self, request, pk=None):
        listing = stop_listing(pk, request.data.get('reason'), request.data.get('expected_updated_at'))
        return Response(self.get_serializer(listing).data, headers={'Cache-Control': 'private, no-store'})

    @action(detail=True, methods=['post'], permission_classes=[IsAdminUser])
    def requeue(self, request, pk=None):
        listing = requeue_listing(pk, request.data.get('expected_updated_at'))
        return Response(self.get_serializer(listing).data, headers={'Cache-Control': 'private, no-store'})

    @action(
        detail=False,
        methods=("get",),
        url_path="comparison-candidates",
        pagination_class=ComparisonCandidatePagination,
    )
    def comparison_candidates(self, request):
        queryset = VehicleListing.objects.filter(
            Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now()),
            status=VehicleListing.Status.ACTIVE
        )
        query = request.query_params.get("q", "").strip()[:100]
        if query and len(query) < 2:
            raise ValidationError(
                {"q": "Search with at least two characters."}
            )
        if query:
            queryset = queryset.filter(
                Q(brand_name__icontains=query)
                | Q(model_name__icontains=query)
                | Q(trim_name__icontains=query)
                | Q(city__icontains=query)
            )

        queryset = self._with_cover_image(queryset).only(
            "id",
            "brand_name",
            "model_name",
            "trim_name",
            "production_year",
            "city",
            "mileage",
            "price_type",
            "price",
            "created_at",
        ).order_by("-created_at", "-id")
        page = self.paginate_queryset(queryset)
        serializer = VehicleListingCandidateSerializer(
            page,
            many=True,
            context=self.get_serializer_context(),
        )
        return self.get_paginated_response(serializer.data)

    @action(
        detail=False,
        methods=("get",),
        url_path="comparison",
    )
    def comparison(self, request):
        listing_ids = self._parse_listing_ids(
            request.query_params.getlist("ids")
        )
        queryset = self._with_cover_image(
            VehicleListing.objects.filter(
                Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now()),
                status=VehicleListing.Status.ACTIVE,
                id__in=listing_ids,
            )
        ).only(
            "id",
            "brand_name",
            "model_name",
            "trim_name",
            "production_year",
            "plate_type",
            "city",
            "color",
            "body_type",
            "engine_description",
            "transmission",
            "fuel_type",
            "drivetrain",
            "mileage",
            "condition",
            "body_condition",
            "chassis_condition",
            "engine_condition",
            "insurance_months",
            "price_type",
            "price",
            "is_inspected",
        )
        by_id = {listing.id: listing for listing in queryset}
        ordered_listings = [
            by_id[listing_id]
            for listing_id in listing_ids
            if listing_id in by_id
        ]
        serializer = VehicleListingComparisonSerializer(
            ordered_listings,
            many=True,
            context=self.get_serializer_context(),
        )
        return Response(serializer.data)

    @action(
        detail=True,
        methods=("post",),
        permission_classes=(IsAdminUser,),
    )
    @transaction.atomic
    def approve(self, request, pk=None):
        listing = self.get_object()
        listing = approve_listing(listing.pk, campaign=request.data.get('campaign'), expected_updated_at=request.data.get('expected_updated_at'))
        return Response(self.get_serializer(listing).data)

    @action(
        detail=True,
        methods=("post",),
        permission_classes=(IsAdminUser,),
    )
    @transaction.atomic
    def reject(self, request, pk=None):
        reason = request.data.get("reason", "")
        if not isinstance(reason, str):
            raise ValidationError({"reason": "دلیل رد باید متن باشد."})
        reason = reason.strip()
        if not 5 <= len(reason) <= 2000:
            raise ValidationError(
                {"reason": "دلیل رد باید بین ۵ تا ۲۰۰۰ نویسه باشد."}
            )
        listing = self.get_object()
        listing = VehicleListing.objects.select_for_update().get(pk=listing.pk)
        require_listing_version(listing, request.data.get('expected_updated_at'))
        if listing.status != VehicleListing.Status.PENDING:
            raise ValidationError({"status": "این آگهی دیگر در انتظار بررسی نیست. صف را تازه کنید."})
        listing.status = VehicleListing.Status.REJECTED
        listing.rejection_reason = reason
        listing.save(
            update_fields=["status", "rejection_reason", "updated_at"]
        )
        return Response(self.get_serializer(listing).data)


class ListingFavoriteViewSet(
    mixins.ListModelMixin,
    mixins.CreateModelMixin,
    mixins.DestroyModelMixin,
    GenericViewSet,
):
    serializer_class = ListingFavoriteSerializer
    permission_classes = (IsAuthenticated,)
    pagination_class = FavoritePagination
    lookup_field = "listing_id"

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'private, no-store'
        return response

    @action(detail=False, methods=['get'], url_path='status')
    def favorite_status(self, request):
        # Check only the visible cards, never download a user's complete ID list.
        values = request.query_params.get('ids', '').split(',')
        if len(values) > 100 or any(not value.isascii() or not value.isdigit() or len(value) > 18 or int(value) <= 0 for value in values):
            raise ValidationError({'ids': 'بین ۱ تا ۱۰۰ شناسهٔ معتبر خودرو بفرستید.'})
        ids = list(dict.fromkeys(int(value) for value in values))
        matched = ListingFavorite.objects.filter(
            user=request.user, listing_id__in=ids,
            listing__status=VehicleListing.Status.ACTIVE,
        ).order_by().values_list('listing_id', flat=True)
        return Response({'favorite_ids': list(matched)})

    def get_queryset(self):
        user = self.request.user
        if not user.is_authenticated:
            return ListingFavorite.objects.none()
        queryset = ListingFavorite.objects.filter(user=user)
        if self.action != "destroy":
            queryset = queryset.filter(
                listing__status=VehicleListing.Status.ACTIVE
            )
        return (
            queryset
            .select_related("listing", "listing__owner")
            .prefetch_related("listing__images")
        )

    def perform_create(self, serializer) -> None:
        serializer.save(user=self.request.user)
