from datetime import timedelta
from uuid import uuid4
from unittest.mock import patch
import pytest
from django.utils import timezone
from apps.businesses.models import GalleryPlan, GalleryCycle, GalleryPurchase, GalleryAllocation, GalleryBoost
from apps.businesses.gallery_plan import TERM_PRICES
from apps.catalog.models import VehicleListing
from apps.operations.models import Wallet
from tests.api.test_gallery_plan import gallery, PLAN


def purchase(client, tier='standard', term=3, previous=None, key=None):
    data = {'kind': 'plan', 'tier': tier, 'term_months': term}
    if previous is not None:
        data['replace_plan_id'] = previous
    return client.post(PLAN, data, format='json', HTTP_IDEMPOTENCY_KEY=str(key or uuid4()))


@pytest.mark.django_db
@pytest.mark.parametrize('tier', ['standard', 'pro', 'agency'])
@pytest.mark.parametrize('term', [3, 6, 12])
def test_duration_full_price_last_month_and_receipt(api_client, gallery, tier, term):
    owner, business = gallery
    if tier == 'agency':
        business.kind = 'agency'; business.save(update_fields=['kind'])
        owner.role = 'agency'; owner.save(update_fields=['role'])
    Wallet.objects.filter(user=owner).update(initial_credit=100_000_000)
    api_client.force_authenticate(owner)
    response = purchase(api_client, tier, term)
    assert response.status_code == 201, response.data
    plan = GalleryPlan.objects.get(pk=response.data['plan_id'])
    assert plan.term_months == term and plan.ends_at-plan.starts_at == timedelta(days=30*term)
    assert response.data['price'] == TERM_PRICES[tier][term]
    assert Wallet.objects.get(user=owner).initial_credit == 100_000_000-TERM_PRICES[tier][term]
    with patch('django.utils.timezone.now', return_value=plan.starts_at+timedelta(days=30*(term-1), hours=1)):
        state = api_client.get(PLAN)
        assert state.status_code == 200 and state.data['active']
        assert GalleryCycle.objects.filter(plan=plan, number=term-1).exists()
        assert state.data['remaining'] == {'standard': 18, 'pro': 25, 'agency': 38}[tier]
        assert state.data['boosts_remaining'] == {'standard': 3, 'pro': 6, 'agency': 15}[tier]
        assert state.data['cycle_ends_at'] == plan.ends_at
    with patch('django.utils.timezone.now', return_value=plan.ends_at):
        assert api_client.get(PLAN).data['active'] is False
    receipt = api_client.get('/api/v1/operations/wallet/').data['purchases'][0]
    assert receipt['term_months'] == term


@pytest.mark.django_db
@pytest.mark.parametrize('tier,term', [('pro', 3), ('standard', 6), ('pro', 12)])
def test_day_18_replacement_full_charge_new_quota_no_refund(api_client, gallery, tier, term):
    owner, business = gallery
    Wallet.objects.filter(user=owner).update(initial_credit=100_000_000)
    api_client.force_authenticate(owner)
    first = purchase(api_client)
    old = GalleryPlan.objects.get(pk=first.data['plan_id'])
    now = timezone.now()
    old.starts_at = now-timedelta(days=18); old.ends_at = now+timedelta(days=72); old.save()
    cycle = GalleryCycle.objects.get(plan=old)
    cycle.extra_credits = 5; cycle.save()
    listing = VehicleListing.objects.create(owner=owner, business=business, status='active',
        brand_name='Toyota', model_name='Kept', production_year=2024, mileage=1, price_type='contact', expires_at=now+timedelta(days=12))
    GalleryAllocation.objects.create(cycle=cycle, listing=listing, consumed=True)
    GalleryBoost.objects.create(cycle=cycle, listing=listing, user=owner, request_id=uuid4())
    key = uuid4()
    result = purchase(api_client, tier, term, old.pk, key)
    assert result.status_code == 201, result.data
    new = GalleryPlan.objects.get(pk=result.data['plan_id']); old.refresh_from_db()
    assert old.replaced_by_id == new.pk and old.ends_at == new.starts_at
    assert new.ends_at-new.starts_at == timedelta(days=30*term)
    assert Wallet.objects.get(user=owner).initial_credit == 100_000_000-8_000_000-TERM_PRICES[tier][term]
    assert GalleryPlan.objects.filter(business=business, starts_at__lte=timezone.now(), ends_at__gt=timezone.now()).count() == 1
    assert result.data['remaining'] == (25 if tier == 'pro' else 18)
    assert result.data['boosts_remaining'] == (6 if tier == 'pro' else 3)
    assert GalleryAllocation.objects.get(listing=listing).cycle_id == cycle.pk
    listing.refresh_from_db(); assert listing.status == 'active' and listing.expires_at == now+timedelta(days=12)
    assert purchase(api_client, tier, term, old.pk, key).status_code == 200
    assert GalleryPurchase.objects.filter(user=owner).count() == 2
    assert purchase(api_client, tier, 6 if term != 6 else 12, old.pk, key).status_code == 409


@pytest.mark.django_db
def test_confirmation_low_funds_and_stale_plan_never_cancel_old(api_client, gallery):
    owner, business = gallery
    api_client.force_authenticate(owner)
    old_id = purchase(api_client).data['plan_id']
    assert purchase(api_client, 'pro', 3).status_code == 409
    assert purchase(api_client, 'pro', 3, old_id+1000).status_code == 409
    Wallet.objects.filter(user=owner).update(initial_credit=5_000_000)
    failed = purchase(api_client, 'pro', 3, old_id)
    assert failed.status_code == 402 and failed.data['required_topup'] == '7000000'
    old = GalleryPlan.objects.get(pk=old_id)
    assert old.replaced_by_id is None and old.ends_at > timezone.now()
    assert Wallet.objects.get(user=owner).initial_credit == 5_000_000
    assert GalleryPurchase.objects.filter(user=owner).count() == 1


@pytest.mark.django_db
def test_no_downgrade_or_early_same_plan_repurchase(api_client, gallery):
    owner, _ = gallery
    Wallet.objects.filter(user=owner).update(initial_credit=100_000_000)
    api_client.force_authenticate(owner)
    old_id = purchase(api_client, 'pro', 6).data['plan_id']
    for tier, term in [('pro', 6), ('pro', 3), ('standard', 6), ('standard', 12)]:
        assert purchase(api_client, tier, term, old_id).status_code == 409
    assert GalleryPurchase.objects.filter(user=owner).count() == 1


@pytest.mark.django_db
@pytest.mark.parametrize('term', [0, 1, 4, 9, 24, '6', True, None, 6.0])
def test_invalid_terms_cannot_charge(api_client, gallery, term):
    owner, _ = gallery
    api_client.force_authenticate(owner)
    assert purchase(api_client, term=term).status_code == 400
    assert Wallet.objects.get(user=owner).initial_credit == 20_000_000


@pytest.mark.django_db(transaction=True)
def test_receipt_failure_rolls_back_replacement_and_debit(api_client, gallery):
    owner, _ = gallery
    api_client.force_authenticate(owner)
    old_id = purchase(api_client).data['plan_id']
    with patch('apps.businesses.gallery_plan.GalleryPurchase.objects.create', side_effect=RuntimeError('receipt failure')):
        with pytest.raises(RuntimeError):
            purchase(api_client, 'pro', 3, old_id)
    old = GalleryPlan.objects.get(pk=old_id)
    assert old.replaced_by_id is None and old.ends_at > timezone.now()
    assert Wallet.objects.get(user=owner).initial_credit == 12_000_000
    assert GalleryPlan.objects.count() == 1


@pytest.mark.django_db(transaction=True)
def test_parallel_replacements_charge_only_once(gallery):
    from concurrent.futures import ThreadPoolExecutor
    from django.db import close_old_connections
    from rest_framework.test import APIClient
    owner, business = gallery
    client = APIClient(); client.force_authenticate(owner)
    old_id = purchase(client).data['plan_id']
    def attempt(_):
        close_old_connections()
        try:
            other = APIClient(); other.force_authenticate(owner)
            return purchase(other, 'pro', 3, old_id).status_code
        finally:
            close_old_connections()
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(attempt, range(2))) == [201, 409]
    assert Wallet.objects.get(user=owner).initial_credit == 0
    assert GalleryPurchase.objects.filter(user=owner).count() == 2
    assert GalleryPlan.objects.filter(business=business, ends_at__gt=timezone.now()).count() == 1
