from django.conf import settings
from django.http import HttpRequest, HttpResponse
from django.shortcuts import render
from django.views.static import serve
from django.http import Http404
from django.utils.html import format_html
from apps.content.indexing import is_private_page, private_page_html, PRIVATE_ROBOTS
import json
import re


def spa_index(request: HttpRequest, *args, **kwargs) -> HttpResponse:
    """Return the exported Next.js shell for every recognized client route."""
    response = render(request, "frontend/index.html")
    if is_private_page(request.path):
        response['X-Robots-Tag'] = PRIVATE_ROBOTS
        response['Cache-Control'] = 'private, no-store'
        response.content = private_page_html(response.content.decode(response.charset)).encode(response.charset)
        if request.path.rstrip('/') == '/newsletter/unsubscribe':
            response['Referrer-Policy'] = 'no-referrer'
        return response
    from apps.content.seo import content_seo, absolute_seo, is_seo_detail_path
    if is_seo_detail_path(request.path):
        response['Cache-Control'] = 'no-store'
        from apps.content.discovery import public_origin
        try:
            data = absolute_seo(content_seo(request, request.path), public_origin(request) + '/')
        except Http404:
            response['X-Robots-Tag'] = 'noindex, nofollow'
            response.status_code = 404
            return response
        response['Cache-Control'] = 'no-store'
        html = response.content.decode(response.charset)
        html = re.sub(r'<title\b[^>]*>.*?</title>', '', html, flags=re.S | re.I)
        html = re.sub(r'<meta\b(?=[^>]*(?:name=[\"\'](?:description|robots|twitter:[^\"\']+)[\"\']|property=[\"\']og:[^\"\']+[\"\']))[^>]*>', '', html, flags=re.I)
        html = re.sub(r'<link\b(?=[^>]*rel=[\"\']canonical[\"\'])[^>]*>', '', html, flags=re.I)
        html = re.sub(r'<script\b(?=[^>]*id=[\"\']content-json-ld[\"\'])[^>]*>.*?</script>', '', html, flags=re.I | re.S)
        tags = [format_html('<title>{}</title>', data['title']), format_html('<link rel="canonical" href="{}">', data['canonical'])]
        for name, value in {'description': data['description'], 'robots': data['robots'], 'twitter:card': 'summary_large_image', 'twitter:title': data['og_title'], 'twitter:description': data['og_description'], 'twitter:image': data['og_image'], 'twitter:image:alt': data['image_alt']}.items():
            tags.append(format_html('<meta name="{}" content="{}">', name, value))
        for name, value in {'og:title': data['og_title'], 'og:description': data['og_description'], 'og:url': data['canonical'], 'og:type': data['og_type'], 'og:image': data['og_image'], 'og:image:alt': data['image_alt'], 'og:locale': 'fa_IR'}.items():
            tags.append(format_html('<meta property="{}" content="{}">', name, value))
        payload = json.dumps(data['json_ld'], ensure_ascii=False).replace('<', '\\u003c')
        tags.append('<script id="content-json-ld" type="application/ld+json">' + payload + '</script>')
        html = html.replace('</head>', ''.join(str(tag) for tag in tags) + '</head>', 1)
        response.content = html.encode(response.charset)
    return response


def frontend_public_asset(request: HttpRequest, path: str) -> HttpResponse:
    """Serve Next public assets; a reverse proxy can replace this in production."""
    return serve(
        request,
        path,
        document_root=settings.FRONTEND_PUBLIC_ROOT,
        show_indexes=False,
    )
