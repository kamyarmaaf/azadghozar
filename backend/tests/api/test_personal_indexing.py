import json
from pathlib import Path
from xml.etree.ElementTree import fromstring

import pytest
from django.http import HttpResponse
from django.test import Client

from apps.content.indexing import PRIVATE_ROBOTS, is_private_page, private_page_html

CASES = json.loads((Path(__file__).parents[1] / 'fixtures/indexing-policy-cases.json').read_text(encoding='utf-8'))
SHELL = '''<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="index, follow"><meta name='robots' content='index'>
<meta name="googlebot" content="index, follow"><meta name="bingbot" content="index">
<link rel="canonical" href="https://example.test/cars/4"><meta property="og:title" content="public car"><meta name="twitter:title" content="public car">
<script id="content-json-ld" type="application/ld+json">[{"@type":"Car"}]</script>
<script id="application-data" type="application/json">{"keep":true}</script></head><body>application shell</body></html>'''


def test_personal_policy_matches_the_shared_route_cases():
    for path in CASES['private']:
        assert is_private_page(path), path
    for path in CASES['public']:
        assert not is_private_page(path), path


@pytest.fixture
def shell(monkeypatch):
    monkeypatch.setattr('config.frontend.render', lambda *args, **kwargs: HttpResponse(SHELL))
    return Client(HTTP_HOST='localhost')


@pytest.mark.parametrize('path', [
    '/login?return_to=wallet', '/register?ref=synthetic-referral', '/forgot-password', '/account-type',
    '/wallet?amount=3000000', '/alerts', '/favorites', '/compare', '/sell', '/smart-id?intent=add',
    '/dashboard/buyer', '/dashboard/admin/content', '/organization', '/organization/cases',
    '/cars/4/edit', '/auctions/preview', '/newsletter/unsubscribe?token=synthetic-token',
])
def test_private_documents_have_headers_and_one_meta_even_without_javascript(shell, path, monkeypatch):
    def no_public_metadata(*args, **kwargs):
        pytest.fail('A personal document must never fetch public entity metadata')
    monkeypatch.setattr('apps.content.seo.content_seo', no_public_metadata)
    for method in (shell.get, shell.head):
        response = method(path)
        assert response.status_code == 200
        assert response['X-Robots-Tag'] == PRIVATE_ROBOTS
        assert response['Cache-Control'] == 'private, no-store'
        if method == shell.head:
            assert response.content == b''
            continue
        body = response.content.decode()
        assert body.count('name="robots"') == 1 and 'content="noindex, nofollow"' in body
        for removed in ('canonical', 'googlebot', 'bingbot', 'og:title', 'twitter:title', 'content-json-ld', 'public car'):
            assert removed not in body
        assert 'name="viewport"' in body and 'charset="utf-8"' in body and 'id="application-data"' in body
        assert 'synthetic-token' not in body and 'synthetic-referral' not in body
        if path.startswith('/newsletter/'):
            assert response['Referrer-Policy'] == 'no-referrer'


@pytest.mark.parametrize('path', ['/', '/cars', '/services/inspection', '/pricing', '/auctions/profiles/4'])
def test_public_documents_are_not_marked_private(shell, path):
    response = shell.get(path)
    assert response.status_code == 200 and 'X-Robots-Tag' not in response
    assert response.content.decode() == SHELL


def test_private_html_normalization_is_idempotent_and_retains_application_scripts():
    once = private_page_html(SHELL)
    assert private_page_html(once) == once
    assert '<script id="application-data"' in once and 'application shell' in once


@pytest.mark.django_db
def test_sitemap_guards_personal_routes_and_robots_lets_their_noindex_be_read(monkeypatch):
    from apps.content import discovery
    monkeypatch.setattr(discovery, 'PUBLIC_PATHS', (*discovery.PUBLIC_PATHS, '/wallet', '/smart-id', '/newsletter/unsubscribe', '/dashboard/buyer'))
    client = Client(HTTP_HOST='localhost')
    response = client.get('/sitemap-pages-1.xml')
    assert response.status_code == 200
    paths = [item.text for item in fromstring(response.content).findall('.//{*}loc')]
    assert any(path.endswith('/services/inspection') for path in paths)
    assert not any(path.endswith(('/wallet', '/smart-id', '/newsletter/unsubscribe', '/dashboard/buyer')) for path in paths)
    robots = client.get('/robots.txt').content.decode()
    assert 'Disallow: /api/' in robots and 'Disallow: /admin/' in robots
    for path in ('/wallet', '/login', '/dashboard', '/smart-id', '/newsletter', '/cars'):
        assert 'Disallow: ' + path not in robots
    assert 'Noindex:' not in robots and 'Sitemap:' in robots
