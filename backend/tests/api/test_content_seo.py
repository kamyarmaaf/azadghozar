import json
import re
from io import BytesIO

import pytest
from django.http import HttpResponse
from django.test import RequestFactory
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

from apps.content.models import Article, EducationalVideo
from config.frontend import spa_index

pytestmark = pytest.mark.django_db


@pytest.fixture
def article():
    return Article.objects.create(title='راهنمای خرید', slug='buying', summary='خلاصه واقعی', content='متن کامل', category='buying_guide', cover_image='content/cover.jpg', is_published=True)


def test_admin_seo_settings_roundtrip_and_public_metadata(api_client, staff_user, article):
    api_client.force_authenticate(staff_user)
    path = f'/api/v1/operations/articles/{article.pk}/'
    payload = {'meta_title': 'عنوان سئو', 'meta_description': 'توضیح اختصاصی', 'canonical_url': 'https://example.com/original', 'image_alt': 'تصویر خودروی سفید', 'robots_noindex': True, 'robots_nofollow': True, 'og_title': 'عنوان اشتراک', 'og_description': 'توضیحات اشتراک'}
    saved = api_client.patch(path, payload, format='json')
    assert saved.status_code == 200
    assert all(saved.data[key] == value for key, value in payload.items())
    api_client.force_authenticate(user=None)
    seo = api_client.get('/api/v1/content/seo/', {'path': '/magazine/buying'})
    assert seo.status_code == 200
    assert seo.data['canonical'] == payload['canonical_url']
    assert seo.data['robots'] == 'noindex, nofollow'
    assert seo.data['og_title'] == 'عنوان اشتراک'
    assert seo.data['json_ld'][0]['@type'] == 'Article'
    assert seo.data['json_ld'][1]['@type'] == 'BreadcrumbList'
    assert 'متن کامل' not in json.dumps(seo.data, ensure_ascii=False)
    article.refresh_from_db()
    assert article.view_count == 0


def test_default_canonical_and_alt_and_private_content(api_client, article):
    response = api_client.get('/api/v1/content/seo/?path=/blog/buying')
    assert response.data['canonical'] == '/magazine/buying'
    assert response.data['title'] == article.title
    assert response.data['image_alt'] == article.title
    assert response.data['description'] == article.summary
    article.is_published = False
    article.save()
    assert api_client.get('/api/v1/content/seo/?path=/magazine/buying').status_code == 404
    assert api_client.get('/api/v1/content/seo/?path=/dashboard/admin').status_code == 404


def test_video_metadata_and_duration_use_real_fields(api_client):
    video = EducationalVideo.objects.create(title='آموزش', slug='lesson', category='education', description='توضیح ویدیو', thumbnail='content/thumb.jpg', video='content/lesson.mp4', duration='02:30', meta_title='عنوان ویدیو', is_published=True)
    result = api_client.get('/api/v1/content/seo/?path=/videos/lesson')
    assert result.status_code == 200
    assert result.data['title'] == 'عنوان ویدیو'
    entity = result.data['json_ld'][0]
    assert entity['@type'] == 'VideoObject' and entity['duration'] == 'PT150S'
    assert entity['contentUrl'].endswith(video.video.url)
    assert entity['uploadDate']


def test_editors_keep_working_and_canonical_rejects_unsafe_urls(api_client, staff_user, article):
    api_client.force_authenticate(staff_user)
    for kind in ('articles', 'videos', 'faqs', 'banners'):
        assert api_client.get(f'/api/v1/operations/{kind}/').status_code == 200
        schema = api_client.options(f'/api/v1/operations/{kind}/')
        assert schema.status_code == 200
        assert 'actions' in schema.data
    for value in ('javascript:alert(1)', '//example.com/page', 'https://example.com/page#fragment', 'https://user:secret@example.com/page'):
        response = api_client.patch(f'/api/v1/operations/articles/{article.pk}/', {'canonical_url': value}, format='json')
        assert response.status_code == 400


def test_django_html_contains_escaped_metadata_and_jsonld(monkeypatch, article):
    article.meta_title = '</script><img src=x onerror=alert(1)>'
    article.save()
    monkeypatch.setattr('config.frontend.render', lambda *a, **k: HttpResponse('<html><head><title>Default</title><meta name="description" content="Default"></head><body></body></html>'))
    response = spa_index(RequestFactory().get('/magazine/buying', HTTP_HOST='localhost'))
    text = response.content.decode()
    assert text.count('<title>') == 1
    assert text.count('name="description"') == 1
    assert 'rel="canonical" href="http://localhost/magazine/buying"' in text
    assert '<img src=x onerror=alert(1)>' not in text
    data = json.loads(re.search(r'<script id="content-json-ld" type="application/ld\+json">(.*?)</script>', text).group(1))
    assert data[0]['headline'] == article.title
    assert data[0]['url'] == 'http://localhost/magazine/buying'


@pytest.mark.parametrize('kind,image_field,category,public_path', [
    ('articles', 'cover_image', 'buying_guide', 'magazine'),
    ('videos', 'thumbnail', 'education', 'videos'),
])
def test_content_upload_edit_publish_and_unpublish_cycle(api_client, staff_user, settings, tmp_path, kind, image_field, category, public_path):
    settings.MEDIA_ROOT = tmp_path

    def image(name):
        buffer = BytesIO()
        Image.new('RGB', (16, 9), '#183b56').save(buffer, format='PNG')
        return SimpleUploadedFile(name, buffer.getvalue(), content_type='image/png')

    api_client.force_authenticate(staff_user)
    payload = {
        'title': 'محتوای آزمایشی', 'slug': 'upload-lifecycle', 'category': category,
        'content': 'متن کامل', image_field: image('cover.png'),
        'social_image': image('social.png'), 'meta_title': 'سئوی اختصاصی',
        'meta_description': 'توضیح اختصاصی', 'image_alt': 'خودروی سرمه‌ای',
        'robots_noindex': 'true', 'robots_nofollow': 'true', 'is_published': 'false',
    }
    if kind == 'articles':
        payload['summary'] = 'خلاصه واقعی'
    else:
        payload['description'] = 'خلاصه واقعی'
        payload['video'] = SimpleUploadedFile('lesson.mp4', b'\x00\x00\x00\x18ftypisom', content_type='video/mp4')
    created = api_client.post(f'/api/v1/operations/{kind}/', payload, format='multipart')
    assert created.status_code == 201, created.data
    item = created.data
    detail = f"/api/v1/operations/{kind}/{item['id']}/"
    seo_url = f'/api/v1/content/seo/?path=/{public_path}/upload-lifecycle'
    public_url = f'/api/v1/content/{kind}/upload-lifecycle/'
    api_client.force_authenticate(None)
    assert api_client.get(public_url).status_code == 404
    assert api_client.get(seo_url).status_code == 404
    api_client.force_authenticate(staff_user)
    published = api_client.patch(detail, {'is_published': 'true', 'title': 'عنوان ویرایش‌شده'}, format='multipart')
    assert published.status_code == 200, published.data
    assert published.data[image_field] == item[image_field]
    assert published.data['social_image'] == item['social_image']
    api_client.force_authenticate(None)
    public = api_client.get(public_url)
    assert public.status_code == 200 and public.data['image_alt'] == 'خودروی سرمه‌ای'
    seo = api_client.get(seo_url).data
    assert seo['title'] == 'سئوی اختصاصی' and seo['robots'] == 'noindex, nofollow'
    assert seo['og_image'] == item['social_image']
    api_client.force_authenticate(staff_user)
    invalid = api_client.patch(detail, {'social_image': SimpleUploadedFile('bad.png', b'not an image', content_type='image/png')}, format='multipart')
    assert invalid.status_code == 400
    replacement = api_client.patch(detail, {
        image_field: image('replacement.png'), 'meta_title': '', 'meta_description': '',
        'canonical_url': '', 'robots_noindex': 'false', 'robots_nofollow': 'false',
    }, format='multipart')
    assert replacement.status_code == 200, replacement.data
    assert replacement.data[image_field] != item[image_field]
    assert replacement.data['social_image'] == item['social_image']
    api_client.force_authenticate(None)
    seo = api_client.get(seo_url).data
    assert seo['title'] == 'عنوان ویرایش‌شده' and seo['description'] == 'خلاصه واقعی'
    assert seo['canonical'] == f'/{public_path}/upload-lifecycle'
    assert seo['robots'] == 'index, follow'
    api_client.force_authenticate(staff_user)
    assert api_client.patch(detail, {'is_published': 'false'}, format='multipart').status_code == 200
    api_client.force_authenticate(None)
    assert api_client.get(public_url).status_code == 404
    assert api_client.get(seo_url).status_code == 404
