"""Shared public-listing eligibility for feeds and live auction writes."""
from django.db.models import Q
from django.db.models.functions import Now

from apps.businesses.models import BusinessProfile
from .models import VehicleListing


def public_listing_business_q(prefix=""):
    return Q(**{prefix + "business__isnull": True}) | Q(**{
        prefix + "business__verification_status": BusinessProfile.VerificationStatus.VERIFIED,
    })


def public_listing_q(prefix="", *, at=None):
    at = Now() if at is None else at
    return (
        Q(**{prefix + "status": VehicleListing.Status.ACTIVE})
        & (Q(**{prefix + "expires_at__isnull": True}) | Q(**{prefix + "expires_at__gt": at}))
        & public_listing_business_q(prefix)
    )


def is_public_listing(listing, now):
    return (
        listing.status == VehicleListing.Status.ACTIVE
        and (listing.expires_at is None or listing.expires_at > now)
        and (not listing.business_id or listing.business.verification_status == BusinessProfile.VerificationStatus.VERIFIED)
    )
