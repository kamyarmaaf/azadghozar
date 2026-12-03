"""A spent publication cannot be renewed by ordinary editing."""
from django.utils import timezone
from rest_framework.exceptions import APIException

from .models import VehicleListing


EXPIRED_EDIT_MESSAGE = 'مهلت نمایش این آگهی تمام شده است. برای انتشار دوباره، با سهمیهٔ معتبرِ پلن فعال یک آگهی جدید ثبت کنید.'


class ListingPublicationExpired(APIException):
    status_code = 409
    default_detail = {'detail': EXPIRED_EDIT_MESSAGE, 'code': 'listing_expired'}
    default_code = 'listing_expired'


def publication_has_expired(listing):
    return listing.status == VehicleListing.Status.EXPIRED or bool(
        listing.expires_at and listing.expires_at <= timezone.now()
    )


def require_unexpired_publication(listing):
    if publication_has_expired(listing):
        raise ListingPublicationExpired()
