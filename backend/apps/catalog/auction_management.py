"""One lock order and publication policy for the website and Django management."""
import hashlib
import json
from datetime import datetime, timezone as datetime_timezone

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import serializers
from rest_framework.exceptions import APIException, ValidationError

from apps.businesses.models import BusinessProfile
from apps.operations.models import AuctionDeposit
from .listing_moderation import require_listing_version
from .models import AuctionResult, VehicleAuction, VehicleListing
from .visibility import is_public_listing

MAX_AMOUNT = 10**18


class AuctionManagementConflict(APIException):
    status_code = 409


def conflict(message, code='auction_changed', **extra):
    raise AuctionManagementConflict({'detail': message, 'code': code, **extra})


class AuctionDraftInput(serializers.Serializer):
    listing_id = serializers.IntegerField(min_value=1, max_value=2**63 - 1)
    start_price = serializers.IntegerField(min_value=1, max_value=MAX_AMOUNT)
    min_increment = serializers.IntegerField(min_value=1, max_value=MAX_AMOUNT)
    deposit_amount = serializers.IntegerField(min_value=0, max_value=MAX_AMOUNT)
    starts_at = serializers.DateTimeField()
    ends_at = serializers.DateTimeField()
    expected_listing_updated_at = serializers.CharField()
    expected_updated_at = serializers.CharField(required=False)

    def validate(self, data):
        unknown = set(self.initial_data) - set(self.fields)
        if unknown:
            raise ValidationError({'detail': 'فقط اطلاعات فرم پیش‌نویس را بفرستید؛ انتشار مرحلهٔ جداگانه دارد.'})
        for name in ('starts_at', 'ends_at'):
            raw = self.initial_data.get(name)
            try:
                raw_date = parse_datetime(raw) if isinstance(raw, str) else raw
            except (ValueError, TypeError):
                raw_date = None
            if not isinstance(raw_date, datetime) or timezone.is_naive(raw_date):
                raise ValidationError({name: 'زمان را با منطقهٔ زمانی تهران یا UTC وارد کنید.'})
        if data['ends_at'] <= data['starts_at']:
            raise ValidationError({'ends_at': 'پایان مزایده باید بعد از شروع باشد.'})
        return data


def require_auction_version(auction, expected):
    try:
        stamp = parse_datetime(expected) if isinstance(expected, str) else None
    except (ValueError, TypeError):
        stamp = None
    if stamp is None or timezone.is_naive(stamp):
        raise ValidationError({'expected_updated_at': 'جزئیات تازهٔ مزایده را دوباره دریافت کنید.'})
    if auction.updated_at != stamp:
        conflict('مزایده پس از دریافت شما تغییر کرده است. جزئیات تازه را بررسی کنید.')


def committed(auction):
    return bool(auction.bid_count or auction.bids.exists() or AuctionDeposit.objects.filter(auction=auction).exists() or AuctionResult.objects.filter(auction=auction).exists())


def competing_auctions(listing_id, exclude=None):
    return VehicleAuction.objects.filter(listing_id=listing_id).exclude(pk=exclude).filter(
        Q(result__isnull=True) | Q(result__status=AuctionResult.Status.PENDING),
    )


def _lock_listings(ids):
    # Match publication's business -> listing order, then lock the auction last.
    refs = list(VehicleListing.objects.filter(pk__in=ids).values('id', 'business_id'))
    if len(refs) != len(set(ids)):
        raise ValidationError({'listing_id': 'خودرو پیدا نشد. دوباره جست‌وجو کنید.'})
    businesses = {row.pk: row for row in BusinessProfile.objects.select_for_update().filter(
        pk__in=[ref['business_id'] for ref in refs if ref['business_id']],
    ).order_by('pk')}
    listings = {row.pk: row for row in VehicleListing.objects.select_for_update().filter(pk__in=ids).order_by('pk')}
    if len(listings) != len(refs):
        conflict('آگهی حذف شده است. خودروی دیگری انتخاب کنید.', 'listing_changed')
    for ref in refs:
        listing = listings[ref['id']]
        if listing.business_id != ref['business_id']:
            conflict('مجموعهٔ آگهی تغییر کرده است. خودرو را دوباره انتخاب کنید.', 'listing_changed')
        if listing.business_id:
            listing.business = businesses[listing.business_id]
    return listings


def validate_publication(listing, starts_at, ends_at, *, exclude=None):
    now = timezone.now()
    if not is_public_listing(listing, now):
        conflict('فقط آگهی فعال و دارای مهلت نمایش از شخص یا مجموعهٔ تأییدشده قابل انتخاب است.', 'auction_listing_ineligible')
    if starts_at <= now or ends_at <= starts_at:
        raise ValidationError({'starts_at': 'شروع باید در آینده و پایان بعد از شروع باشد.'})
    if listing.expires_at and ends_at > listing.expires_at:
        raise ValidationError({'ends_at': 'مزایده باید پیش از پایان مهلت نمایش آگهی تمام شود.'})
    existing = competing_auctions(listing.pk, exclude).order_by('-pk').first()
    if existing:
        conflict('برای این خودرو مزایدهٔ تعیین‌تکلیف‌نشده وجود دارد. همان پیش‌نویس یا مزایده را مدیریت کنید.', 'auction_already_exists', auction_id=existing.pk)


def fingerprint(data):
    normalized = {name: data[name] for name in ('listing_id', 'start_price', 'min_increment', 'deposit_amount')}
    for name in ('starts_at', 'ends_at'):
        normalized[name] = data[name].astimezone(datetime_timezone.utc).isoformat()
    return hashlib.sha256(json.dumps(normalized, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def require_valid_terms(data):
    for name, minimum in [('start_price', 1), ('min_increment', 1), ('deposit_amount', 0)]:
        if type(data.get(name)) is not int or not minimum <= data[name] <= MAX_AMOUNT:
            raise ValidationError({name: 'مبلغ معتبر به تومان وارد کنید.'})
    for name in ('starts_at', 'ends_at'):
        if not isinstance(data.get(name), datetime) or timezone.is_naive(data[name]):
            raise ValidationError({name: 'تاریخ و ساعت معتبر با منطقهٔ زمانی وارد کنید.'})
    if data['ends_at'] <= data['starts_at']:
        raise ValidationError({'ends_at': 'پایان مزایده باید بعد از شروع باشد.'})


@transaction.atomic
def create_auction(data, actor, request_id):
    require_valid_terms(data)
    digest = fingerprint(data)
    prior = VehicleAuction.objects.filter(created_by=actor, creation_request_id=request_id).first()
    if prior:
        if prior.creation_fingerprint != digest:
            conflict('اطلاعات این تلاشِ ثبت تغییر کرده است؛ درخواست تازه بفرستید.', 'auction_creation_conflict')
        return prior, False
    listing = _lock_listings([data['listing_id']])[data['listing_id']]
    prior = VehicleAuction.objects.filter(created_by=actor, creation_request_id=request_id).first()
    if prior:
        if prior.creation_fingerprint != digest:
            conflict('اطلاعات این تلاشِ ثبت تغییر کرده است؛ درخواست تازه بفرستید.', 'auction_creation_conflict')
        return prior, False
    require_listing_version(listing, data['expected_listing_updated_at'], required=True)
    validate_publication(listing, data['starts_at'], data['ends_at'])
    try:
        with transaction.atomic():
            auction = VehicleAuction.objects.create(
                listing=listing, created_by=actor, creation_request_id=request_id, creation_fingerprint=digest,
                **{name: data[name] for name in ('start_price', 'min_increment', 'deposit_amount', 'starts_at', 'ends_at')},
            )
    except IntegrityError:
        prior = VehicleAuction.objects.filter(created_by=actor, creation_request_id=request_id).first()
        if prior:
            if prior.creation_fingerprint == digest:
                return prior, False
            conflict('اطلاعات این تلاشِ ثبت تغییر کرده است؛ درخواست تازه بفرستید.', 'auction_creation_conflict')
        raise
    return auction, True


@transaction.atomic
def update_draft(auction_id, data):
    require_valid_terms(data)
    reference = get_object_or_404(VehicleAuction, pk=auction_id)
    listings = _lock_listings([reference.listing_id, data['listing_id']])
    auction = get_object_or_404(VehicleAuction.objects.select_for_update(), pk=auction_id)
    require_auction_version(auction, data.get('expected_updated_at'))
    if auction.listing_id != reference.listing_id:
        conflict('خودروی مزایده تغییر کرده است. جزئیات تازه را دریافت کنید.')
    if auction.published or auction.first_published_at or committed(auction):
        conflict('مشخصات مزایده پس از انتشار یا دریافت پیشنهاد قابل ویرایش نیست.', 'auction_terms_locked')
    listing = listings[data['listing_id']]
    require_listing_version(listing, data['expected_listing_updated_at'], required=True)
    validate_publication(listing, data['starts_at'], data['ends_at'], exclude=auction.pk)
    auction.listing = listing
    for name in ('start_price', 'min_increment', 'deposit_amount', 'starts_at', 'ends_at'):
        setattr(auction, name, data[name])
    auction.save(update_fields=['listing', 'start_price', 'min_increment', 'deposit_amount', 'starts_at', 'ends_at', 'updated_at'])
    return auction


@transaction.atomic
def set_publication(auction_id, published, expected, expected_listing):
    reference = get_object_or_404(VehicleAuction, pk=auction_id)
    listing = _lock_listings([reference.listing_id])[reference.listing_id]
    auction = get_object_or_404(VehicleAuction.objects.select_for_update(), pk=auction_id)
    require_auction_version(auction, expected)
    if auction.listing_id != listing.pk:
        conflict('خودروی مزایده تغییر کرده است. جزئیات تازه را دریافت کنید.')
    if auction.starts_at <= timezone.now() or committed(auction):
        conflict('وضعیت انتشار پس از شروع، پیشنهاد یا ثبت بیعانه قابل تغییر نیست.', 'auction_publication_locked')
    if published:
        require_listing_version(listing, expected_listing, required=True)
        validate_publication(listing, auction.starts_at, auction.ends_at, exclude=auction.pk)
    if auction.published == published:
        return auction
    auction.published = published
    if not auction.first_published_at:
        auction.first_published_at = timezone.now()
    auction.save(update_fields=['published', 'first_published_at', 'updated_at'])
    return auction


@transaction.atomic
def archive_draft(auction_id, expected):
    reference = get_object_or_404(VehicleAuction, pk=auction_id)
    _lock_listings([reference.listing_id])
    auction = get_object_or_404(VehicleAuction.objects.select_for_update(), pk=auction_id)
    require_auction_version(auction, expected)
    if auction.listing_id != reference.listing_id:
        conflict('خودروی مزایده تغییر کرده است. جزئیات تازه را دریافت کنید.')
    if auction.published or committed(auction):
        conflict('فقط پیش‌نویس بدون پیشنهاد، بیعانه و نتیجه قابل بایگانی است.', 'auction_terms_locked')
    AuctionResult.objects.create(auction=auction, seller_id=reference.listing.owner_id, status=AuctionResult.Status.CANCELLED)
    auction.save(update_fields=['updated_at'])
    return auction


@transaction.atomic
def save_from_django(obj, actor, *, change, changed_fields):
    """The management form cannot bypass eligibility, bid locks or safe publication."""
    from uuid import uuid4
    listing = get_object_or_404(VehicleListing, pk=obj.listing_id)
    if not change:
        data = {name: getattr(obj, name) for name in ('listing_id', 'start_price', 'min_increment', 'deposit_amount', 'starts_at', 'ends_at')}
        data['expected_listing_updated_at'] = listing.updated_at.isoformat()
        saved, _ = create_auction(data, actor, uuid4())
        if obj.published:
            saved = set_publication(saved.pk, True, saved.updated_at.isoformat(), listing.updated_at.isoformat())
    else:
        _lock_listings([listing.pk])
        saved = get_object_or_404(VehicleAuction.objects.select_for_update(), pk=obj.pk)
        require_auction_version(saved, obj.updated_at.isoformat())
        if 'published' in changed_fields:
            saved = set_publication(saved.pk, obj.published, saved.updated_at.isoformat(), listing.updated_at.isoformat())
        if 'deposit_amount' in changed_fields:
            if saved.starts_at <= timezone.now() or committed(saved):
                conflict('بیعانه پس از شروع یا دریافت پیشنهاد قابل تغییر نیست.', 'auction_terms_locked')
            if not 0 <= obj.deposit_amount <= MAX_AMOUNT:
                raise ValidationError({'deposit_amount': 'مبلغ بیعانه معتبر نیست.'})
            saved.deposit_amount = obj.deposit_amount
            saved.save(update_fields=['deposit_amount', 'updated_at'])
    for field in VehicleAuction._meta.concrete_fields:
        setattr(obj, field.attname, getattr(saved, field.attname))
    obj._state.adding = False
    obj._state.db = saved._state.db
