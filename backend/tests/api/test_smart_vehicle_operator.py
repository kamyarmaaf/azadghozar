from datetime import timedelta
from uuid import uuid4
from io import BytesIO
import pytest
from PIL import Image
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from apps.accounts.models import User
from apps.smartvehicles.models import VehicleRecord, OperatorGrant, OperatorReview

ROOT = '/api/v1/smart-vehicles/'


def upload(client, vehicle):
    data = BytesIO()
    Image.new('RGB', (4, 4), 'white').save(data, format='PNG')
    return client.post(f'{ROOT}vehicles/{vehicle}/documents/',
        {'title': 'مدرک', 'file': SimpleUploadedFile('car.png', data.getvalue(), content_type='image/png')},
        format='multipart', HTTP_IDEMPOTENCY_KEY=str(uuid4()))


@pytest.fixture
def records(api_client, buyer_user, settings, tmp_path):
    settings.SMART_VEHICLE_PRIVATE_ROOT = tmp_path / 'private'
    op = User.objects.create_user(username='operator', role='smart_id_operator', first_name='اپراتور', last_name='آزمون')
    other = User.objects.create_user(username='other-operator', role='smart_id_operator')
    vehicle = VehicleRecord.objects.create(owner=buyer_user, brand='تویوتا', model='کمری', year=2024, notes='یادداشت خصوصی')
    api_client.force_authenticate(buyer_user)
    return api_client, buyer_user, op, other, vehicle


def owner_path(vehicle):
    return f'{ROOT}vehicles/{vehicle.pk}/grants/'


def grant(records, **options):
    client, owner, op, other, vehicle = records
    client.force_authenticate(owner)
    key = options.pop('key', str(uuid4()))
    body = {'operator': op.pk, 'days': 7, 'confirmed': True, **options}
    result = client.post(owner_path(vehicle), body, format='json', HTTP_IDEMPOTENCY_KEY=key)
    assert result.status_code in [200, 201], result.data
    return result.data


@pytest.mark.django_db
def test_explicit_consent_identity_and_retry(records):
    client, owner, op, other, vehicle = records
    path = owner_path(vehicle)
    assert client.get(path+'operator-preview/', {'operator': op.pk}).data == {'id': op.pk, 'name': 'اپراتور آزمون'}
    assert client.get(path+'operator-preview/', {'operator': owner.pk}).status_code == 404
    assert client.get(path+'operator-preview/', {'operator': 'bad'}).status_code == 400
    for body in [{'operator': op.pk, 'days': 7}, {'operator': op.pk, 'days': 7, 'confirmed': False}, {'operator': op.pk, 'days': 91, 'confirmed': True}]:
        assert client.post(path, body, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 400
    key = str(uuid4())
    first = grant(records, key=key)
    assert not first['allow_documents'] and not first['allow_services']
    assert grant(records, key=key)['id'] == first['id']
    assert OperatorGrant.objects.count() == 1
    assert client.post(path, {'operator': other.pk, 'days': 7, 'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=key).status_code == 409
    assert client.post(path, {'operator': op.pk, 'days': 7, 'confirmed': True}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 400


@pytest.mark.django_db
def test_owner_only_grant_and_reports_even_for_staff(records, staff_user):
    client, owner, op, other, vehicle = records
    item = grant(records)
    for user in [other, staff_user]:
        client.force_authenticate(user)
        for suffix in ['', f"{item['id']}/reviews/", f'operator-preview/?operator={op.pk}']:
            assert client.get(owner_path(vehicle)+suffix).status_code == 404
        assert client.post(owner_path(vehicle)+f"{item['id']}/revoke/").status_code == 404
    client.force_authenticate(None)
    assert client.get(ROOT+'operator/records/').status_code == 401
    client.force_authenticate(owner)
    assert client.get(ROOT+'operator/records/').status_code == 403
    client.force_authenticate(staff_user)
    assert client.get(ROOT+'operator/records/').status_code == 403


@pytest.mark.django_db
def test_operator_scope_never_opens_owner_api_or_unshared_history(records):
    client, owner, op, other, vehicle = records
    item = grant(records)
    client.force_authenticate(op)
    path = ROOT+'operator/records/'+item['id']+'/'
    result = client.get(path)
    assert result.status_code == 200 and result.data['vehicle']['notes'] == 'یادداشت خصوصی'
    assert result['Cache-Control'] == 'private, no-store'
    for suffix in ['services/', 'documents/']:
        assert client.get(path+suffix).status_code == 403
    assert client.get(path+'history/').status_code == 404
    for suffix in ['', 'services/', 'documents/', 'history/']:
        assert client.get(f'{ROOT}vehicles/{vehicle.pk}/'+suffix).status_code == 404
    assert client.patch(path, {'brand': 'تغییر'}).status_code == 405
    assert client.delete(path).status_code == 405
    client.force_authenticate(other)
    assert client.get(path).status_code == 404
    assert client.get(ROOT+'operator/records/').data['count'] == 0


@pytest.mark.django_db
def test_document_permission_cross_vehicle_download_and_audit(records):
    client, owner, op, other, vehicle = records
    doc = upload(client, vehicle.pk).data['id']
    another = VehicleRecord.objects.create(owner=owner, brand='کیا', model='سراتو', year=2023)
    another_doc = upload(client, another.pk).data['id']
    item = grant(records, allow_documents=True, allow_services=True)
    client.force_authenticate(op)
    path = ROOT+'operator/records/'+item['id']+'/'
    assert client.get(path+'services/').status_code == 200
    result = client.get(path+'documents/')
    assert result.status_code == 200 and result.data['count'] == 1
    assert 'file' not in result.data['results'][0]
    response = client.get(path+f'documents/{doc}/download/')
    assert response.status_code == 200 and response['Cache-Control'] == 'private, no-store'
    # Do not call response.close() inside pytest's database transaction: Django's
    # request_finished signal closes that connection. The iterator closes the file.
    assert b''.join(response.streaming_content).startswith(b'\x89PNG')
    assert vehicle.history.filter(action='operator_document_read', changes__operator=op.pk).exists()
    assert client.get(path+f'documents/{another_doc}/download/').status_code == 404
    assert client.post(path+'documents/', {'title': 'bad'}).status_code == 405
    client.force_authenticate(owner)
    client.post(owner_path(vehicle)+item['id']+'/revoke/')
    client.force_authenticate(op)
    assert client.get(path+f'documents/{doc}/download/').status_code == 404


@pytest.mark.django_db
@pytest.mark.parametrize('change', ['expired', 'revoked', 'role', 'inactive'])
def test_access_rechecked_on_every_endpoint(records, change):
    client, owner, op, other, vehicle = records
    item = grant(records, allow_services=True, allow_documents=True)
    if change == 'expired':
        OperatorGrant.objects.filter(pk=item['id']).update(expires_at=timezone.now()-timedelta(seconds=1))
    elif change == 'revoked':
        response = client.post(owner_path(vehicle)+item['id']+'/revoke/')
        assert response.status_code == 200 and not response.data['active']
        assert client.post(owner_path(vehicle)+item['id']+'/revoke/').status_code == 200
    elif change == 'role':
        op.role = 'buyer'; op.save(update_fields=['role'])
    else:
        op.is_active = False; op.save(update_fields=['is_active'])
    client.force_authenticate(op)
    path = ROOT+'operator/records/'+item['id']+'/'
    expected = 403 if change == 'role' else 404
    for suffix in ['', 'services/', 'documents/', 'reviews/']:
        assert client.get(path+suffix).status_code == expected
    assert client.post(path+'reviews/', {'body': 'گزارش'}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == expected


@pytest.mark.django_db
def test_reports_immutable_retry_and_owner_can_read_after_revocation(records):
    client, owner, op, other, vehicle = records
    item = grant(records)
    client.force_authenticate(op)
    path = ROOT+'operator/records/'+item['id']+'/reviews/'
    key = str(uuid4())
    body = {'body': 'لطفاً تصویر کامل کارت را ثبت کنید.'}
    response = client.post(path, body, format='json', HTTP_IDEMPOTENCY_KEY=key)
    assert response.status_code == 201 and response.data['vehicle_version'] == vehicle.version
    assert client.post(path, body, format='json', HTTP_IDEMPOTENCY_KEY=key).data['id'] == response.data['id']
    assert client.post(path, {'body': 'متن دیگر'}, format='json', HTTP_IDEMPOTENCY_KEY=key).status_code == 409
    assert client.post(path, {'body': ''}, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 400
    assert OperatorReview.objects.count() == 1
    assert client.get(ROOT+'operator/records/', {'status': 'pending'}).data['count'] == 0
    assert client.get(ROOT+'operator/records/', {'status': 'reviewed'}).data['count'] == 1
    client.force_authenticate(owner)
    client.post(owner_path(vehicle)+item['id']+'/revoke/')
    assert client.get(owner_path(vehicle)+item['id']+'/reviews/').data['results'][0]['body'] == body['body']
    assert vehicle.history.filter(action='operator_reviewed').exists()


@pytest.mark.django_db
def test_bounded_pagination_and_search_across_all_grants(records):
    client, owner, op, other, vehicle = records
    for i in range(26):
        v = VehicleRecord.objects.create(owner=owner, brand='کیا', model=f'خودرو {i}', year=2024)
        OperatorGrant.objects.create(vehicle=v, operator=op, expires_at=timezone.now()+timedelta(days=7))
    # Oldest record is beyond the first page; search must still find it.
    vehicle.model = 'نشان ویژه'; vehicle.save()
    item = grant(records)
    client.force_authenticate(op)
    path = ROOT+'operator/records/'
    first = client.get(path).data
    assert first['count'] == 27 and len(first['results']) == 12 and first['next']
    second = client.get(path, {'page': 2}).data
    assert len(second['results']) == 12 and second['previous']
    assert not set(x['id'] for x in first['results']) & set(x['id'] for x in second['results'])
    result = client.get(path, {'q': 'نشان ویژه'}).data
    assert result['count'] == 1 and result['results'][0]['id'] == item['id']
    assert client.get(path, {'q': 'a'*101}).status_code == 400
    assert client.get(path, {'status': 'invalid'}).status_code == 400
    assert client.get(path, {'page': 100}).status_code == 404
