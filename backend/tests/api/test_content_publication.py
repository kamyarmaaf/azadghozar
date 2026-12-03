from datetime import timedelta

import pytest
from django.core.cache import cache
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.accounts.models import User
from apps.content.support_ai import _relevant_faqs
from tests.api.test_admin_content_filters import KINDS, make

pytestmark = pytest.mark.django_db
BASE = '/api/v1/operations/'


@pytest.fixture
def clock(monkeypatch):
    value = {'now': timezone.now().replace(microsecond=0)}
    monkeypatch.setattr(timezone, 'now', lambda: value['now'])
    cache.clear()
    return value


@pytest.fixture
def editor(api_client, settings, clock):
    settings.CELERY_ENABLED = False
    api_client.force_authenticate(User.objects.create(username='cms-publisher', role='admin', is_staff=True))
    return api_client


def public_visible(client, kind, item, *, clear_cache=True):
    if kind == 'banners':
        if clear_cache:
            cache.clear()
        response = client.get(BASE + 'public/', HTTP_HOST='localhost')
        assert response.status_code == 200
        return item.pk in [row['id'] for row in response.data['banners']]
    response = client.get(f'/api/v1/content/{kind}/', HTTP_HOST='localhost')
    assert response.status_code == 200
    present = item.pk in [row['id'] for row in response.data['results']]
    if kind in ('articles', 'videos'):
        path = f"/{'magazine' if kind == 'articles' else 'videos'}/{item.slug}"
        expected = 200 if present else 404
        assert client.get(f'/api/v1/content/{kind}/{item.slug}/', HTTP_HOST='localhost').status_code == expected
        assert client.get('/api/v1/content/seo/', {'path': path}, HTTP_HOST='localhost').status_code == expected
        assert client.get('/api/v1/content/availability/', {'path': path}, HTTP_HOST='localhost').status_code == expected
        xml = client.get(f'/sitemap-{kind}-1.xml', HTTP_HOST='localhost')
        assert (path.encode() in xml.content) is present
    elif kind == 'faqs':
        assert (item.pk in [row.pk for row in _relevant_faqs(item.question)]) is present
    return present


@pytest.mark.parametrize('kind', KINDS)
def test_scheduled_boundary_archive_restore_and_all_public_surfaces(editor, clock, kind):
    item = make(kind, **({'canonical_url': ''} if kind in ('articles', 'videos') else {}))
    original = {key: getattr(item, key) for key in ('content', 'answer', 'canonical_url', 'image', 'video') if hasattr(item, key)}
    when = clock['now'] + timedelta(hours=1)
    url = BASE + f'{kind}/{item.pk}/'
    result = editor.patch(url, {'publication_state': 'scheduled', 'published_at': when.isoformat()}, format='json')
    assert result.status_code == 200, result.data
    assert result.data['publication_state'] == 'scheduled'
    assert parse_datetime(result.data['published_at']) == when
    assert not public_visible(editor, kind, item)
    assert editor.get(BASE + kind + '/', {'publication': 'scheduled'}).data['results'][0]['id'] == item.pk
    assert editor.get(BASE + kind + '/', {'publication': 'published'}).data['count'] == 0
    clock['now'] = when
    assert public_visible(editor, kind, item)
    assert editor.get(BASE + kind + '/', {'publication': 'published'}).data['results'][0]['publication_state'] == 'published'
    assert editor.get(BASE + kind + '/', {'publication': 'scheduled'}).data['count'] == 0
    archived = editor.patch(url, {'publication_state': 'archived'}, format='json')
    assert archived.status_code == 200 and archived.data['publication_state'] == 'archived'
    assert editor.get(BASE + kind + '/', {'publication': 'archived'}).data['count'] == 1
    assert editor.get(BASE + kind + '/', {'publication': 'draft'}).data['count'] == 0
    assert not public_visible(editor, kind, item)
    item.refresh_from_db()
    assert all(getattr(item, key) == value for key, value in original.items())
    # Even a direct Django/model publication toggle cannot expose an archive.
    item.is_published = True
    item.save()
    assert not public_visible(editor, kind, item)
    assert editor.patch(url, {'is_published': True}, format='json').data['publication_state'] == 'archived'
    restored = editor.patch(url, {'publication_state': 'published'}, format='json')
    assert restored.status_code == 200 and restored.data['publication_state'] == 'published'
    assert public_visible(editor, kind, item)


@pytest.mark.parametrize('kind', KINDS)
@pytest.mark.parametrize('offset', [None, -1])
def test_scheduled_publication_requires_a_future_date(editor, clock, kind, offset):
    item = make(kind)
    date = (clock['now'] + timedelta(minutes=offset)).isoformat() if offset is not None else None
    result = editor.patch(BASE + f'{kind}/{item.pk}/', {'publication_state': 'scheduled', 'published_at': date}, format='json')
    assert result.status_code == 400 and 'published_at' in result.data
    item.refresh_from_db()
    assert not item.is_published and not item.is_archived


@pytest.mark.parametrize('kind', KINDS)
def test_cancelling_a_schedule_and_normal_edits_preserve_content(editor, clock, kind):
    item = make(kind, is_published=True, published_at=clock['now'] - timedelta(days=1))
    original_date = item.published_at
    url = BASE + f'{kind}/{item.pk}/'
    assert editor.patch(url, {'publication_state': 'published', 'sort_order': 7}, format='json').status_code == 200
    item.refresh_from_db()
    assert item.published_at == original_date
    when = clock['now'] + timedelta(hours=2)
    assert editor.patch(url, {'publication_state': 'scheduled', 'published_at': when.isoformat()}, format='json').status_code == 200
    assert editor.patch(url, {'publication_state': 'draft'}, format='json').status_code == 200
    clock['now'] = when + timedelta(seconds=1)
    assert not public_visible(editor, kind, item)
    assert editor.get(url).data['publication_state'] == 'draft'


@pytest.mark.parametrize('kind', KINDS)
def test_publication_mutations_require_staff(api_client, kind):
    item = make(kind)
    url = BASE + f'{kind}/{item.pk}/'
    assert api_client.patch(url, {'publication_state': 'published'}, format='json').status_code == 401
    api_client.force_authenticate(User.objects.create(username='cms-publish-buyer', role='buyer'))
    assert api_client.patch(url, {'publication_state': 'archived'}, format='json').status_code == 403
    assert api_client.patch(url, {'publication_state': 'scheduled', 'published_at': timezone.now().isoformat()}, format='json').status_code == 403


def test_scheduled_banner_bypasses_a_still_warm_configuration_cache(editor, clock):
    due = clock['now'] + timedelta(seconds=10)
    item = make('banners', is_published=True, published_at=due)
    assert not public_visible(editor, 'banners', item, clear_cache=False)
    first = editor.get(BASE + 'public/', HTTP_HOST='localhost').data
    assert 0 < first['refresh_after'] <= 10
    clock['now'] = due
    assert public_visible(editor, 'banners', item, clear_cache=False)


def test_banner_archive_and_restore_invalidate_the_committed_cache(editor, clock, django_capture_on_commit_callbacks):
    item = make('banners', is_published=True, published_at=clock['now'])
    assert public_visible(editor, 'banners', item, clear_cache=False)
    for state, visible in [('archived', False), ('published', True)]:
        with django_capture_on_commit_callbacks(execute=True):
            response = editor.patch(BASE + f'banners/{item.pk}/', {'publication_state': state}, format='json')
            assert response.status_code == 200
        assert public_visible(editor, 'banners', item, clear_cache=False) is visible
