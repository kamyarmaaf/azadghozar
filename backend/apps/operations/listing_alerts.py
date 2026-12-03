"""Private alert CRUD and durable, bounded matching for new publications."""
import logging
from celery import shared_task
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q, Max
from rest_framework import serializers, status, viewsets
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from apps.catalog.models import Brand, VehicleModel, VehicleListing
from .models import ListingAlert, ListingAlertPublication, Notification

logger = logging.getLogger(__name__)
FILTERS = ('brand_name', 'model_name', 'city', 'plate_type', 'min_price', 'max_price', 'min_year', 'max_mileage')


class MoneyField(serializers.IntegerField):
    def to_representation(self, value):
        return str(value)


class AlertSerializer(serializers.ModelSerializer):
    min_price = MoneyField(min_value=0, max_value=10**18, required=False, allow_null=True)
    max_price = MoneyField(min_value=1, max_value=10**18, required=False, allow_null=True)
    min_year = serializers.IntegerField(min_value=1886, max_value=2100, required=False, allow_null=True)
    max_mileage = serializers.IntegerField(min_value=0, max_value=10_000_000, required=False, allow_null=True)
    plate_type = serializers.ChoiceField(choices=['', *VehicleListing.PlateType.values], required=False)
    client_request_id = serializers.UUIDField(write_only=True, required=False)

    class Meta:
        model = ListingAlert
        fields = ('id', 'client_request_id', 'name', 'enabled', *FILTERS, 'created_at', 'updated_at')
        read_only_fields = ('id', 'created_at', 'updated_at')
        validators = []  # Request replay is checked atomically in create().

    def validate(self, attrs):
        if self.instance is None and not attrs.get('client_request_id'):
            raise serializers.ValidationError({'client_request_id': 'شناسه درخواست لازم است.'})
        for key in ('name', 'brand_name', 'model_name', 'city'):
            if key in attrs:
                attrs[key] = ' '.join(attrs[key].replace('ي', 'ی').replace('ك', 'ک').split())
        if self.instance and 'client_request_id' in attrs:
            raise serializers.ValidationError({'client_request_id': 'شناسه درخواست قابل تغییر نیست.'})
        values = {key: attrs.get(key, getattr(self.instance, key, None)) for key in FILTERS}
        if not any(value is not None and value != '' for value in values.values()):
            raise serializers.ValidationError('حداقل یک شرط برای هشدار انتخاب کنید.')
        if values['min_price'] is not None and values['max_price'] is not None and values['min_price'] > values['max_price']:
            raise serializers.ValidationError({'max_price': 'سقف قیمت باید برابر یا بیشتر از کف قیمت باشد.'})
        return attrs


class AlertPagination(PageNumberPagination):
    page_size = 10


class ListingAlertViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated]
    serializer_class = AlertSerializer
    pagination_class = AlertPagination
    http_method_names = ['get', 'post', 'patch', 'delete', 'head', 'options']

    def get_queryset(self):
        return ListingAlert.objects.filter(user=self.request.user)

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        get_user_model().objects.select_for_update().get(pk=request.user.pk)
        data = serializer.validated_data
        prior = self.get_queryset().filter(client_request_id=data['client_request_id']).first()
        if prior:
            same = all(getattr(prior, key) == value for key, value in data.items())
            if not same:
                return Response({'detail': 'این شناسه برای هشدار دیگری استفاده شده است.'}, status=409)
            return Response(self.get_serializer(prior).data)
        if self.get_queryset().count() >= 20:
            return Response({'detail': 'حداکثر ۲۰ هشدار می‌توانید ذخیره کنید.'}, status=400)
        serializer.save(user=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)


def matching_alerts(publication):
    from types import SimpleNamespace
    listing = SimpleNamespace(**publication.snapshot)
    aliases = {listing.brand_name}
    for brand in Brand.objects.filter(Q(name__iexact=listing.brand_name) | Q(name_fa__iexact=listing.brand_name)):
        aliases.update([brand.name, brand.name_fa])
    brand_match = Q(brand_name='')
    for alias in aliases - {''}:
        brand_match |= Q(brand_name__iexact=alias)
    # Model/city are user text. Query values never become SQL or regular expressions.
    alerts = ListingAlert.objects.filter(
        enabled=True, user__is_active=True, id__lte=publication.upper_alert_id,
        created_at__lte=publication.created_at, updated_at__lte=publication.created_at,
    ).exclude(user_id=listing.owner_id).filter(brand_match)
    # A stored fragment must occur within the listing model, not vice versa.
    from django.db.models import CharField, Value, F
    from django.db.models.functions import Lower, StrIndex
    model_aliases = {listing.model_name}
    for model in VehicleModel.objects.filter(Q(name__iexact=listing.model_name) | Q(name_fa__iexact=listing.model_name))[:100]:
        model_aliases.update([model.name, model.name_fa])
    model_match = Q(model_name='')
    for index, alias in enumerate(sorted(model_aliases - {''})):
        position = f'model_position_{index}'
        alerts = alerts.alias(**{position: StrIndex(Lower(Value(alias, output_field=CharField())), Lower(F('model_name')))})
        model_match |= Q(**{position + '__gt': 0})
    alerts = alerts.filter(model_match)
    alerts = alerts.filter(Q(city='') | Q(city__iexact=listing.city), Q(plate_type='') | Q(plate_type=listing.plate_type))
    alerts = alerts.filter(Q(min_year__isnull=True) | Q(min_year__lte=listing.production_year), Q(max_mileage__isnull=True) | Q(max_mileage__gte=listing.mileage))
    if listing.price is None or listing.price_type == VehicleListing.PriceType.CONTACT:
        return alerts.filter(min_price__isnull=True, max_price__isnull=True)
    return alerts.filter(Q(min_price__isnull=True) | Q(min_price__lte=listing.price), Q(max_price__isnull=True) | Q(max_price__gte=listing.price))


def process_alert_batch(publication_id, batch_size=500):
    with transaction.atomic():
        publication = ListingAlertPublication.objects.select_for_update().select_related('listing').get(pk=publication_id)
        if publication.completed:
            return True
        from types import SimpleNamespace
        listing = SimpleNamespace(**publication.snapshot) if publication.snapshot else None
        if publication.listing.status != VehicleListing.Status.ACTIVE or listing is None:
            publication.completed = True
        else:
            recipients = list(matching_alerts(publication).filter(user_id__gt=publication.last_user_id).order_by('user_id').values_list('user_id', flat=True).distinct()[:batch_size])
            if not recipients:
                publication.completed = True
            else:
                price = f'{listing.price:,} تومان' if listing.price is not None and listing.price_type != 'contact' else 'تماس برای قیمت'
                Notification.objects.bulk_create([
                    Notification(user_id=user_id, listing_publication=publication,
                        title=f'خودروی مطابق هشدار شما: {listing.brand_name} {listing.model_name}'[:250],
                        body=f'آگهی جدید {listing.brand_name} {listing.model_name} مدل {listing.production_year} در {listing.city} منتشر شد.\nقیمت هنگام انتشار: {price}\nبرای دیدن آخرین اطلاعات، آگهی را باز کنید.')
                    for user_id in recipients
                ])
                publication.last_user_id = recipients[-1]
        publication.save(update_fields=['completed', 'last_user_id'])
        return publication.completed


@shared_task(queue='listing_alerts', acks_late=True, reject_on_worker_lost=True, autoretry_for=(Exception,), retry_backoff=True, retry_kwargs={'max_retries': 3})
def deliver_listing_alerts(publication_id):
    if not ListingAlertPublication.objects.filter(pk=publication_id).exists():
        return
    while not process_alert_batch(publication_id):
        pass


def enqueue_publication(publication_id):
    from django.conf import settings
    if not settings.CELERY_ENABLED:
        return
    try:
        with deliver_listing_alerts.app.connection_for_write(connect_timeout=1) as connection:
            deliver_listing_alerts.app.send_task(deliver_listing_alerts.name, args=[publication_id], queue='listing_alerts', connection=connection, retry=False)
    except Exception:
        logger.warning('Listing alert publication %s remains queued for recovery', publication_id)


@shared_task(queue='listing_alerts')
def recover_listing_alerts():
    for pk in ListingAlertPublication.objects.filter(completed=False).order_by('pk').values_list('pk', flat=True)[:100]:
        enqueue_publication(pk)


def record_publication(listing):
    publication, created = ListingAlertPublication.objects.get_or_create(listing=listing, defaults={
        'upper_alert_id': ListingAlert.objects.aggregate(value=Max('id'))['value'] or 0,
        'snapshot': {key: getattr(listing, key) for key in ('owner_id', 'brand_name', 'model_name', 'city', 'plate_type', 'production_year', 'mileage', 'price', 'price_type')},
    })
    if created:
        transaction.on_commit(lambda: enqueue_publication(publication.pk))
