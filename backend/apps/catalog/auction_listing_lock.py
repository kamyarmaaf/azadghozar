"""Freeze the advertised vehicle once any of its auctions has a real bid."""
from django.db.models import Exists, OuterRef
from rest_framework.exceptions import APIException

from .models import VehicleAuctionBid, VehicleListing

LOCK_MESSAGE = 'این آگهی پیشنهاد مزایده دریافت کرده است؛ برای حفظ حقوق پیشنهاددهندگان، مشخصات، تصاویر و ویدئوهای آن قابل ویرایش نیستند.'


class AuctionListingLocked(APIException):
    status_code = 409
    default_detail = LOCK_MESSAGE
    default_code = 'auction_listing_locked'


def listing_has_bids(listing_id):
    # Actual records remain authoritative after ending, cancellation or hiding.
    return VehicleAuctionBid.objects.filter(auction__listing_id=listing_id).exists()


def with_auction_edit_lock(queryset):
    return queryset.annotate(auction_edit_locked=Exists(
        VehicleAuctionBid.objects.filter(auction__listing_id=OuterRef('pk')),
    ))


def require_unbid_listing(listing_id):
    if listing_has_bids(listing_id):
        raise AuctionListingLocked()


# Administrative lifecycle and promotion can change without rewriting the car.
ADMIN_OPERATIONAL_FIELDS = {
    'status', 'rejection_reason', 'published_at', 'expires_at', 'boosted_at',
    'pinned_until', 'is_instant_sale', 'is_special_sale', 'view_count',
    'created_at', 'updated_at',
}
FROZEN_LISTING_FIELDS = tuple(
    field.name for field in VehicleListing._meta.concrete_fields
    if not field.primary_key and field.name not in ADMIN_OPERATIONAL_FIELDS
)
