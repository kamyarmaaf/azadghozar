"""Guest reports require phone OTP and a scoped, expiring private capability."""
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import patch
from uuid import uuid4

import pytest
from django.core import signing
from django.core.files.base import ContentFile
from django.utils import timezone

from apps.accounts.models import AuthSession, OtpChallenge, User
from apps.accounts.services.otp import LOGIN_PURPOSE, SERVICE_REPORT_PURPOSE, request_otp
from apps.service_requests.guest_reports import REPORT_ACCESS_SECONDS, REPORT_TOKEN_SALT
from apps.service_requests.models import ServiceRequest, ServiceReportAttachment

pytestmark = pytest.mark.django_db
ROOT = '/api/v1/service-requests/'


@pytest.fixture
def guest_report(settings, api_client, otp_outbox, tmp_path):
    settings.CELERY_ENABLED = True  # otp_outbox captures every queued send.
    settings.SMART_VEHICLE_PRIVATE_ROOT = tmp_path / 'private'
    item = ServiceRequest.objects.create(service_type='inspection', contact_name='متقاضی مهمان', contact_phone='+989121112233',
        vehicle_type='خودروی آزمایشی', status='completed', expert_note='گزارش خصوصی کارشناس\nنتیجه نهایی بررسی', completed_at=timezone.now())
    file = ServiceReportAttachment(service_request=item, original_name='گزارش.pdf', content_type='application/pdf', size=28)
    file.file.save('report.pdf', ContentFile(b'%PDF-1.4\nsynthetic-private-report'), save=True)
    return SimpleNamespace(item=item, file=file, client=api_client, outbox=otp_outbox)


def identity(item):
    return {'request_id': str(item.public_id), 'contact_phone': '۰۹۱۲۱۱۱۲۲۳۳'}


def issue(data):
    sent = data.client.post(ROOT+'guest-report/request-otp/', identity(data.item), format='json')
    assert sent.status_code == 200, sent.data
    code = data.outbox.latest_code(SERVICE_REPORT_PURPOSE)
    verified = data.client.post(ROOT+'guest-report/verify/', {**identity(data.item), 'otp': code}, format='json')
    assert verified.status_code == 200, verified.data
    return verified.data['report_token'], code, verified.data


def headers(token):
    return {'HTTP_AUTHORIZATION': f'ServiceReport {token}'}


def path(item, suffix=''):
    return ROOT+f'guest-report/{item.public_id}/'+suffix


def test_tracking_never_discloses_private_report_or_attachment_metadata(guest_report):
    data = guest_report
    response = data.client.post(ROOT+'track/', {'tracking_code': str(data.item.public_id)[:8], 'contact_phone': data.item.contact_phone}, format='json')
    assert response.status_code == 200
    assert response.data['report_available'] and response.data['guest_report_allowed']
    assert not {'expert_note', 'report_attachments', 'report_token'} & response.data.keys()
    assert 'گزارش خصوصی' not in str(response.data)
    for suffix in ['', 'download/', f'attachments/{data.file.pk}/']:
        denied = data.client.get(path(data.item, suffix))
        assert denied.status_code == 401
        assert denied['Cache-Control'] == 'private, no-store'


def test_verified_guest_gets_only_own_final_report_text_and_private_attachments(guest_report):
    data = guest_report
    users, sessions = User.objects.count(), AuthSession.objects.count()
    token, code, grant = issue(data)
    assert grant['expires_in'] == REPORT_ACCESS_SECONDS
    assert not {'access', 'refresh', 'contact_phone'} & grant.keys()
    report = grant['report']
    assert report['id'] == str(data.item.public_id) and report['expert_note'] == data.item.expert_note
    assert set(report['report_attachments'][0]) == {'id', 'original_name', 'content_type', 'size', 'created_at'}
    assert data.file.file.name not in str(report)
    payload = signing.loads(token, salt=REPORT_TOKEN_SALT)
    assert payload['phone'] != data.item.contact_phone
    assert User.objects.count() == users and AuthSession.objects.count() == sessions
    read = data.client.get(path(data.item), **headers(token))
    assert read.status_code == 200 and read.data == report
    text = data.client.get(path(data.item, 'download/'), **headers(token))
    assert text.status_code == 200
    assert data.item.expert_note in text.content.decode('utf-8-sig')
    assert 'attachment;' in text['Content-Disposition'] and text['Content-Type'].startswith('text/plain')
    file = data.client.get(path(data.item, f'attachments/{data.file.pk}/'), **headers(token))
    assert file.status_code == 200 and b''.join(file.streaming_content).startswith(b'%PDF-1.4')
    for response in [read, text, file]:
        assert response['Cache-Control'] == 'private, no-store'
        assert response['X-Content-Type-Options'] == 'nosniff'
        assert response['Referrer-Policy'] == 'no-referrer'
    replay = data.client.post(ROOT+'guest-report/verify/', {**identity(data.item), 'otp': code}, format='json')
    assert replay.status_code == 400
    # Signed capabilities are never accepted from a URL, even for the right report.
    assert data.client.get(path(data.item), {'token': token}).status_code == 401


@pytest.mark.parametrize('reason', ['wrong-phone', 'short-code', 'pending', 'account-owner', 'no-report'])
def test_otp_is_not_sent_for_ineligible_or_ambiguous_identity(guest_report, reason):
    data = guest_report
    payload = identity(data.item)
    if reason == 'wrong-phone': payload['contact_phone'] = '09121112234'
    elif reason == 'short-code': payload['request_id'] = str(data.item.public_id)[:8]
    elif reason == 'pending': ServiceRequest.objects.filter(pk=data.item.pk).update(status='in_progress')
    elif reason == 'account-owner': ServiceRequest.objects.filter(pk=data.item.pk).update(requester=User.objects.create(username='linked-owner'))
    else:
        ServiceRequest.objects.filter(pk=data.item.pk).update(expert_note='', admin_note='')
        data.file.delete()
    response = data.client.post(ROOT+'guest-report/request-otp/', payload, format='json')
    assert response.status_code in [400, 404]
    assert not data.outbox.messages
    assert not OtpChallenge.objects.filter(purpose=SERVICE_REPORT_PURPOSE).exists()


def test_wrong_otp_attempts_persist_and_exhaustion_blocks_even_the_correct_code(guest_report, settings):
    data = guest_report
    settings.OTP_MAX_VERIFY_ATTEMPTS = 3
    assert data.client.post(ROOT+'guest-report/request-otp/', identity(data.item), format='json').status_code == 200
    code = data.outbox.latest_code(SERVICE_REPORT_PURPOSE)
    wrong = '000000' if code != '000000' else '111111'
    for attempt in range(1, 4):
        failed = data.client.post(ROOT+'guest-report/verify/', {**identity(data.item), 'otp': wrong}, format='json')
        assert failed.status_code == 400
        challenge = OtpChallenge.objects.get(purpose=SERVICE_REPORT_PURPOSE)
        assert challenge.attempts == attempt
    assert challenge.consumed_at is not None
    assert data.client.post(ROOT+'guest-report/verify/', {**identity(data.item), 'otp': code}, format='json').status_code == 400


def test_login_otp_is_separate_and_report_otp_is_bound_to_exact_request(guest_report):
    data = guest_report
    request_otp(phone_number=data.item.contact_phone, purpose=LOGIN_PURPOSE)
    login_code = data.outbox.latest_code(LOGIN_PURPOSE)
    assert data.client.post(ROOT+'guest-report/verify/', {**identity(data.item), 'otp': login_code}, format='json').status_code == 400
    sent = data.client.post(ROOT+'guest-report/request-otp/', identity(data.item), format='json')
    assert sent.status_code == 200
    report_code = data.outbox.latest_code(SERVICE_REPORT_PURPOSE)
    other = ServiceRequest.objects.create(service_type='transfer', contact_name='همان مهمان', contact_phone=data.item.contact_phone,
        vehicle_type='دیگر', status='completed', expert_note='گزارش دیگر')
    mismatch = data.client.post(ROOT+'guest-report/verify/', {**identity(other), 'otp': report_code}, format='json')
    assert mismatch.status_code == 400 and 'report_token' not in mismatch.data


def test_expired_otp_and_resend_cooldown_are_enforced(guest_report):
    data = guest_report
    assert data.client.post(ROOT+'guest-report/request-otp/', identity(data.item), format='json').status_code == 200
    assert data.client.post(ROOT+'guest-report/request-otp/', identity(data.item), format='json').status_code == 400
    assert len(data.outbox.messages) == 1
    code = data.outbox.latest_code(SERVICE_REPORT_PURPOSE)
    OtpChallenge.objects.filter(purpose=SERVICE_REPORT_PURPOSE).update(expires_at=timezone.now()-timedelta(seconds=1))
    assert data.client.post(ROOT+'guest-report/verify/', {**identity(data.item), 'otp': code}, format='json').status_code == 400


@pytest.mark.parametrize('change', ['tampered', 'expired', 'phone', 'revision', 'status', 'account'])
def test_capability_rechecks_expiry_signature_and_current_report_eligibility(guest_report, change):
    data = guest_report
    token, _, _ = issue(data)
    if change == 'tampered': token = token[:-1] + ('x' if token[-1] != 'x' else 'y')
    elif change == 'phone': ServiceRequest.objects.filter(pk=data.item.pk).update(contact_phone='+989121110000')
    elif change == 'revision': ServiceRequest.objects.filter(pk=data.item.pk).update(updated_at=timezone.now()+timedelta(seconds=1))
    elif change == 'status': ServiceRequest.objects.filter(pk=data.item.pk).update(status='in_progress')
    elif change == 'account': ServiceRequest.objects.filter(pk=data.item.pk).update(requester=User.objects.create(username='new-owner'))
    if change == 'expired':
        import time
        with patch('django.core.signing.time.time', return_value=time.time()+REPORT_ACCESS_SECONDS+2):
            response = data.client.get(path(data.item), **headers(token))
    else:
        response = data.client.get(path(data.item), **headers(token))
    assert response.status_code in [401, 404]
    assert 'expert_note' not in response.data
    assert response['Cache-Control'] == 'private, no-store'


def test_other_requests_and_other_attachment_ids_cannot_be_downloaded(guest_report):
    data = guest_report
    token, _, _ = issue(data)
    other = ServiceRequest.objects.create(service_type='inspection', contact_name='شخص دیگر', contact_phone='+989121110000',
        vehicle_type='دیگر', status='completed', expert_note='محرمانهٔ شخص دیگر')
    file = ServiceReportAttachment(service_request=other, original_name='other.pdf', content_type='application/pdf', size=5)
    file.file.save('other.pdf', ContentFile(b'other'), save=True)
    assert data.client.get(path(other), **headers(token)).status_code == 404
    assert data.client.get(path(other, f'attachments/{file.pk}/'), **headers(token)).status_code == 404
    assert data.client.get(path(data.item, f'attachments/{file.pk}/'), **headers(token)).status_code == 404
    assert data.client.get(path(data.item, f'attachments/{uuid4()}/'), **headers(token)).status_code == 404
    assert data.client.get(path(data.item), HTTP_AUTHORIZATION=f'Bearer {token}').status_code == 401


def test_report_change_between_otp_request_and_verification_requires_new_otp(guest_report):
    data = guest_report
    assert data.client.post(ROOT+'guest-report/request-otp/', identity(data.item), format='json').status_code == 200
    code = data.outbox.latest_code(SERVICE_REPORT_PURPOSE)
    ServiceRequest.objects.filter(pk=data.item.pk).update(updated_at=timezone.now()+timedelta(seconds=1))
    response = data.client.post(ROOT+'guest-report/verify/', {**identity(data.item), 'otp': code}, format='json')
    assert response.status_code == 400 and 'report_token' not in response.data


def test_missing_private_file_returns_not_found_without_storage_path(guest_report):
    data = guest_report
    token, _, _ = issue(data)
    data.file.file.delete(save=False)
    response = data.client.get(path(data.item, f'attachments/{data.file.pk}/'), **headers(token))
    assert response.status_code == 404
    assert 'service-reports/' not in str(response.data)


@pytest.mark.parametrize('endpoint,limit', [('request-otp/', 10), ('verify/', 30)])
def test_guest_report_entry_points_are_ip_throttled(guest_report, endpoint, limit):
    data = guest_report
    for _ in range(limit):
        assert data.client.post(ROOT+'guest-report/'+endpoint, {}, format='json').status_code == 400
    response = data.client.post(ROOT+'guest-report/'+endpoint, {}, format='json')
    assert response.status_code == 429 and response['Cache-Control'] == 'private, no-store'
