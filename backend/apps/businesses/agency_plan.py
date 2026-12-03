from datetime import timedelta
from statistics import median
from django.db import transaction
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from apps.accounts.models import User
from apps.catalog.models import VehicleListing
from apps.operations.models import ListingActivity
from .models import AgencyPin
from .gallery_plan import eligible_business, current_cycle, request_key


def agency_cycle(user):
    business = eligible_business(user)
    cycle = current_cycle(business) if business else None
    if not cycle or business.kind != 'agency' or cycle.plan.tier != 'agency':
        raise PermissionDenied('اشتراک فعال و تأیید مدیر برای نمایندگی لازم است.')
    return business, cycle


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@transaction.atomic
def pin_listing(request, pk):
    User.objects.select_for_update().get(pk=request.user.pk)
    business, cycle = agency_cycle(request.user)
    key = request_key(request)
    prior = AgencyPin.objects.filter(user=request.user, request_id=key).first()
    if prior:
        if prior.listing_id != pk:
            return Response({'detail': 'شناسه برای آگهی دیگری استفاده شده است.'}, status=409)
        return Response({'ends_at': prior.ends_at, 'pins_remaining': max(0, 10-cycle.pins.count())})
    listing = get_object_or_404(VehicleListing.objects.select_for_update(), pk=pk, business=business, status='active')
    now = timezone.now()
    if listing.expires_at and listing.expires_at <= now:
        raise ValidationError('آگهی منقضی شده است.')
    if request.data.get('confirmed') is not True:
        raise ValidationError('مصرف سهمیه پین به تأیید شما نیاز دارد.')
    if listing.pinned_until and listing.pinned_until > now:
        return Response({'detail': 'این آگهی هنوز پین فعال دارد.'}, status=409)
    if cycle.pins.count() >= 10:
        raise PermissionDenied('۱۰ پین این ماه مصرف شده است.')
    end = now + timedelta(hours=24)
    if listing.expires_at:
        end = min(end, listing.expires_at)
    listing.pinned_until = end
    listing.save(update_fields=['pinned_until'])
    AgencyPin.objects.create(user=request.user, cycle=cycle, listing=listing, request_id=key, ends_at=end)
    return Response({'ends_at': end, 'pins_remaining': 10-cycle.pins.count()})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
@transaction.atomic
def agency_insights(request):
    business, _ = agency_cycle(request.user)
    now = timezone.now()
    since = now-timedelta(days=30)
    events = ListingActivity.objects.filter(listing__business=business, created_at__gte=now-timedelta(days=60))
    counts = events.aggregate(
        views=Count('id', filter=Q(kind='view', created_at__gte=since)),
        contacts=Count('id', filter=Q(kind='contact', created_at__gte=since)),
        previous_views=Count('id', filter=Q(kind='view', created_at__lt=since)),
        previous_contacts=Count('id', filter=Q(kind='contact', created_at__lt=since)))
    candidates = list(VehicleListing.objects.filter(business=business, status='active',
        published_at__lte=now-timedelta(days=15)).filter(Q(expires_at__isnull=True) | Q(expires_at__gt=now))
        .order_by('-published_at').values('id', 'brand_name', 'model_name', 'view_count')[:200])
    enough = len(candidates) >= 5 and sum(item['view_count'] for item in candidates) >= 100
    cutoff = median(item['view_count'] for item in candidates) / 2 if enough else 0
    suggestions = sorted([item for item in candidates if item['view_count'] < cutoff], key=lambda item: item['view_count'])[:5]
    return Response({'since': since, 'until': now, **counts, 'enough_data': enough, 'sample_size': len(candidates), 'suggestions': suggestions})
