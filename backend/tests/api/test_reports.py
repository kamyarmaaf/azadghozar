from datetime import datetime, timedelta, timezone as dt_timezone
from unittest.mock import patch
import pytest
from django.contrib.admin.models import LogEntry
from django.contrib.contenttypes.models import ContentType
from django.core.management import call_command
from django.db import IntegrityError
from django.http import HttpResponse
from django.test import RequestFactory
from django.utils import timezone
from apps.catalog.models import VehicleListing
from apps.content.models import FrequentlyAskedQuestion
from apps.operations.models import ListingActivity, AdminAuditEvent
from apps.operations.audit import AdminAuditMiddleware

ROOT = '/api/v1/operations/reports/'


def listing(owner):
    return VehicleListing.objects.create(owner=owner, brand_name='Toyota', model_name='Report', production_year=2024, mileage=0, price_type='contact')


@pytest.mark.django_db
def test_reports_require_staff_and_reject_large_windows(api_client, buyer_user, staff_user):
    assert api_client.get(ROOT+'summary/').status_code == 401
    api_client.force_authenticate(buyer_user)
    assert api_client.get(ROOT+'summary/').status_code == api_client.get(ROOT+'audit/').status_code == 403
    api_client.force_authenticate(staff_user)
    assert api_client.get(ROOT+'summary/?days=91').status_code == 400
    assert api_client.get(ROOT+'audit/?actor=99999999999999999999999999').status_code == 400
    assert api_client.get(ROOT+'summary/').status_code == 200


@pytest.mark.django_db
def test_tehran_day_boundaries_zero_days_and_deleted_listing_history(api_client, buyer_user, staff_user):
    item = listing(buyer_user)
    before = ListingActivity.objects.create(listing=item, kind='view')
    after = ListingActivity.objects.create(listing=item, kind='view')
    contact = ListingActivity.objects.create(listing=item, kind='contact')
    ListingActivity.objects.filter(pk=before.pk).update(created_at=datetime(2026, 11, 21, 20, 29, tzinfo=dt_timezone.utc))
    ListingActivity.objects.filter(pk__in=[after.pk, contact.pk]).update(created_at=datetime(2026, 11, 21, 20, 30, tzinfo=dt_timezone.utc))
    api_client.force_authenticate(staff_user)
    with patch('apps.operations.reports.timezone.now', return_value=datetime(2026, 11, 22, 12, tzinfo=dt_timezone.utc)):
        response = api_client.get(ROOT+'summary/?days=2')
        assert response.status_code == 200
        assert response.data['days'][0]['views'] == 1
        assert response.data['days'][1]['views'] == response.data['days'][1]['contacts'] == 1
        assert response.data['totals']['views'] == 2
        item.delete()
        assert ListingActivity.objects.count() == 3
        assert api_client.get(ROOT+'summary/?days=2').data['totals']['views'] == 2


@pytest.mark.django_db
def test_successful_admin_write_is_audited_without_payload_and_failed_write_not_logged(api_client, staff_user, buyer_user):
    api_client.force_authenticate(staff_user)
    secret = 'PRIVATE-TEXT-password-token-phone'
    response = api_client.post('/api/v1/operations/faqs/', {'question': 'Report FAQ', 'answer': secret}, format='json')
    assert response.status_code == 201, response.data
    event = AdminAuditEvent.objects.get()
    assert event.actor_id == staff_user.pk and event.area == 'content' and event.action == 'create'
    assert event.target_id == str(response.data['id'])
    assert secret not in str(api_client.get(ROOT+'audit/?days=0').data)
    assert api_client.post('/api/v1/operations/faqs/', {}, format='json').status_code == 400
    api_client.force_authenticate(buyer_user)
    assert api_client.post('/api/v1/operations/faqs/', {'question': 'denied', 'answer': 'secret'}, format='json').status_code == 403
    assert AdminAuditEvent.objects.count() == 1


@pytest.mark.django_db
def test_audit_failure_rolls_back_managed_write(api_client, staff_user):
    api_client.force_authenticate(staff_user)
    api_client.raise_request_exception = False
    with patch('apps.operations.audit.AdminAuditEvent.objects.create', side_effect=IntegrityError('test audit failure')):
        response = api_client.post('/api/v1/operations/faqs/', {'question': 'must rollback', 'answer': 'private'}, format='json')
    assert response.status_code == 500
    assert not FrequentlyAskedQuestion.objects.filter(question='must rollback').exists()


@pytest.mark.django_db
def test_django_bulk_logs_import_once_and_strip_sensitive_text(staff_user):
    content_type = ContentType.objects.get_for_model(FrequentlyAskedQuestion)
    source = [LogEntry(user=staff_user, content_type=content_type, object_id=str(index), object_repr='SECRET-repr', change_message='SECRET-password', action_flag=2) for index in range(2)]
    LogEntry.objects.bulk_create(source)
    call_command('import_admin_audit'); call_command('import_admin_audit')
    assert AdminAuditEvent.objects.count() == 2
    assert 'SECRET' not in str(list(AdminAuditEvent.objects.values()))
    request = RequestFactory().post('/admin/content/frequentlyaskedquestion/')
    request.user = staff_user
    def view(request):
        LogEntry.objects.bulk_create([LogEntry(user=staff_user, content_type=content_type, object_id='42', object_repr='SECRET', action_flag=3)])
        return HttpResponse(status=302)
    assert AdminAuditMiddleware(view)(request).status_code == 302
    assert AdminAuditEvent.objects.count() == 3


@pytest.mark.django_db
def test_audit_cursor_filters_are_bounded_and_staff_deletion_preserves_label(api_client, staff_user, buyer_user):
    now = timezone.now()
    AdminAuditEvent.objects.bulk_create([AdminAuditEvent(actor=staff_user, actor_label='مدیر تست', area='content' if index % 2 else 'listings', action='update', target_type='آزمایش', source='api', created_at=now-timedelta(seconds=index+1)) for index in range(60)])
    api_client.force_authenticate(staff_user)
    first = api_client.get(ROOT+'audit/?days=0').data
    second = api_client.get(first['next']).data
    assert len(first['results']) == len(second['results']) == 25
    assert not {row['id'] for row in first['results']} & {row['id'] for row in second['results']}
    assert all(row['area'] == 'content' for row in api_client.get(ROOT+'audit/?area=content').data['results'])
    assert api_client.get(ROOT+f'audit/?actor={buyer_user.pk}').data['results'] == []
    api_client.force_authenticate(None)
    staff_user.delete()
    assert AdminAuditEvent.objects.count() == 60
    assert AdminAuditEvent.objects.filter(actor__isnull=True, actor_label='مدیر تست').count() == 60
