from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier

import pytest
from django.core.cache import cache
from django.db import close_old_connections
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import AuthSession, OtpChallenge, PhoneNumberChange, User
from apps.accounts.services import otp as service
from apps.accounts.services.otp import PHONE_CHANGE_CURRENT_PURPOSE as CURRENT, PHONE_CHANGE_NEW_PURPOSE as NEW
from apps.accounts.views import create_authentication_response

pytestmark = pytest.mark.django_db
ROOT = '/api/v1/auth/phone-change/'
TARGET = '+989159876543'


def client(tokens=None):
    result = APIClient()
    if tokens: result.credentials(HTTP_AUTHORIZATION='Bearer ' + tokens['access'])
    return result


def post(api, url, data):
    return api.post(url, data, format='json')


def action(change, operation):
    return ROOT + str(change['id']) + '/' + operation + '/'


def start(api, phone=TARGET):
    result = post(api, ROOT, {'phone_number': phone})
    assert result.status_code in (200, 201), result.data
    assert result['Cache-Control'] == 'private, no-store'
    return result.data


def send(api, change, stage):
    result = post(api, action(change, 'send-otp'), {'stage': stage})
    assert result.status_code == 202, result.data
    assert result.data['otp_expires_at'] and result.data['resend_at']
    return result.data


def verify(api, change, stage, code):
    return post(api, action(change, 'verify-otp'), {'stage': stage, 'otp': code})


def new_stage(api, outbox, phone=TARGET):
    change = start(api, phone)
    if change['stage'] == 'current':
        send(api, change, 'current')
        response = verify(api, change, 'current', outbox.latest_code(CURRENT))
        assert response.status_code == 200 and response.data['stage'] == 'new', response.data
        change = response.data
    return send(api, change, 'new')


@pytest.fixture
def owner(buyer_user):
    buyer_user.set_password('Existing-Phone-Password-584!')
    buyer_user.first_name = 'آزمون'
    buyer_user.referral_credit = 1234
    buyer_user.save()
    return buyer_user


@pytest.mark.parametrize('role', ['buyer', 'seller', 'gallery', 'agency', 'expert', 'admin', 'org', 'free_zone_supervisor', 'smart_id_operator'])
def test_all_roles_change_only_after_both_codes_and_revoke_old_sessions(owner, otp_outbox, role):
    owner.role = role; owner.save(update_fields=['role'])
    original_id, original_phone = owner.pk, owner.phone_number
    first, second = create_authentication_response(owner), create_authentication_response(owner)
    api = client(first)
    change = start(api, '۰۹۱۵۹۸۷۶۵۴۳')
    assert change['new_phone'] == TARGET and change['stage'] == 'current' and not otp_outbox.messages
    assert verify(api, change, 'new', '123456').status_code == 409
    assert post(api, action(change, 'send-otp'), {'stage': 'new'}).status_code == 409
    send(api, change, 'current')
    assert otp_outbox.latest(CURRENT)['phone_number'] == original_phone
    owner.refresh_from_db(); assert owner.phone_number == original_phone
    response = verify(api, change, 'current', otp_outbox.latest_code(CURRENT))
    assert response.status_code == 200 and response.data['stage'] == 'new' and 'authentication' not in response.data
    owner.refresh_from_db(); assert owner.phone_number == original_phone
    change = send(api, change, 'new')
    assert otp_outbox.latest(NEW)['phone_number'] == TARGET
    assert 'code' not in change and 'otp' not in change
    response = verify(api, change, 'new', otp_outbox.latest_code(NEW))
    assert response.status_code == 200 and response.data['stage'] == 'complete', response.data
    fresh = response.data['authentication']
    owner.refresh_from_db()
    assert owner.pk == original_id and owner.role == role and owner.first_name == 'آزمون' and owner.referral_credit == 1234
    assert owner.phone_number == owner.username == TARGET and owner.is_phone_verified
    assert fresh['user']['id'] == original_id and fresh['user']['phone_number'] == TARGET
    assert AuthSession.objects.filter(user=owner, revoked_at__isnull=True).count() == 1
    for previous in (first, second):
        assert client(previous).get('/api/v1/auth/me/').status_code == 401
        assert post(client(), '/api/v1/auth/token/refresh/', {'refresh': previous['refresh']}).status_code == 401
    assert client(fresh).get('/api/v1/auth/me/').status_code == 200
    assert post(client(), '/api/v1/auth/token/refresh/', {'refresh': fresh['refresh']}).status_code == 200
    assert verify(client(fresh), change, 'new', otp_outbox.latest_code(NEW)).status_code == 404
    assert post(client(), '/api/v1/auth/login/password/', {'identifier': original_phone, 'password': 'Existing-Phone-Password-584!'}).status_code == 400
    assert post(client(), '/api/v1/auth/login/password/', {'identifier': TARGET, 'password': 'Existing-Phone-Password-584!'}).status_code == 200


def test_duplicate_same_invalid_and_username_alias_numbers_do_not_send_or_create_requests(owner, otp_outbox):
    other = User.objects.create(username='09159999999', phone_number='+989159999999', is_active=False)
    api = client(create_authentication_response(owner))
    for phone in [owner.phone_number, '۰۹۱۲۱۱۱۱۱۱۱', other.phone_number, 'not-a-phone', '02191009100']:
        assert post(api, ROOT, {'phone_number': phone}).status_code == 400
    User.objects.create(username='09159876543')
    assert post(api, ROOT, {'phone_number': TARGET}).status_code == 400
    assert not PhoneNumberChange.objects.exists() and not otp_outbox.messages


def test_profile_patch_cannot_bypass_verification_and_custom_username_is_preserved(owner, otp_outbox):
    owner.username = 'custom-phone-owner'; owner.save(update_fields=['username'])
    api = client(create_authentication_response(owner))
    response = api.patch('/api/v1/auth/me/', {'phone_number': TARGET, 'is_phone_verified': True}, format='json')
    assert response.status_code == 200
    owner.refresh_from_db(); assert owner.phone_number != TARGET
    change = new_stage(api, otp_outbox)
    assert verify(api, change, 'new', otp_outbox.latest_code(NEW)).status_code == 200
    owner.refresh_from_db(); assert owner.username == 'custom-phone-owner'


def test_wrong_codes_and_attempt_exhaustion_survive_validation_errors(owner, otp_outbox, monkeypatch, settings):
    settings.OTP_MAX_VERIFY_ATTEMPTS = 3
    monkeypatch.setattr(service.secrets, 'randbelow', lambda _: 123456)
    api = client(create_authentication_response(owner)); change = start(api); send(api, change, 'current')
    for expected in range(1, 4):
        assert verify(api, change, 'current', '000000').status_code == 400
        assert OtpChallenge.objects.get(purpose=CURRENT, phone_number=owner.phone_number).attempts == expected
    assert verify(api, change, 'current', '123456').status_code == 400
    assert api.get(ROOT + change['id'] + '/').data['otp_expires_at'] is None
    owner.refresh_from_db(); assert owner.phone_number != TARGET


def test_resend_cooldown_supersedes_the_old_code(owner, otp_outbox, monkeypatch):
    api = client(create_authentication_response(owner)); change = start(api)
    monkeypatch.setattr(service.secrets, 'randbelow', lambda _: 111111)
    send(api, change, 'current')
    response = post(api, action(change, 'send-otp'), {'stage': 'current'})
    assert response.status_code == 400 and response.data['retry_after']
    OtpChallenge.objects.filter(phone_number=owner.phone_number, purpose=CURRENT).update(cooldown_until=timezone.now() - timedelta(seconds=1))
    monkeypatch.setattr(service.secrets, 'randbelow', lambda _: 222222)
    send(api, change, 'current')
    assert verify(api, change, 'current', '111111').status_code == 400
    assert verify(api, change, 'current', '۲۲۲۲۲۲').status_code == 200
    assert verify(api, change, 'current', '222222').status_code == 409


def test_editing_the_target_keeps_shared_cooldown_but_does_not_reuse_the_old_request_code(owner, otp_outbox):
    api = client(create_authentication_response(owner)); change = start(api); sent = send(api, change, 'current')
    replacement = start(api, '+989159876544')
    assert replacement['resend_at'] == sent['resend_at'] and replacement['otp_expires_at'] is None
    assert verify(api, replacement, 'current', otp_outbox.latest_code(CURRENT)).status_code == 400
    assert OtpChallenge.objects.get(phone_number=owner.phone_number, purpose=CURRENT).attempts == 0


def test_request_and_otp_expiry_cancellation_replacement_and_idempotent_start(owner, otp_outbox):
    api = client(create_authentication_response(owner)); change = start(api)
    assert start(api)['id'] == change['id'] and PhoneNumberChange.objects.count() == 1
    send(api, change, 'current')
    OtpChallenge.objects.filter(phone_number=owner.phone_number, purpose=CURRENT).update(expires_at=timezone.now() - timedelta(seconds=1))
    assert verify(api, change, 'current', otp_outbox.latest_code(CURRENT)).status_code == 400
    replacement = start(api, '+989159876544')
    assert replacement['id'] != change['id']
    assert api.get(ROOT + change['id'] + '/').data['stage'] == 'cancelled'
    assert verify(api, change, 'current', otp_outbox.latest_code(CURRENT)).status_code == 409
    assert api.delete(ROOT + replacement['id'] + '/').status_code == 204
    assert post(api, action(replacement, 'send-otp'), {'stage': 'current'}).status_code == 409
    expired = start(api, '+989159876545')
    PhoneNumberChange.objects.filter(pk=expired['id']).update(expires_at=timezone.now() - timedelta(seconds=1))
    assert api.get(ROOT + expired['id'] + '/').data['stage'] == 'expired'
    assert post(api, action(expired, 'send-otp'), {'stage': 'current'}).status_code == 409


def test_requests_are_bound_to_the_user_and_device_not_supplied_ids(owner, otp_outbox):
    first = create_authentication_response(owner); api = client(first)
    change = start(api); send(api, change, 'current')
    other = User.objects.create(username='phone-foreign-user', phone_number='+989158888888', role='buyer')
    for outsider in (client(), client(create_authentication_response(other)), client(create_authentication_response(owner))):
        expected = 401 if outsider.get('/api/v1/auth/me/').status_code == 401 else 404
        assert outsider.get(ROOT + change['id'] + '/').status_code == expected
        assert post(outsider, action(change, 'send-otp'), {'stage': 'current'}).status_code == expected
        assert verify(outsider, change, 'current', otp_outbox.latest_code(CURRENT)).status_code == expected
        assert outsider.delete(ROOT + change['id'] + '/').status_code == expected
    assert OtpChallenge.objects.get(phone_number=owner.phone_number, purpose=CURRENT).attempts == 0


def test_another_request_cannot_consume_or_burn_attempts_on_the_new_number_code(owner, otp_outbox):
    api = client(create_authentication_response(owner)); change = new_stage(api, otp_outbox)
    other = User.objects.create_user(username='second-phone-owner', phone_number='+989158888888', role='buyer')
    foreign = client(create_authentication_response(other)); alternate = start(foreign)
    send(foreign, alternate, 'current')
    assert verify(foreign, alternate, 'current', otp_outbox.latest_code(CURRENT)).status_code == 200
    OtpChallenge.objects.filter(phone_number=TARGET, purpose=NEW).update(cooldown_until=timezone.now() - timedelta(seconds=1))
    send(foreign, alternate, 'new')
    assert verify(api, change, 'new', otp_outbox.latest_code(NEW)).status_code == 400
    challenge = OtpChallenge.objects.get(phone_number=TARGET, purpose=NEW)
    assert challenge.attempts == 0 and challenge.consumed_at is None
    assert verify(foreign, alternate, 'new', otp_outbox.latest_code(NEW)).status_code == 200
    owner.refresh_from_db(); assert owner.phone_number != TARGET


def test_foreign_otp_purposes_do_not_serve_as_phone_change_proof(owner, otp_outbox):
    api = client(create_authentication_response(owner)); change = start(api)
    service.request_otp(phone_number=owner.phone_number, purpose=service.LOGIN_PURPOSE)
    assert verify(api, change, 'current', otp_outbox.latest_code(service.LOGIN_PURPOSE)).status_code == 400
    challenge = OtpChallenge.objects.get(phone_number=owner.phone_number, purpose=service.LOGIN_PURPOSE)
    assert challenge.consumed_at is None


@pytest.mark.parametrize('stage', ['current', 'new'])
def test_delivery_failure_can_retry_the_same_request_without_changing_the_number(owner, otp_outbox, monkeypatch, stage):
    api = client(create_authentication_response(owner)); change = start(api)
    if stage == 'new':
        send(api, change, 'current'); assert verify(api, change, 'current', otp_outbox.latest_code(CURRENT)).status_code == 200
    dispatch = service._dispatch_otp
    monkeypatch.setattr(service, '_dispatch_otp', lambda **kwargs: (_ for _ in ()).throw(service.OtpDeliveryUnavailable()))
    assert post(api, action(change, 'send-otp'), {'stage': stage}).status_code == 503
    owner.refresh_from_db(); assert owner.phone_number != TARGET
    assert api.get(ROOT + change['id'] + '/').data['stage'] == stage
    monkeypatch.setattr(service, '_dispatch_otp', dispatch)
    send(api, change, stage)


def test_first_phone_rate_limit_and_post_start_conflict(owner, otp_outbox, settings):
    owner.phone_number = None; owner.username = 'no-initial-phone'; owner.save(update_fields=['phone_number', 'username'])
    api = client(create_authentication_response(owner)); change = start(api)
    assert change['stage'] == 'new'
    send(api, change, 'new')
    User.objects.create(username='claimed-during-change', phone_number=TARGET)
    assert verify(api, change, 'new', otp_outbox.latest_code(NEW)).status_code == 400
    owner.refresh_from_db(); assert owner.phone_number is None
    settings.PHONE_CHANGE_MAX_REQUESTS_PER_HOUR = 2
    replacement = start(api, '+989159876544')
    assert api.delete(ROOT + replacement['id'] + '/').status_code == 204
    assert post(api, ROOT, {'phone_number': '+989159876545'}).status_code == 400


def test_account_without_a_phone_verifies_the_new_number_and_preserves_its_username(otp_outbox):
    owner = User.objects.create_user(username='expert-without-mobile', role='expert')
    old = create_authentication_response(owner); api = client(old)
    change = start(api)
    assert change['stage'] == 'new' and change['old_phone'] == ''
    send(api, change, 'new')
    response = verify(api, change, 'new', otp_outbox.latest_code(NEW))
    assert response.status_code == 200, response.data
    owner.refresh_from_db()
    assert owner.phone_number == TARGET and owner.username == 'expert-without-mobile' and owner.is_phone_verified
    assert all(message['purpose'] == NEW for message in otp_outbox.messages)
    assert client(old).get('/api/v1/auth/me/').status_code == 401


def test_database_remains_authoritative_when_redis_is_down(owner, otp_outbox, monkeypatch):
    def failed(*args, **kwargs): raise ConnectionError('Synthetic cache outage')
    for method in ('get', 'set', 'delete'): monkeypatch.setattr(cache, method, failed)
    api = client(create_authentication_response(owner)); change = new_stage(api, otp_outbox)
    assert verify(api, change, 'new', otp_outbox.latest_code(NEW)).status_code == 200
    # The autouse cache-cleanup fixture runs after monkeypatch restores its methods.


@pytest.mark.django_db(transaction=True)
def test_two_final_submissions_only_complete_once(otp_outbox):
    owner = User.objects.create_user(username='+989158888881', phone_number='+989158888881', role='buyer')
    tokens = create_authentication_response(owner); api = client(tokens); change = new_stage(api, otp_outbox)
    code = otp_outbox.latest_code(NEW); barrier = Barrier(2)
    def submit():
        close_old_connections()
        try:
            barrier.wait(timeout=15)
            return verify(client(tokens), change, 'new', code).status_code
        finally: close_old_connections()
    with ThreadPoolExecutor(max_workers=2) as pool: statuses = list(pool.map(lambda _: submit(), range(2)))
    assert statuses.count(200) == 1 and all(code in (200, 401, 409) for code in statuses)
    owner.refresh_from_db(); assert owner.phone_number == TARGET
    assert PhoneNumberChange.objects.filter(user=owner, completed_at__isnull=False).count() == 1
    assert AuthSession.objects.filter(user=owner, revoked_at__isnull=True).count() == 1
