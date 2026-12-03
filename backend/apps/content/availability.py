"""Indexed existence checks for public documents, without fetching metadata or bodies."""
import re
from urllib.parse import unquote

from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.businesses.models import BusinessProfile
from apps.catalog.models import Brand, VehicleListing
from apps.catalog.visibility import public_listing_q
from .models import Article, EducationalVideo
from .publication import public_content_q


def public_document_exists(path):
    match = re.fullmatch(r'/(cars|galleries|agencies|dealerships|brands|auctions|magazine|blog|videos)/([^/]+)/?', path)
    if not match:
        return False
    area, identifier = match[1], unquote(match[2])
    if area in ('cars', 'auctions'):
        if not re.fullmatch(r'[0-9]{1,19}', identifier) or not 1 <= int(identifier) <= 2**63 - 1:
            return False
        if area == 'cars':
            return VehicleListing.objects.filter(public_listing_q(), pk=int(identifier)).exists()
        from apps.catalog.auctions import public_auctions
        return public_auctions().filter(pk=int(identifier)).exists()
    if area in ('galleries', 'agencies', 'dealerships'):
        kind = 'gallery' if area == 'galleries' else 'agency'
        return BusinessProfile.objects.filter(slug=identifier, kind=kind, verification_status='verified').exists()
    if area == 'brands':
        return Brand.objects.filter(slug=identifier, is_active=True).exists()
    model = EducationalVideo if area == 'videos' else Article
    return model.objects.filter(public_content_q(), slug=identifier).exists()


class PublicDocumentAvailability(APIView):
    permission_classes = (AllowAny,)

    def get(self, request):
        path = request.query_params.get('path', '')
        if len(path) > 1000 or not public_document_exists(path):
            return Response({'available': False}, status=404)
        return Response({'available': True})

    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        response['Cache-Control'] = 'no-store'
        response['X-Robots-Tag'] = 'noindex'
        return response
