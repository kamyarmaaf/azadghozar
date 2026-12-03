from uuid import UUID

from django.core.files.storage import default_storage
from django.db.models import Exists, OuterRef, Q, Subquery
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response

from apps.operations.models import AuctionDeposit
from .auction_management import AuctionDraftInput, create_auction, update_draft, set_publication, archive_draft
from .models import VehicleAuction, VehicleAuctionBid, VehicleListing, VehicleListingImage
from .pagination import ComparisonCandidatePagination
from .visibility import is_public_listing, public_listing_q


def managed_queryset():
    return VehicleAuction.objects.select_related(
        'listing__business', 'listing__owner', 'result__winning_bid__bidder', 'result__seller',
    ).annotate(
        actual_bids=Exists(VehicleAuctionBid.objects.filter(auction_id=OuterRef('pk'))),
        actual_deposits=Exists(AuctionDeposit.objects.filter(auction_id=OuterRef('pk'))),
    ).order_by('-pk')


def candidate_data(listing, request):
    path = getattr(listing, 'cover', None)
    if not hasattr(listing, 'cover'):
        path = listing.images.order_by('sort_order', 'pk').values_list('file', flat=True).first()
    return {
        'id': listing.pk, 'title': f'{listing.brand_name} {listing.model_name} {listing.trim_name}'.strip(),
        'city': listing.city, 'owner_name': listing.owner.display_name,
        'expires_at': listing.expires_at, 'updated_at': listing.updated_at,
        'eligible': is_public_listing(listing, timezone.now()),
        'cover': request.build_absolute_uri(default_storage.url(path)) if path else None,
    }


def managed_data(auction, request, *, configuration=False):
    listing, now = auction.listing, timezone.now()
    result = getattr(auction, 'result', None)
    bid = result.winning_bid if result else None
    locked = bool(auction.bid_count or auction.actual_bids or auction.actual_deposits or result)
    eligible = is_public_listing(listing, now)
    within_expiry = not listing.expires_at or auction.ends_at <= listing.expires_at
    data = {
        'id': auction.pk, 'title': f'{listing.brand_name} {listing.model_name}', 'listing_id': listing.pk,
        'published': auction.published, 'starts_at': auction.starts_at, 'ends_at': auction.ends_at,
        'start_price': str(auction.start_price), 'min_increment': str(auction.min_increment),
        'deposit_amount': str(auction.deposit_amount), 'bid_count': auction.bid_count,
        'updated_at': auction.updated_at, 'listing_updated_at': listing.updated_at,
        'listing_expires_at': listing.expires_at, 'first_published_at': auction.first_published_at,
        'draft_editable': not auction.published and not auction.first_published_at and not locked,
        'publishable': not auction.published and auction.starts_at > now and not locked and eligible and within_expiry,
        'withdrawable': auction.published and auction.starts_at > now and not locked,
        'archivable': not auction.published and not locked,
        'deposit_editable': auction.starts_at > now and not locked,
        'status': result.status if result else None,
        'seller': (result.seller.get_full_name() or result.seller.get_username()) if result else None,
        'winner': (bid.bidder.get_full_name() or bid.bidder.get_username()) if bid else None,
        'winning_amount': str(bid.amount) if bid else None,
        'buyer_confirmed': bool(result and result.buyer_confirmed_at),
        'seller_confirmed': bool(result and result.seller_confirmed_at),
        'publication_block_reason': '' if eligible and within_expiry else 'آگهی فعال نیست، مجموعه تأیید نشده یا پایان مزایده پس از انقضای آگهی است.',
    }
    if configuration:
        data['listing'] = candidate_data(listing, request)
    return data


def create_from_request(request):
    try:
        key = UUID(request.headers.get('Idempotency-Key', ''))
    except (ValueError, TypeError, AttributeError):
        raise ValidationError({'detail': 'شناسهٔ ثبت پیش‌نویس معتبر نیست.'})
    form = AuctionDraftInput(data=request.data)
    form.is_valid(raise_exception=True)
    auction, created = create_auction(form.validated_data, request.user, key)
    auction = managed_queryset().get(pk=auction.pk)
    return Response(managed_data(auction, request, configuration=True), status=201 if created else 200,
                    headers={'Cache-Control': 'private, no-store'})


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_auction_candidates(request):
    # A bounded private picker; draft reservations count too, to avoid parallel auctions.
    other = VehicleAuction.objects.filter(listing_id=OuterRef('pk')).filter(
        Q(result__isnull=True) | Q(result__status='pending'),
    )
    current = request.query_params.get('auction_id')
    if current:
        if not current.isascii() or not current.isdigit() or len(current) > 18:
            raise ValidationError({'auction_id': 'شناسهٔ مزایده معتبر نیست.'})
        other = other.exclude(pk=int(current))
    queryset = VehicleListing.objects.filter(public_listing_q()).annotate(occupied=Exists(other)).filter(occupied=False)
    query = request.query_params.get('q', '').strip()[:100].translate(str.maketrans('۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩', '01234567890123456789'))
    words = [] if query.isascii() and query.isdigit() and len(query) <= 18 else query.split()[:8]
    if query and not words:
        queryset = queryset.filter(pk=int(query))
    for word in words:
        term = Q(brand_name__icontains=word) | Q(model_name__icontains=word) | Q(trim_name__icontains=word) | Q(city__icontains=word)
        if word.isascii() and word.isdigit() and len(word) <= 18:
            term |= Q(pk=int(word))
        queryset = queryset.filter(term)
    cover = VehicleListingImage.objects.filter(listing_id=OuterRef('pk')).order_by('sort_order', 'pk')
    queryset = queryset.select_related('owner', 'business').annotate(cover=Subquery(cover.values('file')[:1]))
    pager = ComparisonCandidatePagination()
    data = [candidate_data(listing, request) for listing in pager.paginate_queryset(queryset, request)]
    response = pager.get_paginated_response(data)
    response['Cache-Control'] = 'private, no-store'
    return response


@api_view(['GET', 'PATCH'])
@permission_classes([IsAdminUser])
def admin_auction_configuration(request, pk):
    get_object_or_404(VehicleAuction, pk=pk)
    if request.method == 'PATCH':
        form = AuctionDraftInput(data=request.data)
        form.is_valid(raise_exception=True)
        update_draft(pk, form.validated_data)
    auction = get_object_or_404(managed_queryset(), pk=pk)
    return Response(managed_data(auction, request, configuration=True), headers={'Cache-Control': 'private, no-store'})


@api_view(['POST'])
@permission_classes([IsAdminUser])
def admin_auction_publication(request, pk, action):
    if action == 'archive':
        archive_draft(pk, request.data.get('expected_updated_at'))
    else:
        set_publication(pk, action == 'publish', request.data.get('expected_updated_at'), request.data.get('expected_listing_updated_at'))
    auction = managed_queryset().get(pk=pk)
    return Response(managed_data(auction, request, configuration=True), headers={'Cache-Control': 'private, no-store'})
