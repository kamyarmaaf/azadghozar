from datetime import timedelta
from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied
from apps.accounts.models import User
from .models import FreeListingPeriod, VehicleListing
from celery import shared_task


def current_period(user):
    return FreeListingPeriod.objects.filter(user=user, starts_at__lte=timezone.now(), ends_at__gt=timezone.now()).order_by('-ends_at').first()


def require_period(user, listing=None):
    # Every caller holds this user's row lock until the listing transaction commits.
    User.objects.select_for_update().get(pk=user.pk)
    from apps.businesses.gallery_plan import entitlement
    from apps.accounts.services.point_rewards import extra_credit, prior_credit
    prior = prior_credit(user, listing)
    try:
        gallery = entitlement(user, listing)
    except PermissionDenied as error:
        if isinstance(error.detail, dict) and str(error.detail.get('code')) == 'gallery_quota_exhausted':
            credit = extra_credit(user, listing)
            if credit:
                return credit
        raise
    if gallery is not None:
        return prior or gallery
    period = current_period(user)
    if not period:
        raise PermissionDenied({'detail': 'ابتدا پلن رایگان یک‌ماهه را از صفحه تعرفه‌ها فعال کنید.', 'code': 'plan_required'})
    if prior:
        return prior
    if listing and period.listing_id == listing.pk:
        return period
    if period.consumed or (period.listing_id and period.listing.status != VehicleListing.Status.REJECTED):
        credit = extra_credit(user, listing)
        if credit:
            return credit
        raise PermissionDenied({'detail': 'سهمیه یک آگهی این دوره مصرف یا برای آگهی در انتظار بررسی رزرو شده است.', 'code': 'plan_quota_exhausted'})
    return period


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
@transaction.atomic
def listing_plan(request):
    User.objects.select_for_update().get(pk=request.user.pk)
    from apps.businesses.gallery_plan import eligible_business, current_cycle, serialize
    business = eligible_business(request.user)
    cycle = current_cycle(business) if business else None
    if cycle is not None:
        from apps.businesses.gallery_plan import benefits
        from apps.accounts.services.point_rewards import credit_counts
        point_credits = credit_counts(request.user, cycle=cycle)
        base = serialize(business, cycle)
        response = Response({**base, **point_credits,
            'limit': base['limit'] + point_credits['point_credits_used'] + point_credits['point_credits_remaining'],
            'used': base['used'] + point_credits['point_credits_used'],
            'remaining': base['remaining'] + point_credits['point_credits_remaining'],
            'plan': 'gallery', 'free_boosts': benefits(cycle)['boosts'], 'listing_id': None})
        response['Cache-Control'] = 'private, no-store'
        return response
    period = current_period(request.user)
    if request.method == 'POST' and period is None:
        now = timezone.now()
        period = FreeListingPeriod.objects.create(user=request.user, starts_at=now, ends_at=now + timedelta(days=30))
    occupied = bool(period and (period.consumed or (period.listing_id and period.listing.status != 'rejected')))
    last = None if period else FreeListingPeriod.objects.filter(user=request.user, ends_at__lte=timezone.now()).order_by('-ends_at', '-id').first()
    from apps.accounts.services.point_rewards import credit_counts
    credits = credit_counts(request.user, period=period)
    response = Response({'active': bool(period), 'starts_at': period.starts_at if period else None,
        'ends_at': period.ends_at if period else None, **credits,
        'limit': 1 + credits['point_credits_used'] + credits['point_credits_remaining'],
        'remaining': int(bool(period) and not occupied) + (credits['point_credits_remaining'] if period else 0),
        'free_boosts': 0, 'listing_id': period.listing_id if period else None,
        'used': int(occupied) + credits['point_credits_used'], 'consumed': bool(period and period.consumed),
        'reserved': bool(occupied and not period.consumed),
        'last_period': {'starts_at': last.starts_at, 'ends_at': last.ends_at, 'consumed': last.consumed} if last else None})
    response['Cache-Control'] = 'private, no-store'
    return response


@shared_task(queue='listing_alerts')
def expire_free_listings():
    # Older edits could leave an expired publication pending or rejected.
    # Moving these rows out of moderation must never refund spent quota.
    return VehicleListing.objects.filter(
        status__in=['active', 'pending', 'rejected'], expires_at__lte=timezone.now(),
    ).update(status='expired')


def attach_period(period, listing, consume=False):
    from apps.businesses.models import GalleryCycle
    from apps.businesses.gallery_plan import attach
    from apps.accounts.models import PointListingCredit
    if isinstance(period, PointListingCredit):
        from apps.accounts.services.point_rewards import attach_credit
        attach_credit(period, listing, consume)
    elif isinstance(period, GalleryCycle):
        attach(period, listing, consume)
    else:
        period.listing = listing
        if consume:
            period.consumed = True
        period.save(update_fields=['listing', 'consumed'])
