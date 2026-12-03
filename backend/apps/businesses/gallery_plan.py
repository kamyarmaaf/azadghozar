from datetime import timedelta
from uuid import UUID
from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.response import Response
from apps.accounts.models import User
from apps.catalog.models import VehicleListing
from apps.operations.wallet import lock_wallet, held_amount, available_balance
from .models import BusinessProfile, GalleryPlan, GalleryCycle, GalleryAllocation, GalleryPurchase, GalleryBoost
from .permissions import accessible_business, owned_business

TIERS = {'standard': {'price': 8000000, 'listings': 18, 'boosts': 3}, 'pro': {'price': 12000000, 'listings': 25, 'boosts': 6}, 'agency': {'price': 15000000, 'listings': 38, 'boosts': 15}}
TERM_PRICES = {'standard': {3: 8000000, 6: 15000000, 12: 29000000},
    'pro': {3: 12000000, 6: 21000000, 12: 45000000},
    'agency': {3: 15000000, 6: 26000000, 12: 55000000}}
TIER_RANK = {'standard': 0, 'pro': 1, 'agency': 2}


def has_professional_access(user, listing=None):
    if not user or not user.is_authenticated:
        return False
    business = eligible_business(user)
    if not business or (listing and listing.business_id != business.pk):
        return False
    now = timezone.now()
    return GalleryPlan.objects.filter(business=business, tier__in=['pro', 'agency'], starts_at__lte=now, ends_at__gt=now).exists()


def benefits(cycle):
    return TIERS[cycle.plan.tier]


def eligible_business(user):
    try:
        business = accessible_business(user, manage_listings=True)
    except PermissionDenied:
        return None
    if business.kind not in ('gallery', 'agency') or business.verification_status != 'verified':
        return None
    return business


def current_cycle(business):
    BusinessProfile.objects.select_for_update().get(pk=business.pk)
    now = timezone.now()
    plan = GalleryPlan.objects.filter(business=business, starts_at__lte=now, ends_at__gt=now).order_by('-id').first()
    if not plan:
        return None
    number = min(plan.term_months - 1, (now - plan.starts_at).days // 30)
    return GalleryCycle.objects.get_or_create(plan=plan, number=number)[0]


def occupied(cycle):
    return cycle.allocations.filter(Q(consumed=True) | Q(listing__isnull=False) & ~Q(listing__status='rejected')).count()


def entitlement(user, listing=None):
    # Editing/moderating an existing business ad uses that business's plan even
    # if its recorded creator has left. Keep creator-linked point/free credits
    # intact in require_period(); creation still requires current membership.
    if listing is not None and listing.business_id:
        business = listing.business
        if business.kind not in ('gallery', 'agency') or business.verification_status != 'verified':
            return None
    else:
        business = eligible_business(user)
    if not business:
        return None
    cycle = current_cycle(business)
    if cycle is None:
        return None
    if listing and listing.business_id != business.pk:
        return None
    if listing:
        prior = GalleryAllocation.objects.filter(listing=listing).first()
        if prior and (prior.consumed or (prior.cycle.plan_id == cycle.plan_id and listing.status != 'rejected')):
            return cycle
    if occupied(cycle) >= benefits(cycle)['listings'] + cycle.extra_credits:
        raise PermissionDenied({'detail': 'سهمیه آگهی این ماه تمام شده است؛ بسته ۵ اعتبار اضافه تهیه کنید یا از اعتبار امتیازی استفاده کنید.', 'code': 'gallery_quota_exhausted'})
    return cycle


def attach(cycle, listing, consume=False):
    allocation, _ = GalleryAllocation.objects.get_or_create(listing=listing, defaults={'cycle': cycle})
    if not allocation.consumed and (listing.status == 'rejected' or allocation.cycle.plan_id != cycle.plan_id):
        allocation.cycle = cycle
        allocation.save(update_fields=['cycle'])
    if consume and not allocation.consumed:
        allocation.consumed = True
        allocation.save(update_fields=['consumed'])


def serialize(business, cycle, user=None):
    if not cycle:
        return {'active': False, 'business_id': business.pk, 'price': 8000000, 'bundle_price': 3000000}
    start = cycle.plan.starts_at + timedelta(days=30 * cycle.number)
    rules = benefits(cycle)
    used = occupied(cycle)
    result = {'active': True, 'business_id': business.pk, 'plan_id': cycle.plan_id, 'tier': cycle.plan.tier,
        'term_months': cycle.plan.term_months, 'starts_at': cycle.plan.starts_at,
        'price': TERM_PRICES[cycle.plan.tier][cycle.plan.term_months], 'bundle_price': 3000000,
        'ends_at': cycle.plan.ends_at, 'cycle_ends_at': min(start + timedelta(days=30), cycle.plan.ends_at),
        'limit': rules['listings'] + cycle.extra_credits, 'used': used, 'remaining': max(0, rules['listings'] + cycle.extra_credits - used),
        'boosts_remaining': max(0, rules['boosts'] - cycle.boosts.count()), 'professional': cycle.plan.tier in ('pro', 'agency'),
        'pins_remaining': max(0, 10-cycle.pins.count()) if cycle.plan.tier == 'agency' else 0}
    if user:
        from apps.accounts.services.point_rewards import credit_counts
        credits = credit_counts(user, cycle=cycle)
        result.update(credits)
        result['limit'] += credits['point_credits_used'] + credits['point_credits_remaining']
        result['used'] += credits['point_credits_used']
        result['remaining'] += credits['point_credits_remaining']
    return result


def request_key(request):
    try:
        return UUID(request.headers.get('Idempotency-Key', ''))
    except (ValueError, TypeError):
        raise ValidationError('شناسه درخواست معتبر لازم است.')


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
@transaction.atomic
def gallery_plan(request):
    User.objects.select_for_update().get(pk=request.user.pk)
    business = eligible_business(request.user)
    if not business:
        raise PermissionDenied('پلن اتوگالری برای نمایشگاه تأییدشده فعال است.')
    cycle = current_cycle(business)
    if request.method == 'GET':
        return Response(serialize(business, cycle, request.user))
    if business.owner_id != request.user.pk:
        raise PermissionDenied('خرید فقط توسط مالک نمایشگاه انجام می‌شود.')
    key = request_key(request)
    kind = request.data.get('kind')
    tier = request.data.get('tier', 'standard')
    if not isinstance(tier, str) or tier not in TIERS:
        raise ValidationError('پلن انتخاب‌شده معتبر نیست.')
    if (tier == 'agency') != (business.kind == 'agency'):
        raise PermissionDenied('پلن نمایندگی فقط برای پروفایل نمایندگی تأییدشده توسط مدیر فعال است.')
    if kind not in ('plan', 'bundle'):
        raise ValidationError('نوع خرید معتبر نیست.')
    term = request.data.get('term_months', 3)
    if kind == 'plan' and (type(term) is not int or term not in (3, 6, 12)):
        raise ValidationError('مدت اشتراک باید ۳، ۶ یا ۱۲ ماه باشد.')
    replace_id = request.data.get('replace_plan_id')
    if replace_id is not None and (type(replace_id) is not int or replace_id <= 0):
        raise ValidationError('شناسه اشتراک قبلی معتبر نیست.')
    prior = GalleryPurchase.objects.filter(user=request.user, request_id=key).first()
    if prior:
        replaced = GalleryPlan.objects.filter(replaced_by=prior.plan).values_list('id', flat=True).first()
        if (prior.kind != kind or prior.plan.business_id != business.pk or prior.tier != tier
                or (kind == 'plan' and (prior.plan.term_months != term or replaced != replace_id))):
            return Response({'detail': 'شناسه برای خرید دیگری استفاده شده است.'}, status=409)
        return Response({**serialize(business, cycle, request.user), 'purchase_id': prior.pk, 'replayed': True})
    if kind == 'plan' and cycle:
        old = cycle.plan
        higher = TIER_RANK[tier] >= TIER_RANK[old.tier] and term >= old.term_months and (tier != old.tier or term != old.term_months)
        if not higher:
            return Response({'detail': 'در میانه دوره فقط انتخاب سطح بالاتر یا مدت طولانی‌تر، بدون کاهش سطح یا مدت، مجاز است.'}, status=409)
        if replace_id != old.pk:
            return Response({'detail': 'جایگزینی اشتراک فعال با پرداخت کامل و بدون بازگشت اعتبار نیازمند تأیید دوباره است.', 'code': 'replacement_confirmation_required'}, status=409)
    elif kind == 'plan' and replace_id is not None:
        return Response({'detail': 'وضعیت اشتراک تغییر کرده است؛ صفحه را به‌روز و خرید را دوباره تأیید کنید.'}, status=409)
    if kind == 'bundle' and cycle is None:
        raise ValidationError('برای خرید اعتبار اضافه، ابتدا اشتراک اتوگالری را فعال کنید.')
    if kind == 'bundle' and tier != cycle.plan.tier:
        raise ValidationError('بسته اعتبار باید با پلن فعال شما یکسان باشد.')
    amount = TERM_PRICES[tier][term] if kind == 'plan' else 3000000
    wallet = lock_wallet(request.user)
    available = available_balance(wallet, held_amount(wallet))
    if available < amount:
        return Response({'detail': 'موجودی قابل استفاده کافی نیست؛ کیف پول را شارژ کنید.',
            'required_topup': str(amount - available), 'amount': str(amount), 'available': str(available)}, status=402)
    initial = min(amount, wallet.initial_credit)
    sandbox = amount - initial
    if sandbox and not settings.WALLET_SANDBOX_ENABLED:
        raise ValidationError('اعتبار آزمایشی در این محیط قابل مصرف نیست.')
    wallet.initial_credit -= initial
    wallet.sandbox_credit -= sandbox
    wallet.save(update_fields=['initial_credit', 'sandbox_credit'])
    if kind == 'plan':
        now = timezone.now()
        old_plan = cycle.plan if cycle else None
        plan = GalleryPlan.objects.create(business=business, tier=tier, term_months=term, starts_at=now, ends_at=now + timedelta(days=30 * term))
        if old_plan:
            old_plan.ends_at = now
            old_plan.replaced_by = plan
            old_plan.save(update_fields=['ends_at', 'replaced_by'])
        cycle = GalleryCycle.objects.create(plan=plan, number=0)
    else:
        cycle.extra_credits += 5
        cycle.save(update_fields=['extra_credits'])
    receipt = GalleryPurchase.objects.create(user=request.user, request_id=key, kind=kind, tier=tier, amount=amount,
        initial_debit=initial, sandbox_debit=sandbox, plan=cycle.plan, cycle=cycle if kind == 'bundle' else None)
    return Response({**serialize(business, cycle, request.user), 'purchase_id': receipt.pk}, status=201)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@transaction.atomic
def boost(request, pk):
    User.objects.select_for_update().get(pk=request.user.pk)
    business = eligible_business(request.user)
    if not business:
        raise PermissionDenied('بوست رایگان برای پلن شخصی فعال نیست.')
    cycle = current_cycle(business)
    if cycle is None:
        raise PermissionDenied('اشتراک فعال اتوگالری لازم است.')
    key = request_key(request)
    previous = GalleryBoost.objects.filter(user=request.user, request_id=key).first()
    if previous:
        if previous.listing_id != pk:
            return Response({'detail': 'شناسه برای آگهی دیگری استفاده شده است.'}, status=409)
        return Response({'detail': 'بوست قبلاً انجام شده است.', 'boosts_remaining': max(0, benefits(cycle)['boosts']-cycle.boosts.count())})
    listing = get_object_or_404(VehicleListing.objects.select_for_update(), pk=pk, business=business, status='active')
    if listing.expires_at and listing.expires_at <= timezone.now():
        raise ValidationError('آگهی منقضی شده است.')
    if request.data.get('confirmed') is not True:
        raise ValidationError('بوست نیازمند تأیید شماست.')
    if cycle.boosts.count() >= benefits(cycle)['boosts']:
        raise PermissionDenied('سهمیه بوست این ماه مصرف شده است.')
    GalleryBoost.objects.create(cycle=cycle, listing=listing, user=request.user, request_id=key)
    listing.boosted_at = timezone.now()
    listing.save(update_fields=['boosted_at'])
    return Response({'detail': 'آگهی به بالای فهرست منتقل شد.', 'boosts_remaining': benefits(cycle)['boosts']-cycle.boosts.count()})
