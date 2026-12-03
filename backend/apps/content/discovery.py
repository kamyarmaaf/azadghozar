"""Live, bounded crawler discovery shared by Django and the Next.js proxy."""
from urllib.parse import urlsplit
from xml.etree.ElementTree import Element, SubElement, tostring

from django.conf import settings
from django.core.exceptions import DisallowedHost, ImproperlyConfigured
from django.db.models import F, Q, Value
from django.db.models.functions import Concat
from django.http import Http404, HttpResponse
from django.http.request import split_domain_port, validate_host
from django.views.decorators.http import require_safe

from apps.businesses.models import BusinessProfile
from apps.catalog.models import Brand, VehicleListing
from .models import AboutPage, Article, ContactPage, EducationalVideo
from .indexing import is_private_page
from .publication import public_content_q

PAGE_SIZE = 1000
SECTIONS = ('pages', 'articles', 'videos', 'cars', 'brands', 'businesses', 'auctions')
NAMESPACE = 'http://www.sitemaps.org/schemas/sitemap/0.9'
PUBLIC_PATHS = (
    '/', '/cars', '/instant-sale', '/special-sale', '/auctions', '/brands',
    '/agencies', '/galleries', '/services', '/services/ownership-transfer',
    '/services/transportation', '/services/inspection', '/services/consultation',
    '/magazine', '/videos', '/faq', '/terms', '/privacy',
)
# Personal HTML pages must remain crawlable so crawlers can read their noindex
# meta/header. API and Django admin crawling stays disabled.
CRAWL_DISALLOWED_PATHS = ('/api/', '/admin/')


def public_origin(request):
    configured = settings.PUBLIC_SITE_URL
    if configured:
        value = urlsplit(configured)
        if (value.scheme not in ('http', 'https') or not value.hostname
                or value.username or value.password or value.query or value.fragment
                or value.path not in ('', '/')):
            raise ImproperlyConfigured('PUBLIC_SITE_URL must be an HTTP(S) origin without path, credentials or query.')
        return configured.rstrip('/')
    host = request.get_host()
    scheme = request.scheme
    # Next rewrites replace Host but supply the original x-forwarded-host.
    # Production trusts it only behind the configured reverse proxy.
    if settings.DEBUG or settings.SEO_TRUST_PROXY_HEADERS:
        forwarded = request.headers.get('X-Forwarded-Host')
        if forwarded:
            domain, _ = split_domain_port(forwarded)
            if not domain or not validate_host(domain, settings.ALLOWED_HOSTS):
                raise DisallowedHost('Invalid public forwarded host')
            host = forwarded
        if request.headers.get('X-Forwarded-Proto') == 'https':
            scheme = 'https'
    return f'{scheme}://{host}'


def published_content(model, prefix, origin):
    return model.objects.filter(
        public_content_q(), robots_noindex=False,
    ).alias(self_canonical=Concat(Value(origin + prefix), F('slug'))).filter(
        Q(canonical_url='') | Q(canonical_url=F('self_canonical')),
    )


def section_rows(section, origin):
    """Only select URL identifiers and timestamps, never bodies or images."""
    if section in ('articles', 'videos'):
        video = section == 'videos'
        return published_content(EducationalVideo if video else Article, '/videos/' if video else '/magazine/', origin).order_by('pk').values('slug', 'updated_at')
    if section == 'cars':
        from apps.catalog.visibility import public_listing_q
        return VehicleListing.objects.filter(public_listing_q()).order_by('pk').values('id', 'updated_at')
    if section == 'brands':
        return Brand.objects.filter(is_active=True).order_by('pk').values('slug', 'updated_at')
    if section == 'businesses':
        return BusinessProfile.objects.filter(verification_status=BusinessProfile.VerificationStatus.VERIFIED).order_by('pk').values('slug', 'kind', 'updated_at')
    if section == 'auctions':
        from apps.catalog.auctions import public_auctions
        return public_auctions().order_by('pk').values('id', 'updated_at')
    raise Http404


def static_rows():
    rows = [{'path': path} for path in PUBLIC_PATHS if not is_private_page(path)]
    for model, path in ((AboutPage, '/about'), (ContactPage, '/contact')):
        item = model.objects.filter(site_key='main', is_published=True).values('updated_at').first()
        if item:
            rows.append({'path': path, **item})
    return rows


def response_xml(root):
    response = HttpResponse(tostring(root, encoding='utf-8', xml_declaration=True), content_type='application/xml; charset=utf-8')
    # Do not let publication/noindex changes remain in a stale discovery cache.
    response['Cache-Control'] = 'no-store'
    response['X-Robots-Tag'] = 'noindex'
    return response


@require_safe
def sitemap_index(request):
    origin = public_origin(request)
    root = Element('sitemapindex', xmlns=NAMESPACE)
    for section in SECTIONS:
        count = len(static_rows()) if section == 'pages' else section_rows(section, origin).count()
        for page in range(1, (count + PAGE_SIZE - 1) // PAGE_SIZE + 1):
            node = SubElement(root, 'sitemap')
            SubElement(node, 'loc').text = f'{origin}/sitemap-{section}-{page}.xml'
    return response_xml(root)


@require_safe
def sitemap_page(request, section, page):
    if section not in SECTIONS:
        raise Http404
    number = int(page)
    if number < 1 or number > 100000:
        raise Http404
    origin = public_origin(request)
    offset = (number - 1) * PAGE_SIZE
    source = static_rows() if section == 'pages' else section_rows(section, origin)
    rows = list(source[offset:offset + PAGE_SIZE])
    if not rows:
        raise Http404
    root = Element('urlset', xmlns=NAMESPACE)
    for row in rows:
        if section == 'pages':
            path = row['path']
        elif section == 'businesses':
            path = f"/{'galleries' if row['kind'] == BusinessProfile.Kind.GALLERY else 'agencies'}/{row['slug']}"
        else:
            path = f"/{'magazine' if section == 'articles' else section}/{row.get('slug', row.get('id'))}"
        node = SubElement(root, 'url')
        SubElement(node, 'loc').text = origin + path
        if row.get('updated_at'):
            SubElement(node, 'lastmod').text = row['updated_at'].isoformat()
    return response_xml(root)


@require_safe
def robots(request):
    origin = public_origin(request)
    lines = ['User-agent: *', 'Allow: /', *(f'Disallow: {path}' for path in CRAWL_DISALLOWED_PATHS), '', f'Sitemap: {origin}/sitemap.xml', '']
    response = HttpResponse('\n'.join(lines), content_type='text/plain; charset=utf-8')
    response['Cache-Control'] = 'no-store'
    return response
