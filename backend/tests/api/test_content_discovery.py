from datetime import timedelta
from xml.etree.ElementTree import fromstring

import pytest
from django.test import Client, RequestFactory
from django.utils import timezone

from apps.content.discovery import public_origin
from apps.content.models import Article, EducationalVideo
from apps.catalog.models import VehicleAuction, VehicleListing
from tests.api.test_catalog_api import create_active_listing

pytestmark = pytest.mark.django_db
NS = {'s': 'http://www.sitemaps.org/schemas/sitemap/0.9'}


def urls(response):
    assert response.status_code == 200, response.content[:300]
    assert response['Content-Type'].startswith('application/xml')
    return [item.text for item in fromstring(response.content).findall('.//s:loc', NS)]


@pytest.fixture
def site(settings):
    settings.PUBLIC_SITE_URL = 'https://cars.example'
    return Client(HTTP_HOST='localhost')


def article(slug, **values):
    return Article.objects.create(title=slug, slug=slug, summary='خلاصه', content='Private full body', category='buying_guide', is_published=True, **values)


def test_index_only_lists_nonempty_sections_and_never_private_urls(site):
    result = site.get('/sitemap.xml')
    index = urls(result)
    assert 'https://cars.example/sitemap-pages-1.xml' in index
    assert all('articles' not in url and 'videos' not in url for url in index)
    paths = urls(site.get('/sitemap-pages-1.xml'))
    assert 'https://cars.example/magazine' in paths
    assert all(not any(part in path for part in ('dashboard', 'wallet', 'login', 'newsletter', 'contact', 'about')) for path in paths)
    assert result['Cache-Control'] == 'no-store'


def test_article_eligibility_changes_immediately_with_publication_noindex_and_canonical(site):
    item = article('live')
    article('hidden', robots_noindex=True)
    article('elsewhere', canonical_url='https://other.example/original')
    article('alias', canonical_url='https://cars.example/magazine/live')
    article('self', canonical_url='https://cars.example/magazine/self')
    draft = article('draft')
    Article.objects.filter(pk=draft.pk).update(is_published=False)
    future = article('future')
    Article.objects.filter(pk=future.pk).update(published_at=timezone.now() + timedelta(days=1))
    expected = ['https://cars.example/magazine/live', 'https://cars.example/magazine/self']
    response = site.get('/sitemap-articles-1.xml')
    assert urls(response) == expected
    assert b'Private full body' not in response.content
    assert fromstring(response.content).find('.//s:lastmod', NS).text == item.updated_at.isoformat()
    Article.objects.filter(pk=item.pk).update(robots_noindex=True)
    assert urls(site.get('/sitemap-articles-1.xml')) == expected[1:]
    Article.objects.filter(slug='self').update(is_published=False)
    assert site.get('/sitemap-articles-1.xml').status_code == 404
    assert all('articles' not in url for url in urls(site.get('/sitemap.xml')))


def test_video_and_nofollow_stay_independent_from_noindex(site):
    for slug, hidden in [('video', False), ('hidden', True)]:
        EducationalVideo.objects.create(title=slug, slug=slug, category='education', thumbnail='thumb.jpg', video='clip.mp4', is_published=True, robots_noindex=hidden, robots_nofollow=True)
    assert urls(site.get('/sitemap-videos-1.xml')) == ['https://cars.example/videos/video']


def test_sitemaps_are_bounded_and_index_exposes_every_page(site, monkeypatch):
    monkeypatch.setattr('apps.content.discovery.PAGE_SIZE', 2)
    for i in range(5):
        article(f'item-{i}')
    index = urls(site.get('/sitemap.xml'))
    assert [url for url in index if 'articles' in url] == [f'https://cars.example/sitemap-articles-{i}.xml' for i in (1, 2, 3)]
    found = []
    for number, size in [(1, 2), (2, 2), (3, 1)]:
        page = urls(site.get(f'/sitemap-articles-{number}.xml'))
        assert len(page) == size
        found.extend(page)
    assert len(set(found)) == 5
    assert site.get('/sitemap-articles-4.xml').status_code == 404
    for path in ('/sitemap-articles-0.xml', '/sitemap-unknown-1.xml', '/sitemap-articles-999999.xml'):
        assert site.get(path).status_code == 404


def test_robots_advertises_public_sitemap_without_blocking_noindex_content(site):
    body = site.get('/robots.txt').content.decode()
    assert 'Sitemap: https://cars.example/sitemap.xml' in body
    assert 'Disallow: /api/' in body and 'Disallow: /admin/' in body
    for path in ('/dashboard', '/wallet', '/login', '/newsletter', '/smart-id'):
        assert f'Disallow: {path}' not in body
    assert 'Disallow: /magazine' not in body and 'Disallow: /videos' not in body
    assert 'Noindex:' not in body
    assert site.head('/robots.txt').status_code == 200
    assert site.post('/sitemap.xml').status_code == 405


def test_forwarded_origin_is_validated_and_production_requires_trust(settings):
    settings.PUBLIC_SITE_URL = ''
    settings.ALLOWED_HOSTS = ['localhost', 'cars.example']
    settings.DEBUG = True
    req = RequestFactory().get('/sitemap.xml', HTTP_HOST='localhost:8000', HTTP_X_FORWARDED_HOST='localhost:3002')
    assert public_origin(req) == 'http://localhost:3002'
    client = Client(HTTP_HOST='localhost')
    assert client.get('/sitemap.xml', HTTP_X_FORWARDED_HOST='evil.example').status_code == 400
    settings.DEBUG = False
    settings.SEO_TRUST_PROXY_HEADERS = False
    assert public_origin(req) == 'http://localhost:8000'
    settings.SEO_TRUST_PROXY_HEADERS = True
    assert public_origin(req) == 'http://localhost:3002'


def test_marketplace_sitemaps_only_include_public_listings_and_auctions(site, staff_user, buyer_user):
    active = create_active_listing(staff_user)
    pending = create_active_listing(buyer_user)
    VehicleListing.objects.filter(pk=pending.pk).update(status=VehicleListing.Status.PENDING)
    assert urls(site.get('/sitemap-cars-1.xml')) == [f'https://cars.example/cars/{active.pk}']
    now = timezone.now()
    values = dict(start_price=1000000, min_increment=100000, starts_at=now - timedelta(hours=1), ends_at=now + timedelta(hours=1))
    visible = VehicleAuction.objects.create(listing=active, published=True, **values)
    VehicleAuction.objects.create(listing=active, published=False, **values)
    VehicleAuction.objects.create(listing=pending, published=True, **values)
    assert urls(site.get('/sitemap-auctions-1.xml')) == [f'https://cars.example/auctions/{visible.pk}']
