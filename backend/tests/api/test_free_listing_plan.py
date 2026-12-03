from datetime import timedelta
from uuid import uuid4
import pytest
from django.utils import timezone
from apps.catalog.models import FreeListingPeriod, VehicleListing
from apps.catalog.listing_plans import expire_free_listings
from tests.api.test_catalog_api import listing_payload

PLAN = '/api/v1/catalog/listing-plan/'
LIST = '/api/v1/catalog/listings/'


@pytest.mark.django_db
def test_activation_is_private_and_idempotent(api_client, buyer_user):
    assert api_client.post(PLAN).status_code == 401
    api_client.force_authenticate(buyer_user)
    assert api_client.get(PLAN).data['active'] is False
    first = api_client.post(PLAN).data
    assert first['remaining'] == 1 and first['free_boosts'] == 0
    assert api_client.post(PLAN).data == first
    period = FreeListingPeriod.objects.get(user=buyer_user)
    assert period.ends_at - period.starts_at == timedelta(days=30)
    period.ends_at = timezone.now() - timedelta(seconds=1)
    period.save()
    assert api_client.post(PLAN).data['active']
    assert FreeListingPeriod.objects.filter(user=buyer_user).count() == 2


@pytest.mark.django_db
def test_listing_requires_activation_quota_replay_and_rejection(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    assert api_client.post(LIST, listing_payload(), format='multipart').status_code == 403
    api_client.post(PLAN)
    key = str(uuid4())
    created = api_client.post(LIST, listing_payload(), format='multipart', HTTP_IDEMPOTENCY_KEY=key)
    assert created.status_code == 201, created.data
    assert api_client.post(LIST, listing_payload(), format='multipart', HTTP_IDEMPOTENCY_KEY=key).status_code == 200
    assert api_client.post(LIST, listing_payload(), format='multipart').status_code == 403
    assert api_client.get(PLAN).data['remaining'] == 0
    VehicleListing.objects.filter(pk=created.data['id']).update(status='rejected')
    assert api_client.get(PLAN).data['remaining'] == 1
    assert api_client.post(LIST, listing_payload(), format='multipart').status_code == 201


@pytest.mark.django_db
def test_approval_consumes_and_delete_does_not_refund(api_client, buyer_user, staff_user):
    api_client.force_authenticate(buyer_user)
    api_client.post(PLAN)
    created = api_client.post(LIST, listing_payload(), format='multipart')
    assert created.status_code == 201, created.data
    pk = created.data['id']
    api_client.force_authenticate(staff_user)
    approved = api_client.post(f'{LIST}{pk}/approve/')
    assert approved.status_code == 200, approved.data
    item = VehicleListing.objects.get(pk=pk)
    assert item.expires_at - item.published_at == timedelta(days=30)
    assert FreeListingPeriod.objects.get(user=buyer_user).consumed
    api_client.force_authenticate(buyer_user)
    assert api_client.delete(f'{LIST}{pk}/').status_code == 204
    assert api_client.get(PLAN).data['remaining'] == 0
    assert api_client.post(LIST, listing_payload(), format='multipart').status_code == 403


@pytest.mark.django_db
def test_expired_hidden_before_worker_and_worker_expires(api_client, buyer_user, staff_user):
    api_client.force_authenticate(buyer_user)
    api_client.post(PLAN)
    created = api_client.post(LIST, listing_payload(), format='multipart')
    assert created.status_code == 201
    pk = created.data['id']
    api_client.force_authenticate(staff_user)
    assert api_client.post(f'{LIST}{pk}/approve/').status_code == 200
    VehicleListing.objects.filter(pk=pk).update(expires_at=timezone.now() - timedelta(seconds=1))
    api_client.force_authenticate(None)
    assert api_client.get(f'{LIST}{pk}/').status_code == 404
    assert not api_client.get(LIST).data['results']
    assert expire_free_listings() == 1
    assert VehicleListing.objects.get(pk=pk).status == 'expired'


@pytest.mark.django_db(transaction=True)
def test_parallel_activation_and_submissions_do_not_duplicate_quota(buyer_user):
    from concurrent.futures import ThreadPoolExecutor
    from django.db import close_old_connections
    from rest_framework.test import APIClient

    def call(action):
        close_old_connections()
        try:
            client = APIClient()
            client.force_authenticate(buyer_user)
            if action == 'activate':
                return client.post(PLAN).status_code
            return client.post(LIST, listing_payload(), format='multipart').status_code
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert list(pool.map(call, ['activate', 'activate'])) == [200, 200]
        assert FreeListingPeriod.objects.filter(user=buyer_user).count() == 1
        assert sorted(pool.map(call, ['submit', 'submit'])) == [201, 403]
    assert VehicleListing.objects.filter(owner=buyer_user).count() == 1
