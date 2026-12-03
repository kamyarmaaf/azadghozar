from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

import pytest
from django.db import IntegrityError, close_old_connections, connection
from django.test import Client
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.businesses.models import BusinessProfile
from apps.catalog.models import AuctionResult, VehicleAuction, VehicleAuctionBid, VehicleListing
from apps.operations.models import AdminAuditEvent, AuctionDeposit, Wallet
from tests.api.test_catalog_api import create_active_listing

pytestmark = pytest.mark.django_db
ROOT = '/api/v1/catalog/auctions/admin/'


@pytest.fixture
def editor(api_client, staff_user, buyer_user, settings):
    settings.CELERY_ENABLED = False
    api_client.force_authenticate(staff_user)
    listing = create_active_listing(buyer_user, expires_at=timezone.now() + timedelta(days=10))
    return api_client, listing


def payload(listing, **changes):
    now = timezone.now()
    return {'listing_id': listing.pk, 'start_price': '4000000000', 'min_increment': '50000000', 'deposit_amount': '20000000',
            'starts_at': (now + timedelta(days=1)).isoformat(), 'ends_at': (now + timedelta(days=2)).isoformat(),
            'expected_listing_updated_at': listing.updated_at.isoformat(), **changes}


def create(api, body, key=None):
    return api.post(ROOT, body, format='json', HTTP_IDEMPOTENCY_KEY=str(key or uuid4()))


def configuration(api, pk):
    response = api.get(f'{ROOT}{pk}/configuration/')
    assert response.status_code == 200, response.data
    return response.data


def publish(api, item, action='publish'):
    return api.post(f'{ROOT}{item["id"]}/{action}/', {'expected_updated_at': item['updated_at'], 'expected_listing_updated_at': item['listing']['updated_at']}, format='json')


def test_create_edit_publish_and_withdraw_are_separate_and_preserve_wallet(editor, buyer_user):
    api, listing = editor
    wallet = Wallet.objects.get(user=buyer_user); original = wallet.total
    body = payload(listing)
    made = create(api, body)
    assert made.status_code == 201, made.data
    item = made.data
    assert item['draft_editable'] and not item['published'] and item['publishable']
    assert not APIClient().get('/api/v1/catalog/auctions/').data['results']
    assert 'creation_fingerprint' not in item and 'creation_request_id' not in item
    changed = api.patch(f'{ROOT}{item["id"]}/configuration/', {**body, 'start_price': '4500000000', 'expected_updated_at': item['updated_at']}, format='json')
    assert changed.status_code == 200 and changed.data['start_price'] == '4500000000'
    active = publish(api, changed.data)
    assert active.status_code == 200 and active.data['published'] and active.data['first_published_at']
    public = APIClient().get('/api/v1/catalog/auctions/').data['results']
    assert len(public) == 1 and public[0]['start_price'] == '4500000000' and public[0]['status'] == 'upcoming'
    locked = api.patch(f'{ROOT}{item["id"]}/configuration/', {**body, 'expected_updated_at': active.data['updated_at']}, format='json')
    assert locked.status_code == 409 and locked.data['code'] == 'auction_terms_locked'
    withdrawn = publish(api, active.data, 'withdraw')
    assert withdrawn.status_code == 200 and not withdrawn.data['published'] and not withdrawn.data['draft_editable']
    assert not APIClient().get('/api/v1/catalog/auctions/').data['results']
    assert publish(api, withdrawn.data).status_code == 200
    wallet.refresh_from_db(); assert wallet.total == original and not AuctionDeposit.objects.exists()
    assert set(AdminAuditEvent.objects.filter(area='auctions').values_list('action', flat=True)) == {'create', 'update', 'publish', 'withdraw'}


@pytest.mark.parametrize('field,value', [('start_price', '0'), ('start_price', '-1'), ('min_increment', '0'), ('deposit_amount', '-1'), ('start_price', str(10**18 + 1)), ('min_increment', 'abc'), ('listing_id', str(10**30)), ('published', True)])
def test_invalid_financial_or_unexpected_fields_do_not_create(editor, field, value):
    api, listing = editor
    response = create(api, payload(listing, **{field: value}))
    assert response.status_code == 400 and not VehicleAuction.objects.exists(), response.data


@pytest.mark.parametrize('case', ['past', 'reversed', 'after_expiry', 'naive'])
def test_schedule_must_be_future_ordered_with_timezone_and_within_listing_expiry(editor, case):
    api, listing = editor
    body = payload(listing)
    if case == 'past': body['starts_at'] = (timezone.now() - timedelta(minutes=1)).isoformat()
    if case == 'reversed': body['ends_at'] = body['starts_at']
    if case == 'after_expiry': body['ends_at'] = (listing.expires_at + timedelta(seconds=1)).isoformat()
    if case == 'naive': body['starts_at'] = '2030-01-01T10:00:00'
    response = create(api, body)
    assert response.status_code == 400 and not VehicleAuction.objects.exists(), response.data


@pytest.mark.parametrize('state', ['pending', 'rejected', 'sold', 'expired', 'clock_expired', 'unverified'])
def test_only_public_eligible_cars_can_be_selected_or_created(editor, state):
    api, listing = editor
    if state == 'clock_expired': VehicleListing.objects.filter(pk=listing.pk).update(expires_at=timezone.now() - timedelta(seconds=1))
    elif state == 'unverified':
        owner = User.objects.create_user(username='auction-business-owner', role='gallery')
        business = BusinessProfile.objects.create(owner=owner, name='گالری تأییدنشده', slug='auction-unverified', verification_status='pending')
        VehicleListing.objects.filter(pk=listing.pk).update(business=business)
    else: VehicleListing.objects.filter(pk=listing.pk).update(status=state)
    assert not api.get(ROOT + 'candidates/').data['results']
    response = create(api, payload(listing))
    assert response.status_code == 409 and response.data['code'] == 'auction_listing_ineligible'


def test_creation_replays_same_request_but_rejects_changed_payload_and_other_open_auctions(editor):
    api, listing = editor
    body, key = payload(listing), uuid4()
    first = create(api, body, key)
    replay = create(api, body, key)
    assert first.status_code == 201 and replay.status_code == 200 and first.data['id'] == replay.data['id']
    assert VehicleAuction.objects.count() == 1
    mismatch = create(api, {**body, 'min_increment': '10000000'}, key)
    assert mismatch.status_code == 409 and mismatch.data['code'] == 'auction_creation_conflict'
    another = create(api, body)
    assert another.status_code == 409 and another.data['code'] == 'auction_already_exists'
    assert not api.get(ROOT + 'candidates/').data['results']


def test_retry_still_finds_its_original_draft_after_time_has_passed(editor, monkeypatch):
    api, listing = editor
    body, key = payload(listing), uuid4()
    made = create(api, body, key)
    future = timezone.now() + timedelta(days=3)
    monkeypatch.setattr('apps.catalog.auction_management.timezone.now', lambda: future)
    replay = create(api, body, key)
    assert replay.status_code == 200 and replay.data['id'] == made.data['id']


def test_newer_listing_or_auction_versions_cannot_be_overwritten(editor):
    api, listing = editor
    old_body = payload(listing)
    VehicleListing.objects.filter(pk=listing.pk).update(updated_at=timezone.now())
    assert create(api, old_body).data['code'] == 'listing_changed'
    listing.refresh_from_db(); body = payload(listing)
    made = create(api, body).data
    update = {**body, 'expected_updated_at': made['updated_at'], 'min_increment': '75000000'}
    assert api.patch(f'{ROOT}{made["id"]}/configuration/', update, format='json').status_code == 200
    assert api.patch(f'{ROOT}{made["id"]}/configuration/', update, format='json').status_code == 409
    assert publish(api, made).status_code == 409


def test_publish_rechecks_listing_status_verification_and_expiry(editor):
    api, listing = editor
    made = create(api, payload(listing)).data
    VehicleListing.objects.filter(pk=listing.pk).update(status='rejected')
    assert publish(api, configuration(api, made['id'])).status_code == 409
    VehicleListing.objects.filter(pk=listing.pk).update(status='active', expires_at=timezone.now() + timedelta(hours=1))
    failed = publish(api, configuration(api, made['id']))
    assert failed.status_code == 400 and 'ends_at' in failed.data
    assert not VehicleAuction.objects.get(pk=made['id']).published


@pytest.mark.parametrize('kind', ['bid', 'deposit', 'result'])
def test_actual_commitments_lock_terms_even_with_a_zero_cached_bid_counter(editor, buyer_user, kind):
    api, listing = editor
    body = payload(listing); item = create(api, body).data
    auction = VehicleAuction.objects.get(pk=item['id'])
    if kind == 'bid': VehicleAuctionBid.objects.create(auction=auction, bidder=buyer_user, amount=4000000000, request_id=uuid4())
    if kind == 'deposit': AuctionDeposit.objects.create(auction=auction, wallet=Wallet.objects.get(user=buyer_user), amount=20000000)
    if kind == 'result': AuctionResult.objects.create(auction=auction, seller=buyer_user, status='pending')
    item = configuration(api, item['id'])
    assert not item['draft_editable'] and not item['publishable'] and not item['archivable'] and not item['deposit_editable']
    assert publish(api, item).status_code == 409
    assert publish(api, item, 'archive').status_code == 409
    assert api.patch(f'{ROOT}{item["id"]}/configuration/', {**body, 'expected_updated_at': item['updated_at']}, format='json').status_code == 409
    assert api.patch(f'{ROOT}{item["id"]}/', {'deposit_amount': 0}, format='json').status_code == 409


def test_started_auction_cannot_be_withdrawn_and_archived_draft_frees_its_car(editor):
    api, listing = editor
    item = create(api, payload(listing)).data
    archived = publish(api, item, 'archive')
    assert archived.status_code == 200 and archived.data['status'] == 'cancelled'
    assert not archived.data['publishable']
    second = create(api, payload(listing)).data
    assert second['id'] != item['id']
    active = publish(api, second).data
    VehicleAuction.objects.filter(pk=second['id']).update(starts_at=timezone.now() - timedelta(minutes=1))
    assert publish(api, configuration(api, second['id']), 'withdraw').status_code == 409
    assert VehicleAuction.objects.get(pk=active['id']).published


def test_private_candidates_are_bounded_searchable_and_do_not_prefetch_all_favorites(editor, buyer_user):
    api, listing = editor
    cars = VehicleListing.objects.bulk_create([VehicleListing(owner=buyer_user, status='active', brand_name='Toyota', model_name=f'Candidate {index}', production_year=2024, mileage=0, price_type='contact') for index in range(30)])
    with CaptureQueriesContext(connection) as queries:
        response = api.get(ROOT + 'candidates/', {'page_size': 12})
    assert response.status_code == 200 and len(response.data['results']) == 12 and response.data['next']
    assert len(queries) <= 2 and not any('COUNT(' in item['sql'].upper() for item in queries)
    by_id = api.get(ROOT + 'candidates/', {'q': cars[0].pk})
    assert [row['id'] for row in by_id.data['results']] == [cars[0].pk]
    assert response['Cache-Control'] == 'private, no-store'


def test_customer_cannot_create_configure_or_publish(api_client, buyer_user):
    assert api_client.get(ROOT + 'candidates/').status_code == 401
    api_client.force_authenticate(buyer_user)
    for method, path in [('get', ROOT), ('get', ROOT + 'candidates/'), ('post', ROOT), ('get', ROOT + '1/configuration/'), ('patch', ROOT + '1/configuration/'), ('post', ROOT + '1/publish/')]:
        assert getattr(api_client, method)(path, {}, format='json').status_code == 403
    assert not AdminAuditEvent.objects.exists()


def test_audit_failure_rolls_back_creation_and_allows_clean_retry(editor):
    api, listing = editor
    body, key = payload(listing), uuid4()
    with patch('apps.operations.audit.AdminAuditEvent.objects.create', side_effect=IntegrityError('synthetic audit failure')):
        with pytest.raises(IntegrityError): create(api, body, key)
    assert not VehicleAuction.objects.exists()
    assert create(api, body, key).status_code == 201


def test_django_add_uses_the_same_expiry_and_publication_rules(editor, staff_user):
    _, listing = editor
    staff_user.is_superuser = True; staff_user.save(update_fields=['is_superuser'])
    client = Client(); client.force_login(staff_user)
    start, end = timezone.localtime(timezone.now() + timedelta(days=1)), timezone.localtime(timezone.now() + timedelta(days=2))
    body = {'listing': listing.pk, 'start_price': 4000000000, 'min_increment': 50000000, 'deposit_amount': 20000000,
            'starts_at_0': start.strftime('%Y-%m-%d'), 'starts_at_1': start.strftime('%H:%M:%S'),
            'ends_at_0': end.strftime('%Y-%m-%d'), 'ends_at_1': end.strftime('%H:%M:%S'), 'published': 'on', '_save': 'Save'}
    response = client.post(reverse('admin:catalog_vehicleauction_add'), body)
    assert response.status_code == 302, getattr(response, 'context', None)
    auction = VehicleAuction.objects.get()
    assert auction.published and auction.first_published_at and auction.created_by_id == staff_user.pk
    other = create_active_listing(listing.owner, model_name='Expired', expires_at=timezone.now() - timedelta(seconds=1))
    body['listing'] = other.pk
    client.post(reverse('admin:catalog_vehicleauction_add'), body)
    assert not VehicleAuction.objects.filter(listing=other).exists()


@pytest.mark.parametrize('same_key', [False, True])
@pytest.mark.django_db(transaction=True)
def test_parallel_creation_reserves_a_car_once(editor, staff_user, same_key):
    if connection.vendor != 'postgresql': pytest.skip('Requires PostgreSQL locks')
    _, listing = editor; body, common = payload(listing), uuid4(); barrier = Barrier(2)
    def run(index):
        close_old_connections()
        try:
            api = APIClient(); api.force_authenticate(User.objects.get(pk=staff_user.pk)); barrier.wait(timeout=10)
            response = create(api, body, common if same_key else uuid4())
            return response.status_code
        finally: close_old_connections()
    with ThreadPoolExecutor(max_workers=2) as pool: statuses = list(pool.map(run, [1, 2]))
    assert sorted(statuses) == ([200, 201] if same_key else [201, 409])
    assert VehicleAuction.objects.count() == 1


@pytest.mark.django_db(transaction=True)
def test_concurrent_reuse_of_one_key_for_different_cars_is_a_conflict_not_a_server_error(editor, staff_user):
    if connection.vendor != 'postgresql': pytest.skip('Requires PostgreSQL unique indexes')
    _, listing = editor
    other = create_active_listing(listing.owner, model_name='Other', expires_at=listing.expires_at)
    bodies, key, barrier = [payload(listing), payload(other)], uuid4(), Barrier(2)
    def run(index):
        close_old_connections()
        try:
            api = APIClient(); api.force_authenticate(User.objects.get(pk=staff_user.pk)); barrier.wait(timeout=10)
            return create(api, bodies[index], key).status_code
        finally: close_old_connections()
    with ThreadPoolExecutor(max_workers=2) as pool: statuses = list(pool.map(run, [0, 1]))
    assert sorted(statuses) == [201, 409] and VehicleAuction.objects.count() == 1
