"""Regression: a company ad's creator is not a permanent team permission."""
from datetime import timedelta
from types import SimpleNamespace
from uuid import uuid4

import pytest
from django.utils import timezone
from apps.accounts.tokens import AccessToken

from apps.accounts.models import PointListingCredit, PointRedemption, User
from apps.businesses.models import BusinessMembership, BusinessProfile, GalleryAllocation, GalleryPlan
from apps.catalog.models import FreeListingPeriod, VehicleListing
from tests.api.test_catalog_api import listing_payload

pytestmark = [pytest.mark.api, pytest.mark.security, pytest.mark.django_db]
LIST = '/api/v1/catalog/listings/'


def sign_in(client, user):
    client.credentials(HTTP_AUTHORIZATION=f'Bearer {AccessToken.for_user(user)}')


def revoke(member, mode):
    if mode == 'deleted':
        member.delete()
    elif mode == 'disabled':
        member.status = 'disabled'
        member.save(update_fields=['status'])
    else:
        member.can_manage_listings = False
        member.save(update_fields=['can_manage_listings'])


@pytest.fixture(params=['gallery', 'agency'])
def team(api_client, request, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    settings.CELERY_ENABLED = False
    owner = User.objects.create_user(username='company-owner', role=request.param)
    creator = User.objects.create_user(username='company-creator', role='seller')
    business = BusinessProfile.objects.create(
        owner=owner, kind=request.param, name='Team business', slug='team-business', verification_status='verified',
    )
    membership = BusinessMembership.objects.create(business=business, user=creator, can_manage_listings=True)
    now = timezone.now()
    plan = GalleryPlan.objects.create(
        business=business, tier='agency' if request.param == 'agency' else 'standard',
        starts_at=now, ends_at=now + timedelta(days=90),
    )
    key = str(uuid4())
    sign_in(api_client, creator)
    result = api_client.post(LIST, listing_payload(), format='multipart', HTTP_IDEMPOTENCY_KEY=key)
    assert result.status_code == 201, result.data
    listing = VehicleListing.objects.get(pk=result.data['id'])
    assert listing.owner_id == creator.pk and listing.business_id == business.pk
    return SimpleNamespace(owner=owner, creator=creator, business=business, member=membership, listing=listing, key=key, plan=plan)


def test_company_owner_manages_member_created_ad_without_own_membership(api_client, team):
    item = team.listing
    allocation = GalleryAllocation.objects.get(listing=item)
    assert not BusinessMembership.objects.filter(user=team.owner).exists()
    revoke(team.member, 'deleted')
    sign_in(api_client, team.owner)
    assert api_client.get(LIST, {'mine': 'true'}).data['results'][0]['id'] == item.pk
    assert api_client.get(LIST + 'mine-summary/').data['total'] == 1
    assert api_client.get(f'{LIST}{item.pk}/').status_code == 200
    updated = api_client.patch(f'{LIST}{item.pk}/', {'price': 3_500_000_000}, format='json')
    assert updated.status_code == 200, updated.data
    item.refresh_from_db()
    assert item.price == 3_500_000_000 and item.owner_id == team.creator.pk
    assert GalleryAllocation.objects.filter(listing=item).count() == 1
    assert GalleryAllocation.objects.get(listing=item).pk == allocation.pk
    assert not FreeListingPeriod.objects.exists()
    assert api_client.delete(f'{LIST}{item.pk}/').status_code == 204


@pytest.mark.parametrize('mode', ['disabled', 'deleted', 'permission_removed'])
def test_creator_cannot_keep_private_or_write_access_after_revocation(api_client, team, mode):
    item = team.listing
    # Deliberately keep the original JWT after changing only the membership.
    assert api_client.get(f'{LIST}{item.pk}/').status_code == 200
    revoke(team.member, mode)
    assert api_client.get(LIST, {'mine': 'true'}).data['results'] == []
    assert api_client.get(LIST + 'mine-summary/').data['total'] == 0
    assert api_client.get(f'{LIST}{item.pk}/').status_code == 404
    assert api_client.patch(f'{LIST}{item.pk}/', {'price': 1}, format='json').status_code in (403, 404)
    assert api_client.delete(f'{LIST}{item.pk}/').status_code in (403, 404)
    replay = api_client.post(LIST, {}, format='json', HTTP_IDEMPOTENCY_KEY=team.key)
    assert replay.status_code == 403
    assert VehicleListing.objects.count() == 1
    item.refresh_from_db()
    assert item.status == 'pending' and item.price != 1

    # Reading a public ad is still allowed; it never restores management rights.
    VehicleListing.objects.filter(pk=item.pk).update(status='active', expires_at=timezone.now() + timedelta(days=20))
    assert api_client.get(f'{LIST}{item.pk}/').status_code == 200
    assert api_client.patch(f'{LIST}{item.pk}/', {'price': 1}, format='json').status_code == 403
    assert api_client.delete(f'{LIST}{item.pk}/').status_code == 403


def test_current_managers_and_reactivated_creator_can_manage_ad(api_client, team):
    revoke(team.member, 'disabled')
    manager = User.objects.create_user(username='another-listing-manager', role='buyer')
    BusinessMembership.objects.create(user=manager, business=team.business, can_manage_listings=True)
    sign_in(api_client, manager)
    assert api_client.get(LIST, {'mine': 'true'}).data['results'][0]['id'] == team.listing.pk
    result = api_client.patch(f'{LIST}{team.listing.pk}/', {'description': 'Updated by current manager'}, format='json')
    assert result.status_code == 200, result.data
    team.member.status = 'active'
    team.member.save(update_fields=['status'])
    sign_in(api_client, team.creator)
    assert api_client.get(f'{LIST}{team.listing.pk}/').status_code == 200
    assert api_client.post(LIST, {}, format='json', HTTP_IDEMPOTENCY_KEY=team.key).status_code == 200


def test_other_company_and_unprivileged_member_cannot_manage_ad(api_client, team):
    outsider = User.objects.create_user(username='other-business-owner', role='gallery')
    BusinessProfile.objects.create(owner=outsider, name='Other', slug='other-company', verification_status='verified')
    for user in (outsider, team.creator):
        if user.pk == team.creator.pk:
            revoke(team.member, 'permission_removed')
            team.member.can_manage_members = True
            team.member.save(update_fields=['can_manage_members'])
        sign_in(api_client, user)
        assert api_client.get(f'{LIST}{team.listing.pk}/').status_code == 404
        assert api_client.patch(f'{LIST}{team.listing.pk}/', {'price': 1}, format='json').status_code in (403, 404)
        assert api_client.get(LIST + 'mine-summary/').data['total'] == 0


def test_former_member_retains_personal_listing_and_staff_access_is_preserved(api_client, team):
    revoke(team.member, 'deleted')
    now = timezone.now()
    personal = VehicleListing.objects.create(
        owner=team.creator, status='pending', brand_name='Personal', model_name='Car',
        production_year=2024, mileage=100, city='Tehran', province='Tehran',
        plate_type='national', price_type='fixed', price=2000,
    )
    for image in team.listing.images.all():
        personal.images.create(file=image.file.name, sort_order=image.sort_order)
    FreeListingPeriod.objects.create(user=team.creator, listing=personal, starts_at=now, ends_at=now + timedelta(days=30))
    assert {row['id'] for row in api_client.get(LIST, {'mine': 'true'}).data['results']} == {personal.pk}
    assert api_client.patch(f'{LIST}{personal.pk}/', {'price': 3000}, format='json').status_code == 200
    admin = User.objects.create_user(username='company-access-staff', role='admin', is_staff=True)
    sign_in(api_client, admin)
    assert api_client.get(f'{LIST}{team.listing.pk}/').status_code == 200
    assert api_client.patch(f'{LIST}{team.listing.pk}/', {'price': 4000}, format='json').status_code == 200
    assert api_client.get(LIST, {'mine': 'true'}).data['results'] == []
    assert api_client.delete(f'{LIST}{personal.pk}/').status_code == 204


def test_company_approval_after_creator_leaves_uses_same_allocation(api_client, team):
    revoke(team.member, 'deleted')
    allocation = GalleryAllocation.objects.get(listing=team.listing)
    staff = User.objects.create_user(username='company-approval-staff', is_staff=True)
    sign_in(api_client, staff)
    result = api_client.post(f'{LIST}{team.listing.pk}/approve/', {}, format='json')
    assert result.status_code == 200, result.data
    allocation.refresh_from_db()
    assert allocation.consumed
    assert GalleryAllocation.objects.count() == 1
    assert not FreeListingPeriod.objects.exists()


def test_creator_point_credit_is_not_reassigned_or_charged_again(api_client, team):
    allocation = GalleryAllocation.objects.get(listing=team.listing)
    cycle = allocation.cycle
    allocation.delete()
    redemption = PointRedemption.objects.create(user=team.creator, request_id=uuid4(), kind='listing_credit', cost=3)
    credit = PointListingCredit.objects.create(user=team.creator, redemption=redemption, listing=team.listing, gallery_cycle=cycle)
    revoke(team.member, 'deleted')
    sign_in(api_client, team.owner)
    result = api_client.patch(f'{LIST}{team.listing.pk}/', {'price': 3_000_000_000}, format='json')
    assert result.status_code == 200, result.data
    credit.refresh_from_db()
    assert credit.user_id == team.creator.pk and credit.listing_id == team.listing.pk
    assert credit.gallery_cycle_id == cycle.pk
    assert PointRedemption.objects.count() == PointListingCredit.objects.count() == 1
    assert not GalleryAllocation.objects.exists()


def test_creator_free_period_is_preserved_when_company_has_no_paid_plan(api_client, team):
    GalleryAllocation.objects.filter(listing=team.listing).delete()
    team.plan.ends_at = timezone.now() - timedelta(days=1)
    team.plan.save(update_fields=['ends_at'])
    now = timezone.now()
    period = FreeListingPeriod.objects.create(user=team.creator, listing=team.listing, starts_at=now, ends_at=now + timedelta(days=30))
    revoke(team.member, 'deleted')
    sign_in(api_client, team.owner)
    result = api_client.patch(f'{LIST}{team.listing.pk}/', {'price': 2_500_000_000}, format='json')
    assert result.status_code == 200, result.data
    period.refresh_from_db()
    assert period.user_id == team.creator.pk and period.listing_id == team.listing.pk
    assert FreeListingPeriod.objects.count() == 1 and not GalleryAllocation.objects.exists()
