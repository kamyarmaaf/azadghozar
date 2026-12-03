from datetime import timedelta
from uuid import uuid4
from unittest.mock import patch
import pytest
from django.db import transaction
from django.utils import timezone
from apps.accounts.models import User, ReferralPointEntry, PointRedemption, PointListingCredit
from apps.operations.models import SiteSettings, Wallet
from apps.catalog.models import VehicleListing, FreeListingPeriod
from apps.catalog.listing_plans import require_period, attach_period
from apps.businesses.models import BusinessProfile, GalleryPlan, GalleryCycle, GalleryAllocation
from tests.api.test_catalog_api import create_active_listing, listing_payload

ROOT = '/api/v1/auth/referrals/rewards/'
PLAN = '/api/v1/catalog/listing-plan/'
LIST = '/api/v1/catalog/listings/'


@pytest.fixture
def rewards(api_client, buyer_user):
    config, _ = SiteSettings.objects.get_or_create(pk=1)
    config.point_boost_cost = 10; config.point_listing_credit_cost = 20
    config.save()
    ReferralPointEntry.objects.create(user=buyer_user, reason='profile', points=100)
    api_client.force_authenticate(buyer_user)
    return api_client, buyer_user, config


def redeem(client, kind='listing_credit', cost=20, key=None, listing=None):
    return client.post(ROOT+'redeem/', {'kind': kind, 'expected_cost': cost, 'confirmed': True,
        **({'listing_id': listing.pk} if listing else {})}, format='json', HTTP_IDEMPOTENCY_KEY=str(key or uuid4()))


@pytest.mark.django_db
def test_private_catalog_balance_and_existing_award_history(rewards):
    client, user, config = rewards
    response = client.get(ROOT)
    assert response.status_code == 200 and response['Cache-Control'] == 'private, no-store'
    assert response.data['balance'] == 100 and response.data['spent'] == 0
    assert len(response.data['rewards']) == 2
    redeem(client)
    balance = client.get('/api/v1/auth/referrals/points/').data
    assert balance['balance'] == 80 and balance['earned'] == 100 and balance['spent'] == 20
    client.force_authenticate(None)
    for path in ['', 'history/', 'targets/']:
        assert client.get(ROOT+path).status_code == 401
    assert redeem(client).status_code == 401


@pytest.mark.django_db
def test_credit_retry_snapshot_rate_change_and_disabled_rules(rewards):
    client, user, config = rewards
    key = uuid4()
    first = redeem(client, key=key)
    assert first.status_code == 201 and first.data['balance'] == 80
    config.point_listing_credit_cost = 0; config.save()
    assert redeem(client, key=key).data['receipt']['id'] == first.data['receipt']['id']
    assert redeem(client).status_code == 409
    assert redeem(client, cost=21, key=key).status_code == 409
    assert PointRedemption.objects.count() == 1 and PointListingCredit.objects.count() == 1
    config.point_listing_credit_cost = 25; config.save()
    assert redeem(client).status_code == 409
    assert redeem(client, cost=25).status_code == 201
    assert list(PointRedemption.objects.order_by('id').values_list('cost', flat=True)) == [20, 25]


@pytest.mark.django_db
def test_validation_insufficient_points_and_rollback(rewards):
    client, user, config = rewards
    assert client.post(ROOT+'redeem/', {'kind': 'listing_credit', 'expected_cost': 20, 'confirmed': True}, format='json').status_code == 400
    for body in [
        {'kind': 'listing_credit', 'expected_cost': 20, 'confirmed': False},
        {'kind': 'boost', 'expected_cost': 10, 'confirmed': True},
        {'kind': 'listing_credit', 'listing_id': 1, 'expected_cost': 20, 'confirmed': True},
        {'kind': 'listing_credit', 'expected_cost': -2, 'confirmed': True},
    ]:
        assert client.post(ROOT+'redeem/', body, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 400
    config.point_listing_credit_cost = 101; config.save()
    assert redeem(client, cost=101).status_code == 409
    assert not PointRedemption.objects.exists()
    config.point_listing_credit_cost = 20; config.save()
    with patch('apps.accounts.point_rewards.PointListingCredit.objects.create', side_effect=RuntimeError('rollback')):
        with pytest.raises(RuntimeError):
            redeem(client)
    assert not PointRedemption.objects.exists()
    assert client.get(ROOT).data['balance'] == 100


@pytest.mark.django_db
def test_boost_only_owned_active_target_and_no_free_quota_or_wallet_debit(rewards):
    client, user, config = rewards
    listing = create_active_listing(user)
    foreign_user = User.objects.create_user(username='foreign-points')
    foreign = create_active_listing(foreign_user)
    pending = create_active_listing(user, status='pending')
    expired = create_active_listing(user, expires_at=timezone.now()-timedelta(seconds=1))
    before = Wallet.objects.get(user=user).initial_credit
    for invalid in [foreign, pending, expired]:
        assert redeem(client, 'boost', 10, listing=invalid).status_code == 404
    key = uuid4()
    result = redeem(client, 'boost', 10, key, listing)
    assert result.status_code == 201 and result.data['balance'] == 90
    listing.refresh_from_db(); first_time = listing.boosted_at
    assert first_time is not None
    feed = client.get(LIST, {'summary': 'true', 'ordering': 'newest'}).data['results']
    ids = [row['id'] for row in feed]
    assert ids.index(listing.pk) < ids.index(foreign.pk)
    assert redeem(client, 'boost', 10, key, listing).status_code == 200
    listing.refresh_from_db(); assert listing.boosted_at == first_time
    assert redeem(client, 'boost', 10, key, foreign).status_code == 409
    assert Wallet.objects.get(user=user).initial_credit == before
    assert PointRedemption.objects.count() == 1
    # Deletion does not destroy receipt identity or refund the spend.
    from types import SimpleNamespace
    original_id = listing.pk
    listing.delete()
    assert redeem(client, 'boost', 10, key, SimpleNamespace(pk=original_id)).status_code == 200


@pytest.mark.django_db
def test_targets_and_history_are_bounded_and_user_scoped(rewards):
    client, user, config = rewards
    for i in range(25):
        create_active_listing(user, model_name=f'خودرو {i:02d}')
        PointRedemption.objects.create(user=user, request_id=uuid4(), kind='boost', cost=1)
    foreign = User.objects.create_user(username='other-history')
    create_active_listing(foreign, model_name='مخفی')
    PointRedemption.objects.create(user=foreign, request_id=uuid4(), kind='boost', cost=1)
    first = client.get(ROOT+'targets/').data
    assert len(first['results']) == 20 and first['next']
    assert len(client.get(first['next']).data['results']) == 5
    searched = client.get(ROOT+'targets/', {'q': 'خودرو 00'}).data
    assert len(searched['results']) == 1
    history = client.get(ROOT+'history/').data
    assert len(history['results']) == 20 and len(client.get(history['next']).data['results']) == 5
    assert client.get(ROOT+'targets/', {'q': 'a'*101}).status_code == 400


@pytest.mark.django_db
def test_personal_credit_requires_plan_and_survives_rejection_until_publication(rewards, staff_user):
    client, user, config = rewards
    redeem(client)
    assert client.post(LIST, listing_payload(), format='multipart').status_code == 403
    client.post(PLAN)
    first = client.post(LIST, listing_payload(), format='multipart')
    assert first.status_code == 201
    second = client.post(LIST, listing_payload(), format='multipart')
    assert second.status_code == 201, second.data
    credit = PointListingCredit.objects.get(user=user)
    assert credit.listing_id == second.data['id'] and not credit.consumed
    assert client.get(PLAN).data['remaining'] == 0
    assert client.post(LIST, listing_payload(), format='multipart').status_code == 403
    VehicleListing.objects.filter(pk=credit.listing_id).update(status='rejected')
    assert client.get(PLAN).data['remaining'] == 1
    third = client.post(LIST, listing_payload(), format='multipart')
    assert third.status_code == 201
    credit.refresh_from_db(); assert credit.listing_id == third.data['id']
    client.force_authenticate(staff_user)
    assert client.post(f"{LIST}{third.data['id']}/approve/").status_code == 200
    credit.refresh_from_db(); assert credit.consumed
    client.force_authenticate(user)
    assert client.delete(f"{LIST}{third.data['id']}/").status_code == 204
    assert client.get(ROOT).data['listing_credits'] == 0
    assert client.get(PLAN).data['remaining'] == 0


@pytest.mark.django_db
def test_credit_is_not_consumed_against_base_and_cannot_cross_accounts(rewards):
    client, user, config = rewards
    redeem(client)
    client.post(PLAN)
    first = client.post(LIST, listing_payload(), format='multipart')
    credit = PointListingCredit.objects.get(user=user)
    assert credit.listing_id is None and not credit.consumed
    other = User.objects.create_user(username='no-credits')
    client.force_authenticate(other); client.post(PLAN)
    assert client.post(LIST, listing_payload(), format='multipart').status_code == 201
    assert client.post(LIST, listing_payload(), format='multipart').status_code == 403
    assert VehicleListing.objects.filter(owner=user).count() == 1


@pytest.mark.django_db
def test_business_credit_when_base_full_and_no_double_allocation(rewards):
    client, user, config = rewards
    user.role = 'gallery'; user.save(update_fields=['role'])
    business = BusinessProfile.objects.create(owner=user, name='گالری', slug='point-gallery', kind='gallery', verification_status='verified')
    plan = GalleryPlan.objects.create(business=business, tier='standard', starts_at=timezone.now(), ends_at=timezone.now()+timedelta(days=90))
    cycle = GalleryCycle.objects.create(plan=plan, number=0)
    for _ in range(18):
        GalleryAllocation.objects.create(cycle=cycle, consumed=True)
    redeem(client)
    assert client.get(PLAN).data['remaining'] == 1
    listing = create_active_listing(user, status='pending', business=business)
    business_quota = client.get('/api/v1/businesses/me/gallery-plan/').data
    assert business_quota['remaining'] == 1 and business_quota['point_credits_remaining'] == 1
    with transaction.atomic():
        credit = require_period(user)
        assert isinstance(credit, PointListingCredit)
        attach_period(credit, listing)
        # Even when the base gains free capacity, reuse the reserved reward.
        GalleryAllocation.objects.filter(cycle=cycle).first().delete()
        assert require_period(user, listing).pk == credit.pk
        attach_period(credit, listing, consume=True)
    assert not GalleryAllocation.objects.filter(listing=listing).exists()
    assert client.get(PLAN).data['used'] == 18  # 17 base + one reward


@pytest.mark.django_db
def test_admin_rate_controls(rewards, staff_user):
    client, user, config = rewards
    path = '/api/v1/operations/settings/'
    assert client.patch(path, {'point_boost_cost': 2}, format='json').status_code == 403
    client.force_authenticate(staff_user)
    for value in [-1, 1000001, 'bad']:
        assert client.patch(path, {'point_boost_cost': value}, format='json').status_code == 400
    result = client.patch(path, {'point_boost_cost': 2, 'point_listing_credit_cost': 0}, format='json')
    assert result.status_code == 200 and result.data['point_boost_cost'] == 2


@pytest.mark.django_db(transaction=True)
def test_parallel_spend_cannot_overdraw_or_duplicate(buyer_user):
    from concurrent.futures import ThreadPoolExecutor
    from django.db import close_old_connections
    from rest_framework.test import APIClient
    config, _ = SiteSettings.objects.get_or_create(pk=1)
    config.point_listing_credit_cost = 20; config.save()
    ReferralPointEntry.objects.create(user=buyer_user, reason='profile', points=20)
    def call(key):
        close_old_connections()
        try:
            client = APIClient(); client.force_authenticate(buyer_user)
            return redeem(client, key=key).status_code
        finally:
            close_old_connections()
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(call, [uuid4(), uuid4()])) == [201, 409]
    assert PointRedemption.objects.count() == 1 and PointListingCredit.objects.count() == 1
    retry_key = PointRedemption.objects.get().request_id
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert list(pool.map(call, [retry_key, retry_key])) == [200, 200]
