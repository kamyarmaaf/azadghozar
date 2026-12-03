"""Administrative lifecycle changes preserve the original publication and quota."""
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.exceptions import APIException, ValidationError

from .listing_lifetime import require_unexpired_publication
from .models import AuctionResult, VehicleAuction, VehicleListing

STOP_PREFIX = 'توقف نمایش توسط مدیر: '


class ListingModerationConflict(APIException):
    status_code = 409


def conflict(message, code):
    raise ListingModerationConflict({'detail': message, 'code': code})


def require_listing_version(listing, expected, *, required=False):
    if expected is None and not required:
        return
    try:
        parsed = parse_datetime(expected) if isinstance(expected, str) else None
    except (ValueError, TypeError):
        parsed = None
    if parsed is None or timezone.is_naive(parsed):
        raise ValidationError({'expected_updated_at': 'نسخهٔ معتبر آگهی را دوباره دریافت کنید.'})
    if parsed != listing.updated_at:
        conflict('آگهی پس از دریافت شما تغییر کرده است. جزئیات تازه را بررسی کنید.', 'listing_changed')


def unsettled_auctions():
    return VehicleAuction.objects.filter(
        Q(result__status=AuctionResult.Status.PENDING)
        | (Q(result__isnull=True) & (Q(published=True) | Q(bids__isnull=False)))
    )


@transaction.atomic
def stop_listing(listing_id, reason, expected):
    if not isinstance(reason, str) or not 5 <= len(reason.strip()) <= 2000:
        raise ValidationError({'reason': 'دلیل توقف باید بین ۵ تا ۲۰۰۰ نویسه باشد.'})
    listing = get_object_or_404(VehicleListing.objects.select_for_update(), pk=listing_id)
    require_listing_version(listing, expected, required=True)
    if listing.status != VehicleListing.Status.ACTIVE:
        conflict('فقط نمایش آگهی فعال قابل توقف است. فهرست را تازه کنید.', 'listing_status_changed')
    if unsettled_auctions().filter(listing_id=listing.pk).exists():
        conflict('این آگهی مزایدهٔ تعیین‌تکلیف‌نشده دارد. ابتدا وضعیت مزایده و معامله را در مدیریت مزایده‌ها بررسی کنید.', 'listing_auction_unsettled')
    listing.status = VehicleListing.Status.REJECTED
    listing.rejection_reason = STOP_PREFIX + reason.strip()
    # Do not reset the publication clock or refund any spent allowance/deposit.
    listing.save(update_fields=['status', 'rejection_reason', 'updated_at'])
    return listing


@transaction.atomic
def requeue_listing(listing_id, expected):
    listing = get_object_or_404(VehicleListing.objects.select_for_update(), pk=listing_id)
    require_listing_version(listing, expected, required=True)
    if listing.status != VehicleListing.Status.REJECTED:
        conflict('فقط آگهی ردشده یا متوقف‌شده قابل بازگشت به بررسی است.', 'listing_status_changed')
    require_unexpired_publication(listing)
    listing.status = VehicleListing.Status.PENDING
    # Keep the reason visible during review, and keep the original expiry.
    listing.save(update_fields=['status', 'updated_at'])
    return listing
