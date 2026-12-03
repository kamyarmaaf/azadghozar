from datetime import timedelta
import pytest
from django.utils import timezone
from apps.catalog.models import FreeListingPeriod, VehicleListing
from apps.operations.models import Wallet

PLAN = '/api/v1/catalog/listing-plan/'


@pytest.mark.django_db
def test_expired_period_metadata_is_private_and_read_does_not_activate(api_client, buyer_user, staff_user):
    now = timezone.now()
    FreeListingPeriod.objects.create(user=buyer_user, starts_at=now-timedelta(days=31), ends_at=now-timedelta(days=1), consumed=True)
    FreeListingPeriod.objects.create(user=staff_user, starts_at=now-timedelta(days=60), ends_at=now-timedelta(days=30))
    assert api_client.get(PLAN).status_code == 401
    api_client.force_authenticate(buyer_user)
    response = api_client.get(PLAN)
    assert response.status_code == 200 and response['Cache-Control'] == 'private, no-store'
    assert response.data['active'] is False and response.data['remaining'] == 0 and response.data['ends_at'] is None
    assert response.data['last_period']['ends_at'] == now-timedelta(days=1)
    assert response.data['last_period']['consumed'] is True
    assert FreeListingPeriod.objects.filter(user=buyer_user).count() == 1
    api_client.force_authenticate(staff_user)
    assert api_client.get(PLAN).data['last_period']['ends_at'] == now-timedelta(days=30)


@pytest.mark.django_db
def test_reserved_rejected_and_consumed_flags(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    api_client.post(PLAN)
    period = FreeListingPeriod.objects.get(user=buyer_user)
    listing = VehicleListing.objects.create(owner=buyer_user, brand_name='Toyota', model_name='QuotaFlag', production_year=2024, mileage=1, price_type='contact', status='pending')
    period.listing = listing; period.save(update_fields=['listing'])
    data = api_client.get(PLAN).data
    assert data['reserved'] is True and data['consumed'] is False and data['used'] == 1 and data['remaining'] == 0
    listing.status = 'rejected'; listing.save(update_fields=['status'])
    data = api_client.get(PLAN).data
    assert data['reserved'] is False and data['used'] == 0 and data['remaining'] == 1
    period.consumed = True; period.save(update_fields=['consumed'])
    listing.delete()
    data = api_client.get(PLAN).data
    assert data['consumed'] is True and data['reserved'] is False and data['remaining'] == 0 and data['listing_id'] is None


@pytest.mark.django_db
def test_new_free_cycle_only_after_expiry_without_wallet_debit(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    balance = Wallet.objects.get(user=buyer_user).initial_credit
    first = api_client.post(PLAN).data
    FreeListingPeriod.objects.filter(user=buyer_user).update(consumed=True)
    assert api_client.post(PLAN).data['remaining'] == 0
    assert FreeListingPeriod.objects.filter(user=buyer_user).count() == 1
    now = timezone.now()
    FreeListingPeriod.objects.filter(user=buyer_user).update(starts_at=now-timedelta(days=31), ends_at=now-timedelta(days=1))
    assert api_client.get(PLAN).data['active'] is False
    new = api_client.post(PLAN).data
    assert new['active'] and new['remaining'] == 1 and new['used'] == 0
    assert new['starts_at'] > first['starts_at'] and new['last_period'] is None
    assert FreeListingPeriod.objects.filter(user=buyer_user).count() == 2
    assert Wallet.objects.get(user=buyer_user).initial_credit == balance
