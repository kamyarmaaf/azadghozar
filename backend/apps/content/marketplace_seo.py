"""Metadata from the same public visibility rules as marketplace detail APIs."""
import re
from html import unescape
from urllib.parse import quote, unquote, urlsplit

from django.core.files.storage import default_storage
from django.http import Http404
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.html import strip_tags

from apps.businesses.models import BusinessProfile
from apps.catalog.models import Brand, VehicleListing
from apps.catalog.visibility import public_listing_q

CONTEXT = 'https://schema.org'


def text(value, limit=320):
    return re.sub(r'\s+', ' ', strip_tags(unescape(str(value or '')))).strip()[:limit]


def image_url(request, field):
    return request.build_absolute_uri(field.url) if field else ''


def public_url(value):
    try:
        parsed = urlsplit(value or '')
    except ValueError:
        return ''
    return value if parsed.scheme in ('http', 'https') and parsed.netloc and not parsed.username and not parsed.password else ''


def pictures(request, listing):
    files = listing.images.exclude(file='').order_by('sort_order', 'pk').values_list('file', flat=True)[:10]
    return [request.build_absolute_uri(default_storage.url(path)) for path in files]


def metadata(title, description, canonical, entity, *, section, image='', alt='', updated=None, page_type='WebPage'):
    title, description = text(title, 250), text(description)
    page = {'@context': CONTEXT, '@type': page_type, '@id': canonical + '#page', 'url': canonical,
            'name': title, 'description': description, 'inLanguage': 'fa-IR', 'mainEntity': {'@id': entity['@id']}}
    if updated:
        page['dateModified'] = updated.isoformat()
    breadcrumbs = {'@context': CONTEXT, '@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': 1, 'name': 'خانه', 'item': '/'},
        {'@type': 'ListItem', 'position': 2, 'name': section[0], 'item': section[1]},
        {'@type': 'ListItem', 'position': 3, 'name': text(entity['name'], 250), 'item': canonical},
    ]}
    return {'title': title, 'description': description, 'canonical': canonical, 'robots': 'index, follow',
            'og_title': title, 'og_description': description, 'og_type': 'website',
            'og_image': image or '/images/brand/azadgozar-icon.png',
            'image_alt': text(alt or entity['name'], 250) if image else 'نشان آزادگذر', 'json_ld': [entity, page, breadcrumbs]}


def car_name(listing):
    return text(listing.custom_title or ' '.join(filter(None, [listing.brand_name, listing.model_name, listing.trim_name, str(listing.production_year)])), 180)


def car_entity(listing, canonical, images, *, name=None):
    result = {'@context': CONTEXT, '@type': 'Car', '@id': canonical + '#vehicle', 'url': canonical,
              'name': name or car_name(listing), 'brand': {'@type': 'Brand', 'name': text(listing.brand_name)},
              'model': text(listing.model_name), 'mileageFromOdometer': {'@type': 'QuantitativeValue', 'value': listing.mileage, 'unitCode': 'KMT'},
              'additionalProperty': [{'@type': 'PropertyValue', 'name': 'سال ساخت', 'value': listing.production_year},
                                     {'@type': 'PropertyValue', 'name': 'نوع پلاک', 'value': listing.get_plate_type_display()}]}
    for key, value in [('color', listing.color), ('bodyType', listing.body_type), ('vehicleConfiguration', listing.trim_name),
                       ('fuelType', listing.get_fuel_type_display()), ('vehicleTransmission', listing.get_transmission_display())]:
        if value:
            result[key] = text(value)
    if images:
        result['image'] = images
    return result


def listing_metadata(request, pk):
    listing = get_object_or_404(VehicleListing.objects.filter(public_listing_q()).defer('description', 'rejection_reason'), pk=pk)
    if listing.expires_at and listing.expires_at <= timezone.now():
        raise Http404
    canonical, name = f'/cars/{listing.pk}', car_name(listing)
    images = pictures(request, listing)
    entity = car_entity(listing, canonical, images)
    price = 'قیمت با تماس' if listing.price_type == VehicleListing.PriceType.CONTACT or not listing.price else f'{listing.price:,} تومان'
    description = f'{name}؛ مدل {listing.production_year}؛ کارکرد {listing.mileage:,} کیلومتر؛ {listing.get_plate_type_display()}؛ {listing.city}؛ {price}.'
    if listing.price_type in (VehicleListing.PriceType.FIXED, VehicleListing.PriceType.NEGOTIABLE) and listing.price and listing.price > 0:
        # Database and UI amounts are toman; structured prices use ISO 4217 Iranian rials.
        entity['offers'] = {'@type': 'Offer', 'url': canonical, 'price': str(listing.price * 10), 'priceCurrency': 'IRR', 'availability': CONTEXT + '/InStock'}
        if listing.expires_at:
            entity['offers']['availabilityEnds'] = listing.expires_at.isoformat()
    return metadata(f'خرید {name}' + (f' در {listing.city}' if listing.city else '') + ' | آزادگذر', description, canonical, entity,
                    section=('خرید خودرو', '/cars'), image=images[0] if images else '', alt=f'تصویر {name}', updated=listing.updated_at)


def business_metadata(request, slug, kind):
    business = get_object_or_404(BusinessProfile.objects.select_related('owner').filter(kind=kind, verification_status='verified'), slug=slug)
    section = ('نمایشگاه‌ها', '/galleries') if kind == BusinessProfile.Kind.GALLERY else ('نمایندگی‌ها', '/agencies')
    label = 'نمایشگاه خودرو' if kind == BusinessProfile.Kind.GALLERY else 'نمایندگی خودرو'
    canonical = section[1] + '/' + quote(business.slug, safe='')
    name = text(business.name, 200)
    description = text(business.description) or f'معرفی {label} {name}' + (f' در {business.city}' if business.city else '') + '؛ اطلاعات تماس، آدرس و خودروهای ثبت‌شده در آزادگذر.'
    logo, cover = image_url(request, business.owner.business_logo), image_url(request, business.owner.business_cover)
    entity = {'@context': CONTEXT, '@type': 'AutoDealer', '@id': canonical + '#business', 'url': canonical, 'name': name, 'description': description}
    if business.phone:
        entity['telephone'] = business.phone
    if any((business.province, business.city, business.address)):
        entity['address'] = {'@type': 'PostalAddress', 'addressCountry': 'IR', **{key: text(value) for key, value in
                             [('addressRegion', business.province), ('addressLocality', business.city), ('streetAddress', business.address)] if value}}
    if logo:
        entity['logo'] = logo
    if cover or logo:
        entity['image'] = cover or logo
    if public_url(business.website):
        entity['sameAs'] = public_url(business.website)
    title = f'{name} | {label}' + (f' در {business.city}' if business.city else '') + ' | آزادگذر'
    return metadata(title, description, canonical, entity, section=section, image=cover or logo, updated=business.updated_at)


def brand_metadata(request, slug):
    brand = get_object_or_404(Brand.objects.filter(is_active=True), slug=slug)
    name = text(brand.name_fa or brand.name, 100)
    canonical = '/brands/' + quote(brand.slug, safe='')
    logo = image_url(request, brand.logo) or public_url(brand.logo_url)
    entity = {'@context': CONTEXT, '@type': 'Brand', '@id': canonical + '#brand', 'name': name, 'url': canonical}
    if brand.name != name:
        entity['alternateName'] = text(brand.name, 100)
    if logo:
        entity['logo'] = logo
    description = f'معرفی مدل‌ها و آگهی‌های خودروهای {name}' + (f'؛ کشور سازنده {text(brand.country, 80)}' if brand.country else '') + '. مشاهده خودروهای این برند در آزادگذر.'
    return metadata(f'خرید و فروش خودروهای {name} | آزادگذر', description, canonical, entity, section=('برندهای خودرو', '/brands'),
                    image=image_url(request, brand.banner) or logo, updated=brand.updated_at, page_type='CollectionPage')


def auction_metadata(request, pk):
    from apps.catalog.auctions import public_auctions, auction_status
    auction = get_object_or_404(public_auctions().defer('listing__description', 'listing__rejection_reason'), pk=pk)
    listing, now = auction.listing, timezone.now()
    canonical = f'/auctions/{auction.pk}'
    name = text(' '.join(filter(None, [listing.brand_name, listing.model_name, listing.trim_name, str(listing.production_year)])), 180)
    status = auction_status(auction, now)
    if status == 'unpublished':
        raise Http404
    state = {'upcoming': 'در انتظار شروع', 'active': 'در حال برگزاری', 'ended': 'پایان‌یافته'}[status]
    images = pictures(request, listing)
    description = f'مزایده {name}؛ {state}؛ قیمت پایه {auction.start_price:,} تومان؛ گام افزایش {auction.min_increment:,} تومان. مشاهده زمان‌بندی و پیشنهادهای ثبت‌شده در آزادگذر.'
    # Starting prices and bids are not a purchase price, and deposits are not event tickets.
    car = car_entity(listing, canonical, images, name=name)
    entity = {'@context': CONTEXT, '@type': 'Event', '@id': canonical + '#auction', 'url': canonical,
              'name': f'مزایده {name}؛ {state}', 'description': description, 'startDate': auction.starts_at.isoformat(), 'endDate': auction.ends_at.isoformat(),
              'eventAttendanceMode': CONTEXT + '/OnlineEventAttendanceMode', 'location': {'@type': 'VirtualLocation', 'url': canonical}, 'about': car}
    if images:
        entity['image'] = images
    return metadata(f'مزایده {name}؛ {state} | آزادگذر', description, canonical, entity, section=('مزایده خودرو', '/auctions'),
                    image=images[0] if images else '', updated=auction.updated_at)


def marketplace_seo(request, path):
    match = re.fullmatch(r'/(cars|galleries|agencies|dealerships|brands|auctions)/([^/]+)/?', path)
    if not match:
        raise Http404
    area, identifier = match[1], unquote(match[2])
    if area in ('cars', 'auctions'):
        if not re.fullmatch(r'[0-9]{1,19}', identifier) or not 1 <= int(identifier) <= 2**63 - 1:
            raise Http404
        return (listing_metadata if area == 'cars' else auction_metadata)(request, int(identifier))
    if area == 'brands':
        return brand_metadata(request, identifier)
    return business_metadata(request, identifier, BusinessProfile.Kind.GALLERY if area == 'galleries' else BusinessProfile.Kind.AGENCY)
