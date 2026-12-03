"""Current listing-management rights, separate from the recorded creator.

A business listing belongs to its business for access decisions. Its creator's
owner FK is retained for attribution and existing billing/history references;
it never grants a former team member permanent management rights.
"""
from django.db.models import Q

from apps.businesses.models import BusinessMembership


def managed_listing_q(user, prefix=""):
    """Scope listings (or a listing relation) without multiplying result rows."""
    if not user or not user.is_authenticated:
        return Q(**{prefix + "pk__in": []})
    businesses = BusinessMembership.objects.filter(
        user=user,
        status=BusinessMembership.Status.ACTIVE,
        can_manage_listings=True,
    ).values("business_id")
    return (
        Q(**{prefix + "owner_id": user.pk, prefix + "business__isnull": True})
        | Q(**{prefix + "business__owner_id": user.pk})
        | Q(**{prefix + "business_id__in": businesses})
    )


def can_manage_listing(user, listing, *, allow_staff=True):
    if not user or not user.is_authenticated:
        return False
    if allow_staff and user.is_staff:
        return True
    if not listing.business_id:
        return listing.owner_id == user.pk
    if listing.business.owner_id == user.pk:
        return True
    return BusinessMembership.objects.filter(
        business_id=listing.business_id,
        user=user,
        status=BusinessMembership.Status.ACTIVE,
        can_manage_listings=True,
    ).exists()
