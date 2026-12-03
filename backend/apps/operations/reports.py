from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo
from django.db.models import Count, Q
from django.db.models.functions import TruncDate
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.pagination import CursorPagination
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from apps.accounts.models import User
from apps.catalog.models import VehicleListing
from apps.service_requests.models import ServiceRequest
from .models import AdminAuditEvent, ListingActivity
from .audit import AREAS, ACTIONS

TEHRAN = ZoneInfo('Asia/Tehran')


class ReportInput(serializers.Serializer):
    days = serializers.IntegerField(min_value=1, max_value=90, default=30)


def report_window(days, now=None):
    now = now or timezone.now()
    today = now.astimezone(TEHRAN).date()
    first = today - timedelta(days=days-1)
    return first, datetime.combine(first, time.min, tzinfo=TEHRAN), now


def today_activity(now=None):
    first, start, end = report_window(1, now)
    return ListingActivity.objects.filter(created_at__gte=start, created_at__lt=end).aggregate(
        listing_views_today=Count('pk', filter=Q(kind='view')),
        listing_contacts_today=Count('pk', filter=Q(kind='contact')),
    )


def audit_item(event):
    return {'id': event.pk, 'actor_id': event.actor_id, 'actor_label': event.actor_label,
            'area': event.area, 'area_label': AREAS.get(event.area, AREAS['other']),
            'action': event.action, 'action_label': ACTIONS.get(event.action, 'ویرایش'),
            'target_type': event.target_type, 'target_id': event.target_id, 'source': event.source,
            'method': event.method, 'http_status': event.http_status, 'created_at': event.created_at}


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_reports(request):
    form = ReportInput(data=request.query_params); form.is_valid(raise_exception=True)
    days = form.validated_data['days']
    first, start, end = report_window(days)
    activity = ListingActivity.objects.filter(created_at__gte=start, created_at__lt=end)
    visits = {row['day']: row for row in activity.annotate(day=TruncDate('created_at', tzinfo=TEHRAN)).values('day').annotate(
        views=Count('pk', filter=Q(kind='view')), contacts=Count('pk', filter=Q(kind='contact')),
    ).order_by('day')}
    def counts(model, field):
        return dict(model.objects.filter(**{field+'__gte': start, field+'__lt': end}).annotate(day=TruncDate(field, tzinfo=TEHRAN))
                    .values('day').annotate(count=Count('pk')).order_by('day').values_list('day', 'count'))
    users = counts(User, 'date_joined')
    listings = counts(VehicleListing, 'created_at')
    services = counts(ServiceRequest, 'created_at')
    daily = []
    for offset in range(days):
        day = first + timedelta(days=offset)
        daily.append({'date': day.isoformat(), 'views': visits.get(day, {}).get('views', 0),
                      'contacts': visits.get(day, {}).get('contacts', 0), 'users': users.get(day, 0),
                      'listings': listings.get(day, 0), 'services': services.get(day, 0)})
    top = list(activity.filter(listing_id__isnull=False, kind='view').values('listing_id', 'listing__brand_name', 'listing__model_name')
               .annotate(views=Count('pk')).order_by('-views', '-listing_id')[:10])
    statuses = dict(VehicleListing.objects.values('status').annotate(count=Count('pk')).values_list('status', 'count'))
    response = Response({'since': start, 'generated_at': end, 'time_zone': 'Asia/Tehran', 'days': daily,
        'totals': {key: sum(day[key] for day in daily) for key in ('views', 'contacts', 'users', 'listings', 'services')},
        'listing_statuses': statuses,
        'top_listings': [{'id': row['listing_id'], 'title': f"{row['listing__brand_name']} {row['listing__model_name']}", 'views': row['views']} for row in top]})
    response['Cache-Control'] = 'private, no-store'
    return response


class AuditPagination(CursorPagination):
    page_size = 25
    ordering = '-id'


class AuditInput(ReportInput):
    days = serializers.IntegerField(min_value=0, max_value=3650, default=30)
    actor = serializers.IntegerField(min_value=1, max_value=9223372036854775807, required=False)
    area = serializers.ChoiceField(choices=list(AREAS), required=False)


@api_view(['GET'])
@permission_classes([IsAdminUser])
def admin_audit(request):
    form = AuditInput(data=request.query_params); form.is_valid(raise_exception=True)
    data = form.validated_data
    queryset = AdminAuditEvent.objects.filter(created_at__lt=timezone.now())
    if data['days']:
        first, start, end = report_window(data['days'])
        queryset = queryset.filter(created_at__gte=start)
    if 'actor' in data:
        queryset = queryset.filter(actor_id=data['actor'])
    if 'area' in data:
        queryset = queryset.filter(area=data['area'])
    pager = AuditPagination()
    response = pager.get_paginated_response([audit_item(event) for event in pager.paginate_queryset(queryset, request)])
    response['Cache-Control'] = 'private, no-store'
    return response
