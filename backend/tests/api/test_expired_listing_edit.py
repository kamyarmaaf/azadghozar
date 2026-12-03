"""Editing must not reuse a spent publication or create an unapprovable queue item."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Event
from types import SimpleNamespace

import pytest
from django.db import close_old_connections, connection, transaction
from django.utils import timezone
from rest_framework.exceptions import APIException
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalog import views
from apps.catalog.models import FreeListingPeriod, VehicleListing, VehicleListingImage
from apps.catalog.listing_plans import expire_free_listings
from apps.catalog.serializers import VehicleListingSerializer
from tests.api.test_catalog_api import create_active_listing, listing_payload

pytestmark = pytest.mark.django_db
LIST = '/api/v1/catalog/listings/'
PLAN = '/api/v1/catalog/listing-plan/'


@pytest.fixture
def expired_vehicle(settings, tmp_path):
    settings.CELERY_ENABLED = False
    settings.MEDIA_ROOT = tmp_path
    owner = User.objects.create(username='expired-edit-owner', role='seller', is_phone_verified=True)
    now = timezone.now()
    listing = create_active_listing(owner, status='expired', published_at=now - timedelta(days=31), expires_at=now - timedelta(days=1))
    for index, upload in enumerate(listing_payload()['images']):
        VehicleListingImage.objects.create(listing=listing, file=upload, sort_order=index)
    period = FreeListingPeriod.objects.create(user=owner, listing=listing, consumed=True, starts_at=now - timedelta(days=2), ends_at=now + timedelta(days=28))
    client = APIClient()
    client.force_authenticate(owner)
    return SimpleNamespace(owner=owner, listing=listing, period=period, client=client, root=tmp_path)


def state(item):
    return (
        VehicleListing.objects.values().get(pk=item.listing.pk),
        list(FreeListingPeriod.objects.filter(user=item.owner).values()),
        list(item.listing.images.order_by('id').values()),
        {str(path.relative_to(item.root)): path.read_bytes() for path in item.root.rglob('*') if path.is_file()},
    )


@pytest.mark.parametrize('status,deadline', [('active', 'past'), ('pending', 'past'), ('rejected', 'past'), ('expired', 'future'), ('expired', 'none')])
@pytest.mark.parametrize('method', ['patch', 'put'])
def test_expired_edit_is_rejected_before_quota_or_media_changes(expired_vehicle, status, deadline, method):
    item = expired_vehicle
    value = {'past': timezone.now() - timedelta(seconds=1), 'future': timezone.now() + timedelta(days=5), 'none': None}[deadline]
    VehicleListing.objects.filter(pk=item.listing.pk).update(status=status, expires_at=value)
    before = state(item)
    payload = listing_payload() if method == 'put' else {'description': 'Changed description', 'clear_existing_images': True, 'images': listing_payload()['images']}
    payload.update(status='pending', expires_at=(timezone.now() + timedelta(days=30)).isoformat(), publication_expired=False)
    response = getattr(item.client, method)(f'{LIST}{item.listing.pk}/', payload, format='multipart')
    assert response.status_code == 409, response.data
    assert response.data['code'] == 'listing_expired'
    assert state(item) == before


def test_expired_edit_has_actionable_error_even_without_an_active_plan(expired_vehicle):
    item = expired_vehicle
    item.period.delete()
    response = item.client.patch(f'{LIST}{item.listing.pk}/', {'description': 'Changed'}, format='json')
    assert response.status_code == 409, response.data
    assert 'آگهی جدید' in str(response.data['detail'])
    item.listing.refresh_from_db()
    assert item.listing.status == 'expired'


def test_direct_serializer_rechecks_the_locked_row_before_writing(expired_vehicle):
    item = expired_vehicle
    VehicleListing.objects.filter(pk=item.listing.pk).update(status='active', expires_at=timezone.now() + timedelta(hours=1))
    item.listing.refresh_from_db()
    serializer = VehicleListingSerializer(item.listing, data={'description': 'Changed'}, partial=True, context={'request': SimpleNamespace(user=item.owner)})
    assert serializer.is_valid(), serializer.errors
    VehicleListing.objects.filter(pk=item.listing.pk).update(expires_at=timezone.now() - timedelta(seconds=1))
    before = state(item)
    with pytest.raises(APIException) as failure:
        serializer.save()
    assert failure.value.status_code == 409
    assert state(item) == before


def test_owner_receives_server_expiry_metadata(expired_vehicle):
    item = expired_vehicle
    # An expired active row must be recognized even before the worker changes status.
    VehicleListing.objects.filter(pk=item.listing.pk).update(status='active')
    response = item.client.get(f'{LIST}{item.listing.pk}/')
    assert response.status_code == 200
    assert response.data['publication_expired'] is True
    assert response.data['expires_at']


def test_editing_live_listing_preserves_deadline_and_reapproval_does_not_extend_it(expired_vehicle, staff_user):
    item = expired_vehicle
    deadline = timezone.now() + timedelta(days=7)
    VehicleListing.objects.filter(pk=item.listing.pk).update(status='active', expires_at=deadline)
    response = item.client.patch(f'{LIST}{item.listing.pk}/', {'description': 'Updated before expiry', 'expires_at': None, 'publication_expired': True}, format='json')
    assert response.status_code == 200, response.data
    assert response.data['status'] == 'pending' and response.data['publication_expired'] is False
    item.listing.refresh_from_db()
    assert item.listing.expires_at == deadline
    item.client.force_authenticate(staff_user)
    approved = item.client.post(f'{LIST}{item.listing.pk}/approve/')
    assert approved.status_code == 200, approved.data
    item.listing.refresh_from_db()
    item.period.refresh_from_db()
    assert item.listing.expires_at == deadline and item.period.consumed


def test_republication_requires_new_quota_and_gets_thirty_days_after_approval(expired_vehicle, staff_user):
    item = expired_vehicle
    assert item.client.post(LIST, listing_payload(), format='multipart').status_code == 403
    FreeListingPeriod.objects.filter(pk=item.period.pk).update(ends_at=timezone.now() - timedelta(seconds=1))
    assert item.client.post(PLAN).status_code == 200
    response = item.client.post(LIST, listing_payload(), format='multipart')
    assert response.status_code == 201, response.data
    fresh_id = response.data['id']
    assert fresh_id != item.listing.pk
    item.client.force_authenticate(staff_user)
    approved = item.client.post(f'{LIST}{fresh_id}/approve/')
    assert approved.status_code == 200, approved.data
    fresh = VehicleListing.objects.get(pk=fresh_id)
    assert fresh.expires_at - fresh.published_at == timedelta(days=30)
    item.listing.refresh_from_db()
    item.period.refresh_from_db()
    assert item.listing.status == 'expired' and item.period.consumed
    assert item.period.listing_id == item.listing.pk


@pytest.mark.parametrize('kind', ['gallery', 'agency'])
def test_expired_business_edit_cannot_reuse_or_move_a_consumed_allocation(expired_vehicle, kind):
    from apps.businesses.models import BusinessProfile, GalleryAllocation, GalleryCycle, GalleryPlan

    item = expired_vehicle
    item.owner.role = kind
    item.owner.save(update_fields=['role'])
    business = BusinessProfile.objects.create(owner=item.owner, kind=kind, name='Expired business', slug=f'expired-{kind}', verification_status='verified')
    now = timezone.now()
    plan = GalleryPlan.objects.create(business=business, tier='agency' if kind == 'agency' else 'standard', starts_at=now - timedelta(days=31), ends_at=now + timedelta(days=59))
    cycle = GalleryCycle.objects.create(plan=plan, number=0)
    allocation = GalleryAllocation.objects.create(cycle=cycle, listing=item.listing, consumed=True)
    VehicleListing.objects.filter(pk=item.listing.pk).update(business=business)
    before = state(item)
    response = item.client.patch(f'{LIST}{item.listing.pk}/', {'description': 'Renew for free'}, format='json')
    assert response.status_code == 409, response.data
    assert state(item) == before
    allocation.refresh_from_db()
    assert allocation.cycle_id == cycle.pk and allocation.consumed
    assert GalleryCycle.objects.filter(plan=plan).count() == 1


def test_staff_can_correct_expired_metadata_without_republishing(expired_vehicle, staff_user):
    item = expired_vehicle
    item.period.delete()
    item.client.force_authenticate(staff_user)
    original_deadline = item.listing.expires_at
    response = item.client.patch(f'{LIST}{item.listing.pk}/', {'description': 'Administrative correction'}, format='json')
    assert response.status_code == 200, response.data
    item.listing.refresh_from_db()
    assert item.listing.status == 'expired' and item.listing.expires_at == original_deadline
    assert item.listing.description == 'Administrative correction'


@pytest.mark.parametrize('status', ['active', 'pending', 'rejected', 'sold'])
def test_expiry_job_cleans_old_stuck_rows_without_refunding_quota(expired_vehicle, status):
    item = expired_vehicle
    VehicleListing.objects.filter(pk=item.listing.pk).update(status=status)
    assert expire_free_listings() == (0 if status == 'sold' else 1)
    item.listing.refresh_from_db()
    item.period.refresh_from_db()
    assert item.listing.status == ('sold' if status == 'sold' else 'expired')
    assert item.period.consumed and item.period.listing_id == item.listing.pk
    assert item.listing.images.count() == 5


def test_expired_pending_rows_are_absent_from_queue_and_owner_pending_summary(expired_vehicle, staff_user):
    item = expired_vehicle
    VehicleListing.objects.filter(pk=item.listing.pk).update(status='pending')
    fresh = create_active_listing(item.owner, status='pending', published_at=None)
    summary = item.client.get(f'{LIST}mine-summary/')
    assert summary.status_code == 200, summary.data
    assert summary.data['pending'] == 1
    item.client.force_authenticate(staff_user)
    queue = item.client.get(f'{LIST}pending-queue/')
    assert queue.status_code == 200, queue.data
    assert {row['id'] for row in queue.data['results']} == {fresh.pk}


@pytest.mark.django_db(transaction=True)
def test_expiry_while_waiting_for_quota_lock_does_not_enter_queue(expired_vehicle, monkeypatch):
    if connection.vendor != 'postgresql':
        pytest.skip('Row-lock race requires PostgreSQL')
    item = expired_vehicle
    VehicleListing.objects.filter(pk=item.listing.pk).update(status='active', expires_at=timezone.now() + timedelta(hours=1))
    waiting = Event()
    original = views.require_period

    def paused(*args, **kwargs):
        waiting.set()
        return original(*args, **kwargs)

    monkeypatch.setattr(views, 'require_period', paused)

    def edit():
        close_old_connections()
        try:
            client = APIClient()
            client.force_authenticate(User.objects.get(pk=item.owner.pk))
            return client.patch(f'{LIST}{item.listing.pk}/', {'description': 'Too late'}, format='json')
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=1) as pool:
        with transaction.atomic():
            User.objects.select_for_update().get(pk=item.owner.pk)
            future = pool.submit(edit)
            assert waiting.wait(10)
            VehicleListing.objects.filter(pk=item.listing.pk).update(expires_at=timezone.now() - timedelta(seconds=1))
        response = future.result(timeout=15)
    assert response.status_code == 409, response.data
    item.listing.refresh_from_db()
    assert item.listing.status == 'active' and item.listing.description != 'Too late'
