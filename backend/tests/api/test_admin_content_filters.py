from uuid import uuid4
import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.accounts.models import User
from apps.content.models import Article, EducationalVideo, FrequentlyAskedQuestion
from apps.operations.models import HomepageBanner

pytestmark = pytest.mark.django_db
BASE = '/api/v1/operations/'
KINDS = ('articles', 'videos', 'faqs', 'banners')
MODELS = dict(zip(KINDS, (Article, EducationalVideo, FrequentlyAskedQuestion, HomepageBanner)))


@pytest.fixture
def editor(api_client, settings):
    settings.CELERY_ENABLED = False
    api_client.force_authenticate(User.objects.create(username='cms-filter-editor', role='admin', is_staff=True))
    return api_client


def make(kind, **changes):
    common = {'is_published': False, 'sort_order': 0}
    if kind in ('articles', 'videos'):
        common.update(title='راهنمای انتخاب خودرو', slug='cms-' + uuid4().hex, author='نویسنده آزمون', content='FULL PRIVATE BODY ' * 300,
                      meta_title='عنوان سئوی کامل', meta_description='توضیحات سئو', canonical_url='https://example.com/canonical', image_alt='متن تصویر')
    if kind == 'articles': common.update(category='news', summary='خلاصه کامل', cover_image='content/article.jpg')
    elif kind == 'videos': common.update(category='education', description='شرح کامل ویدیو', video='content/lesson.mp4', thumbnail='content/thumb.jpg')
    elif kind == 'faqs': common.update(question='چطور خودروی مناسب انتخاب کنم؟', answer='پاسخ اختصاصی کامل ' * 200, category='buying')
    else: common.update(title='اسلاید انتخاب خودرو', image='banners/car.jpg', image_alt='شرح پوستر', target_path='/cars')
    common.update(changes)
    return MODELS[kind].objects.create(**common)


def ids(response):
    assert response.status_code == 200, response.data
    return [row['id'] for row in response.data['results']]


@pytest.mark.parametrize('kind', KINDS)
def test_resource_search_combines_publication_and_category_before_pagination(editor, kind):
    match = make(kind, is_published=True)
    make(kind)
    make(kind, **({'question': 'پرسش نامرتبط'} if kind == 'faqs' else {'title': 'عنوان نامرتبط'}))
    query = {'q': 'اختصاصی کامل' if kind == 'faqs' else 'انتخاب خودرو', 'publication': 'published'}
    if kind != 'banners': query['category'] = match.category
    result = editor.get(BASE + kind + '/', query)
    assert ids(result) == [match.pk] and result.data['count'] == 1
    assert result['Cache-Control'] == 'private, no-store'
    persian = str(match.pk).translate(str.maketrans('0123456789', '۰۱۲۳۴۵۶۷۸۹'))
    assert ids(editor.get(BASE + kind + '/', {'q': persian})) == [match.pk]


@pytest.mark.parametrize('kind', KINDS)
def test_list_is_lightweight_but_detail_and_options_keep_the_complete_editor(editor, kind):
    item = make(kind)
    listed = editor.get(BASE + kind + '/').data['results'][0]
    for field in ('content', 'answer', 'description', 'summary', 'canonical_url', 'meta_description', 'social_image'):
        assert field not in listed
    detail = editor.get(BASE + f'{kind}/{item.pk}/?publication=published&q=no-match')
    assert detail.status_code == 200 and detail['Cache-Control'] == 'private, no-store'
    schema = editor.options(BASE + kind + '/').data['actions']['POST']
    if kind in ('articles', 'videos'):
        assert detail.data['content'] == item.content and detail.data['canonical_url'] == item.canonical_url
        assert 'content' in schema and 'meta_description' in schema and 'canonical_url' in schema and 'social_image' in schema
    elif kind == 'faqs': assert detail.data['answer'] == item.answer and 'answer' in schema
    else: assert detail.data['image'].endswith('banners/car.jpg') and 'image' in schema and 'video' in schema


@pytest.mark.parametrize('kind', KINDS)
def test_list_is_bounded_and_sorting_stable_without_loading_full_bodies(editor, kind):
    items = [make(kind, sort_order=index % 3) for index in range(43)]
    with CaptureQueriesContext(connection) as queries:
        first = editor.get(BASE + kind + '/', {'ordering': 'oldest', 'page_size': 10000})
    assert len(queries) <= 2
    assert ids(first) == [item.pk for item in items[:20]] and first.data['count'] == 43
    second = editor.get(BASE + kind + '/', {'ordering': 'oldest', 'page': 2})
    assert ids(second) == [item.pk for item in items[20:40]]
    assert not set(ids(first)).intersection(ids(second))
    assert len(ids(editor.get(BASE + kind + '/', {'ordering': 'oldest', 'page': 3}))) == 3
    assert ids(editor.get(BASE + kind + '/', {'ordering': 'newest'})) == [item.pk for item in reversed(items[-20:])]
    expected = list(MODELS[kind].objects.order_by(*MODELS[kind]._meta.ordering).values_list('pk', flat=True)[:20])
    assert ids(editor.get(BASE + kind + '/', {'ordering': 'display'})) == expected
    body_field = {'articles': 'content', 'videos': 'content', 'faqs': 'answer'}.get(kind)
    if body_field:
        assert all(f'"{body_field}"' not in query['sql'].split('FROM')[0] for query in queries)


@pytest.mark.parametrize('kind', ('articles', 'videos'))
def test_author_slug_and_noindex_searches_are_real(editor, kind):
    match = make(kind, author='پژوهشگر ویژه', robots_noindex=True)
    make(kind, robots_noindex=False)
    for query in ({'q': 'پژوهشگر ویژه'}, {'q': match.slug}, {'indexing': 'noindex'}):
        assert ids(editor.get(BASE + kind + '/', query)) == [match.pk]
    assert match.pk not in ids(editor.get(BASE + kind + '/', {'indexing': 'index'}))


def test_banner_media_and_destination_filters(editor):
    image = make('banners')
    video = make('banners', image='', video='banners/hero.mp4', target_path='/auctions')
    both = make('banners', video='banners/both.mp4')
    empty = make('banners', image='', video='')
    assert set(ids(editor.get(BASE + 'banners/', {'media': 'image'}))) == {image.pk, both.pk}
    assert set(ids(editor.get(BASE + 'banners/', {'media': 'video'}))) == {video.pk, both.pk}
    assert ids(editor.get(BASE + 'banners/', {'media': 'empty'})) == [empty.pk]
    assert ids(editor.get(BASE + 'banners/', {'q': '/auctions'})) == [video.pk]
    row = editor.get(BASE + 'banners/', {'q': video.pk}).data['results'][0]
    assert row['has_video'] and not row['has_image']


@pytest.mark.parametrize('kind', KINDS)
def test_edit_under_active_filters_preserves_body_seo_and_media(editor, kind):
    item = make(kind, is_published=True)
    target = BASE + f'{kind}/{item.pk}/?publication=draft&q=no-match'
    result = editor.patch(target, {'is_published': False}, format='json')
    assert result.status_code == 200
    item.refresh_from_db()
    assert not item.is_published
    if kind in ('articles', 'videos'):
        assert item.content == 'FULL PRIVATE BODY ' * 300 and item.canonical_url == 'https://example.com/canonical'
        assert item.meta_title == 'عنوان سئوی کامل'
    elif kind == 'faqs': assert item.answer == 'پاسخ اختصاصی کامل ' * 200
    else: assert str(item.image) == 'banners/car.jpg'
    assert ids(editor.get(BASE + kind + '/', {'publication': 'published'})) == []


@pytest.mark.parametrize('kind,params', [('articles', {'category': 'wrong'}), ('banners', {'category': 'news'}), ('faqs', {'indexing': 'noindex'}), ('videos', {'media': 'image'}), ('articles', {'publication': 'unknown'}), ('videos', {'ordering': 'random'}), ('articles', {'q': 'x' * 101}), ('faqs', {'q': 'a ' * 9})])
def test_bad_filters_are_explicit_errors(editor, kind, params):
    result = editor.get(BASE + kind + '/', params)
    assert result.status_code == 400 and next(iter(params)) in result.data


@pytest.mark.parametrize('kind', KINDS)
def test_admin_content_reads_stay_staff_only(api_client, kind):
    item = make(kind)
    assert api_client.get(BASE + kind + '/', {'q': item.pk}).status_code == 401
    api_client.force_authenticate(User.objects.create(username='cms-filter-buyer', role='buyer'))
    assert api_client.get(BASE + kind + '/', {'publication': 'draft'}).status_code == 403
    assert api_client.get(BASE + f'{kind}/{item.pk}/').status_code == 403
    assert api_client.options(BASE + kind + '/').status_code == 403
