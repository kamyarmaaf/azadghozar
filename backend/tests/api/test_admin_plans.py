from datetime import timedelta
from uuid import uuid4
from unittest.mock import patch
import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from apps.accounts.models import User
from apps.businesses.models import GalleryPlan, GalleryCycle, GalleryAllocation, GalleryBoost, AgencyPin, GalleryPurchase
from apps.catalog.models import FreeListingPeriod, VehicleListing
from tests.api.test_gallery_plan import gallery

URL = '/api/v1/businesses/admin/plans/'
SEARCH = '/api/v1/auth/admin/search/'


@pytest.fixture
def plan_records(gallery):
    owner, business = gallery
    now = timezone.now()
    old = GalleryPlan.objects.create(business=business, tier='standard', starts_at=now-timedelta(days=48), ends_at=now-timedelta(days=30))
    active = GalleryPlan.objects.create(business=business, tier='agency', term_months=12, starts_at=now-timedelta(days=150), ends_at=now+timedelta(days=210))
    old.replaced_by = active; old.save(update_fields=['replaced_by'])
    cycle = GalleryCycle.objects.create(plan=active, number=5, extra_credits=5)
    listing = VehicleListing.objects.create(owner=owner, business=business, brand_name='Toyota', model_name='PlanSearchCar', production_year=2024, mileage=1, price_type='contact', status='pending')
    GalleryAllocation.objects.create(cycle=cycle, listing=listing)
    GalleryAllocation.objects.create(cycle=cycle, consumed=True)
    rejected = VehicleListing.objects.create(owner=owner, business=business, brand_name='Toyota', model_name='Rejected', production_year=2024, mileage=1, price_type='contact', status='rejected')
    GalleryAllocation.objects.create(cycle=cycle, listing=rejected)
    GalleryBoost.objects.create(cycle=cycle, listing=listing, user=owner, request_id=uuid4())
    AgencyPin.objects.create(cycle=cycle, listing=listing, user=owner, request_id=uuid4(), ends_at=now+timedelta(hours=24))
    for plan, price in [(old, 8000000), (active, 55000000)]:
        GalleryPurchase.objects.create(user=owner, plan=plan, tier=plan.tier, request_id=uuid4(), kind='plan', amount=price, initial_debit=price, sandbox_debit=0)
    return owner, business, old, active, listing


@pytest.mark.django_db
def test_staff_only_read_only_and_no_cache(api_client, buyer_user, staff_user, plan_records):
    for path in [URL, URL+str(plan_records[3].pk)+'/', SEARCH+'?q=Toyota']:
        assert api_client.get(path).status_code == 401
        api_client.force_authenticate(buyer_user)
        assert api_client.get(path).status_code == 403
        api_client.force_authenticate(None)
    api_client.force_authenticate(staff_user)
    response = api_client.get(URL)
    assert response.status_code == 200 and response['Cache-Control'] == 'private, no-store'
    assert api_client.post(URL, {}).status_code == 405
    assert api_client.patch(URL+str(plan_records[3].pk)+'/', {}).status_code == 405


@pytest.mark.django_db
def test_real_current_quota_last_month_and_replacement_chain(api_client, staff_user, plan_records):
    owner, business, old, active, _ = plan_records
    api_client.force_authenticate(staff_user)
    response = api_client.get(URL, {'status': 'active', 'tier': 'agency', 'term': 12})
    assert response.status_code == 200
    assert len(response.data['results']) == 1
    row = response.data['results'][0]
    assert row['id'] == active.pk and row['replaces_id'] == old.pk
    assert row['quota']['limit'] == 43 and row['quota']['remaining'] == 41
    assert row['quota']['boosts_remaining'] == 14 and row['quota']['pins_remaining'] == 9
    assert row['paid_amount'] == 55000000
    history = api_client.get(URL, {'business': business.pk}).data['results']
    assert len(history) == 2 and history[1]['status'] == 'replaced' and history[1]['quota'] is None
    detail = api_client.get(URL+str(old.pk)+'/').data
    assert detail['replaced_by_id'] == active.pk
    assert 'password' not in str(detail) and 'request_id' not in str(detail)
    assert api_client.get(URL, {'status': 'expired'}).data['results'] == []


@pytest.mark.django_db
def test_inspection_does_not_create_cycles_or_change_wallet(api_client, staff_user, plan_records):
    _, _, _, plan, _ = plan_records
    GalleryBoost.objects.all().delete(); AgencyPin.objects.all().delete(); GalleryAllocation.objects.all().delete(); GalleryCycle.objects.all().delete()
    api_client.force_authenticate(staff_user)
    response = api_client.get(URL+str(plan.pk)+'/')
    assert response.status_code == 200 and response.data['quota']['remaining'] == 38
    assert GalleryCycle.objects.count() == 0


@pytest.mark.django_db
def test_free_records_quota_and_person_filter(api_client, staff_user, plan_records):
    owner, _, _, _, listing = plan_records
    now = timezone.now()
    free = FreeListingPeriod.objects.create(user=owner, starts_at=now, ends_at=now+timedelta(days=30), listing=listing)
    api_client.force_authenticate(staff_user)
    response = api_client.get(URL, {'kind': 'free', 'user': owner.pk, 'status': 'active'})
    row = response.data['results'][0]
    assert row['id'] == free.pk and row['tier'] == 'free' and row['quota']['remaining'] == 0
    listing.status = 'rejected'; listing.save(update_fields=['status'])
    row = api_client.get(URL+str(free.pk)+'/', {'kind': 'free'}).data
    assert row['quota']['remaining'] == 1
    assert api_client.get(URL, {'kind': 'free', 'status': 'replaced'}).data['results'] == []


@pytest.mark.django_db
def test_receipts_show_actual_debit_and_plan_filter(api_client, staff_user, plan_records):
    _, _, old, active, _ = plan_records
    api_client.force_authenticate(staff_user)
    row = api_client.get(URL, {'kind': 'purchases', 'plan': active.pk}).data['results'][0]
    assert row['amount'] == 55000000 and row['initial_debit'] == 55000000 and row['sandbox_debit'] == 0
    assert row['term_months'] == 12 and row['plan_id'] == active.pk
    assert len(api_client.get(URL, {'kind': 'purchases', 'status': 'replaced'}).data['results']) == 1


@pytest.mark.django_db
def test_cursor_pages_bounded_queries_filters_and_search(api_client, staff_user, plan_records):
    owner, business, _, _, _ = plan_records
    now = timezone.now()
    GalleryPlan.objects.bulk_create([GalleryPlan(business=business, tier='pro', starts_at=now, ends_at=now+timedelta(days=90)) for _ in range(30)])
    owner.first_name = 'امین'; owner.last_name = 'آزمایشی'; owner.phone_number = '+989199871234'; owner.save()
    api_client.force_authenticate(staff_user)
    with CaptureQueriesContext(connection) as queries:
        result = api_client.get(URL, {'q': 'امین آزمایشی', 'status': 'active'})
        assert len(result.data['results']) == 25
    assert len(queries) <= 9
    assert 'COUNT(*)' not in ' '.join(q['sql'] for q in queries)
    second = api_client.get(result.data['next'])
    assert len(second.data['results']) == 6 and second.data['previous']
    assert api_client.get(URL, {'q': '۰۹۱۹۹۸۷۱۲۳۴', 'tier': 'agency'}).data['results'][0]['user']['id'] == owner.pk
    for data in [{'kind': 'bad'}, {'term': '9'}, {'user': '9999999999999999999999'}, {'q': 'x'*101}]:
        assert api_client.get(URL, data).status_code == 400


@pytest.mark.django_db
def test_global_search_names_phones_ids_and_unpublished_ads(api_client, staff_user, plan_records):
    owner, _, _, _, listing = plan_records
    owner.first_name = 'جستجو'; owner.last_name = 'کاربر'; owner.phone_number = '+989199871234'; owner.save()
    api_client.force_authenticate(staff_user)
    result = api_client.get(SEARCH, {'q': 'جستجو کاربر'})
    assert result.data['users'][0]['id'] == owner.pk
    assert api_client.get(SEARCH, {'q': '۰۹۱۹۹۸۷۱۲۳۴'}).data['users'][0]['id'] == owner.pk
    result = api_client.get(SEARCH, {'q': 'PlanSearchCar'})
    assert result.data['listings'][0]['id'] == listing.pk and result.data['listings'][0]['status'] == 'pending'
    assert 'description' not in result.data['listings'][0] and 'password' not in str(result.data)
    assert api_client.get(SEARCH, {'q': str(listing.pk)}).data['listings'][0]['id'] == listing.pk
    assert api_client.get(SEARCH, {'q': ''}).data['users'] == []
    assert api_client.get(SEARCH, {'q': 'x'*101}).status_code == 400


@pytest.mark.django_db
def test_global_search_truncates_each_group(api_client, staff_user, plan_records):
    owner, business, _, _, _ = plan_records
    User.objects.bulk_create([User(username='bounded-person-'+str(i), first_name='BoundedPerson') for i in range(8)])
    VehicleListing.objects.bulk_create([VehicleListing(owner=owner, business=business, brand_name='BoundedPerson', model_name='X', production_year=2024, mileage=1, price_type='contact') for _ in range(8)])
    api_client.force_authenticate(staff_user)
    data = api_client.get(SEARCH, {'q': 'BoundedPerson'}).data
    assert len(data['users']) == len(data['listings']) == 5 and data['more_users'] and data['more_listings']
