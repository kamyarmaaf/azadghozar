"""The same quota, lifetime and campaign rules for every approval entry point."""
from datetime import timedelta

from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied, ValidationError

from apps.businesses.models import BusinessProfile
from .listing_plans import attach_period, require_period
from .models import VehicleListing
from .listing_moderation import require_listing_version

CAMPAIGNS = {'regular': (False, False), 'instant': (True, False), 'special': (False, True)}


def publication_deadline(expires_at, published_at):
    cap = published_at + timedelta(days=30)
    return min(expires_at, cap) if expires_at else cap


def approval_error_message(error):
    detail = getattr(error, 'detail', error)
    if isinstance(detail, dict):
        detail = detail.get('detail', [value for key, value in detail.items() if key != 'code'])
    if isinstance(detail, (list, tuple)):
        return ' '.join(approval_error_message(value) for value in detail)
    return str(detail)


def _prepare_approval(listing_id, campaign, expected_updated_at=None):
    if campaign is not None:
        campaign = str(campaign).strip().lower()
        if campaign not in CAMPAIGNS:
            raise ValidationError({'campaign': 'Choose regular, instant, or special.'})
    reference = VehicleListing.objects.select_related('owner', 'business').get(pk=listing_id)
    if reference.status != VehicleListing.Status.PENDING:
        raise ValidationError({'status': 'این آگهی دیگر در انتظار بررسی نیست. صف را تازه کنید.'})
    # Keep the same user -> business -> listing lock order as submission/editing.
    period = require_period(reference.owner, reference)
    business = None
    if reference.business_id:
        business = BusinessProfile.objects.select_for_update().get(pk=reference.business_id)
        if business.verification_status != BusinessProfile.VerificationStatus.VERIFIED:
            raise PermissionDenied('انتشار آگهی مجموعه به تأیید نمایشگاه یا نمایندگی نیاز دارد.')
    listing = VehicleListing.objects.select_for_update().get(pk=listing_id)
    require_listing_version(listing, expected_updated_at)
    if (listing.owner_id, listing.business_id) != (reference.owner_id, reference.business_id):
        raise ValidationError({'detail': 'مالک یا مجموعهٔ آگهی تغییر کرده است. صفحه را تازه کنید.'})
    if listing.status != VehicleListing.Status.PENDING:
        raise ValidationError({'status': 'این آگهی دیگر در انتظار بررسی نیست. صف را تازه کنید.'})
    listing.owner = reference.owner
    listing.business = business
    now = timezone.now()
    if listing.expires_at and listing.expires_at <= now:
        raise ValidationError({'detail': 'مهلت نمایش این آگهی تمام شده است.'})
    if campaign is None and listing.requested_instant_sale:
        from apps.businesses.gallery_plan import has_professional_access
        if has_professional_access(business.owner if business else listing.owner, listing):
            campaign = 'instant'
    return listing, period, campaign, now


@transaction.atomic
def validate_listing_approval(listing_id, campaign=None):
    """For admin form errors; no quota is consumed until the real save."""
    _prepare_approval(listing_id, campaign)


@transaction.atomic
def approve_listing(listing_id, campaign=None, expected_updated_at=None):
    listing, period, campaign, now = _prepare_approval(listing_id, campaign, expected_updated_at)
    listing.status = VehicleListing.Status.ACTIVE
    listing.rejection_reason = ''
    listing.published_at = now
    listing.expires_at = publication_deadline(listing.expires_at, now)
    fields = ['status', 'rejection_reason', 'published_at', 'expires_at', 'updated_at']
    if campaign is not None:
        listing.is_instant_sale, listing.is_special_sale = CAMPAIGNS[campaign]
        fields += ['is_instant_sale', 'is_special_sale']
    attach_period(period, listing, consume=True)
    # save(), rather than bulk update, preserves publication alerts and notices.
    listing.save(update_fields=fields)
    return listing
