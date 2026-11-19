"""Adversarial access checks with real signed JWTs, not forced authentication."""
from uuid import uuid4
import base64
import json
import pytest
from rest_framework_simplejwt.tokens import AccessToken, RefreshToken
from apps.accounts.models import User
from apps.businesses.models import BusinessMembership, BusinessProfile
from apps.catalog.models import VehicleListing, ListingFavorite, ListingConversation, ListingMessage
from apps.content.models import SupportConversation, SupportMessage
from apps.operations.models import Notification, OrganizationCase, ListingAlert, PaymentGateway, Wallet, WalletTopUp
from apps.service_requests.models import ServiceRequest

pytestmark = [pytest.mark.security, pytest.mark.django_db]
BASE = '/api/v1/'
ADMIN_GETS = [
    'auth/admin/users/', 'auth/role-changes/pending/',
    'operations/settings/', 'operations/articles/', 'operations/videos/', 'operations/faqs/',
    'operations/banners/', 'operations/newsletter-campaigns/', 'operations/notification-broadcasts/',
    'operations/wallet/gateways/', 'catalog/listings/pending-queue/', 'catalog/auctions/admin/',
    'businesses/admin/profiles/', 'businesses/admin/subscriptions/',
    'service-requests/admin/', 'service-requests/admin/experts/', 'content/admin/support/',
]


def signed(client, user):
    token = str(AccessToken.for_user(user))
    client.credentials(HTTP_AUTHORIZATION='Bearer ' + token)
    return token


def account(name, role='buyer', **kwargs):
    return User.objects.create_user(username='boundary-' + name, role=role, is_phone_verified=True, **kwargs)


def listing(owner, name, **kwargs):
    fields = dict(owner=owner, status='pending', brand_name='Toyota', model_name=name, production_year=2024,
        mileage=5000, price_type='fixed', price=4_000_000_000, city='تهران', province='تهران', plate_type='national')
    fields.update(kwargs)
    return VehicleListing.objects.create(**fields)


@pytest.mark.parametrize('role', ['buyer', 'seller', 'expert', 'org', 'admin'])
def test_role_strings_never_grant_staff_api_access(api_client, role):
    user = account(role, role=role)
    signed(api_client, user)
    for path in ADMIN_GETS:
        response = api_client.get(BASE + path)
        assert response.status_code == 403, (role, path, response.status_code)
    user.refresh_from_db()
    assert not user.is_staff and not user.is_superuser


def test_admin_routes_really_exist_and_anonymous_requests_are_denied(api_client):
    admin = account('admin-valid', role='admin', is_staff=True)
    for path in ADMIN_GETS:
        api_client.credentials()
        assert api_client.get(BASE + path).status_code in (401, 403), path
        signed(api_client, admin)
        result = api_client.get(BASE + path)
        assert result.status_code == 200, (path, result.status_code, result.data)


def test_me_cannot_change_identity_privileges_or_other_users(api_client):
    user = account('profile', phone_number='+989120008801')
    victim = account('profile-victim', role='admin', is_staff=True, phone_number='+989120008802')
    signed(api_client, user)
    result = api_client.patch(BASE + 'auth/me/', {
        'id': victim.pk, 'user_id': victim.pk, 'role': 'admin', 'is_staff': True, 'is_superuser': True,
        'is_phone_verified': True, 'phone_number': victim.phone_number, 'username': victim.username,
        'first_name': 'نام شخصی',
    }, format='json')
    assert result.status_code in (200, 400)
    user.refresh_from_db(); victim.refresh_from_db()
    assert user.role == 'buyer' and not user.is_staff and not user.is_superuser
    assert user.username == 'boundary-profile' and user.phone_number == '+989120008801'
    assert victim.first_name == '' and victim.role == 'admin'
    assert api_client.post(BASE + 'auth/role-changes/', {'to_role': 'admin'}, format='json').status_code == 400


def test_id_swaps_and_owner_parameters_do_not_expose_private_resources(api_client):
    a, b, owner = account('alpha'), account('beta'), account('owner', role='seller')
    car_a, car_b = listing(owner, 'Public A', status='active'), listing(owner, 'Public B', status='active')
    hidden = listing(a, 'ALPHA-SECRET-PENDING')
    notice = Notification.objects.create(user=a, title='ALPHA-SECRET', body='PRIVATE RESPONSE')
    own_notice = Notification.objects.create(user=b, title='BETA-SECRET')
    case = OrganizationCase.objects.create(requester=a, subject='ALPHA-SECRET', description='PRIVATE DESCRIPTION')
    favorite = ListingFavorite.objects.create(user=a, listing=car_a)
    ListingFavorite.objects.create(user=b, listing=car_b)
    alert = ListingAlert.objects.create(user=a, client_request_id=uuid4(), name='ALPHA-SECRET', max_price=4_000_000_000)
    service = ServiceRequest.objects.create(requester=a, service_type='inspection', contact_name='ALPHA-SECRET', contact_phone='+989120008801')
    conversation = ListingConversation.objects.create(listing=car_a, listing_title='ALPHA-SECRET', buyer=a, owner=owner)
    message = ListingMessage.objects.create(conversation=conversation, sender=a, text='PRIVATE MESSAGE')
    support = SupportConversation.objects.create(user=a, status='waiting', contact_name='ALPHA-SECRET')
    SupportMessage.objects.create(conversation=support, sender='user', text='PRIVATE SUPPORT')
    signed(api_client, b)
    for path in ('operations/notifications/', 'operations/cases/', 'operations/listing-alerts/', 'service-requests/mine/', 'catalog/conversations/'):
        result = api_client.get(BASE + path, {'user': a.pk, 'user_id': a.pk, 'requester': a.pk})
        assert result.status_code == 200, path
        assert 'ALPHA-SECRET' not in json.dumps(result.data), path
    for path, method, body in [
        (f'operations/notifications/{notice.pk}/', 'get', {}),
        (f'operations/notifications/{notice.pk}/', 'patch', {'is_read': True}),
        (f'operations/cases/{case.pk}/', 'get', {}),
        (f'operations/organization/{case.pk}/', 'patch', {'status': 'resolved', 'response': 'forged'}),
        (f'operations/listing-alerts/{alert.pk}/', 'get', {}),
        (f'operations/listing-alerts/{alert.pk}/', 'patch', {'enabled': False}),
        (f'operations/listing-alerts/{alert.pk}/', 'delete', {}),
        (f'catalog/favorites/{favorite.pk}/', 'delete', {}),
        (f'catalog/conversations/{conversation.pk}/messages/', 'get', {}),
        (f'catalog/conversations/{conversation.pk}/messages/', 'post', {'text': 'forged'}),
        (f'catalog/conversations/{conversation.pk}/read/', 'post', {'up_to_message_id': message.pk}),
        (f'service-requests/admin/{service.public_id}/', 'patch', {'status': 'completed'}),
        (f'content/chat/?conversation_id={support.public_id}', 'get', {}),
        ('content/chat/close/', 'post', {'conversation_id': str(support.public_id)}),
        (f'catalog/listings/{hidden.pk}/', 'get', {}),
        (f'catalog/listings/{car_a.pk}/', 'patch', {'price': 1}),
    ]:
        result = getattr(api_client, method)(BASE + path, body, format='json')
        assert result.status_code in (403, 404), (method, path, result.status_code)
    notice.refresh_from_db(); alert.refresh_from_db(); message.refresh_from_db(); case.refresh_from_db(); car_a.refresh_from_db()
    assert not notice.is_read and alert.enabled and message.read_at is None and case.status == 'new'
    assert car_a.price == 4_000_000_000
    result = api_client.patch(BASE + f'operations/notifications/{own_notice.pk}/', {'user': a.pk, 'title': 'forged', 'is_read': True}, format='json')
    assert result.status_code == 200
    own_notice.refresh_from_db(); assert own_notice.user_id == b.pk and own_notice.title == 'BETA-SECRET'


def test_creation_ignores_forged_requester_status_and_internal_notes(api_client):
    actor, victim = account('create-actor'), account('create-victim')
    signed(api_client, actor)
    result = api_client.post(BASE + 'operations/cases/', {'subject': 'درخواست', 'description': 'شرح', 'requester': victim.pk, 'status': 'resolved', 'response': 'forged'}, format='json')
    assert result.status_code == 201
    case = OrganizationCase.objects.get(pk=result.data['id'])
    assert case.requester_id == actor.pk and case.status == 'new' and case.response == ''
    result = api_client.post(BASE + 'service-requests/', {
        'service_type': 'inspection', 'contact_name': 'متقاضی', 'contact_phone': '09120008801', 'vehicle_type': 'سواری',
        'requester': victim.pk, 'assigned_expert': victim.pk, 'status': 'completed', 'expert_note': 'forged', 'admin_note': 'forged',
    }, format='json')
    assert result.status_code == 201
    service = ServiceRequest.objects.get(public_id=result.data['id'])
    assert service.requester_id == actor.pk and service.status == 'new'
    assert service.assigned_expert_id is None and service.expert_note == '' and service.admin_note == ''


def test_same_jwt_loses_expert_and_team_access_after_revocation(api_client):
    owner = account('business-owner', role='gallery')
    expert, other = account('expert', role='expert'), account('other-expert', role='expert')
    service = ServiceRequest.objects.create(requester=owner, assigned_expert=expert, service_type='inspection', contact_name='متقاضی', contact_phone='+989120008801', status='assigned')
    signed(api_client, expert)
    url = BASE + f'service-requests/expert/{service.public_id}/'
    service.assigned_expert = other; service.save()
    assert api_client.patch(url, {'status': 'in_progress'}, format='json').status_code == 404
    expert.role = 'buyer'; expert.save()
    assert api_client.get(BASE + 'service-requests/expert/').status_code == 403
    employee = account('employee')
    business = BusinessProfile.objects.create(owner=owner, name='Gallery', kind='gallery', slug='boundary-gallery')
    membership = BusinessMembership.objects.create(business=business, user=employee, status='active', can_manage_listings=True)
    hidden = listing(owner, 'Team private', business=business)
    signed(api_client, employee)
    assert api_client.get(BASE + f'catalog/listings/{hidden.pk}/').status_code == 200
    membership.can_manage_listings = False; membership.save()
    assert api_client.get(BASE + 'businesses/me/listings/').status_code == 403
    assert api_client.get(BASE + f'catalog/listings/{hidden.pk}/').status_code == 404
    assert api_client.patch(BASE + f'catalog/listings/{hidden.pk}/', {'price': 1}, format='json').status_code in (403, 404)


def test_jwt_identity_cannot_be_forged_and_disabled_accounts_cannot_refresh(api_client):
    actor, admin = account('jwt'), account('jwt-admin', role='admin', is_staff=True)
    refresh = RefreshToken.for_user(actor)
    token = str(refresh.access_token)
    header, payload, signature = token.split('.')
    data = json.loads(base64.urlsafe_b64decode(payload + '=' * (-len(payload) % 4)))
    data['user_id'] = admin.pk
    forged = base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip('=')
    api_client.credentials(HTTP_AUTHORIZATION=f'Bearer {header}.{forged}.{signature}')
    assert api_client.get(BASE + 'auth/me/').status_code == 401
    api_client.credentials(HTTP_AUTHORIZATION='Bearer ' + token)
    assert api_client.get(BASE + 'auth/me/').status_code == 200
    actor.is_active = False; actor.save()
    assert api_client.get(BASE + 'auth/me/').status_code == 401
    api_client.credentials()
    assert api_client.post(BASE + 'auth/token/refresh/', {'refresh': str(refresh)}, format='json').status_code == 401


def test_wallet_cannot_be_selected_by_user_or_topup_id(api_client, settings):
    settings.WALLET_SANDBOX_ENABLED = True
    actor, victim = account('wallet'), account('wallet-victim')
    gateway = PaymentGateway.objects.first()
    topup = WalletTopUp.objects.create(wallet=Wallet.objects.get(user=victim), gateway=gateway, amount=1000, request_id=uuid4())
    signed(api_client, actor)
    assert api_client.post(BASE + f'operations/wallet/topups/{topup.pk}/finish/', {'outcome': 'success', 'user': victim.pk}, format='json').status_code == 404
    topup.refresh_from_db(); assert topup.status == 'pending'
    assert Wallet.objects.get(user=victim).sandbox_credit == 0
