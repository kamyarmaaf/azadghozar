from datetime import timedelta
import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.accounts.models import User
from apps.businesses.models import BusinessProfile
from apps.catalog.models import Brand, VehicleAuction, VehicleListing, AuctionResult
from apps.content.models import Article, EducationalVideo
from tests.api.test_catalog_api import create_active_listing

pytestmark = pytest.mark.django_db
URL = '/api/v1/content/availability/'


@pytest.fixture
def owner(settings):
    settings.CELERY_ENABLED = False
    return User.objects.create(username='availability-owner', role='seller')


def status(api, path):
    result = api.get(URL, {'path': path})
    assert result['Cache-Control'] == 'no-store' and result['X-Robots-Tag'] == 'noindex'
    if result.status_code == 200: assert result.data == {'available': True}
    if result.status_code == 404: assert result.data == {'available': False}
    return result.status_code


def test_car_existence_is_an_indexed_read_without_a_body_or_side_effects(api_client, owner):
    car = create_active_listing(owner, description='PRIVATE BODY ' * 1000, expires_at=timezone.now() + timedelta(days=2))
    with CaptureQueriesContext(connection) as queries:
        assert status(api_client, f'/cars/{car.pk}') == 200
    assert len(queries) == 1 and 'SELECT 1 AS' in queries[0]['sql'] and '"description"' not in queries[0]['sql']
    assert api_client.head(URL, {'path': f'/cars/{car.pk}'}).status_code == 200
    car.refresh_from_db(); assert car.view_count == 0
    VehicleListing.objects.filter(pk=car.pk).update(expires_at=timezone.now() - timedelta(seconds=1))
    assert status(api_client, f'/cars/{car.pk}') == 404


@pytest.mark.parametrize('state', ['pending', 'rejected', 'expired', 'sold'])
def test_owner_or_staff_cannot_turn_a_private_car_into_a_public_exists_response(api_client, owner, state):
    car = create_active_listing(owner, status=state)
    owner.is_staff = True; owner.save(update_fields=['is_staff']); api_client.force_authenticate(owner)
    assert status(api_client, f'/cars/{car.pk}') == 404
    assert status(api_client, '/cars/9223372036854775806') == 404


@pytest.mark.parametrize('kind,route', [('gallery', 'galleries'), ('agency', 'agencies'), ('agency', 'dealerships')])
def test_public_business_kind_and_verification_are_enforced(api_client, owner, kind, route):
    item = BusinessProfile.objects.create(owner=owner, kind=kind, name='مجموعه', slug='availability-business', verification_status='verified')
    assert status(api_client, f'/{route}/{item.slug}') == 200
    wrong = 'agencies' if kind == 'gallery' else 'galleries'
    assert status(api_client, f'/{wrong}/{item.slug}') == 404
    car = create_active_listing(owner, business=item)
    item.verification_status = 'suspended'; item.save(update_fields=['verification_status'])
    assert status(api_client, f'/{route}/{item.slug}') == 404 and status(api_client, f'/cars/{car.pk}') == 404


def test_active_brand_and_published_content_follow_metadata_visibility(api_client):
    brand = Brand.objects.create(name='Availability Brand', slug='availability-brand')
    article = Article.objects.create(title='مقاله', slug='availability-article', summary='شرح', content='متن', category='news', cover_image='cover.jpg', is_published=True)
    video = EducationalVideo.objects.create(title='ویدیو', slug='availability-video', category='education', thumbnail='thumb.jpg', video='video.mp4', is_published=True)
    for path in ['/brands/availability-brand', '/magazine/availability-article', '/blog/availability-article', '/videos/availability-video']:
        assert status(api_client, path) == 200
    Brand.objects.filter(pk=brand.pk).update(is_active=False)
    Article.objects.filter(pk=article.pk).update(published_at=timezone.now() + timedelta(hours=1))
    EducationalVideo.objects.filter(pk=video.pk).update(is_published=False)
    for path in ['/brands/availability-brand', '/magazine/availability-article', '/videos/availability-video']:
        assert status(api_client, path) == 404


def test_live_and_ended_auctions_follow_public_history_without_finalizing(api_client, owner):
    car = create_active_listing(owner)
    now = timezone.now()
    auction = VehicleAuction.objects.create(listing=car, published=True, start_price=1000000, min_increment=10000, starts_at=now - timedelta(hours=1), ends_at=now + timedelta(hours=1))
    assert status(api_client, f'/auctions/{auction.pk}') == 200
    VehicleListing.objects.filter(pk=car.pk).update(status='expired')
    assert status(api_client, f'/auctions/{auction.pk}') == 404
    VehicleAuction.objects.filter(pk=auction.pk).update(ends_at=now - timedelta(minutes=1))
    assert status(api_client, f'/auctions/{auction.pk}') == 200 and not AuctionResult.objects.filter(auction=auction).exists()
    VehicleAuction.objects.filter(pk=auction.pk).update(published=False)
    assert status(api_client, f'/auctions/{auction.pk}') == 404


@pytest.mark.parametrize('path', ['/cars/0', '/cars/9223372036854775808', '/cars/not-an-id', '/galleries/absent', '/dashboard/admin', '/cars/1/edit', '/auctions/preview', '/api/v1/auth/me/', '/brands/' + 'x' * 1100])
def test_missing_invalid_and_private_paths_return_no_existence_information(api_client, path):
    assert status(api_client, path) == 404
