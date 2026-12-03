import json
from datetime import timedelta
from uuid import uuid4

import pytest
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import AuthSession, OtpChallenge, PrivacyRequest, PrivacyRequestEvent, User
from apps.accounts.privacy_export import DATASETS
from apps.accounts.services.otp import PRIVACY_REQUEST_PURPOSE as PURPOSE
from apps.accounts.views import create_authentication_response
from apps.operations.models import Notification, OrganizationCase, Wallet, AdminAuditEvent
from apps.smartvehicles.models import VehicleRecord, VehicleDocument

pytestmark = pytest.mark.django_db
ROOT = '/api/v1/auth/privacy/requests/'
ADMIN = '/api/v1/auth/admin/privacy/requests/'


@pytest.fixture(autouse=True)
def fast_password_hashing():
    with override_settings(PASSWORD_HASHERS=['django.contrib.auth.hashers.MD5PasswordHasher']): yield


def client(user):
    api = APIClient(); api.credentials(HTTP_AUTHORIZATION='Bearer ' + create_authentication_response(user)['access'])
    return api


@pytest.fixture
def owner(buyer_user):
    return buyer_user, client(buyer_user)


@pytest.fixture
def manager():
    user = User.objects.create_user(username='privacy-manager', is_staff=True, role='admin', phone_number='+989125555555', is_phone_verified=True)
    return user, client(user)


def post(api, path, data=None): return api.post(path, data or {}, format='json')
def detail(item): return ROOT + str(item['id']) + '/'
def action(item, name): return detail(item) + name + '/'


def start(api, kind='export', reason='', key=None):
    result = post(api, ROOT, {'kind': kind, 'reason': reason, 'client_request_id': key or str(uuid4()), 'confirmed': True})
    assert result.status_code in (200, 201), result.data
    assert result['Cache-Control'] == 'private, no-store' and result['X-Robots-Tag'] == 'noindex'
    return result.data


def verified(api, outbox, kind='export', reason=''):
    item = start(api, kind, reason)
    result = post(api, action(item, 'send-otp')); assert result.status_code == 202, result.data
    result = post(api, action(item, 'verify-otp'), {'otp': outbox.latest_code(PURPOSE)}); assert result.status_code == 200, result.data
    return result.data


def download(api, item):
    result = api.get(action(item, 'download')); assert result.status_code == 200, getattr(result, 'data', '')
    assert result.streaming and result['Content-Disposition'].startswith('attachment;')
    assert result['X-Content-Type-Options'] == 'nosniff' and 'no-store' in result['Cache-Control']
    return json.loads(b''.join(result.streaming_content))


@pytest.mark.parametrize('role', list(User.Role.values))
def test_all_roles_can_verify_and_download_only_their_personal_data(owner, otp_outbox, role):
    user, api = owner
    user.role = role; user.save(update_fields=['role'])
    item = start(api)
    assert item['status'] == 'verifying' and not otp_outbox.messages
    assert api.get(action(item, 'download')).status_code == 409
    assert post(api, action(item, 'send-otp')).status_code == 202
    code = otp_outbox.latest_code(PURPOSE)
    response = post(api, action(item, 'verify-otp'), {'otp': code})
    assert response.status_code == 200 and response.data['status'] == 'ready'
    again = post(api, action(item, 'verify-otp'), {'otp': code}); assert again.status_code == 200
    payload = download(api, response.data)
    assert payload['profile']['id'] == user.pk and payload['profile']['role'] == role
    assert set(DATASETS) <= payload.keys()
    for forbidden in ['password', 'auth_hash', 'refresh_jti', 'code_hash', 'access', 'refresh', 'auth_sessions']:
        assert forbidden not in payload and forbidden not in payload['profile']
    assert api.get('/api/v1/auth/me/').status_code == 200


def test_export_filters_foreign_and_guest_records_and_keeps_private_documents_as_manifest(owner, otp_outbox):
    user, api = owner
    foreign = User.objects.create_user(username='foreign', phone_number='+989123333333')
    Notification.objects.create(user=user, title='my notification', body='own body')
    Notification.objects.create(user=foreign, title='FOREIGN_SECRET')
    Wallet.objects.update_or_create(user=user, defaults={'initial_credit': 20000000})
    vehicle = VehicleRecord.objects.create(owner=user, brand='own', model='own car', year=2020)
    other = VehicleRecord.objects.create(owner=foreign, brand='FOREIGN_SECRET', model='other', year=2020)
    VehicleDocument.objects.create(vehicle=vehicle, title='سند', file='private/NEVER_EXPOSE_TOKEN.pdf', original_name='سند.pdf', content_type='application/pdf', size=120)
    VehicleDocument.objects.create(vehicle=other, title='FOREIGN_SECRET', original_name='other.pdf', content_type='application/pdf', size=1)
    OrganizationCase.objects.create(requester=user, subject='my complaint', description='own text')
    OrganizationCase.objects.create(requester=foreign, subject='FOREIGN_SECRET', description='secret')
    payload = download(api, verified(api, otp_outbox))
    encoded = json.dumps(payload)
    assert 'FOREIGN_SECRET' not in encoded and 'NEVER_EXPOSE_TOKEN' not in encoded
    assert len(payload['private_vehicles']) == len(payload['vehicle_document_manifest']) == len(payload['wallet']) == 1
    assert payload['wallet'][0]['initial_credit'] == 20000000
    assert payload['vehicle_document_manifest'][0]['original_name'] == 'سند.pdf'


def test_foreign_accounts_admin_and_other_sessions_cannot_verify_or_download(owner, manager, otp_outbox):
    user, api = owner
    item = verified(api, otp_outbox)
    foreign = client(User.objects.create_user(username='foreign', phone_number='+989123333333'))
    for intruder in [foreign, manager[1]]:
        assert intruder.get(detail(item)).status_code == 404
        assert intruder.get(action(item, 'download')).status_code == 404
        assert intruder.delete(detail(item)).status_code == 404
    other_session = client(user)
    assert other_session.get(detail(item)).status_code == 200  # Tracking survives login changes.
    assert other_session.get(action(item, 'download')).status_code == 409
    pending = start(api, 'deletion')
    assert post(other_session, action(pending, 'send-otp')).status_code == 409
    assert post(other_session, action(pending, 'verify-otp'), {'otp': '123456'}).status_code == 409
    assert other_session.delete(detail(pending)).status_code == 200


def test_deletion_is_verified_trackable_reviewable_not_account_deletion(owner, manager, otp_outbox):
    user, api = owner; admin_user, admin = manager
    Wallet.objects.update_or_create(user=user, defaults={'initial_credit': 456})
    unverified = start(api, 'deletion', 'می‌خواهم اطلاعاتم حذف شود')
    assert admin.get(ADMIN).data['count'] == 0
    assert post(api, action(unverified, 'send-otp')).status_code == 202
    response = post(api, action(unverified, 'verify-otp'), {'otp': otp_outbox.latest_code(PURPOSE)})
    item = response.data
    assert item['status'] == 'pending' and item['tracking_code'].startswith('PR-')
    row = admin.get(ADMIN).data['results'][0]; assert row['user']['id'] == user.pk
    url = ADMIN + item['id'] + '/'
    checks = admin.get(url).data['review_checks']; assert checks['wallet'][0]['initial_credit'] == 456
    for status in ['reviewing', 'approved']:
        response = admin.patch(url, {'status': status, 'reply': 'پاسخ قابل مشاهده برای کاربر', 'expected_updated_at': item['updated_at']}, format='json')
        assert response.status_code == 200, response.data; item = response.data
    assert item['status'] == 'approved' and 'منتظر اجرای حذف' in item['status_label']
    assert len(api.get(detail(item)).data['events']) == 4
    assert Notification.objects.filter(user=user, title='به‌روزرسانی درخواست حذف حساب').count() == 2
    assert AdminAuditEvent.objects.filter(actor=admin_user, target_id=item['id']).count() == 2
    user.refresh_from_db(); assert user.is_active and user.phone_number and Wallet.objects.get(user=user).initial_credit == 456
    assert api.get('/api/v1/auth/me/').status_code == 200
    assert api.get(action(item, 'download')).status_code == 409
    assert api.delete(detail(item)).data['status'] == 'cancelled'
    assert admin.patch(url, {'status': 'rejected', 'reply': 'no', 'expected_updated_at': item['updated_at']}, format='json').status_code == 409
    assert start(api, 'deletion')['status'] == 'verifying'


def test_otp_attempts_cooldown_binding_expiration_and_phone_change(owner, otp_outbox):
    user, api = owner
    item = start(api); assert post(api, action(item, 'send-otp')).status_code == 202
    first_code = otp_outbox.latest_code(PURPOSE)
    assert post(api, action(item, 'send-otp')).status_code == 400
    other = start(api, 'deletion')
    assert post(api, action(other, 'verify-otp'), {'otp': first_code}).status_code == 400
    assert OtpChallenge.objects.get(phone_number=user.phone_number, purpose=PURPOSE).attempts == 0
    wrong = '000000' if first_code != '000000' else '111111'
    assert post(api, action(item, 'verify-otp'), {'otp': wrong}).status_code == 400
    assert OtpChallenge.objects.get(phone_number=user.phone_number, purpose=PURPOSE).attempts == 1
    PrivacyRequest.objects.filter(pk=item['id']).update(expires_at=timezone.now() - timedelta(seconds=1))
    assert post(api, action(item, 'verify-otp'), {'otp': first_code}).status_code == 409
    assert api.get(detail(item)).data['status'] == 'expired'
    assert api.delete(detail(other)).status_code == 200
    fresh = start(api, 'deletion')
    user.phone_number = '+989129999999'; user.save(update_fields=['phone_number'])
    assert post(api, action(fresh, 'send-otp')).status_code == 409


def test_ready_output_expires_and_cancelled_output_cannot_download(owner, otp_outbox):
    _, api = owner
    item = verified(api, otp_outbox)
    assert api.delete(detail(item)).status_code == 200
    assert api.get(action(item, 'download')).status_code == 409
    item = start(api)
    PrivacyRequest.objects.filter(pk=item['id']).update(status='ready', verified_at=timezone.now(), expires_at=timezone.now() - timedelta(seconds=1))
    assert api.get(action(item, 'download')).status_code == 409
    assert api.get(ROOT).data['results'][0]['status'] == 'expired'


def test_creation_is_idempotent_validated_limited_and_deletion_cannot_duplicate(owner):
    user, api = owner
    key = str(uuid4()); first = start(api, key=key); same = start(api, key=key)
    assert first['id'] == same['id'] and first['expires_at'] == same['expires_at']
    assert post(api, ROOT, {'kind': 'deletion', 'client_request_id': key, 'confirmed': True}).status_code == 409
    assert post(api, ROOT, {'kind': 'export', 'client_request_id': str(uuid4()), 'confirmed': False}).status_code == 400
    deletion = start(api, 'deletion')
    assert post(api, ROOT, {'kind': 'deletion', 'client_request_id': str(uuid4()), 'confirmed': True}).status_code == 409
    PrivacyRequest.objects.filter(pk=deletion['id']).update(expires_at=timezone.now() - timedelta(seconds=1))
    start(api, 'deletion')
    start(api); start(api)
    assert post(api, ROOT, {'kind': 'export', 'client_request_id': str(uuid4()), 'confirmed': True}).status_code == 400
    user.is_phone_verified = False; user.save(update_fields=['is_phone_verified'])
    assert post(api, ROOT, {'kind': 'export', 'client_request_id': str(uuid4()), 'confirmed': True}).status_code == 400


def test_admin_filters_pagination_conflicts_permissions_and_rejection(owner, manager):
    user, api = owner; _, admin = manager
    for i in range(13):
        other = User.objects.create_user(username=f'privacy-user-{i}', first_name=f'نام {i}')
        PrivacyRequest.objects.create(user=other, kind='deletion', status='pending', phone_number='+989121111111', verified_at=timezone.now(), client_request_id=uuid4(), expires_at=timezone.now(), reason='special' if i == 0 else 'ordinary')
    page = admin.get(ADMIN); assert page.status_code == 200 and len(page.data['results']) == 10 and page.data['next']
    assert len(admin.get(ADMIN, {'page': 2}).data['results']) == 3
    assert admin.get(ADMIN, {'q': 'special', 'status': 'pending'}).data['count'] == 1
    assert admin.get(ADMIN, {'status': 'invalid'}).status_code == 400
    assert api.get(ADMIN).status_code == 403
    item = page.data['results'][0]; url = ADMIN + item['id'] + '/'
    assert api.get(url).status_code == 403
    body = {'status': 'rejected', 'reply': 'درخواست نیاز به اصلاح دارد', 'expected_updated_at': item['updated_at']}
    response = admin.patch(url, body, format='json'); assert response.status_code == 200
    assert admin.patch(url, body, format='json').status_code == 409
    assert admin.get(ADMIN, {'status': 'rejected'}).data['count'] == 1
    assert admin.get(ADMIN, {'q': item['tracking_code']}).data['count'] == 1


def test_anonymous_requests_and_forged_write_fields_do_not_change_account(owner):
    user, api = owner
    assert APIClient().get(ROOT).status_code == 401
    assert post(APIClient(), ROOT).status_code == 401
    item = start(api)
    assert api.patch(detail(item), {'status': 'approved'}, format='json').status_code == 405
    assert api.get(ADMIN).status_code == 403
    assert AuthSession.objects.filter(user=user, revoked_at__isnull=True).exists()


def test_sms_delivery_failure_can_retry_and_codes_are_scoped_to_this_request(owner, otp_outbox, monkeypatch):
    from apps.accounts.services import otp as service
    from apps.accounts.services.otp import OtpDeliveryUnavailable
    _, api = owner
    item = start(api)
    original = service._dispatch_otp
    monkeypatch.setattr(service, '_dispatch_otp', lambda **kwargs: (_ for _ in ()).throw(OtpDeliveryUnavailable()))
    assert post(api, action(item, 'send-otp')).status_code == 503
    assert api.get(detail(item)).data['status'] == 'verifying'
    monkeypatch.setattr(service, '_dispatch_otp', original)
    assert post(api, action(item, 'send-otp')).status_code == 202
    result = post(api, action(item, 'verify-otp'), {'otp': otp_outbox.latest_code(PURPOSE)})
    assert result.status_code == 200 and result.data['status'] == 'ready'


@pytest.mark.django_db(transaction=True)
def test_two_administrators_cannot_overwrite_one_anothers_review():
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    from django.db import close_old_connections
    owner = User.objects.create_user(username='privacy-concurrent-owner')
    first = User.objects.create_user(username='privacy-admin-first', is_staff=True, role='admin')
    second = User.objects.create_user(username='privacy-admin-second', is_staff=True, role='admin')
    item = PrivacyRequest.objects.create(user=owner, kind='deletion', status='pending', phone_number='+989121111111', client_request_id=uuid4(), verified_at=timezone.now(), expires_at=timezone.now())
    first_token, second_token = create_authentication_response(first), create_authentication_response(second)
    original_version = item.updated_at.isoformat()
    barrier = Barrier(2)
    def review(tokens):
        close_old_connections()
        try:
            api = APIClient(); api.credentials(HTTP_AUTHORIZATION='Bearer ' + tokens['access'])
            barrier.wait(timeout=15)
            return api.patch(ADMIN + str(item.pk) + '/', {'status': 'rejected', 'reply': 'پاسخ مدیر', 'expected_updated_at': original_version}, format='json').status_code
        finally: close_old_connections()
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(review, [first_token, second_token]))
    assert sorted(results) == [200, 409]
    assert PrivacyRequestEvent.objects.filter(request=item).count() == 1
    assert Notification.objects.filter(user=owner, title='به‌روزرسانی درخواست حذف حساب').count() == 1


@pytest.mark.django_db(transaction=True)
def test_asgi_export_streams_async_database_chunks_without_buffering_sync_rows(owner, otp_outbox):
    from asgiref.sync import async_to_sync
    from django.test import AsyncClient
    user, api = owner
    item = verified(api, otp_outbox)
    authorization = api._credentials['HTTP_AUTHORIZATION']
    async def fetch():
        response = await AsyncClient().get(action(item, 'download'), headers={'authorization': authorization})
        assert response.status_code == 200 and response.is_async
        return b''.join([chunk async for chunk in response.streaming_content])
    payload = json.loads(async_to_sync(fetch)())
    assert payload['profile']['id'] == user.pk
    assert set(DATASETS) <= payload.keys()
