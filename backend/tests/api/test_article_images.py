from io import BytesIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

from apps.content.models import Article, ArticleImage

pytestmark = pytest.mark.django_db
URL = '/api/v1/operations/article-images/'


def picture():
    out = BytesIO()
    image = Image.new('RGB', (2400, 1000), 'blue')
    exif = Image.Exif(); exif[270] = 'private metadata'
    image.save(out, format='JPEG', exif=exif)
    return SimpleUploadedFile('vehicle.jpg', out.getvalue(), content_type='image/jpeg')


@pytest.mark.parametrize('authenticated', [False, True])
def test_only_staff_can_upload_or_browse_article_images(api_client, buyer_user, authenticated, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    if authenticated: api_client.force_authenticate(buyer_user)
    assert api_client.get(URL).status_code == (403 if authenticated else 401)
    assert api_client.post(URL, {'image': picture()}, format='multipart').status_code == (403 if authenticated else 401)
    assert not ArticleImage.objects.exists()
    assert not list(tmp_path.rglob('*.webp'))


def test_images_are_compressed_resized_metadata_free_and_reusable(api_client, staff_user, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    api_client.force_authenticate(staff_user)
    result = api_client.post(URL, {'image': picture(), 'alt_text': 'خودروی آبی'}, format='multipart')
    assert result.status_code == 201, result.data
    asset = ArticleImage.objects.get(pk=result.data['id'])
    assert asset.created_by == staff_user and asset.original_name == 'vehicle.jpg'
    assert result.data['url'].startswith('/media/content/article-images/') and result.data['url'].endswith('.webp')
    assert result.data['size'] <= 500 * 1024 and result.data['width'] == 1800
    assert result['Cache-Control'] == 'private, no-store'
    with Image.open(asset.image.path) as stored:
        assert stored.format == 'WEBP' and not stored.getexif()
        assert stored.size == (result.data['width'], result.data['height'])
    # There is no destructive endpoint: removing an image from one article cannot break another.
    assert api_client.delete(URL + str(asset.pk) + '/').status_code in (404, 405)
    assert asset.image.storage.exists(asset.image.name)


@pytest.mark.parametrize('upload', [
    lambda: SimpleUploadedFile('fake.png', b'not an image', content_type='image/png'),
    lambda: SimpleUploadedFile('script.svg', b'<svg onload="alert(1)"></svg>', content_type='image/svg+xml'),
    lambda: SimpleUploadedFile('too-big.jpg', b'x' * (5 * 1024 * 1024 + 1), content_type='image/jpeg'),
])
def test_corrupt_unsupported_or_oversized_images_leave_no_partial_record(api_client, staff_user, settings, tmp_path, upload):
    settings.MEDIA_ROOT = tmp_path
    api_client.force_authenticate(staff_user)
    response = api_client.post(URL, {'image': upload()}, format='multipart')
    assert response.status_code == 400
    assert not ArticleImage.objects.exists()
    assert not list(tmp_path.rglob('*.webp'))


def test_library_is_bounded_and_search_runs_before_pagination(api_client, staff_user):
    api_client.force_authenticate(staff_user)
    ArticleImage.objects.bulk_create([ArticleImage(image=f'content/article-images/{i}.webp', original_name=f'photo-{i:03}.jpg', alt_text='خودرو ویژه' if i == 0 else '', width=100, height=50, size=120) for i in range(45)])
    first, second = api_client.get(URL), api_client.get(URL, {'page': 2})
    assert first.status_code == second.status_code == 200
    assert len(first.data['results']) == len(second.data['results']) == 20
    assert first.data['count'] == 45
    assert not {row['id'] for row in first.data['results']}.intersection(row['id'] for row in second.data['results'])
    result = api_client.get(URL, {'q': 'خودرو ویژه'})
    assert result.data['count'] == 1 and result.data['results'][0]['original_name'] == 'photo-000.jpg'
    assert api_client.get(URL, {'q': 'x' * 101}).status_code == 400
    assert api_client.get(URL, {'page': 999}).status_code == 404


def test_inline_images_round_trip_without_changing_cover_seo_or_publication(api_client, staff_user):
    api_client.force_authenticate(staff_user)
    article = Article.objects.create(title='Inline test', slug='inline-test', summary='Summary', content='Old text', cover_image='content/article-covers/existing.webp', category='news', canonical_url='https://example.com/original', meta_description='Existing SEO', robots_noindex=True)
    text = '## بخش اول\n\n![خودروی آبی](/media/content/article-images/example.webp "توضیح زیر تصویر")\n\nپایان متن'
    changed = api_client.patch(f'/api/v1/operations/articles/{article.pk}/', {'content': text}, format='multipart')
    assert changed.status_code == 200
    article.refresh_from_db()
    assert article.content == text and article.cover_image.name == 'content/article-covers/existing.webp'
    assert article.meta_description == 'Existing SEO' and article.robots_noindex
    assert article.canonical_url == 'https://example.com/original' and not article.is_published
    detail = api_client.get(f'/api/v1/operations/articles/{article.pk}/')
    assert detail.data['content'] == text
