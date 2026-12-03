import json
import re
from datetime import timedelta
from urllib.parse import quote

import pytest
from django.db import connection
from django.http import HttpResponse
from django.test import Client, RequestFactory
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.accounts.models import User
from apps.businesses.models import BusinessProfile
from apps.catalog.models import Brand, VehicleAuction, VehicleListing, VehicleListingImage, AuctionResult
from apps.operations.models import ListingActivity, Notification
from apps.content.seo import absolute_seo
from config.frontend import spa_index
from tests.api.test_catalog_api import create_active_listing

pytestmark = pytest.mark.django_db
SEO = '/api/v1/content/seo/'


@pytest.fixture(autouse=True)
def local_settings(settings):
    settings.CELERY_ENABLED = False
    settings.PUBLIC_SITE_URL = ''


@pytest.fixture
def seller():
    return User.objects.create(username='seo-seller-private', role='seller', email='private-owner@example.com', phone_number='+989990001234')


@pytest.fixture
def car(seller):
    return create_active_listing(seller, price_type='fixed', price=4_000_000_000, description='PRIVATE BODY ' * 300, contact_number='+989990005678', expires_at=timezone.now() + timedelta(days=5))


def read(api, path):
    response = api.get(SEO, {'path': path})
    assert response.status_code == 200, response.data
    assert response['X-Robots-Tag'] == 'noindex' and response['Cache-Control'] == 'no-store'
    return response.data


def business(owner, kind='gallery', **changes):
    return BusinessProfile.objects.create(owner=owner, kind=kind, name='مجموعه خودرو آفتاب', slug='مجموعه-آفتاب', verification_status='verified', city='تهران', province='تهران', address='خیابان آزمون', phone='+982100001234', website='https://dealer.example/', description='معرفی عمومی مجموعه', national_id='PRIVATE-NATIONAL-ID', **changes)


def test_public_car_metadata_has_real_price_images_and_no_private_fields_or_side_effects(api_client, car):
    for index in range(12): VehicleListingImage.objects.create(listing=car, file=f'cars/image-{index}.jpg', sort_order=index)
    before = (ListingActivity.objects.count(), Notification.objects.count())
    with CaptureQueriesContext(connection) as queries:
        data = read(api_client, f'/cars/{car.pk}')
    assert len(queries) <= 2
    assert all('"description"' not in query['sql'].split('FROM')[0] for query in queries)
    assert data['canonical'] == f'/cars/{car.pk}' and data['robots'] == 'index, follow'
    assert 'Toyota' in data['title'] and car.city in data['description']
    entity = data['json_ld'][0]
    assert entity['@type'] == 'Car' and entity['mileageFromOdometer'] == {'@type': 'QuantitativeValue', 'value': 12000, 'unitCode': 'KMT'}
    assert entity['offers']['price'] == '40000000000' and entity['offers']['priceCurrency'] == 'IRR'
    assert entity['offers']['availabilityEnds'] == car.expires_at.isoformat()
    assert len(entity['image']) == 10 and entity['image'][0].endswith('/cars/image-0.jpg')
    assert data['og_image'] == entity['image'][0]
    raw = json.dumps(data)
    assert 'PRIVATE BODY' not in raw and '+989990001234' not in raw and '+989990005678' not in raw and 'private-owner' not in raw
    assert before == (ListingActivity.objects.count(), Notification.objects.count())
    car.refresh_from_db(); assert car.view_count == 0


@pytest.mark.parametrize('price_type,price', [('contact', 123456789), ('contact', None)])
def test_unknown_or_contact_prices_do_not_become_zero_price_offers(api_client, car, price_type, price):
    VehicleListing.objects.filter(pk=car.pk).update(price_type=price_type, price=price)
    data = read(api_client, f'/cars/{car.pk}')
    assert 'offers' not in data['json_ld'][0] and 'قیمت با تماس' in data['description']


@pytest.mark.parametrize('state', ['pending', 'rejected', 'sold', 'expired', 'clock_expired', 'unverified'])
def test_private_or_unavailable_cars_have_no_metadata_even_for_staff(api_client, car, seller, state):
    if state == 'clock_expired': VehicleListing.objects.filter(pk=car.pk).update(expires_at=timezone.now() - timedelta(seconds=1))
    elif state == 'unverified':
        profile = business(seller); profile.verification_status = 'pending'; profile.save()
        VehicleListing.objects.filter(pk=car.pk).update(business=profile)
    else: VehicleListing.objects.filter(pk=car.pk).update(status=state)
    seller.is_staff = True; seller.save(update_fields=['is_staff']); api_client.force_authenticate(seller)
    response = api_client.get(SEO, {'path': f'/cars/{car.pk}'})
    assert response.status_code == 404 and 'Toyota' not in json.dumps(response.data)


@pytest.mark.parametrize('kind,prefix', [('gallery', '/galleries/'), ('agency', '/agencies/')])
def test_business_metadata_uses_public_profile_and_correct_canonical_kind(api_client, seller, kind, prefix):
    seller.business_logo = 'business/logo.jpg'; seller.business_cover = 'business/cover.jpg'; seller.save()
    profile = business(seller, kind)
    data = read(api_client, prefix + quote(profile.slug))
    assert data['canonical'] == prefix + quote(profile.slug) and profile.name in data['title']
    entity = data['json_ld'][0]
    assert entity['@type'] == 'AutoDealer' and entity['telephone'] == profile.phone
    assert entity['address']['addressLocality'] == 'تهران' and entity['logo'].endswith('/business/logo.jpg')
    assert 'PRIVATE-NATIONAL-ID' not in json.dumps(data) and 'private-owner' not in json.dumps(data)
    wrong_prefix = '/agencies/' if kind == 'gallery' else '/galleries/'
    assert api_client.get(SEO, {'path': wrong_prefix + quote(profile.slug)}).status_code == 404
    if kind == 'agency': assert read(api_client, '/dealerships/' + quote(profile.slug))['canonical'] == data['canonical']
    profile.verification_status = 'suspended'; profile.save(update_fields=['verification_status'])
    assert api_client.get(SEO, {'path': prefix + quote(profile.slug)}).status_code == 404


def test_brand_metadata_uses_active_record_and_does_not_invent_listings_or_ratings(api_client):
    brand = Brand.objects.create(name='SEO Toyota', name_fa='تویوتا', slug='seo-toyota', country='ژاپن', logo='brands/logo.jpg', banner='brands/banner.jpg')
    data = read(api_client, '/brands/seo-toyota')
    assert data['canonical'] == '/brands/seo-toyota' and 'تویوتا' in data['title'] and 'ژاپن' in data['description']
    assert data['json_ld'][0]['@type'] == 'Brand' and data['json_ld'][1]['@type'] == 'CollectionPage'
    assert 'aggregateRating' not in json.dumps(data) and data['og_image'].endswith('/brands/banner.jpg')
    Brand.objects.filter(pk=brand.pk).update(is_active=False)
    assert api_client.get(SEO, {'path': '/brands/seo-toyota'}).status_code == 404


@pytest.mark.parametrize('state', ['upcoming', 'active', 'ended'])
def test_auction_metadata_has_real_schedule_and_no_purchase_or_ticket_offer(api_client, car, state):
    now = timezone.now()
    start, end = (now + timedelta(hours=1), now + timedelta(hours=2)) if state == 'upcoming' else (now - timedelta(hours=2), now + timedelta(hours=1)) if state == 'active' else (now - timedelta(hours=2), now - timedelta(hours=1))
    auction = VehicleAuction.objects.create(listing=car, start_price=3_000_000_000, min_increment=50_000_000, starts_at=start, ends_at=end, published=True)
    if state == 'ended': VehicleListing.objects.filter(pk=car.pk).update(status='expired', expires_at=now - timedelta(hours=1))
    data = read(api_client, f'/auctions/{auction.pk}')
    event = data['json_ld'][0]
    assert event['@type'] == 'Event' and event['about']['@type'] == 'Car'
    assert event['startDate'] == start.isoformat() and event['endDate'] == end.isoformat()
    assert 'offers' not in json.dumps(data) and 'PRIVATE BODY' not in json.dumps(data)
    assert not AuctionResult.objects.filter(auction=auction).exists()
    if state == 'ended': assert 'پایان‌یافته' in data['title']
    else:
        VehicleListing.objects.filter(pk=car.pk).update(expires_at=now - timedelta(seconds=1))
        assert api_client.get(SEO, {'path': f'/auctions/{auction.pk}'}).status_code == 404
    VehicleAuction.objects.filter(pk=auction.pk).update(published=False)
    assert api_client.get(SEO, {'path': f'/auctions/{auction.pk}'}).status_code == 404


@pytest.mark.parametrize('path', ['/cars/0', '/cars/9223372036854775808', '/cars/not-an-id', '/auctions/preview', '/auctions/profiles/1', '/dashboard/admin', '/brands/not-found'])
def test_unknown_and_private_routes_never_get_a_public_graph(api_client, path):
    assert api_client.get(SEO, {'path': path}).status_code == 404


def test_absolute_resolution_covers_logo_images_entities_and_breadcrumbs():
    data = absolute_seo({'canonical': '/brands/toyota', 'json_ld': [{'@id': '/brands/toyota#brand', 'logo': '/media/logo.jpg', 'image': ['/media/cover.jpg'], 'name': '/literal brand'}]}, 'https://public.example/')
    assert data['json_ld'][0]['logo'] == 'https://public.example/media/logo.jpg'
    assert data['json_ld'][0]['name'] == '/literal brand'
    assert data['json_ld'][0]['@id'] == 'https://public.example/brands/toyota#brand'


def test_django_shell_injects_unique_escaped_metadata_and_404s_unavailable_car(monkeypatch, car):
    car.custom_title = 'خودروی <b>ویژه</b> & "آزمون"'; car.save(update_fields=['custom_title'])
    html = '<html><head><title>Old</title><meta name="description" content="old"><link rel="canonical" href="/old"><script id="content-json-ld" type="application/ld+json">[]</script></head><body></body></html>'
    monkeypatch.setattr('config.frontend.render', lambda *args, **kwargs: HttpResponse(html))
    response = spa_index(RequestFactory().get(f'/cars/{car.pk}?utm_source=test', HTTP_HOST='localhost'))
    body = response.content.decode()
    assert response.status_code == 200 and response['Cache-Control'] == 'no-store'
    assert body.count('<title>') == 1 and body.count('rel="canonical"') == 1 and body.count('id="content-json-ld"') == 1
    assert f'href="http://localhost/cars/{car.pk}"' in body and '<b>ویژه</b>' not in body
    graph = json.loads(re.search(r'<script id="content-json-ld" type="application/ld\+json">(.*?)</script>', body).group(1))
    assert graph[0]['url'] == f'http://localhost/cars/{car.pk}'
    VehicleListing.objects.filter(pk=car.pk).update(status='pending')
    unavailable = spa_index(RequestFactory().get(f'/cars/{car.pk}', HTTP_HOST='localhost'))
    assert unavailable.status_code == 404 and unavailable['X-Robots-Tag'] == 'noindex, nofollow'


def test_car_sitemap_uses_the_same_expiry_and_business_visibility_as_metadata(car, seller):
    profile = business(seller); profile.verification_status = 'pending'; profile.save(update_fields=['verification_status'])
    hidden = create_active_listing(seller, business=profile)
    expired = create_active_listing(seller, expires_at=timezone.now() - timedelta(seconds=1))
    response = Client(HTTP_HOST='localhost').get('/sitemap-cars-1.xml')
    assert response.status_code == 200
    assert f'/cars/{car.pk}<' in response.content.decode()
    assert f'/cars/{hidden.pk}<' not in response.content.decode() and f'/cars/{expired.pk}<' not in response.content.decode()
