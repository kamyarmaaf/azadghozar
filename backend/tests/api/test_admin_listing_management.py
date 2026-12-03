from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch
from urllib.parse import urlsplit
from uuid import uuid4

import pytest
from django.db import IntegrityError, close_old_connections, connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.businesses.models import BusinessProfile
from apps.catalog.models import AuctionResult, FreeListingPeriod, VehicleAuction, VehicleAuctionBid, VehicleListing
from apps.catalog.publication import approve_listing
from apps.operations.models import AdminAuditEvent, AuctionDeposit, ListingAlertPublication, Notification, Wallet
from tests.api.test_catalog_api import create_active_listing

pytestmark = pytest.mark.django_db
ROOT = '/api/v1/catalog/listings/'


@pytest.fixture
def managed(api_client, staff_user, buyer_user, settings):
    settings.CELERY_ENABLED = False
    buyer_user.first_name = 'مانی'; buyer_user.last_name = 'کاظمی'; buyer_user.save()
    api_client.force_authenticate(staff_user)
    listing = create_active_listing(buyer_user, status='pending', published_at=None)
    now = timezone.now()
    period = FreeListingPeriod.objects.create(user=buyer_user, starts_at=now, ends_at=now + timedelta(days=30))
    return api_client, listing, period


def decide(api, listing, action, **body):
    return api.post(f'{ROOT}{listing.pk}/{action}/', {'expected_updated_at': listing.updated_at.isoformat(), **body}, format='json')


def test_staff_list_is_bounded_count_free_and_reversible(api_client, staff_user, buyer_user):
    cars = VehicleListing.objects.bulk_create([
        VehicleListing(owner=buyer_user, brand_name='Toyota', model_name=f'Model {index}', city='کیش',
                       production_year=2024, mileage=1000, price_type='fixed', price=1000000000,
                       status=VehicleListing.Status.values[index % 5]) for index in range(63)
    ])
    api_client.force_authenticate(staff_user)
    with CaptureQueriesContext(connection) as queries:
        page = api_client.get(ROOT + 'admin-list/')
    assert page.status_code == 200, page.data
    assert len(page.data['results']) == 20 and 'count' not in page.data
    assert not any('COUNT(' in query['sql'].upper() for query in queries)
    assert len(queries) <= 2  # One row query; no per-row owner, media or auction lookups.
    assert page['Cache-Control'] == 'private, no-store'
    assert 'description' not in page.data['results'][0] and 'image_files' not in page.data['results'][0]
    first_ids = [item['id'] for item in page.data['results']]
    all_ids = first_ids[:]
    next_url = page.data['next']
    second = None
    while next_url:
        parsed = urlsplit(next_url)
        response = api_client.get(parsed.path + '?' + parsed.query)
        assert response.status_code == 200 and len(response.data['results']) <= 20
        if second is None: second = response
        all_ids += [item['id'] for item in response.data['results']]
        next_url = response.data['next']
    assert len(all_ids) == len(set(all_ids)) == len(cars)
    parsed = urlsplit(second.data['previous'])
    previous = api_client.get(parsed.path + '?' + parsed.query)
    assert [item['id'] for item in previous.data['results']] == first_ids
    assert len(api_client.get(ROOT + 'admin-list/', {'page_size': 10000}).data['results']) == 50


@pytest.mark.parametrize('state', VehicleListing.Status.values)
def test_all_status_filters_are_available(managed, state):
    api, listing, _ = managed
    VehicleListing.objects.filter(pk=listing.pk).update(status=state)
    response = api.get(ROOT + 'admin-list/', {'status': state})
    assert response.status_code == 200 and [item['id'] for item in response.data['results']] == [listing.pk]
    assert response.data['results'][0]['status'] == state


@pytest.mark.parametrize('query', ['Toyota', 'Camry', 'کیش', 'مانی کاظمی', '+989121111111'])
def test_server_search_covers_vehicle_city_owner_and_phone(managed, query):
    api, listing, _ = managed
    response = api.get(ROOT + 'admin-list/', {'q': query})
    assert response.status_code == 200 and [item['id'] for item in response.data['results']] == [listing.pk]


def test_persian_id_search_invalid_filters_and_oldest(managed):
    api, listing, _ = managed
    persian_id = str(listing.pk).translate(str.maketrans('0123456789', '۰۱۲۳۴۵۶۷۸۹'))
    assert api.get(ROOT + 'admin-list/', {'q': persian_id}).data['results'][0]['id'] == listing.pk
    assert api.get(ROOT + 'admin-list/', {'status': 'invented'}).status_code == 400
    assert api.get(ROOT + 'admin-list/', {'ordering': 'invented'}).status_code == 400
    assert api.get(ROOT + 'admin-list/', {'ordering': 'oldest'}).status_code == 200
    assert api.get(ROOT + 'admin-list/', {'q': 'no-such-listing'}).data['results'] == []


def test_stop_requeue_and_reapprove_keep_spent_quota_and_original_expiry(managed, buyer_user):
    api, listing, period = managed
    listing = approve_listing(listing.pk, 'regular')
    deadline, published = listing.expires_at, listing.published_at
    wallet = Wallet.objects.get(user=buyer_user); original_credit = wallet.total
    stopped = decide(api, listing, 'stop', reason='شماره تماس آگهی معتبر نیست')
    assert stopped.status_code == 200, stopped.data
    listing.refresh_from_db(); period.refresh_from_db()
    assert listing.status == 'rejected' and listing.rejection_reason.startswith('توقف نمایش توسط مدیر: ')
    assert listing.expires_at == deadline and listing.published_at == published and period.consumed
    notice = Notification.objects.filter(user=buyer_user).order_by('-pk').first()
    assert 'شماره تماس آگهی معتبر نیست' in notice.body
    assert AdminAuditEvent.objects.filter(action='stop', target_id=str(listing.pk), area='listings').count() == 1
    anonymous = APIClient()
    assert anonymous.get(f'{ROOT}{listing.pk}/').status_code == 404
    assert not anonymous.get(ROOT).data['results']
    assert decide(api, listing, 'requeue').status_code == 200
    listing.refresh_from_db()
    assert listing.status == 'pending' and listing.expires_at == deadline
    approved = decide(api, listing, 'approve', campaign='regular')
    assert approved.status_code == 200, approved.data
    listing.refresh_from_db(); period.refresh_from_db(); wallet.refresh_from_db()
    assert listing.status == 'active' and listing.expires_at == deadline and period.consumed
    assert period.listing_id == listing.pk and wallet.total == original_credit
    assert ListingAlertPublication.objects.filter(listing=listing).count() == 1
    assert set(AdminAuditEvent.objects.values_list('action', flat=True)) == {'stop', 'requeue', 'approve'}


@pytest.mark.parametrize('stamp', [None, '', 'not-a-date', '2026-99-99T00:00:00+00:00'])
def test_stop_requires_a_valid_read_version(managed, stamp):
    api, listing, _ = managed
    listing = approve_listing(listing.pk)
    response = api.post(f'{ROOT}{listing.pk}/stop/', {'reason': 'دلیل توقف معتبر', 'expected_updated_at': stamp}, format='json')
    assert response.status_code == 400
    listing.refresh_from_db(); assert listing.status == 'active'


@pytest.mark.parametrize('action', ['approve', 'reject', 'stop', 'requeue'])
def test_stale_decisions_do_not_change_a_newer_listing(managed, action):
    api, listing, _ = managed
    state = {'approve': 'pending', 'reject': 'pending', 'stop': 'active', 'requeue': 'rejected'}[action]
    VehicleListing.objects.filter(pk=listing.pk).update(status=state, updated_at=timezone.now())
    response = decide(api, listing, action, reason='دلیل معتبر', campaign='regular')
    assert response.status_code == 409 and response.data['code'] == 'listing_changed', response.data
    listing.refresh_from_db(); assert listing.status == state
    assert not AdminAuditEvent.objects.exists()


@pytest.mark.parametrize('state', ['pending', 'rejected', 'expired', 'sold'])
def test_stop_does_not_overwrite_other_lifecycle_states(managed, state):
    api, listing, _ = managed
    VehicleListing.objects.filter(pk=listing.pk).update(status=state); listing.refresh_from_db()
    assert decide(api, listing, 'stop', reason='دلیل معتبر').status_code == 409
    listing.refresh_from_db(); assert listing.status == state


def test_expired_rejected_listing_cannot_be_requeued(managed):
    api, listing, _ = managed
    VehicleListing.objects.filter(pk=listing.pk).update(status='rejected', expires_at=timezone.now() - timedelta(seconds=1)); listing.refresh_from_db()
    response = decide(api, listing, 'requeue')
    assert response.status_code == 409 and response.data['code'] == 'listing_expired'


@pytest.mark.parametrize('published,has_result', [(True, False), (False, True)])
def test_unsettled_auction_blocks_stop_without_touching_bids_or_deposits(managed, buyer_user, published, has_result):
    api, listing, _ = managed
    listing = approve_listing(listing.pk)
    auction = VehicleAuction.objects.create(listing=listing, published=published, start_price=1000000, min_increment=1000,
                                          starts_at=timezone.now() - timedelta(days=1), ends_at=timezone.now() + timedelta(days=1))
    bidder = User.objects.create_user(username='stop-auction-bidder')
    bid = VehicleAuctionBid.objects.create(auction=auction, bidder=bidder, amount=1000000, request_id=uuid4())
    deposit = AuctionDeposit.objects.create(auction=auction, wallet=Wallet.objects.get(user=bidder), amount=2000000)
    if has_result: AuctionResult.objects.create(auction=auction, seller=buyer_user, winning_bid=bid, status='pending')
    assert api.get(ROOT + 'admin-list/').data['results'][0]['has_unsettled_auction']
    response = decide(api, listing, 'stop', reason='توقف آگهی دارای مزایده')
    assert response.status_code == 409 and response.data['code'] == 'listing_auction_unsettled'
    listing.refresh_from_db(); assert listing.status == 'active'
    assert VehicleAuctionBid.objects.filter(pk=bid.pk).exists() and AuctionDeposit.objects.get(pk=deposit.pk).amount == 2000000


def test_seller_cannot_call_admin_listing_operations(api_client, buyer_user):
    listing = create_active_listing(buyer_user)
    assert api_client.get(ROOT + 'admin-list/').status_code == 401
    api_client.force_authenticate(buyer_user)
    assert api_client.get(ROOT + 'admin-list/').status_code == 403
    for action in ['stop', 'requeue']:
        assert decide(api_client, listing, action, reason='دلیل معتبر').status_code == 403
    assert not AdminAuditEvent.objects.exists()


def test_audit_failure_rolls_back_stop_and_its_notification(managed, buyer_user):
    api, listing, _ = managed
    listing = approve_listing(listing.pk)
    notices = Notification.objects.filter(user=buyer_user).count()
    with patch('apps.operations.audit.AdminAuditEvent.objects.create', side_effect=IntegrityError('synthetic audit failure')):
        with pytest.raises(IntegrityError): decide(api, listing, 'stop', reason='دلیل توقف معتبر')
    listing.refresh_from_db(); assert listing.status == 'active'
    assert Notification.objects.filter(user=buyer_user).count() == notices


def test_business_owner_and_recorded_creator_both_receive_the_stop_reason(managed, buyer_user):
    api, listing, _ = managed
    manager = User.objects.create_user(username='business-moderation-owner', role='gallery')
    business = BusinessProfile.objects.create(owner=manager, name='نمایشگاه آزمون', slug='moderation-business', verification_status='verified')
    VehicleListing.objects.filter(pk=listing.pk).update(status='active', business=business, published_at=timezone.now())
    listing.refresh_from_db()
    response = decide(api, listing, 'stop', reason='شماره تماس آگهی نیاز به اصلاح دارد')
    assert response.status_code == 200, response.data
    notices = Notification.objects.filter(body__contains='شماره تماس آگهی نیاز به اصلاح دارد')
    assert set(notices.values_list('user_id', flat=True)) == {manager.pk, buyer_user.pk}


@pytest.mark.django_db(transaction=True)
def test_parallel_stop_decisions_have_one_winner(managed, staff_user):
    if connection.vendor != 'postgresql': pytest.skip('Requires PostgreSQL locks')
    _, listing, _ = managed
    listing = approve_listing(listing.pk)
    barrier = Barrier(2)
    def run(index):
        close_old_connections()
        try:
            api = APIClient(); api.force_authenticate(User.objects.get(pk=staff_user.pk))
            barrier.wait(timeout=10)
            return decide(api, listing, 'stop', reason=f'دلیل توقف مدیر شماره {index}').status_code
        finally: close_old_connections()
    with ThreadPoolExecutor(max_workers=2) as pool: results = list(pool.map(run, [1, 2]))
    assert sorted(results) == [200, 409]
    assert AdminAuditEvent.objects.filter(action='stop').count() == 1
