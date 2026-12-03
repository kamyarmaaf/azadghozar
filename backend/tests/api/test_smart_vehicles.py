from datetime import date, timedelta
from io import BytesIO
from uuid import uuid4

import pytest
from PIL import Image
from django.core.files.uploadedfile import SimpleUploadedFile
from apps.smartvehicles.models import VehicleRecord, VehicleDocument, VehicleHistory
from apps.smartvehicles.storage import private_storage

ROOT = '/api/v1/smart-vehicles/vehicles/'
PAYLOAD = {'brand': 'تویوتا', 'model': 'کمری', 'year': 2024, 'mileage': 42000, 'color': 'سفید'}


@pytest.fixture(autouse=True)
def private_root(settings, tmp_path):
    settings.SMART_VEHICLE_PRIVATE_ROOT = tmp_path / 'private'


def create(client, key=None):
    response = client.post(ROOT, PAYLOAD, format='json', HTTP_IDEMPOTENCY_KEY=str(key or uuid4()))
    assert response.status_code in (200, 201), response.data
    return response


def png():
    data = BytesIO()
    Image.new('RGB', (4, 4), 'white').save(data, format='PNG')
    return SimpleUploadedFile('vehicle.png', data.getvalue(), content_type='image/png')


def upload(client, pk, key=None):
    return client.post(f'{ROOT}{pk}/documents/', {'title': 'کارت خودرو', 'file': png()}, format='multipart', HTTP_IDEMPOTENCY_KEY=str(key or uuid4()))


@pytest.mark.django_db
def test_auth_owner_only_including_staff_and_nested_ids(api_client, buyer_user, staff_user):
    assert api_client.get(ROOT).status_code == 401
    api_client.force_authenticate(buyer_user)
    assert api_client.get(ROOT + 'not-a-uuid/').status_code == 404
    pk = create(api_client).data['id']
    doc = upload(api_client, pk).data['id']
    other = create(api_client).data['id']
    assert api_client.get(f'{ROOT}{other}/documents/{doc}/download/').status_code == 404
    api_client.force_authenticate(staff_user)
    assert api_client.get(ROOT).data['count'] == 0
    for suffix in ['', 'services/', 'documents/', 'history/', f'documents/{doc}/download/']:
        assert api_client.get(f'{ROOT}{pk}/{suffix}').status_code == 404
    assert api_client.patch(f'{ROOT}{pk}/', {'model': 'changed', 'version': 1}, format='json').status_code == 404
    assert api_client.delete(f'{ROOT}{pk}/').status_code == 404


@pytest.mark.django_db
def test_vehicle_retry_validation_version_and_history(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    key = uuid4()
    first = create(api_client, key).data
    assert create(api_client, key).data['id'] == first['id']
    assert VehicleRecord.objects.count() == 1
    path = f"{ROOT}{first['id']}/"
    response = api_client.patch(path, {'mileage': 50000, 'version': 1}, format='json')
    assert response.status_code == 200 and response.data['version'] == 2
    assert api_client.patch(path, {'mileage': 60000, 'version': 1}, format='json').status_code == 409
    assert api_client.patch(path, {'mileage': -1, 'version': 2}, format='json').status_code == 400
    items = api_client.get(path + 'history/').data['results']
    assert len(items) == 2
    assert items[0]['changes']['mileage'] == {'before': 42000, 'after': 50000}
    assert api_client.post(ROOT, PAYLOAD, format='json').status_code == 400


@pytest.mark.django_db
def test_service_crud_date_and_idempotency(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    path = f"{ROOT}{create(api_client).data['id']}/"
    key = str(uuid4())
    body = {'title': 'تعویض روغن', 'performed_on': str(date.today()), 'cost': 2500000, 'notes': 'روغن و فیلتر'}
    response = api_client.post(path + 'services/', body, format='json', HTTP_IDEMPOTENCY_KEY=key)
    assert response.status_code == 201, response.data
    pk = response.data['id']
    assert api_client.post(path + 'services/', body, format='json', HTTP_IDEMPOTENCY_KEY=key).data['id'] == pk
    assert api_client.get(path + 'services/').data['count'] == 1
    assert api_client.patch(path + f'services/{pk}/', {'cost': 3000000}, format='json').status_code == 200
    body['performed_on'] = str(date.today() + timedelta(days=2))
    assert api_client.post(path + 'services/', body, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 400
    assert api_client.delete(path + f'services/{pk}/').status_code == 204
    assert api_client.get(path + 'services/').data['count'] == 0
    assert set(item['action'] for item in api_client.get(path + 'history/').data['results']) == {'vehicle_created', 'service_created', 'service_updated', 'service_deleted'}


@pytest.mark.django_db
def test_document_download_private_storage_retry_and_delete(api_client, buyer_user, django_capture_on_commit_callbacks):
    api_client.force_authenticate(buyer_user)
    pk = create(api_client).data['id']; key = uuid4()
    response = upload(api_client, pk, key)
    assert response.status_code == 201, response.data
    doc_id = response.data['id']
    assert 'file' not in response.data and 'url' not in response.data
    assert upload(api_client, pk, key).data['id'] == doc_id
    assert VehicleDocument.objects.count() == 1
    obj = VehicleDocument.objects.get(pk=doc_id)
    assert private_storage.exists(obj.file.name)
    with pytest.raises(NotImplementedError):
        obj.file.url
    downloaded = api_client.get(f'{ROOT}{pk}/documents/{doc_id}/download/')
    assert downloaded.status_code == 200
    assert downloaded['Cache-Control'] == 'private, no-store'
    assert downloaded['X-Content-Type-Options'] == 'nosniff'
    assert 'attachment' in downloaded['Content-Disposition']
    assert b''.join(downloaded.streaming_content).startswith(b'\x89PNG')
    with django_capture_on_commit_callbacks(execute=True):
        assert api_client.delete(f'{ROOT}{pk}/documents/{doc_id}/').status_code == 204
    assert not private_storage.exists(obj.file.name)
    assert api_client.get(f'{ROOT}{pk}/documents/{doc_id}/download/').status_code == 404


@pytest.mark.django_db
def test_fake_or_oversized_file_rejected(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    path = f"{ROOT}{create(api_client).data['id']}/documents/"
    valid = png().read()
    for data in [b'<script>bad</script>', valid[:45], b'x' * (5 * 1024 * 1024 + 1)]:
        response = api_client.post(path, {'title': 'مدرک', 'file': SimpleUploadedFile('fake.png', data, content_type='image/png')}, format='multipart', HTTP_IDEMPOTENCY_KEY=str(uuid4()))
        assert response.status_code == 400, response.data
    assert not VehicleDocument.objects.exists()


@pytest.mark.django_db
def test_bounded_pagination_and_owner_quota(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    for _ in range(20):
        create(api_client)
    first = api_client.get(ROOT).data
    second = api_client.get(ROOT + '?page=2').data
    assert len(first['results']) == 12 and len(second['results']) == 8
    assert not ({str(row['id']) for row in first['results']} & {str(row['id']) for row in second['results']})
    assert api_client.post(ROOT, PAYLOAD, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4())).status_code == 403
    pk = first['results'][0]['id']
    VehicleHistory.objects.bulk_create([VehicleHistory(vehicle_id=pk, action='vehicle_updated', title='تغییر') for _ in range(35)])
    assert len(api_client.get(f'{ROOT}{pk}/history/').data['results']) == 12


@pytest.mark.django_db
def test_vehicle_delete_cascades_and_removes_private_files(api_client, buyer_user, django_capture_on_commit_callbacks):
    api_client.force_authenticate(buyer_user)
    pk = create(api_client).data['id']; doc = upload(api_client, pk).data['id']
    name = VehicleDocument.objects.get(pk=doc).file.name
    with django_capture_on_commit_callbacks(execute=True):
        assert api_client.delete(f'{ROOT}{pk}/').status_code == 204
    assert not private_storage.exists(name)
    assert not VehicleHistory.objects.exists() and not VehicleDocument.objects.exists()


@pytest.mark.django_db
def test_document_quota_is_enforced_server_side(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    pk = create(api_client).data['id']
    VehicleDocument.objects.bulk_create([VehicleDocument(vehicle_id=pk, title='مدرک', file=f'quota-fixture-{index}', original_name='fixture.png', content_type='image/png', size=1) for index in range(30)])
    assert upload(api_client, pk).status_code == 403
    assert VehicleDocument.objects.count() == 30
