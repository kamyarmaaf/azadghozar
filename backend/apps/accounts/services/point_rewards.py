from django.db.models import Q, Sum, Subquery, OuterRef, BigIntegerField, Value
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied
from apps.accounts.models import User, ReferralPointEntry, PointRedemption, PointListingCredit


def point_totals(user):
    # One statement gives readers a consistent balance during concurrent awards/spends.
    earned = ReferralPointEntry.objects.filter(user=OuterRef('pk')).values('user').annotate(total=Sum('points')).values('total')
    spent = PointRedemption.objects.filter(user=OuterRef('pk')).values('user').annotate(total=Sum('cost')).values('total')
    totals = User.objects.filter(pk=user.pk).annotate(
        earned=Coalesce(Subquery(earned), Value(0), output_field=BigIntegerField()),
        spent=Coalesce(Subquery(spent), Value(0), output_field=BigIntegerField())).values('earned', 'spent').get()
    return {**totals, 'balance': totals['earned'] - totals['spent']}


def available_credits(user):
    return PointListingCredit.objects.filter(user=user, consumed=False).filter(Q(listing__isnull=True) | Q(listing__status='rejected'))


def prior_credit(user, listing):
    return PointListingCredit.objects.filter(user=user, listing=listing).first() if listing else None


def extra_credit(user, listing=None):
    # Callers hold the user's row lock, including during create and moderation.
    prior = prior_credit(user, listing)
    return prior or available_credits(user).order_by('id').first()


def credit_counts(user, period=None, cycle=None):
    available = available_credits(user).count()
    used = PointListingCredit.objects.filter(user=user)
    if cycle:
        used = used.filter(gallery_cycle=cycle)
    elif period:
        used = used.filter(free_period=period)
    else:
        return {'point_credits_remaining': available, 'point_credits_used': 0}
    busy = used.filter(Q(consumed=True) | Q(listing__isnull=False) & ~Q(listing__status='rejected')).count()
    return {'point_credits_remaining': available, 'point_credits_used': busy}


def attach_credit(credit, listing, consume=False):
    if credit.consumed and credit.listing_id != listing.pk:
        raise PermissionDenied('این اعتبار قبلاً مصرف شده است.')
    if credit.listing_id != listing.pk or (credit.free_period_id is None and credit.gallery_cycle_id is None):
        from apps.businesses.gallery_plan import eligible_business, current_cycle
        from apps.catalog.listing_plans import current_period
        business = eligible_business(credit.user)
        cycle = current_cycle(business) if business and listing.business_id == business.pk else None
        credit.gallery_cycle = cycle
        credit.free_period = None if cycle else current_period(credit.user)
    credit.listing = listing
    credit.consumed = credit.consumed or consume
    credit.save(update_fields=['listing', 'consumed', 'gallery_cycle', 'free_period'])


def boost_targets(user):
    from apps.catalog.models import VehicleListing
    return VehicleListing.objects.filter(owner=user, status='active').filter(
        Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now())).filter(
        Q(business__isnull=True) | Q(business__owner=user, business__verification_status='verified'))
