from datetime import timedelta
from uuid import uuid4
from unittest.mock import patch
import pytest
from django.utils import timezone
from apps.businesses.models import GalleryPlan, AgencyPin, GalleryBoost
from apps.catalog.models import VehicleListing
from apps.operations.models import Wallet, ListingActivity
from tests.api.test_gallery_plan import gallery, PLAN, LIST, buy
from tests.api.test_catalog_api import listing_payload


@pytest.fixture
def agency(gallery):
    user, business = gallery
    user.role = 'agency'; user.save(update_fields=['role'])
    business.kind = 'agency'; business.save(update_fields=['kind'])
    return user, business


def purchase(client, key=None):
    return client.post(PLAN, {'kind': 'plan', 'tier': 'agency'}, format='json', HTTP_IDEMPOTENCY_KEY=str(key or uuid4()))


@pytest.mark.django_db
def test_agency_purchase_needs_admin_verification(api_client, gallery):
    user, business = gallery
    api_client.force_authenticate(user)
    assert purchase(api_client).status_code == 403
    assert Wallet.objects.get(user=user).initial_credit == 20000000
    assert business.kind == 'gallery'
    business.kind = 'agency'; business.verification_status = 'pending'; business.save()
    assert purchase(api_client).status_code == 403
    assert not GalleryPlan.objects.exists()
    api_client.force_authenticate(None)
    response = api_client.get('/api/v1/businesses/', {'kind': 'agency'})
    assert response.status_code == 200 and not response.data['results']


@pytest.mark.django_db
def test_gallery_application_needs_admin_then_agency_documents(api_client, gallery, staff_user):
    user, business = gallery
    api_client.force_authenticate(user)
    request = api_client.post('/api/v1/businesses/me/subscriptions/', {'plan': 'agency_monthly'}, format='json')
    assert request.status_code == 201, request.data
    pk = request.data['id']
    path = f'/api/v1/businesses/admin/subscriptions/{pk}/review/'
    assert api_client.post(path, {'action': 'approve'}, format='json').status_code == 403
    buy(api_client)
    api_client.force_authenticate(staff_user)
    assert api_client.post(path, {'action': 'approve'}, format='json').status_code == 400
    GalleryPlan.objects.filter(business=business).update(ends_at=timezone.now()-timedelta(seconds=1))
    approved = api_client.post(path, {'action': 'approve'}, format='json')
    assert approved.status_code == 200, approved.data
    business.refresh_from_db(); user.refresh_from_db()
    assert business.kind == 'agency' and business.verification_status == 'pending' and user.role == 'agency'
    api_client.force_authenticate(user)
    assert purchase(api_client).status_code == 403
    assert Wallet.objects.get(user=user).initial_credit == 12000000
    hidden = VehicleListing.objects.create(owner=user, business=business, status='active', brand_name='Toyota', model_name='Test', production_year=2024, mileage=0, price_type='fixed', price=100000000, plate_type='national')
    api_client.force_authenticate(None)
    assert api_client.get(f'{LIST}{hidden.pk}/').status_code == 404


@pytest.mark.django_db
def test_agency_price_benefits_replay_and_shared_professional_access(api_client, agency):
    user, business = agency
    api_client.force_authenticate(user)
    key = uuid4()
    response = purchase(api_client, key)
    assert response.status_code == 201, response.data
    assert response.data['remaining'] == 38 and response.data['boosts_remaining'] == 15 and response.data['pins_remaining'] == 10
    assert Wallet.objects.get(user=user).initial_credit == 5000000
    assert purchase(api_client, key).status_code == 200
    assert Wallet.objects.get(user=user).initial_credit == 5000000
    assert api_client.get('/api/v1/catalog/listing-plan/').data['professional']
    business.refresh_from_db()
    assert business.kind == 'agency' and business.verification_status == 'verified'


@pytest.mark.django_db
def test_pins_order_expiry_limits_and_boosts(api_client, agency, staff_user):
    user, business = agency
    api_client.force_authenticate(user); assert purchase(api_client).status_code == 201
    ids = []
    for _ in range(12):
        result = api_client.post(LIST, listing_payload(), format='multipart')
        assert result.status_code == 201, result.data
        ids.append(result.data['id'])
    api_client.force_authenticate(staff_user)
    for pk in ids:
        assert api_client.post(f'{LIST}{pk}/approve/').status_code == 200
    api_client.force_authenticate(user)
    path = f'/api/v1/businesses/me/listings/{ids[0]}/pin/'
    assert api_client.post(path, {}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 400
    key = str(uuid4())
    before = timezone.now()
    first = api_client.post(path, {'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=key)
    assert first.status_code == 200, first.data
    item = VehicleListing.objects.get(pk=ids[0])
    assert before+timedelta(hours=24) <= item.pinned_until <= timezone.now()+timedelta(hours=24)
    original_expiry = item.expires_at
    assert api_client.post(path, {'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=key).status_code == 200
    assert AgencyPin.objects.count() == 1
    assert api_client.post(path, {'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 409
    api_client.force_authenticate(None)
    assert api_client.get(LIST, {'summary': 'true', 'page_size': 1}).data['results'][0]['id'] == ids[0]
    with patch('django.utils.timezone.now', return_value=item.pinned_until+timedelta(seconds=1)):
        assert api_client.get(LIST, {'summary': 'true', 'page_size': 1}).data['results'][0]['id'] == ids[-1]
    api_client.force_authenticate(user)
    for pk in ids[1:10]:
        result = api_client.post(f'/api/v1/businesses/me/listings/{pk}/pin/', {'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4()))
        assert result.status_code == 200
    assert api_client.post(f'/api/v1/businesses/me/listings/{ids[10]}/pin/', {'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 403
    assert AgencyPin.objects.count() == 10
    for _ in range(15):
        assert api_client.post(f'/api/v1/businesses/me/listings/{ids[0]}/boost/', {'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 200
    assert api_client.post(f'/api/v1/businesses/me/listings/{ids[0]}/boost/', {'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 403
    item.refresh_from_db(); assert item.expires_at == original_expiry
    api_client.force_authenticate(None)
    pages = [api_client.get(LIST, {'summary': 'true', 'page_size': 5, 'page': n}).data['results'] for n in (1, 2, 3)]
    assert len({row['id'] for page in pages for row in page}) == 12
    api_client.force_authenticate(user)
    plan = GalleryPlan.objects.get(business=business)
    with patch('django.utils.timezone.now', return_value=plan.starts_at+timedelta(days=30)):
        state = api_client.get(PLAN).data
        assert state['pins_remaining'] == 10 and state['boosts_remaining'] == 15 and state['remaining'] == 38


@pytest.mark.django_db
def test_pin_is_denied_to_gallery_and_insights_require_data(api_client, gallery):
    user, _ = gallery
    api_client.force_authenticate(user); buy(api_client)
    assert api_client.post('/api/v1/businesses/me/listings/1/pin/', {'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 403
    assert api_client.get('/api/v1/businesses/me/agency-insights/').status_code == 403


@pytest.mark.django_db
def test_insights_is_private_and_suggestions_use_actual_data(api_client, agency, buyer_user):
    user, business = agency
    api_client.force_authenticate(user); purchase(api_client)
    empty = api_client.get('/api/v1/businesses/me/agency-insights/').data
    assert empty['views'] == 0 and not empty['enough_data'] and not empty['suggestions']
    ids = []
    for views in (1, 30, 40, 50, 60):
        created = api_client.post(LIST, listing_payload(), format='multipart')
        assert created.status_code == 201
        pk = created.data['id']; ids.append(pk)
        VehicleListing.objects.filter(pk=pk).update(status='active', view_count=views, published_at=timezone.now()-timedelta(days=16), expires_at=timezone.now()+timedelta(days=14))
    ListingActivity.objects.create(listing_id=ids[0], kind='view', user=buyer_user)
    ListingActivity.objects.create(listing_id=ids[0], kind='contact', user=buyer_user)
    insights = api_client.get('/api/v1/businesses/me/agency-insights/').data
    assert insights['views'] == 1 and insights['contacts'] == 1 and insights['enough_data']
    assert [item['id'] for item in insights['suggestions']] == [ids[0]]
    api_client.force_authenticate(buyer_user)
    assert api_client.get('/api/v1/businesses/me/agency-insights/').status_code == 403
