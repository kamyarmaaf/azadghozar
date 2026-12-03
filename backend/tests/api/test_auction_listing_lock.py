"""The vehicle and media behind accepted auction offers cannot be rewritten."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Event
from types import SimpleNamespace
from uuid import uuid4

import pytest
from django.contrib import admin
from django.db import close_old_connections, connection
from django.test import Client, RequestFactory
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.businesses.models import BusinessMembership, BusinessProfile
from apps.catalog import auctions, views
from apps.catalog.admin import VehicleListingAdmin, VehicleListingImageInline
from apps.catalog.auction_listing_lock import AuctionListingLocked, FROZEN_LISTING_FIELDS
from apps.catalog.models import AuctionResult, FreeListingPeriod, VehicleAuction, VehicleListing, VehicleListingImage
from apps.catalog.serializers import VehicleListingSerializer
from apps.operations.models import AuctionDeposit
from tests.api.test_catalog_api import create_active_listing, listing_payload

pytestmark = pytest.mark.django_db
LIST = '/api/v1/catalog/listings/'


@pytest.fixture
def vehicle(settings, tmp_path):
    settings.CELERY_ENABLED = False
    settings.MEDIA_ROOT = tmp_path
    owner = User.objects.create(username='auction-lock-owner', role='seller', is_phone_verified=True)
    buyer = User.objects.create(username='auction-lock-buyer', role='buyer', is_phone_verified=True)
    staff = User.objects.create(username='auction-lock-admin', is_staff=True, is_superuser=True)
    listing = create_active_listing(owner, expires_at=timezone.now() + timedelta(days=5))
    for index, upload in enumerate(listing_payload()['images']):
        VehicleListingImage.objects.create(listing=listing, file=upload, sort_order=index, file_size=upload.size, mime_type='image/webp')
    from django.core.files.base import ContentFile
    listing.video.save('primary.mp4', ContentFile(b'original-primary-video'), save=False)
    listing.video2.save('second.mp4', ContentFile(b'original-second-video'), save=False)
    listing.save(update_fields=['video', 'video2'])
    now = timezone.now()
    FreeListingPeriod.objects.create(user=owner, listing=listing, consumed=True, starts_at=now, ends_at=now + timedelta(days=30))
    auction = VehicleAuction.objects.create(
        listing=listing, start_price=1000, min_increment=100, deposit_amount=5_000_000,
        starts_at=now - timedelta(minutes=5), ends_at=now + timedelta(hours=1), published=True,
    )
    return SimpleNamespace(owner=owner, buyer=buyer, staff=staff, listing=listing, auction=auction, root=tmp_path)


def signed_in(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def bid(item):
    return signed_in(item.buyer).post(
        f'/api/v1/catalog/auctions/{item.auction.pk}/bids/',
        {'amount': '1000', 'accepted_rules': True}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4()),
    )


def state(item):
    return (
        VehicleListing.objects.values().get(pk=item.listing.pk),
        list(item.listing.images.order_by('id').values()),
        {str(path.relative_to(item.root)): path.read_bytes() for path in item.root.rglob('*') if path.is_file()},
    )


@pytest.mark.parametrize('actor', ['owner', 'staff'])
@pytest.mark.parametrize('change', ['facts', 'images', 'videos'])
def test_first_bid_freezes_api_changes_and_storage(vehicle, actor, change):
    item = vehicle
    assert bid(item).status_code == 201
    before = state(item)
    payload = {
        'facts': {'brand_name': 'BMW', 'model_name': 'New car', 'price': 1, 'mileage': 0, 'description': 'different condition', 'auction_edit_locked': False},
        'images': {'clear_existing_images': True, 'images': listing_payload()['images']},
        'videos': {'remove_video': True, 'remove_video2': True},
    }[change]
    response = signed_in(getattr(item, actor)).patch(f'{LIST}{item.listing.pk}/', payload, format='multipart')
    assert response.status_code == 409, response.data
    assert response.data['detail'].code == 'auction_listing_locked'
    assert state(item) == before
    assert item.auction.bids.count() == 1 and AuctionDeposit.objects.count() == 1


def test_image_order_and_put_cannot_bypass_the_lock(vehicle):
    item = vehicle
    assert bid(item).status_code == 201
    before = state(item)
    client = signed_in(item.owner)
    ids = list(item.listing.images.order_by('sort_order').values_list('id', flat=True))
    assert client.patch(f'{LIST}{item.listing.pk}/', {'retained_image_ids': list(reversed(ids))}, format='json').status_code == 409
    payload = listing_payload()
    assert client.put(f'{LIST}{item.listing.pk}/', payload, format='multipart').status_code == 409
    assert state(item) == before


@pytest.mark.parametrize('history', ['ended', 'hidden', 'cancelled', 'zero-counter'])
def test_historical_bids_keep_the_vehicle_locked(vehicle, history):
    item = vehicle
    assert bid(item).status_code == 201
    if history == 'ended':
        VehicleAuction.objects.filter(pk=item.auction.pk).update(ends_at=timezone.now() - timedelta(seconds=1))
    elif history == 'hidden':
        VehicleAuction.objects.filter(pk=item.auction.pk).update(published=False)
    elif history == 'cancelled':
        AuctionResult.objects.create(auction=item.auction, winning_bid=item.auction.bids.get(), seller=item.owner, status='cancelled')
    else:
        # A stale aggregate must not erase the real proposal's protection.
        VehicleAuction.objects.filter(pk=item.auction.pk).update(bid_count=0)
    client = signed_in(item.owner)
    assert client.get(f'{LIST}{item.listing.pk}/').data['auction_edit_locked'] is True
    assert client.patch(f'{LIST}{item.listing.pk}/', {'description': 'rewrite history'}, format='json').status_code == 409


def test_car_remains_editable_before_any_bid_and_unrelated_cars_are_not_locked(vehicle):
    item = vehicle
    client = signed_in(item.owner)
    assert client.get(f'{LIST}{item.listing.pk}/').data['auction_edit_locked'] is False
    retained = list(item.listing.images.order_by('sort_order').values_list('id', flat=True))[1:]
    response = client.patch(f'{LIST}{item.listing.pk}/', {
        'description': 'corrected before bidding', 'retained_image_ids': retained,
        'images': listing_payload()['images'][:1], 'remove_video': True,
    }, format='multipart')
    assert response.status_code == 200, response.data
    item.listing.refresh_from_db()
    assert item.listing.description == 'corrected before bidding' and item.listing.status == 'pending'
    assert item.listing.images.count() == 5 and not item.listing.video
    VehicleListing.objects.filter(pk=item.listing.pk).update(status='active')
    assert bid(item).status_code == 201
    other = create_active_listing(item.owner)
    for index, upload in enumerate(listing_payload()['images']):
        VehicleListingImage.objects.create(listing=other, file=upload, sort_order=index)
    assert signed_in(item.staff).patch(f'{LIST}{other.pk}/', {'description': 'unrelated edit'}, format='json').status_code == 200


@pytest.mark.parametrize('kind', ['gallery', 'agency'])
def test_business_owner_and_employee_cannot_rewrite_a_bid_vehicle(vehicle, kind):
    item = vehicle
    company_owner = User.objects.create(username='auction-company-owner', role=kind)
    profile = BusinessProfile.objects.create(owner=company_owner, kind=kind, slug='auction-company', name='Auction company', verification_status='verified')
    BusinessMembership.objects.create(business=profile, user=item.owner, can_manage_listings=True)
    VehicleListing.objects.filter(pk=item.listing.pk).update(business=profile)
    assert bid(item).status_code == 201
    for actor in (company_owner, item.owner):
        response = signed_in(actor).patch(f'{LIST}{item.listing.pk}/', {'mileage': 0}, format='json')
        assert response.status_code == 409, response.data
    item.listing.refresh_from_db()
    assert item.listing.mileage == 12000


def test_direct_serializer_rechecks_a_bid_arriving_after_validation(vehicle):
    item = vehicle
    serializer = VehicleListingSerializer(instance=item.listing, data={'description': 'stale edit'}, partial=True)
    assert serializer.is_valid(), serializer.errors
    assert bid(item).status_code == 201
    before = state(item)
    with pytest.raises(AuctionListingLocked):
        serializer.save()
    assert state(item) == before


def test_admin_freezes_facts_and_inline_media_but_preserves_moderation(vehicle):
    item = vehicle
    assert bid(item).status_code == 201
    request = RequestFactory().get('/')
    request.user = item.staff
    model_admin = VehicleListingAdmin(VehicleListing, admin.site)
    inline = VehicleListingImageInline(VehicleListing, admin.site)
    assert set(FROZEN_LISTING_FIELDS) <= set(model_admin.get_readonly_fields(request, item.listing))
    assert 'status' not in model_admin.get_readonly_fields(request, item.listing)
    assert not inline.has_add_permission(request, item.listing)
    assert not inline.has_change_permission(request, item.listing)
    assert not inline.has_delete_permission(request, item.listing)
    before = state(item)
    client = Client()
    client.force_login(item.staff)
    url = reverse('admin:catalog_vehiclelisting_change', args=[item.listing.pk])
    assert client.get(url).status_code == 200
    data = {'status': 'sold', 'description': 'forged rewrite', 'owner': item.buyer.pk,
        'images-TOTAL_FORMS': '6', 'images-INITIAL_FORMS': '5', 'images-MIN_NUM_FORMS': '0', 'images-MAX_NUM_FORMS': '1000'}
    for index, image in enumerate(item.listing.images.order_by('sort_order')):
        data.update({f'images-{index}-id': str(image.pk), f'images-{index}-listing': str(item.listing.pk), f'images-{index}-DELETE': 'on'})
    data['images-5-file'] = listing_payload()['images'][0]
    response = client.post(url, data)
    assert response.status_code == 302, response.context and response.context.get('errors')
    item.listing.refresh_from_db()
    assert item.listing.status == 'sold' and item.listing.description == before[0]['description'] and item.listing.owner_id == item.owner.pk
    assert state(item)[1:] == before[1:]


def test_public_listing_lock_flags_do_not_add_per_row_queries(vehicle, django_assert_num_queries):
    item = vehicle
    assert bid(item).status_code == 201
    public = APIClient()
    with django_assert_num_queries(4):
        first = public.get(LIST)
    assert first.status_code == 200 and first.data['results'][0]['auction_edit_locked'] is True
    for index in range(10):
        create_active_listing(item.owner, model_name=f'Other vehicle {index}')
    with django_assert_num_queries(4):
        page = public.get(LIST)
    assert page.data['count'] == 11
    assert {row['id'] for row in page.data['results'] if row['auction_edit_locked']} == {item.listing.pk}


def test_bid_rejects_vehicle_changes_during_its_initial_lookup(vehicle, monkeypatch):
    item = vehicle
    original = auctions.minimum_bid

    def edit_before_bid_lock(record):
        minimum = original(record)
        response = signed_in(item.staff).patch(f'{LIST}{item.listing.pk}/', {'description': 'corrected while bid waits'}, format='json')
        assert response.status_code == 200, response.data
        return minimum

    monkeypatch.setattr(auctions, 'minimum_bid', edit_before_bid_lock)
    response = bid(item)
    assert response.status_code == 409, response.data
    item.auction.refresh_from_db()
    assert item.auction.bid_count == 0 and item.auction.highest_bid is None
    assert not item.auction.bids.exists() and not AuctionDeposit.objects.exists()


@pytest.mark.django_db(transaction=True)
def test_first_bid_and_concurrent_edit_are_serialized(vehicle, monkeypatch):
    assert connection.vendor == 'postgresql'
    item = vehicle
    bid_holds_listing, edit_checked, release_bid = Event(), Event(), Event()
    original_wallet = auctions.lock_wallet
    original_check = views.require_unbid_listing

    def hold_first_bid(user):
        bid_holds_listing.set()
        assert release_bid.wait(25), 'Concurrent bid was not released'
        return original_wallet(user)

    def observe_edit(pk):
        original_check(pk)
        edit_checked.set()

    def run(action):
        close_old_connections()
        try:
            if action == 'bid':
                return bid(item).status_code
            return signed_in(item.owner).patch(f'{LIST}{item.listing.pk}/', {'description': 'concurrent rewrite'}, format='json').status_code
        finally:
            close_old_connections()

    monkeypatch.setattr(auctions, 'lock_wallet', hold_first_bid)
    monkeypatch.setattr(views, 'require_unbid_listing', observe_edit)
    with ThreadPoolExecutor(max_workers=2) as pool:
        pending_bid = pool.submit(run, 'bid')
        try:
            assert bid_holds_listing.wait(25)
            pending_edit = pool.submit(run, 'edit')
            assert edit_checked.wait(25)
        finally:
            release_bid.set()
        assert pending_bid.result(timeout=30) == 201
        assert pending_edit.result(timeout=30) == 409
    item.listing.refresh_from_db()
    assert item.listing.description != 'concurrent rewrite'
    assert item.auction.bids.count() == 1 and AuctionDeposit.objects.count() == 1
