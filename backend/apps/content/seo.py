"""Public metadata derived exclusively from published content."""
import re
from urllib.parse import unquote, urljoin

from django.http import Http404
from django.utils.html import strip_tags
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Article, EducationalVideo
from .publication import public_content_q


def is_seo_detail_path(path):
    return bool(re.fullmatch(r'/(magazine|blog|videos|cars|galleries|agencies|dealerships|brands|auctions)/[^/]+/?', path))


def content_seo(request, path):
    match = re.fullmatch(r'/(magazine|blog|videos)/([^/]+)/?', path)
    if not match:
        from .marketplace_seo import marketplace_seo
        return marketplace_seo(request, path)
    is_video = match[1] == 'videos'
    model = EducationalVideo if is_video else Article
    item = model.objects.defer('content').filter(public_content_q(), slug=unquote(match[2])).first()
    if item is None:
        raise Http404
    route = f"/{'videos' if is_video else 'magazine'}/{item.slug}"
    canonical = item.canonical_url or route
    title = item.meta_title or item.title
    description = item.meta_description or strip_tags(item.description if is_video else item.summary)[:320]
    cover = item.thumbnail if is_video else item.cover_image
    def image_url(field):
        return request.build_absolute_uri(field.url) if field else ''
    image = image_url(cover)
    social = image_url(item.social_image) or image
    entity = {
        '@context': 'https://schema.org', '@type': 'VideoObject' if is_video else 'Article',
        'name' if is_video else 'headline': item.title,
        'description': description, 'url': canonical, 'mainEntityOfPage': canonical,
        'inLanguage': 'fa-IR', 'dateModified': item.updated_at.isoformat(),
        'author': {'@type': 'Person', 'name': item.author},
    }
    if item.published_at:
        entity['uploadDate' if is_video else 'datePublished'] = item.published_at.isoformat()
    if image:
        entity['thumbnailUrl' if is_video else 'image'] = image
    if is_video:
        if item.video:
            entity['contentUrl'] = request.build_absolute_uri(item.video.url)
        parts = item.duration.split(':')
        if len(parts) in (2, 3) and all(part.isascii() and part.isdecimal() for part in parts):
            seconds = sum(int(part) * 60**index for index, part in enumerate(reversed(parts)))
            if seconds:
                entity['duration'] = f'PT{seconds}S'
    breadcrumbs = {
        '@context': 'https://schema.org', '@type': 'BreadcrumbList',
        'itemListElement': [
            {'@type': 'ListItem', 'position': 1, 'name': 'خانه', 'item': '/'},
            {'@type': 'ListItem', 'position': 2, 'name': 'ویدیوهای آموزشی' if is_video else 'مجله خودرو', 'item': '/videos' if is_video else '/magazine'},
            {'@type': 'ListItem', 'position': 3, 'name': item.title, 'item': canonical},
        ],
    }
    return {
        'title': title, 'description': description, 'canonical': canonical,
        'robots': f"{'noindex' if item.robots_noindex else 'index'}, {'nofollow' if item.robots_nofollow else 'follow'}",
        'og_title': item.og_title or title, 'og_description': item.og_description or description,
        'og_image': social, 'image_alt': item.image_alt or item.title,
        'og_type': 'video.other' if is_video else 'article',
        'json_ld': [entity, breadcrumbs],
    }


def absolute_seo(data, origin):
    url_keys = {'url', '@id', 'mainEntityOfPage', 'item', 'image', 'logo', 'thumbnailUrl', 'contentUrl', 'canonical', 'og_image'}
    def resolve(value, key=''):
        if isinstance(value, dict):
            return {k: resolve(v, k) for k, v in value.items()}
        if isinstance(value, list):
            return [resolve(v, key) for v in value]
        if key in url_keys and isinstance(value, str) and value.startswith('/'):
            return urljoin(origin, value)
        return value
    return resolve(data)


class ContentSeoAPIView(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        response = Response(content_seo(request, request.query_params.get('path', '')))
        response['X-Robots-Tag'] = 'noindex'
        response['Cache-Control'] = 'no-store'
        return response
