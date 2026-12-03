from unittest.mock import patch
import pytest
from django.core.cache import cache
from apps.operations.models import SiteSettings, HomepageBanner
from apps.operations.public_cache import invalidate_public_configuration

URL = '/api/v1/operations/public/'
pytestmark = pytest.mark.django_db


def test_public_cache_reuses_only_public_payload_without_database_reads(api_client, django_assert_num_queries):
    SiteSettings.objects.create(pk=1, site_name='آزادگذر آزمون')
    first = api_client.get(URL)
    assert first.status_code == 200 and first['Cache-Control'].startswith('public, max-age=15')
    with django_assert_num_queries(0):
        second = api_client.get(URL)
    assert second.data == first.data
    assert set(second.data) == {'settings', 'banners', 'stats', 'providers'}


def test_admin_settings_change_invalidates_after_commit(api_client, staff_user, django_capture_on_commit_callbacks):
    SiteSettings.objects.create(pk=1, site_name='پیش از تغییر')
    assert api_client.get(URL).data['settings']['site_name'] == 'پیش از تغییر'
    api_client.force_authenticate(staff_user)
    with django_capture_on_commit_callbacks(execute=True):
        response = api_client.patch('/api/v1/operations/settings/', {'site_name': 'پس از تغییر'}, format='json')
    assert response.status_code == 200
    api_client.force_authenticate(None)
    assert api_client.get(URL).data['settings']['site_name'] == 'پس از تغییر'


def test_published_banners_change_and_deletion_refresh_the_cache(api_client, django_capture_on_commit_callbacks):
    assert api_client.get(URL).data['banners'] == []
    with django_capture_on_commit_callbacks(execute=True):
        banner = HomepageBanner.objects.create(title='اسلاید مدیر', image='content/banners/public.webp', is_published=True)
    result = api_client.get(URL).data['banners']
    assert len(result) == 1 and result[0]['title'] == 'اسلاید مدیر'
    with django_capture_on_commit_callbacks(execute=True):
        banner.delete()
    assert api_client.get(URL).data['banners'] == []


def test_cache_is_scoped_to_origin_for_absolute_media_urls(api_client, settings):
    settings.ALLOWED_HOSTS = ['testserver', 'localhost']
    HomepageBanner.objects.create(title='عمومی', image='content/banners/public.webp', is_published=True)
    first = api_client.get(URL, HTTP_HOST='testserver').data['banners'][0]['image']
    second = api_client.get(URL, HTTP_HOST='localhost', secure=True).data['banners'][0]['image']
    assert first.startswith('http://testserver/') and second.startswith('https://localhost/')


def test_cache_unavailable_does_not_break_public_configuration(api_client):
    with patch('apps.operations.public_cache.cache.get_or_set', side_effect=RuntimeError('cache down')):
        assert api_client.get(URL).status_code == 200
    with patch('apps.operations.public_cache.cache.set', side_effect=RuntimeError('cache down')):
        invalidate_public_configuration()  # Saving content must not fail because of cache.
