"""Revocation is enforced by HTTP, refresh and already-open message sockets."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier

import pytest
from asgiref.sync import async_to_sync, sync_to_async
from channels.layers import get_channel_layer
from django.contrib.auth.hashers import make_password
from django.db import close_old_connections, connection
from django.test import Client
from django.urls import reverse
from django.utils import timezone
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken as UntrackedRefreshToken

from apps.accounts import views
from apps.accounts.models import AuthSession, User
from apps.accounts.tokens import AccessToken, RefreshToken
from apps.accounts.views import create_authentication_response
from apps.catalog.realtime import user_group
from tests.api.test_listing_messages_websocket import socket

pytestmark = pytest.mark.django_db
ME = '/api/v1/auth/me/'
REFRESH = '/api/v1/auth/token/refresh/'
LOGOUT = '/api/v1/auth/logout/'
OLD_PASSWORD = 'Existing-Password-583!'
NEW_PASSWORD = 'Changed-Password-936!'


@pytest.fixture
def owner(buyer_user):
    buyer_user.set_password(OLD_PASSWORD)
    buyer_user.save(update_fields=['password'])
    return buyer_user


def client_for(access=None):
    client = APIClient()
    if access:
        client.credentials(HTTP_AUTHORIZATION=f'Bearer {access}')
    return client


def renew(token):
    return client_for().post(REFRESH, {'refresh': token}, format='json')


def logout(token, access=None):
    return client_for(access).post(LOGOUT, {'refresh': token}, format='json')


def test_real_login_issues_one_registered_family_and_refresh_reuses_it(owner):
    response = client_for().post('/api/v1/auth/login/password/', {'identifier': owner.phone_number, 'password': OLD_PASSWORD}, format='json')
    assert response.status_code == 200, response.data
    token = RefreshToken(response.data['refresh'])
    session = AuthSession.objects.get(pk=token['sid'])
    assert session.user_id == owner.pk and session.refresh_jti == token['jti']
    assert session.auth_hash == owner.get_session_auth_hash() and session.auth_hash != owner.password
    assert client_for(response.data['access']).get(ME).status_code == 200
    new = renew(str(token))
    assert new.status_code == 200 and new['Cache-Control'] == 'no-store'
    assert AccessToken(new.data['access'])['sid'] == token['sid']
    assert AuthSession.objects.count() == 1


def test_logout_revokes_every_access_in_its_family_and_only_that_device(owner):
    first, second = create_authentication_response(owner), create_authentication_response(owner)
    other = User.objects.create(username='unrelated-session-owner', role='buyer')
    foreign = create_authentication_response(other)
    new_access = renew(first['refresh']).data['access']
    assert logout(first['refresh']).status_code == 204
    assert logout(first['refresh']).status_code == 204
    assert client_for(first['access']).get(ME).status_code == 401
    assert client_for(new_access).get(ME).status_code == 401
    assert renew(first['refresh']).status_code == 401
    assert client_for(second['access']).get(ME).status_code == 200
    assert renew(second['refresh']).status_code == 200
    assert client_for(foreign['access']).get(ME).status_code == 200
    assert AuthSession.objects.filter(user=owner, revoked_at__isnull=False).count() == 1


def test_logout_works_with_expired_access_and_does_not_authenticate_as_next_account(owner):
    first, second = create_authentication_response(owner), create_authentication_response(owner)
    expired = AccessToken(first['access'])
    expired.set_exp(lifetime=timedelta(seconds=-1))
    assert logout(first['refresh'], str(expired)).status_code == 204
    assert renew(first['refresh']).status_code == 401
    # An unrelated Authorization header cannot change the family being revoked.
    assert logout(first['refresh'], second['access']).status_code == 204
    assert client_for(second['access']).get(ME).status_code == 200


def test_invalid_or_access_credentials_cannot_revoke_a_family(owner):
    tokens = create_authentication_response(owner)
    assert logout('not-a-signed-token').status_code == 204
    assert logout(tokens['access']).status_code == 204
    assert client_for(tokens['access']).get(ME).status_code == 200
    assert client_for().post(LOGOUT, {}, format='json').status_code == 400
    assert client_for().post(LOGOUT, {'refresh': 'x' * 8193}, format='json').status_code == 400
    assert AuthSession.objects.get(user=owner).revoked_at is None


def test_password_reset_revokes_all_devices_but_new_password_login_works(owner, otp_outbox):
    first, second = create_authentication_response(owner), create_authentication_response(owner)
    client = client_for()
    assert client.post('/api/v1/auth/password-reset/request-otp/', {'phone_number': owner.phone_number}, format='json').status_code == 202
    response = client.post('/api/v1/auth/password-reset/confirm/', {
        'phone_number': owner.phone_number, 'otp': otp_outbox.latest_code('password_reset'),
        'new_password': NEW_PASSWORD, 'password_confirmation': NEW_PASSWORD,
    }, format='json')
    assert response.status_code == 200, response.data
    for previous in (first, second):
        assert client_for(previous['access']).get(ME).status_code == 401
        assert renew(previous['refresh']).status_code == 401
    assert not AuthSession.objects.filter(user=owner, revoked_at__isnull=True).exists()
    assert client.post('/api/v1/auth/login/password/', {'identifier': owner.phone_number, 'password': OLD_PASSWORD}, format='json').status_code == 400
    response = client.post('/api/v1/auth/login/password/', {'identifier': owner.phone_number, 'password': NEW_PASSWORD}, format='json')
    assert response.status_code == 200, response.data
    assert client_for(response.data['access']).get(ME).status_code == 200


@pytest.mark.parametrize('mode', ['model-save', 'bulk-password-update', 'django-admin'])
def test_every_password_write_invalidates_old_access_and_refresh(owner, mode):
    tokens = create_authentication_response(owner)
    if mode == 'bulk-password-update':
        User.objects.filter(pk=owner.pk).update(password=make_password(NEW_PASSWORD))
    elif mode == 'django-admin':
        admin = User.objects.create(username='password-reset-admin', is_staff=True, is_superuser=True)
        client = Client()
        client.force_login(admin)
        response = client.post(reverse('admin:auth_user_password_change', args=[owner.pk]), {'password1': NEW_PASSWORD, 'password2': NEW_PASSWORD, 'usable_password': 'true'})
        assert response.status_code == 302, response.context and response.context['form'].errors
    else:
        owner.set_password(NEW_PASSWORD)
        owner.save(update_fields=['password'])
    assert client_for(tokens['access']).get(ME).status_code == 401
    assert renew(tokens['refresh']).status_code == 401


def test_profile_changes_do_not_log_out_the_user(owner):
    tokens = create_authentication_response(owner)
    owner.first_name = 'Updated'
    owner.save(update_fields=['first_name'])
    owner.last_name = 'Profile'
    owner.save()
    assert client_for(tokens['access']).get(ME).status_code == 200
    assert renew(tokens['refresh']).status_code == 200
    assert AuthSession.objects.get(user=owner).revoked_at is None


@pytest.mark.parametrize('kind', ['missing', 'malformed', 'wrong-user', 'expired-session'])
def test_a_signed_jwt_cannot_bypass_the_registered_session(owner, kind):
    tokens = create_authentication_response(owner)
    access, refresh = AccessToken(tokens['access']), RefreshToken(tokens['refresh'])
    if kind == 'missing':
        del access['sid']; del refresh['sid']
    elif kind == 'malformed':
        access['sid'] = refresh['sid'] = 'not-a-session-uuid'
    elif kind == 'wrong-user':
        other = User.objects.create(username='another-session-user', role='buyer')
        access['user_id'] = refresh['user_id'] = str(other.pk)
    else:
        AuthSession.objects.filter(user=owner).update(expires_at=timezone.now() - timedelta(seconds=1))
    assert client_for(str(access)).get(ME).status_code == 401
    assert renew(str(refresh)).status_code == 401


def test_untracked_old_tokens_are_rejected_after_upgrade(owner):
    old = UntrackedRefreshToken.for_user(owner)
    assert client_for(str(old.access_token)).get(ME).status_code == 401
    assert renew(str(old)).status_code == 401


def test_refresh_jti_is_bound_to_its_registered_family(owner):
    tokens = create_authentication_response(owner)
    changed = RefreshToken(tokens['refresh'])
    changed.set_jti()
    assert renew(str(changed)).status_code == 401
    assert logout(str(changed)).status_code == 204
    assert client_for(tokens['access']).get(ME).status_code == 200


def test_password_login_cannot_issue_a_new_session_using_stale_checked_credentials(owner, monkeypatch):
    original = views.create_authentication_response

    def change_between_verification_and_issuance(user):
        current = User.objects.get(pk=user.pk)
        current.set_password(NEW_PASSWORD)
        current.save(update_fields=['password'])
        return original(user)

    monkeypatch.setattr(views, 'create_authentication_response', change_between_verification_and_issuance)
    response = client_for().post('/api/v1/auth/login/password/', {'identifier': owner.phone_number, 'password': OLD_PASSWORD}, format='json')
    assert response.status_code == 401
    assert not AuthSession.objects.exists()


def test_inactive_accounts_cannot_be_issued_registered_tokens(owner):
    owner.is_active = False
    owner.save(update_fields=['is_active'])
    with pytest.raises(AuthenticationFailed):
        RefreshToken.for_user(owner)
    assert not AuthSession.objects.exists()


def test_signup_completion_replaces_the_provisional_session(buyer_user):
    before = create_authentication_response(buyer_user)
    response = client_for(before['access']).post('/api/v1/auth/signup/complete/', {
        'full_name': 'Session Test', 'password': NEW_PASSWORD, 'password_confirmation': NEW_PASSWORD, 'accept_terms': True,
    }, format='json')
    assert response.status_code == 200, response.data
    assert {'access', 'refresh', 'user'} <= response.data.keys()
    assert client_for(before['access']).get(ME).status_code == 401
    assert renew(before['refresh']).status_code == 401
    assert client_for(response.data['access']).get(ME).status_code == 200
    assert renew(response.data['refresh']).status_code == 200


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize('action', ['logout', 'password-change'])
def test_open_websocket_stops_private_delivery_after_revocation(owner, action):
    tokens = create_authentication_response(owner)

    async def scenario():
        connected = socket(tokens['access'])
        try:
            assert (await connected.connect())[0]
            if action == 'logout':
                result = await sync_to_async(logout, thread_sensitive=True)(tokens['refresh'])
                assert result.status_code == 204
            else:
                def change_password():
                    user = User.objects.get(pk=owner.pk)
                    user.set_password(NEW_PASSWORD)
                    user.save(update_fields=['password'])
                await sync_to_async(change_password, thread_sensitive=True)()
            await get_channel_layer().group_send(user_group(owner.pk), {
                'type': 'listing.message', 'payload': {'conversation_id': 1, 'message': {'text': 'must not be delivered'}},
            })
            assert await connected.receive_output(timeout=3) == {'type': 'websocket.close', 'code': 4401}
            rejected = socket(tokens['access'])
            assert not (await rejected.connect())[0]
            await rejected.wait()
        finally:
            await connected.disconnect()
    async_to_sync(scenario)()


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize('revocation', ['logout', 'password-reset'])
def test_concurrent_refresh_cannot_escape_revocation(owner, otp_outbox, revocation):
    assert connection.vendor == 'postgresql'
    tokens = create_authentication_response(owner)
    gate = Barrier(2)
    if revocation == 'password-reset':
        assert client_for().post('/api/v1/auth/password-reset/request-otp/', {'phone_number': owner.phone_number}, format='json').status_code == 202
        reset_body = {'phone_number': owner.phone_number, 'otp': otp_outbox.latest_code('password_reset'),
            'new_password': NEW_PASSWORD, 'password_confirmation': NEW_PASSWORD}

    def run(action):
        close_old_connections()
        try:
            gate.wait(timeout=25)
            if action == 'refresh':
                return renew(tokens['refresh'])
            if revocation == 'logout':
                return logout(tokens['refresh'])
            return client_for().post('/api/v1/auth/password-reset/confirm/', reset_body, format='json')
        finally:
            close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        refreshed, logged_out = list(pool.map(run, ['refresh', 'logout']))
    assert logged_out.status_code == (204 if revocation == 'logout' else 200) and refreshed.status_code in (200, 401)
    if refreshed.status_code == 200:
        assert client_for(refreshed.data['access']).get(ME).status_code == 401
    assert renew(tokens['refresh']).status_code == 401
