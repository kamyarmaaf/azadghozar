"""Read-only auction tracking for the currently accessible business."""
from django.utils import timezone
from django.db.models import Q
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.businesses.permissions import accessible_business
from apps.catalog.auctions import AuctionPagination, auction_status
from apps.catalog.models import VehicleAuction
from apps.catalog.visibility import public_listing_q


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def business_auctions(request):
    business = accessible_business(request.user)
    queryset = VehicleAuction.objects.filter(listing__business=business).select_related(
        'listing__business', 'result__winning_bid',
    ).only(
        'id', 'listing_id', 'published', 'starts_at', 'ends_at', 'start_price', 'highest_bid', 'deposit_amount', 'bid_count',
        'listing__id', 'listing__brand_name', 'listing__model_name', 'listing__trim_name', 'listing__status',
        'listing__expires_at', 'listing__business_id', 'listing__business__verification_status',
        'result__id', 'result__auction_id', 'result__winning_bid_id', 'result__status',
        'result__buyer_confirmed_at', 'result__seller_confirmed_at', 'result__winning_bid__id', 'result__winning_bid__amount',
    ).order_by('-ends_at', '-pk')
    state = request.query_params.get('status', 'all')
    if state not in ('all', 'active', 'upcoming', 'ended', 'unpublished'):
        return Response({'detail': 'وضعیت مزایده معتبر نیست.'}, status=400)
    now = timezone.now()
    # Match the status displayed on the detail page, including hidden listings.
    if state == 'ended':
        queryset = queryset.filter(published=True, ends_at__lte=now)
    elif state in ('active', 'upcoming'):
        queryset = queryset.filter(public_listing_q('listing__', at=now), published=True, ends_at__gt=now)
        queryset = queryset.filter(starts_at__lte=now) if state == 'active' else queryset.filter(starts_at__gt=now)
    elif state == 'unpublished':
        queryset = queryset.filter(Q(published=False) | (Q(ends_at__gt=now) & ~public_listing_q('listing__', at=now)))

    pager = AuctionPagination()
    items = []
    for auction in pager.paginate_queryset(queryset, request):
        result = getattr(auction, 'result', None)
        winning_bid = result.winning_bid if result else None
        items.append({
            'id': auction.pk,
            'listing_id': auction.listing_id,
            'title': ' '.join(filter(None, (auction.listing.brand_name, auction.listing.model_name, auction.listing.trim_name))),
            'status': auction_status(auction, now),
            'starts_at': auction.starts_at,
            'ends_at': auction.ends_at,
            'start_price': str(auction.start_price),
            'highest_bid': str(auction.highest_bid) if auction.highest_bid is not None else None,
            'deposit_amount': str(auction.deposit_amount),
            'bid_count': auction.bid_count,
            'my_bid': None,
            'outcome': None,
            'result_status': result.status if result else None,
            'winning_amount': str(winning_bid.amount) if winning_bid else None,
            'buyer_confirmed': bool(result and result.buyer_confirmed_at),
            'seller_confirmed': bool(result and result.seller_confirmed_at),
        })
    response = pager.get_paginated_response(items)
    response['Cache-Control'] = 'private, no-store'
    return response
