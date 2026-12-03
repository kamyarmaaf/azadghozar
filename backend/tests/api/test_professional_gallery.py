from datetime import timedelta
from uuid import uuid4
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from apps.businesses.models import GalleryPlan, GalleryPurchase, GalleryBoost
from apps.catalog.models import VehicleListing
from apps.operations.models import Wallet
from tests.api.test_gallery_plan import gallery, PLAN, LIST, buy
from tests.api.test_catalog_api import listing_payload


def purchase(client, tier='pro', key=None):
    return client.post(PLAN, {'kind': 'plan', 'tier': tier}, format='json', HTTP_IDEMPOTENCY_KEY=str(key or uuid4()))


@pytest.mark.django_db
def test_professional_price_replay_and_no_implicit_replacement(api_client, gallery):
    user, business = gallery
    api_client.force_authenticate(user)
    key = uuid4()
    result = purchase(api_client, key=key)
    assert result.status_code == 201, result.data
    assert result.data['tier'] == 'pro' and result.data['remaining'] == 25 and result.data['boosts_remaining'] == 6
    assert Wallet.objects.get(user=user).initial_credit == 8000000
    assert purchase(api_client, key=key).status_code == 200
    assert purchase(api_client, tier='standard', key=key).status_code == 409
    assert GalleryPurchase.objects.count() == 1
    assert purchase(api_client).status_code == 409
    state = api_client.get('/api/v1/catalog/listing-plan/').data
    assert state['professional'] and state['free_boosts'] == 6


@pytest.mark.django_db
def test_unconfirmed_upgrade_blocked_and_professional_after_expiry(api_client, gallery):
    user, business = gallery
    api_client.force_authenticate(user)
    assert buy(api_client).status_code == 201
    assert purchase(api_client).status_code == 409
    assert Wallet.objects.get(user=user).initial_credit == 12000000
    GalleryPlan.objects.filter(business=business).update(ends_at=timezone.now()-timedelta(seconds=1))
    assert purchase(api_client).status_code == 201
    assert Wallet.objects.get(user=user).initial_credit == 0


@pytest.mark.django_db
def test_professional_media_title_instant_and_six_boosts(api_client, gallery, staff_user):
    user, business = gallery
    api_client.force_authenticate(user)
    assert purchase(api_client).status_code == 201
    body = listing_payload()
    body.update(custom_title='تویوتا کمری آماده بازدید در کیش', requested_instant_sale=True,
        video=SimpleUploadedFile('first.mp4', b'test-mp4', content_type='video/mp4'),
        video2=SimpleUploadedFile('second.webm', b'test-webm', content_type='video/webm'))
    result = api_client.post(LIST, body, format='multipart')
    assert result.status_code == 201, result.data
    pk = result.data['id']
    assert result.data['video'] and result.data['video2']
    assert result.data['custom_title'] == body['custom_title']
    assert result.data['is_instant_sale'] is False
    api_client.force_authenticate(staff_user)
    response = api_client.post(f'{LIST}{pk}/approve/')
    assert response.status_code == 200 and response.data['is_instant_sale'] is True
    item = VehicleListing.objects.get(pk=pk)
    expires = item.expires_at
    api_client.force_authenticate(user)
    path = f'/api/v1/businesses/me/listings/{pk}/boost/'
    for _ in range(6):
        assert api_client.post(path, {'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 200
    assert api_client.post(path, {'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 403
    assert GalleryBoost.objects.count() == 6
    item.refresh_from_db()
    assert item.expires_at == expires
    removed = api_client.patch(f'{LIST}{pk}/', {'remove_video2': True}, format='json')
    assert removed.status_code == 200 and not removed.data['video2']


@pytest.mark.django_db
def test_standard_cannot_access_professional_fields_and_invalid_video_rejected(api_client, gallery):
    user, business = gallery
    api_client.force_authenticate(user)
    assert buy(api_client).status_code == 201
    body = listing_payload(); body['custom_title'] = 'عنوان اختصاصی'
    assert api_client.post(LIST, body, format='multipart').status_code == 400
    body = listing_payload(); body['requested_instant_sale'] = True
    assert api_client.post(LIST, body, format='multipart').status_code == 400
    GalleryPlan.objects.filter(business=business).update(tier='pro')
    body = listing_payload(); body['video2'] = SimpleUploadedFile('bad.exe', b'bad', content_type='application/octet-stream')
    assert api_client.post(LIST, body, format='multipart').status_code == 400


@pytest.mark.django_db
def test_professional_limit_is_twenty_five(api_client, gallery):
    user, business = gallery
    api_client.force_authenticate(user)
    assert purchase(api_client).status_code == 201
    for _ in range(25):
        result = api_client.post(LIST, listing_payload(), format='multipart')
        assert result.status_code == 201, result.data
    assert api_client.post(LIST, listing_payload(), format='multipart').status_code == 403
    assert api_client.get(PLAN).data['remaining'] == 0
