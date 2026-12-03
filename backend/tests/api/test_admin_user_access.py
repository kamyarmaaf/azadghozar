from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from django.contrib.auth.base_user import AbstractBaseUser
from django.db import close_old_connections
from django.test import Client
from rest_framework.test import APIClient

from apps.accounts.models import AuthSession, RoleChangeRequest, User
from apps.accounts.views import create_authentication_response
from apps.businesses.models import BusinessProfile
from apps.operations.models import AdminAuditEvent, Notification, Wallet

pytestmark = pytest.mark.django_db
NOTE = 'اصلاح دسترسی طبق بررسی مدیر آزمون'


@pytest.fixture
def people(settings):
    settings.CELERY_ENABLED = False
    root = User.objects.create(username='access-root', role='admin', is_staff=True, is_superuser=True)
    admin = User.objects.create(username='access-admin', role='admin', is_staff=True)
    target = User.objects.create(username='access-target', role='buyer')
    return root, admin, target


def client_for(user=None, token=None):
    client = APIClient()
    if token:
        client.credentials(HTTP_AUTHORIZATION='Bearer ' + token)
    elif user:
        client.force_authenticate(user)
    return client


def endpoint(user):
    return f'/api/v1/auth/admin/users/{user.pk}/access/'


def change(client, user, **fields):
    version = client.get(endpoint(user)).data['version']
    return client.patch(endpoint(user), {'version': version, 'admin_note': NOTE, **fields}, format='json')


def test_legacy_hash_is_preserved_and_revision_invalidates_all_old_auth(people):
    root, _, target = people
    assert target.get_session_auth_hash() == AbstractBaseUser._get_session_auth_hash(target)
    first, second = create_authentication_response(target), create_authentication_response(target)
    django = Client(HTTP_HOST='localhost'); django.force_login(target)
    editor = client_for(root)
    assert change(editor, target, is_active=False).status_code == 200
    assert change(editor, target, is_active=True).status_code == 200
    target.refresh_from_db()
    assert target.access_revision == 2 and target.is_active
    assert AuthSession.objects.filter(user=target, revoked_at__isnull=False).count() == 2
    for tokens in (first, second):
        assert client_for(token=tokens['access']).get('/api/v1/auth/me/').status_code == 401
        assert client_for().post('/api/v1/auth/token/refresh/', {'refresh': tokens['refresh']}, format='json').status_code == 401
    django.get('/admin/')
    assert django.session.get('_auth_user_id') is None
    fresh = create_authentication_response(target)
    assert client_for(token=fresh['access']).get('/api/v1/auth/me/').status_code == 200


@pytest.mark.parametrize('actor_kind', ['anonymous', 'buyer', 'staff-expert'])
def test_only_platform_managers_may_change_access(people, actor_kind):
    _, _, target = people
    actor = None if actor_kind == 'anonymous' else User.objects.create(username=actor_kind, role='expert' if actor_kind == 'staff-expert' else 'buyer', is_staff=actor_kind == 'staff-expert')
    client = client_for(actor)
    response = client.patch(endpoint(target), {'version': 'a' * 64, 'admin_note': NOTE, 'role': 'seller'}, format='json')
    assert response.status_code == (401 if actor is None else 403)
    target.refresh_from_db(); assert target.role == 'buyer' and target.access_revision == 0


def test_self_root_and_other_admin_protection_and_granting_admin(people):
    root, admin, target = people
    editor = client_for(admin)
    for protected in (root, admin):
        meta = editor.get(endpoint(protected)); assert meta.status_code == 200 and not meta.data['can_manage']
        assert change(editor, protected, is_active=False).status_code == 403
    assert 'admin' not in [row['value'] for row in editor.get(endpoint(target)).data['roles']]
    assert change(editor, target, role='admin').status_code == 403
    senior = client_for(root)
    assert change(senior, target, role='admin').status_code == 200
    target.refresh_from_db(); assert target.role == 'admin' and target.is_staff
    assert not editor.get(endpoint(target)).data['can_manage']
    assert change(senior, target, role='seller').status_code == 200
    target.refresh_from_db(); assert not target.is_staff and not target.is_superuser


def test_every_operational_role_is_available_to_the_senior_manager(people):
    root, _, target = people
    editor = client_for(root)
    for role in User.Role.values:
        if role == target.role:
            continue
        response = change(editor, target, role=role)
        assert response.status_code == 200, response.data
        target.refresh_from_db(); assert target.role == role
        assert target.is_staff == (role == 'admin')


@pytest.mark.parametrize('extra', [{'is_staff': True}, {'is_superuser': True}, {'password': 'forbidden'}, {'wallet': 100}, {'role': 'superuser'}, {'admin_note': ''}])
def test_unknown_fields_privilege_flags_and_invalid_input_are_rejected(people, extra):
    root, _, target = people
    editor = client_for(root)
    data = {'version': editor.get(endpoint(target)).data['version'], 'admin_note': NOTE, 'role': 'seller', **extra}
    response = editor.patch(endpoint(target), data, format='json')
    assert response.status_code == 400
    target.refresh_from_db(); assert target.role == 'buyer' and not target.is_staff and target.access_revision == 0


def test_stale_writes_are_conflicts_and_audits_notifications_and_wallet_are_preserved(people):
    root, _, target = people
    editor = client_for(root); before = Wallet.objects.filter(user=target).values().get()
    old = editor.get(endpoint(target)); assert old['Cache-Control'] == 'private, no-store'
    response = change(editor, target, role='expert')
    assert response.status_code == 200 and response.data['version'] != old.data['version']
    replay = editor.patch(endpoint(target), {'version': old.data['version'], 'admin_note': NOTE, 'is_active': False}, format='json')
    assert replay.status_code == 409
    target.refresh_from_db(); assert target.is_active and target.role == 'expert' and target.access_revision == 1
    assert Wallet.objects.filter(user=target).values().get() == before
    assert Notification.objects.filter(user=target, body__contains=NOTE).count() == 1
    assert AdminAuditEvent.objects.filter(actor=root, area='users', target_id=str(target.pk), action='update').count() == 1


@pytest.mark.parametrize('kind', ['gallery', 'agency'])
def test_business_role_changes_preserve_profile_but_require_reverification(people, kind):
    root, _, target = people
    target.role = kind; target.save(update_fields=['role'])
    profile, _ = BusinessProfile.objects.get_or_create(owner=target, defaults={'kind': kind, 'slug': 'access-business-' + kind, 'name': 'مجموعه واقعی آزمون'})
    profile.name = 'مجموعه واقعی آزمون'; profile.verification_status = 'verified'; profile.save()
    request = RoleChangeRequest.objects.create(user=target, from_role=kind, to_role='seller', reason='درخواست قبلی')
    result = change(client_for(root), target, role='agency' if kind == 'gallery' else 'buyer')
    assert result.status_code == 200, result.data
    profile.refresh_from_db(); request.refresh_from_db()
    assert profile.verification_status == 'suspended' and profile.verified_at is None
    assert profile.name == 'مجموعه واقعی آزمون'
    assert request.status == 'rejected' and request.reviewed_by_id == root.pk


@pytest.mark.django_db(transaction=True)
def test_two_simultaneous_changes_cannot_overwrite_each_other(people):
    root, _, target = people
    editor = client_for(root); version = editor.get(endpoint(target)).data['version']; start = Barrier(2)
    def update(role):
        close_old_connections()
        try:
            actor = User.objects.get(pk=root.pk)
            start.wait(timeout=10)
            return client_for(actor).patch(endpoint(target), {'version': version, 'admin_note': NOTE, 'role': role}, format='json').status_code
        finally:
            close_old_connections()
    with ThreadPoolExecutor(max_workers=2) as pool:
        statuses = list(pool.map(update, ['seller', 'expert']))
    assert sorted(statuses) == [200, 409]
    target.refresh_from_db(); assert target.access_revision == 1
