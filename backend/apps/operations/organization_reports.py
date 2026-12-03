"""Aggregated reports and bounded CSV exports for the existing organization scope."""
import csv
import re
from datetime import date, datetime
from django.db.models import Count, Q
from django.db.models.functions import TruncDate
from django.http import StreamingHttpResponse
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.pagination import PageNumberPagination
from rest_framework.response import Response
from apps.businesses.models import BusinessProfile
from apps.catalog.models import VehicleListing
from .models import OrganizationCase, OrganizationPermit
from .views import IsOrganization
from .reports import ReportInput, report_window, TEHRAN

RESOURCES = {
    'cases': (OrganizationCase, 'created_at', 'status', 'پرونده‌ها', [('id', 'شناسه پرونده', 'number'), ('listing_id', 'شناسه آگهی', 'number'), ('status', 'وضعیت', 'choice'), ('created_at', 'ثبت (تهران، میلادی)', 'datetime'), ('updated_at', 'آخرین تغییر (تهران، میلادی)', 'datetime')]),
    'permits': (OrganizationPermit, 'updated_at', 'status', 'دفتر بررسی داخلی مجوزها', [('id', 'شناسه ردیف', 'number'), ('business__name', 'نام مجموعه', 'text'), ('reference', 'مرجع ثبت داخلی', 'text'), ('issuer', 'مرجع مدرک', 'text'), ('status', 'نتیجه بررسی داخلی', 'choice'), ('expires_on', 'تاریخ اعتبار (میلادی)', 'date'), ('updated_at', 'آخرین تغییر (تهران، میلادی)', 'datetime')]),
    'listings': (VehicleListing, 'created_at', 'status', 'آگهی‌ها', [('id', 'شناسه آگهی', 'number'), ('brand_name', 'برند', 'text'), ('model_name', 'مدل', 'text'), ('city', 'شهر', 'text'), ('plate_type', 'نوع پلاک', 'choice'), ('status', 'وضعیت', 'choice'), ('created_at', 'ثبت (تهران، میلادی)', 'datetime')]),
    'businesses': (BusinessProfile, 'created_at', 'verification_status', 'مجموعه‌ها', [('id', 'شناسه مجموعه', 'number'), ('name', 'نام مجموعه', 'text'), ('kind', 'نوع مجموعه', 'choice'), ('city', 'شهر', 'text'), ('verification_status', 'وضعیت بررسی', 'choice'), ('created_at', 'ثبت (تهران، میلادی)', 'datetime')]),
}
EXPORT_LIMIT = 100000


class OrganizationReportInput(ReportInput):
    dataset = serializers.ChoiceField(choices=list(RESOURCES), default='cases')
    state = serializers.CharField(max_length=24, required=False, allow_blank=True, default='')

    def validate(self, attrs):
        model, field, status_field, title, columns = RESOURCES[attrs['dataset']]
        if attrs['state'] and attrs['state'] not in dict(model._meta.get_field(status_field).choices):
            raise serializers.ValidationError({'state': 'وضعیت با نوع گزارش هماهنگ نیست.'})
        return attrs


def report_query(data):
    model, field, status_field, title, columns = RESOURCES[data['dataset']]
    first, start, end = report_window(data['days'])
    query = model.objects.filter(**{field+'__gte': start, field+'__lt': end})
    if data['state']:
        query = query.filter(**{status_field: data['state']})
    return query.order_by('-pk'), model, status_field, title, columns, start, end


def column_metadata(model, columns):
    return [{'key': key, 'label': label, 'type': kind,
             **({'choices': dict(model._meta.get_field(key).choices)} if kind == 'choice' else {})}
            for key, label, kind in columns]


class OrganizationReportPages(PageNumberPagination):
    page_size = 25


@api_view(['GET'])
@permission_classes([IsOrganization])
def organization_report_rows(request):
    form = OrganizationReportInput(data=request.query_params); form.is_valid(raise_exception=True)
    query, model, status_field, title, columns, start, end = report_query(form.validated_data)
    pager = OrganizationReportPages()
    rows = query.values(*[column[0] for column in columns])
    response = pager.get_paginated_response(pager.paginate_queryset(rows, request))
    response.data.update(title=title, columns=column_metadata(model, columns),
                         states=dict(model._meta.get_field(status_field).choices), since=start, generated_at=end, export_limit=EXPORT_LIMIT)
    response['Cache-Control'] = 'private, no-store'
    return response


@api_view(['GET'])
@permission_classes([IsOrganization])
def organization_report_summary(request):
    form = ReportInput(data=request.query_params); form.is_valid(raise_exception=True)
    first, start, end = report_window(form.validated_data['days'])
    groups = {}
    for name, (model, field, status_field, title, columns) in RESOURCES.items():
        rows = model.objects.filter(**{field+'__gte': start, field+'__lt': end}).values(status_field).annotate(count=Count('pk')).order_by()
        groups[name] = {row[status_field]: row['count'] for row in rows}
    created = dict(OrganizationCase.objects.filter(created_at__gte=start, created_at__lt=end).annotate(day=TruncDate('created_at', tzinfo=TEHRAN))
                   .values('day').annotate(count=Count('pk')).order_by().values_list('day', 'count'))
    from datetime import timedelta
    daily = [{'date': (first+timedelta(days=offset)).isoformat(), 'cases': created.get(first+timedelta(days=offset), 0)} for offset in range(form.validated_data['days'])]
    response = Response({'since': start, 'generated_at': end, 'time_zone': 'Asia/Tehran', 'groups': groups,
        'totals': {key: sum(value.values()) for key, value in groups.items()}, 'days': daily})
    response['Cache-Control'] = 'private, no-store'
    return response


def csv_safe(value):
    value = '' if value is None else str(value)
    # Quoting CSV alone does not prevent spreadsheet formula execution.
    return "'" + value if re.match(r'^[\s\x00-\x1f]*[=+@-]', value) else value


class CsvBuffer:
    def write(self, value):
        return value


@api_view(['GET'])
@permission_classes([IsOrganization])
def organization_report_export(request):
    form = OrganizationReportInput(data=request.query_params); form.is_valid(raise_exception=True)
    data = form.validated_data
    query, model, status_field, title, columns, start, end = report_query(data)
    if query.count() > EXPORT_LIMIT:
        return Response({'detail': 'خروجی بیش از ۱۰۰هزار ردیف است؛ بازه یا وضعیت را محدود کنید.'}, status=413)
    metadata = column_metadata(model, columns)
    def stream():
        writer = csv.writer(CsvBuffer())
        yield '\ufeff'
        yield writer.writerow([column['label'] for column in metadata])
        for row in query.values_list(*[column['key'] for column in metadata])[:EXPORT_LIMIT].iterator(chunk_size=500):
            values = []
            for column, value in zip(metadata, row):
                if column['type'] == 'choice':
                    value = column['choices'].get(value, value)
                elif isinstance(value, datetime):
                    value = timezone.localtime(value, TEHRAN).strftime('%Y-%m-%d %H:%M')
                elif isinstance(value, date):
                    value = value.isoformat()
                values.append(csv_safe(value))
            yield writer.writerow(values)
    response = StreamingHttpResponse(stream(), content_type='text/csv; charset=utf-8')
    response['Content-Disposition'] = f'attachment; filename="azadgozar-org-{data["dataset"]}-{data["days"]}.csv"'
    response['Cache-Control'] = 'private, no-store'
    response['X-Content-Type-Options'] = 'nosniff'
    return response
