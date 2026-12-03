from uuid import UUID

from django.core.files.storage import default_storage
from django.db import IntegrityError, connection, transaction
from django.db.models import Case, F, OuterRef, Q, Subquery, Value, When
from django.db.models.functions import Now
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAdminUser, IsAuthenticated
from rest_framework.response import Response

from apps.accounts.models import User
from apps.businesses.models import BusinessMembership
from apps.catalog.auction_results import finalize_auction, update_deposit, update_result
from apps.catalog.models import AuctionResult, VehicleAuction, VehicleAuctionBid, VehicleListing, VehicleListingImage
from apps.catalog.visibility import is_public_listing, public_listing_business_q, public_listing_q
from apps.catalog.auction_admin import create_from_request, managed_data, managed_queryset
from apps.operations.wallet import lock_wallet, reserve_deposit

MAX_AMOUNT = 10**18
PRICE_RANGES = {
    "under-5": (None, 5_000_000_000),
    "5-15": (5_000_000_000, 15_000_000_000),
    "15-30": (15_000_000_000, 30_000_000_000),
    "over-30": (30_000_000_000, None),
}
SORTS = {
    "newest": "-starts_at", "ending": "ends_at", "price-asc": "start_price",
    "price-desc": "-start_price", "most-bids": "-bid_count",
}


def public_auctions():
    # Expiry prevents live offers immediately, even before the expiry worker.
    # Ended, published auctions remain discoverable for legitimate history;
    # current business verification still applies to their public visibility.
    history = Q(
        ends_at__lte=Now(),
        listing__status__in=(VehicleListing.Status.ACTIVE, VehicleListing.Status.SOLD, VehicleListing.Status.EXPIRED),
    ) & public_listing_business_q("listing__")
    return VehicleAuction.objects.filter(
        public_listing_q("listing__") | history,
        published=True,
    ).select_related("listing", "listing__business")


def public_participant(user):
    return {"id": user.pk, "name": user.get_full_name().strip() or f"کاربر {user.pk}"}


@api_view(["GET"])
@permission_classes([AllowAny])
def auction_profile(request, pk):
    results = AuctionResult.objects.filter(
        auction__in=public_auctions().values("pk"), winning_bid__isnull=False,
    )
    users = User.objects.filter(is_active=True)
    if request.user.pk != pk:
        users = users.filter(
            Q(pk__in=results.values("seller_id")) | Q(pk__in=results.values("winning_bid__bidder_id")),
        )
    user = get_object_or_404(users, pk=pk)
    verified = AuctionResult.objects.filter(
        status=AuctionResult.Status.COMPLETED, buyer_confirmed_at__isnull=False, seller_confirmed_at__isnull=False,
    )
    return Response({
        **public_participant(user),
        "purchases": verified.filter(winning_bid__bidder_id=pk).count(),
        "sales": verified.filter(seller_id=pk).count(),
    })


def minimum_bid(auction):
    if auction.highest_bid is None:
        return auction.start_price
    return auction.highest_bid + auction.min_increment


def auction_status(auction, now):
    if not auction.published or (now < auction.ends_at and not is_public_listing(auction.listing, now)):
        return "unpublished"
    if now >= auction.ends_at:
        return "ended"
    return "upcoming" if now < auction.starts_at else "active"


def serialize(auction, request, now, detail=False):
    listing = auction.listing
    result = {
        "id": auction.pk,
        "title": " ".join(filter(None, (listing.brand_name, listing.model_name, listing.trim_name))),
        "brand": listing.brand_name,
        "model": listing.model_name,
        "year": listing.production_year,
        "city": listing.city,
        "status": auction_status(auction, now),
        "start_price": str(auction.start_price),
        "min_increment": str(auction.min_increment),
        "deposit_amount": str(auction.deposit_amount),
        "highest_bid": str(auction.highest_bid) if auction.highest_bid is not None else None,
        "minimum_bid": str(minimum_bid(auction)),
        "bid_count": auction.bid_count,
        "starts_at": auction.starts_at,
        "ends_at": auction.ends_at,
    }
    if detail:
        result.update({
            "images": [request.build_absolute_uri(image.file.url) for image in listing.images.all() if image.file],
            "trim": listing.trim_name, "mileage": listing.mileage,
            "engine": listing.engine_description, "transmission": listing.get_transmission_display(),
            "fuel": listing.get_fuel_type_display(), "drivetrain": listing.get_drivetrain_display(),
            "color": listing.color, "body": listing.body_type, "condition": listing.get_condition_display(),
            "description": listing.description,
            "bids": [
                {"id": bid.pk, "amount": str(bid.amount), "created_at": bid.created_at}
                for bid in auction.bids.order_by("-id")[:10]
            ],
        })
    else:
        cover = auction.cover
        if cover:
            cover = request.build_absolute_uri(default_storage.url(cover))
        result["cover"] = cover
    return result


class AuctionPagination(PageNumberPagination):
    page_size = 8


def account_auctions(user, side):
    if side == "selling":
        return VehicleAuction.objects.filter(Q(listing__owner=user) | Q(result__seller=user))
    bids = VehicleAuctionBid.objects.filter(bidder=user, auction_id=OuterRef("pk")).order_by("-amount", "-pk")
    return VehicleAuction.objects.annotate(my_bid=Subquery(bids.values("amount")[:1])).filter(my_bid__isnull=False)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def my_auctions(request):
    side = request.query_params.get("side")
    if side not in ("buying", "selling"):
        return Response({"detail": "نوع سابقهٔ مزایده نامعتبر است."}, status=400)
    user = request.user
    queryset = account_auctions(user, side).select_related("listing__business", "result__winning_bid").order_by("-ends_at", "-pk")
    pager = AuctionPagination()
    now = timezone.now()
    items = []
    for auction in pager.paginate_queryset(queryset, request):
        result = getattr(auction, "result", None)
        bid = result.winning_bid if result else None
        won = bool(bid and bid.bidder_id == user.pk)
        can_follow = won if side == "buying" else bool(result and result.seller_id == user.pk)
        items.append({
            "id": auction.pk,
            "title": " ".join(filter(None, (auction.listing.brand_name, auction.listing.model_name, auction.listing.trim_name))),
            "ends_at": auction.ends_at,
            "status": auction_status(auction, now),
            "my_bid": str(auction.my_bid) if side == "buying" else None,
            "outcome": ("won" if won else "lost") if result and side == "buying" else None,
            "result_status": result.status if can_follow else None,
            "buyer_confirmed": bool(can_follow and result.buyer_confirmed_at),
            "seller_confirmed": bool(can_follow and result.seller_confirmed_at),
        })
    return pager.get_paginated_response(items)


@api_view(["GET"])
@permission_classes([AllowAny])
def auction_list(request):
    now = timezone.now()
    params = request.query_params
    base = public_auctions()
    queryset = base
    status = params.get("status")
    if status == "active":
        queryset = queryset.filter(starts_at__lte=now, ends_at__gt=now)
    elif status == "upcoming":
        queryset = queryset.filter(starts_at__gt=now)
    elif status == "ended":
        queryset = queryset.filter(ends_at__lte=now)

    brand, model = params.get("brand", "")[:100], params.get("model", "")[:120]
    brands = base.order_by("listing__brand_name").values_list("listing__brand_name", flat=True).distinct()[:200]
    model_source = base.filter(listing__brand_name=brand) if brand else base
    models = model_source.order_by("listing__model_name").values_list("listing__model_name", flat=True).distinct()[:200]
    if brand:
        queryset = queryset.filter(listing__brand_name=brand)
    if model:
        queryset = queryset.filter(listing__model_name=model)
    query = params.get("q", "").strip()[:100]
    for word in query.split():
        queryset = queryset.filter(
            Q(listing__brand_name__icontains=word) | Q(listing__model_name__icontains=word)
            | Q(listing__trim_name__icontains=word),
        )
    low, high = PRICE_RANGES.get(params.get("price"), (None, None))
    if low is not None:
        queryset = queryset.filter(start_price__gte=low)
    if high is not None:
        queryset = queryset.filter(start_price__lt=high)

    covers = VehicleListingImage.objects.filter(listing_id=OuterRef("listing_id"))
    queryset = queryset.annotate(cover=Subquery(covers.values("file")[:1]))
    ordering = SORTS.get(params.get("sort"))
    if ordering:
        queryset = queryset.order_by(ordering, "-pk")
    else:
        queryset = queryset.annotate(rank=Case(
            When(starts_at__gt=now, then=Value(1)),
            When(ends_at__lte=now, then=Value(2)),
            default=Value(0),
        )).order_by("rank", "ends_at", "-pk")

    paginator = AuctionPagination()
    page = paginator.paginate_queryset(queryset, request)
    response = paginator.get_paginated_response([serialize(item, request, now) for item in page])
    response.data.update(brands=list(brands), models=list(models))
    return response


@api_view(["GET"])
@permission_classes([AllowAny])
def auction_detail(request, pk):
    auction = public_auctions().prefetch_related("listing__images").filter(pk=pk).first()
    is_public = auction is not None
    if auction is None:
        if not request.user.is_authenticated:
            return Response({"detail": "مزایده در دسترس نیست."}, status=404)
        user = request.user
        accessible = VehicleAuction.objects.filter(
            Q(pk__in=account_auctions(user, "selling").values("pk"))
            | Q(pk__in=account_auctions(user, "buying").values("pk"))
            | Q(listing__business__owner=user)
            | Q(listing__business_id__in=BusinessMembership.objects.filter(
                user=user, status=BusinessMembership.Status.ACTIVE,
            ).values('business_id')),
        )
        auction = get_object_or_404(accessible.select_related("listing__business").prefetch_related("listing__images"), pk=pk)
    now = timezone.now()
    data = serialize(auction, request, now, detail=True)
    result = None
    if auction.ends_at <= now:
        results = AuctionResult.objects.filter(auction=auction).select_related("winning_bid__bidder", "seller")
        result = results.first()
        if result is None:
            finalize_auction(pk)
            result = results.first()
    data["result_status"] = result.status if result else None
    bid = result.winning_bid if result else None
    data["winner"] = public_participant(bid.bidder) if is_public and bid and bid.bidder.is_active else None
    data["seller"] = public_participant(result.seller) if is_public and bid and result.seller.is_active else None
    data["winning_amount"] = str(bid.amount) if bid else None
    return Response(data)


@api_view(["GET", "POST"])
@permission_classes([IsAdminUser])
def admin_auction_list(request):
    if request.method == 'POST':
        return create_from_request(request)
    queryset = managed_queryset()
    pager = AuctionPagination()
    data = [managed_data(auction, request) for auction in pager.paginate_queryset(queryset, request)]
    response = pager.get_paginated_response(data)
    response['Cache-Control'] = 'private, no-store'
    return response


class AdminAuctionChange(serializers.Serializer):
    deposit_amount = serializers.IntegerField(min_value=0, max_value=MAX_AMOUNT, required=False)
    status = serializers.ChoiceField(choices=(AuctionResult.Status.CANCELLED,), required=False)
    confirm_party = serializers.ChoiceField(choices=("buyer", "seller"), required=False)


@api_view(["PATCH"])
@permission_classes([IsAdminUser])
def admin_auction_change(request, pk):
    get_object_or_404(VehicleAuction, pk=pk)
    form = AdminAuctionChange(data=request.data)
    form.is_valid(raise_exception=True)
    change = form.validated_data
    if len(change) != 1:
        return Response({"detail": "یک تغییر انتخاب کنید."}, status=400)
    if "deposit_amount" in change:
        if not update_deposit(pk, change["deposit_amount"]):
            return Response({"detail": "بیعانه فقط پیش از شروع مزایده قابل تغییر است."}, status=409)
    else:
        finalize_auction(pk)
        if not update_result(pk, **change):
            return Response({"detail": "تغییر برای وضعیت فعلی معامله مجاز نیست."}, status=409)
    return Response(status=204)


class BidInput(serializers.Serializer):
    amount = serializers.RegexField(r"^[1-9][0-9]{0,18}\Z")
    accepted_rules = serializers.BooleanField()

    def validate_amount(self, value):
        amount = int(value)
        if amount > MAX_AMOUNT:
            raise serializers.ValidationError("مبلغ پیشنهاد بیش از سقف مجاز است.")
        return amount

    def validate_accepted_rules(self, value):
        if not value:
            raise serializers.ValidationError("پذیرش شرایط مزایده الزامی است.")
        return value


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def auction_bid(request, pk):
    user = request.user
    if not user.is_active or user.role not in User.PUBLIC_SIGNUP_ROLES or not user.is_phone_verified:
        return Response({"detail": "برای ثبت پیشنهاد، حساب فعال با شماره موبایل تأییدشده لازم است."}, status=403)

    form = BidInput(data=request.data)
    form.is_valid(raise_exception=True)
    amount = form.validated_data["amount"]
    try:
        request_id = UUID(request.headers.get("Idempotency-Key", ""))
    except ValueError:
        return Response({"detail": "شناسهٔ درخواست نامعتبر است."}, status=400)

    auction = get_object_or_404(public_auctions(), pk=pk)
    listing = auction.listing
    business = listing.business
    manages_business = business and (
        business.owner_id == user.pk or BusinessMembership.objects.filter(
            business=business, user=user, status=BusinessMembership.Status.ACTIVE,
        ).exists()
    )
    if listing.owner_id == user.pk or manages_business:
        return Response({"detail": "ثبت پیشنهاد برای آگهی خودتان مجاز نیست."}, status=403)

    bids = VehicleAuctionBid.objects.filter(auction_id=pk, bidder=user)
    previous = bids.filter(request_id=request_id).first()
    if previous:
        return replay_bid(previous, amount)

    now = timezone.now()
    if not auction.starts_at <= now < auction.ends_at:
        return Response({"detail": "زمان ثبت پیشنهاد برای این مزایده فعال نیست."}, status=409)
    minimum = minimum_bid(auction)
    if amount < minimum:
        return Response({"detail": "مبلغ از حداقل پیشنهاد مجاز کمتر است.", "minimum_bid": str(minimum)}, status=409)

    try:
        with transaction.atomic():
            current_listing = VehicleListing.objects.select_for_update().get(pk=listing.pk)
            if current_listing.updated_at != listing.updated_at:
                return Response({'detail': 'اطلاعات خودرو تغییر کرده است. جزئیات مزایده را دوباره بررسی کنید.'}, status=409)
            wallet = lock_wallet(user) if auction.deposit_amount else None
            if connection.features.has_select_for_update:
                VehicleAuction.objects.select_for_update().filter(pk=pk).first()
            # The conditional update serializes competing bids and rejects stale minimums.
            updated = VehicleAuction.objects.filter(
                public_listing_q("listing__"),
                pk=pk, published=True, result__isnull=True,
                starts_at__lte=Now(), ends_at__gt=Now(), start_price=auction.start_price,
                min_increment=auction.min_increment, highest_bid=auction.highest_bid,
                deposit_amount=auction.deposit_amount,
            ).update(highest_bid=amount, bid_count=F("bid_count") + 1, updated_at=Now())
            if updated:
                if wallet and not reserve_deposit(wallet, auction):
                    transaction.set_rollback(True)
                    return Response({"detail": "موجودی قابل استفاده برای ودیعه کافی نیست."}, status=409)
                bid = VehicleAuctionBid.objects.create(
                    auction_id=pk, bidder=user, amount=amount, request_id=request_id,
                )
                return Response({"id": bid.pk, "amount": str(bid.amount)}, status=201)
    except IntegrityError:
        previous = bids.filter(request_id=request_id).first()
        if previous:
            return replay_bid(previous, amount)
        raise

    previous = bids.filter(request_id=request_id).first()
    if previous:
        return replay_bid(previous, amount)
    return Response({"detail": "وضعیت مزایده تغییر کرده است. مبلغ و زمان را دوباره بررسی کنید."}, status=409)


def replay_bid(bid, amount):
    if bid.amount != amount:
        return Response({"detail": "این شناسه قبلاً برای مبلغ دیگری استفاده شده است."}, status=409)
    return Response({"id": bid.pk, "amount": str(bid.amount)})
