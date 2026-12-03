from datetime import timedelta
from uuid import uuid4
from unittest.mock import patch
import pytest
from django.utils import timezone
from apps.accounts.models import User
from apps.businesses.models import BusinessProfile, BusinessMembership, GalleryPlan, GalleryCycle, GalleryPurchase, GalleryBoost
from apps.catalog.models import VehicleListing, VehicleAuction
from apps.operations.models import Wallet, AuctionDeposit
from tests.api.test_catalog_api import listing_payload

PLAN = '/api/v1/businesses/me/gallery-plan/'
LIST = '/api/v1/catalog/listings/'


@pytest.fixture
def gallery(db):
    user = User.objects.create_user(username='gallery-paid-test', role='gallery')
    business = BusinessProfile.objects.create(owner=user, kind='gallery', name='Test Gallery', slug='test-gallery-paid', verification_status='verified')
    return user, business


def buy(client, kind='plan', key=None):
    return client.post(PLAN, {'kind': kind}, format='json', HTTP_IDEMPOTENCY_KEY=str(key or uuid4()))


@pytest.mark.django_db
def test_wallet_purchase_idempotency_and_privacy(api_client, gallery, buyer_user):
    user, business = gallery
    assert buy(api_client).status_code == 401
    api_client.force_authenticate(buyer_user)
    assert buy(api_client).status_code == 403
    api_client.force_authenticate(user)
    key = uuid4()
    first = buy(api_client, key=key)
    assert first.status_code == 201, first.data
    assert first.data['remaining'] == 18 and first.data['boosts_remaining'] == 3
    assert Wallet.objects.get(user=user).initial_credit == 12000000
    assert buy(api_client, key=key).status_code == 200
    assert Wallet.objects.get(user=user).initial_credit == 12000000
    assert buy(api_client, 'bundle', key).status_code == 409
    assert buy(api_client).status_code == 409
    extra = buy(api_client, 'bundle')
    assert extra.status_code == 201 and extra.data['remaining'] == 23
    assert Wallet.objects.get(user=user).initial_credit == 9000000
    assert GalleryPurchase.objects.filter(user=user).count() == 2
    history = api_client.get('/api/v1/operations/wallet/').data['purchases']
    assert len(history) == 2 and history[0]['amount'] == '3000000'


@pytest.mark.django_db
def test_low_funds_and_unverified_no_debit(api_client, gallery):
    user, business = gallery
    api_client.force_authenticate(user)
    Wallet.objects.filter(user=user).update(initial_credit=5000000)
    response = buy(api_client)
    assert response.status_code == 402 and response.data['required_topup'] == '3000000'
    assert not GalleryPurchase.objects.exists() and not GalleryPlan.objects.exists()
    business.verification_status = 'suspended'; business.save()
    assert buy(api_client).status_code == 403
    assert Wallet.objects.get(user=user).initial_credit == 5000000


@pytest.mark.django_db
def test_auction_deposit_cannot_be_spent(api_client, gallery):
    user, business = gallery
    item = VehicleListing.objects.create(owner=user, brand_name='Toyota', model_name='Test',
        production_year=2024, mileage=0, price_type='fixed', price=100000000, plate_type='national')
    now = timezone.now()
    auction = VehicleAuction.objects.create(listing=item, published=True, start_price=100000000,
        min_increment=1000000, deposit_amount=15000000, starts_at=now-timedelta(hours=1), ends_at=now+timedelta(days=1))
    AuctionDeposit.objects.create(wallet=Wallet.objects.get(user=user), auction=auction, amount=15000000)
    api_client.force_authenticate(user)
    result = buy(api_client)
    assert result.status_code == 402 and result.data['required_topup'] == '3000000'
    assert Wallet.objects.get(user=user).initial_credit == 20000000
    assert not GalleryPurchase.objects.exists()


@pytest.mark.django_db(transaction=True)
def test_parallel_purchase_debits_once(gallery):
    from concurrent.futures import ThreadPoolExecutor
    from django.db import close_old_connections
    from rest_framework.test import APIClient
    user, business = gallery
    key = uuid4()
    def attempt(_):
        close_old_connections()
        try:
            client = APIClient(); client.force_authenticate(user)
            return buy(client, key=key).status_code
        finally:
            close_old_connections()
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(attempt, range(2))) == [200, 201]
    assert Wallet.objects.get(user=user).initial_credit == 12000000
    assert GalleryPurchase.objects.filter(user=user).count() == 1


@pytest.mark.django_db
def test_month_boundaries_and_no_early_renewal(api_client, gallery):
    user, business = gallery
    api_client.force_authenticate(user)
    assert buy(api_client).status_code == 201
    assert buy(api_client, 'bundle').status_code == 201
    plan = GalleryPlan.objects.get(business=business)
    assert plan.ends_at - plan.starts_at == timedelta(days=90)
    with patch('django.utils.timezone.now', return_value=plan.starts_at + timedelta(days=30)):
        state = api_client.get(PLAN).data
        assert state['remaining'] == 18 and state['boosts_remaining'] == 3
        assert buy(api_client).status_code == 409
    with patch('django.utils.timezone.now', return_value=plan.ends_at):
        assert api_client.get(PLAN).data['active'] is False
        assert buy(api_client, 'bundle').status_code == 400


@pytest.mark.django_db
def test_shared_listing_limit_consumed_deletion_and_rejection(api_client, gallery, buyer_user, staff_user):
    owner, business = gallery
    api_client.force_authenticate(owner)
    assert buy(api_client).status_code == 201
    BusinessMembership.objects.create(business=business, user=buyer_user, can_manage_listings=True)
    ids = []
    for index in range(18):
        api_client.force_authenticate(owner if index % 2 == 0 else buyer_user)
        response = api_client.post(LIST, listing_payload(), format='multipart')
        assert response.status_code == 201, response.data
        ids.append(response.data['id'])
    assert api_client.post(LIST, listing_payload(), format='multipart').status_code == 403
    assert api_client.get('/api/v1/catalog/listing-plan/').data['remaining'] == 0
    api_client.force_authenticate(staff_user)
    assert api_client.post(f'{LIST}{ids[0]}/approve/').status_code == 200
    api_client.force_authenticate(owner)
    assert api_client.delete(f'{LIST}{ids[0]}/').status_code == 204
    assert api_client.get(PLAN).data['remaining'] == 0
    api_client.force_authenticate(staff_user)
    assert api_client.post(f'{LIST}{ids[1]}/reject/', {'reason': 'نیازمند اصلاح اطلاعات'}).status_code == 200
    api_client.force_authenticate(owner)
    assert api_client.get(PLAN).data['remaining'] == 1


@pytest.mark.django_db
def test_boost_confirmation_order_replay_and_limit(api_client, gallery, staff_user):
    user, business = gallery
    api_client.force_authenticate(user)
    buy(api_client)
    older = api_client.post(LIST, listing_payload(), format='multipart').data['id']
    newer = api_client.post(LIST, listing_payload(), format='multipart').data['id']
    api_client.force_authenticate(staff_user)
    assert api_client.post(f'{LIST}{older}/approve/').status_code == 200
    assert api_client.post(f'{LIST}{newer}/approve/').status_code == 200
    item = VehicleListing.objects.get(pk=older)
    published, expires = item.published_at, item.expires_at
    api_client.force_authenticate(user)
    path = f'/api/v1/businesses/me/listings/{older}/boost/'
    assert api_client.post(path, {}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 400
    key = str(uuid4())
    for _ in range(2):
        assert api_client.post(path, {'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=key).status_code == 200
    assert GalleryBoost.objects.count() == 1
    item.refresh_from_db()
    assert item.published_at == published and item.expires_at == expires
    api_client.force_authenticate(None)
    assert api_client.get(LIST, {'summary': 'true'}).data['results'][0]['id'] == older
    api_client.force_authenticate(user)
    for _ in range(2):
        assert api_client.post(path, {'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 200
    assert api_client.post(path, {'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 403
