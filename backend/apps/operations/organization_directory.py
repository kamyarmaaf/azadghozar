"""Validated filters over the organization's existing minimal directory scope."""
import unicodedata
from django.db.models import Q, F, Case, When, CharField, DateField
from django.utils import timezone
from rest_framework import serializers
from apps.businesses.models import BusinessProfile
from apps.catalog.models import VehicleListing


class DirectoryInput(serializers.Serializer):
    q = serializers.CharField(max_length=100, allow_blank=True, required=False)
    city = serializers.CharField(max_length=100, allow_blank=True, required=False)


class BusinessInput(DirectoryInput):
    business_kind = serializers.ChoiceField(choices=BusinessProfile.Kind.choices, allow_blank=True, required=False)
    verification_status = serializers.ChoiceField(choices=BusinessProfile.VerificationStatus.choices, allow_blank=True, required=False)
    license_state = serializers.ChoiceField(choices=['expired', 'current', 'undated'], allow_blank=True, required=False)
    ordering = serializers.ChoiceField(choices=['newest', 'oldest', 'name'], default='newest')


class ListingInput(DirectoryInput):
    free_zone = serializers.CharField(max_length=100, allow_blank=True, required=False)
    plate_type = serializers.ChoiceField(choices=VehicleListing.PlateType.choices, allow_blank=True, required=False)
    price_min = serializers.IntegerField(min_value=0, max_value=9223372036854775807, required=False)
    price_max = serializers.IntegerField(min_value=0, max_value=9223372036854775807, required=False)
    year_min = serializers.IntegerField(min_value=1000, max_value=2200, required=False)
    year_max = serializers.IntegerField(min_value=1000, max_value=2200, required=False)
    ordering = serializers.ChoiceField(choices=['newest', 'oldest', 'cheapest', 'priciest', 'newest-year'], default='newest')

    def validate(self, attrs):
        for field in ['price', 'year']:
            low, high = attrs.get(field+'_min'), attrs.get(field+'_max')
            if low is not None and high is not None and low > high:
                raise serializers.ValidationError({field+'_max': 'حداکثر باید بزرگ‌تر یا مساوی حداقل باشد.'})
        return attrs


def search(queryset, query, fields):
    query = ''.join(str(unicodedata.decimal(c)) if c.isdecimal() else c for c in query)
    for term in query.split()[:8]:
        match = Q()
        for field in fields:
            match |= Q(**{field+'__icontains': term})
        if term.isdecimal() and len(term) <= 18:
            match |= Q(pk=int(term))
        queryset = queryset.filter(match)
    return queryset


def businesses(params):
    form = BusinessInput(data=params); form.is_valid(raise_exception=True); data = form.validated_data
    # Agencies store import-permit fields; galleries store trade-license fields.
    # Expose the same limited directory keys for the applicable document type.
    query = BusinessProfile.objects.annotate(
        directory_number=Case(When(kind='agency', then=F('import_license_number')), default=F('license_number'), output_field=CharField()),
        directory_issuer=Case(When(kind='agency', then=F('import_license_issuer')), default=F('license_issuer'), output_field=CharField()),
        directory_expiry=Case(When(kind='agency', then=F('import_license_expires_at')), default=F('license_expires_at'), output_field=DateField()),
    )
    query = search(query, data.get('q', ''), ['name', 'city', 'province', 'directory_number'])
    for param, field in [('city', 'city__icontains'), ('business_kind', 'kind'), ('verification_status', 'verification_status')]:
        if data.get(param): query = query.filter(**{field: data[param]})
    state = data.get('license_state')
    if state == 'expired': query = query.filter(directory_expiry__lt=timezone.localdate())
    elif state == 'current': query = query.filter(directory_expiry__gte=timezone.localdate())
    elif state == 'undated': query = query.filter(directory_expiry__isnull=True)
    ordering = {'newest': ['-pk'], 'oldest': ['pk'], 'name': ['name', '-pk']}[data['ordering']]
    return query.order_by(*ordering).values('id', 'name', 'kind', 'city', 'province', 'verification_status').annotate(
        license_number=F('directory_number'), license_issuer=F('directory_issuer'), license_expires_at=F('directory_expiry'))


def listings(params):
    form = ListingInput(data=params); form.is_valid(raise_exception=True); data = form.validated_data
    # Keep the current active-listing scope; filters cannot expose other statuses.
    query = search(VehicleListing.objects.filter(status='active'), data.get('q', ''), ['brand_name', 'model_name', 'city', 'free_zone'])
    for param, field in [('city', 'city__icontains'), ('free_zone', 'free_zone__icontains'), ('plate_type', 'plate_type'),
            ('price_min', 'price__gte'), ('price_max', 'price__lte'), ('year_min', 'production_year__gte'), ('year_max', 'production_year__lte')]:
        if data.get(param) is not None and data.get(param) != '': query = query.filter(**{field: data[param]})
    ordering = {'newest': ['-pk'], 'oldest': ['pk'], 'cheapest': [F('price').asc(nulls_last=True), '-pk'],
        'priciest': [F('price').desc(nulls_last=True), '-pk'], 'newest-year': ['-production_year', '-pk']}[data['ordering']]
    return query.order_by(*ordering).values('id', 'brand_name', 'model_name', 'city', 'free_zone', 'plate_type', 'production_year', 'price', 'status')
