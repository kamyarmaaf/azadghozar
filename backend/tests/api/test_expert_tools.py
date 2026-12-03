from io import BytesIO
from unittest.mock import patch
import pytest
from PIL import Image
from django.core.files.uploadedfile import SimpleUploadedFile
from apps.service_requests.models import ServiceReportAttachment
from tests.api.test_service_request_api import create_expert, create_request

pytestmark = pytest.mark.django_db
ROOT = '/api/v1/service-requests/'


def photo():
    out = BytesIO(); Image.new('RGB', (30, 20)).save(out, format='PNG')
    return SimpleUploadedFile('inspection.png', out.getvalue(), content_type='image/png')


@pytest.fixture
def mission(settings, tmp_path, buyer_user):
    settings.SMART_VEHICLE_PRIVATE_ROOT = tmp_path / 'private'
    expert = create_expert()
    item = create_request(requester=buyer_user, assigned_expert=expert, status='in_progress')
    return expert, item


def test_global_summary_ignores_page_and_filters_and_is_private(api_client, mission, buyer_user):
    expert, item = mission
    for index in range(27):
        create_request(assigned_expert=expert, status='assigned', contact_name=f'مأموریت {index}')
    create_request(status='completed')
    api_client.force_authenticate(expert)
    summary = api_client.get(ROOT+'expert/summary/?q=unknown&status=completed').data
    assert summary['total'] == 28 and summary['assigned'] == 27 and summary['in_progress'] == 1 and summary['completed'] == 0
    for term in [str(item.public_id), str(item.public_id)[:8], item.contact_phone, item.contact_name]:
        result = api_client.get(ROOT+'expert/', {'q': term, 'status': 'in_progress'})
        assert [row['id'] for row in result.data['results']] == [str(item.public_id)]
    page = api_client.get(ROOT+'expert/?status=assigned&page_size=20').data
    assert len(page['results']) == 20 and page['next']
    assert len(api_client.get(page['next']).data['results']) == 7
    api_client.force_authenticate(buyer_user)
    assert api_client.get(ROOT+'expert/summary/').status_code == 403


def test_report_files_are_atomic_private_and_visible_to_authorized_parties(api_client, mission, buyer_user, staff_user):
    expert, item = mission
    api_client.force_authenticate(expert)
    url = ROOT+f'expert/{item.public_id}/'
    result = api_client.patch(url, {'status': 'completed', 'expert_note': 'گزارش کامل بررسی', 'files': [photo()]}, format='multipart')
    assert result.status_code == 200, result.data
    document = result.data['report_attachments'][0]
    assert set(document) == {'id', 'original_name', 'content_type', 'size', 'created_at'}
    file = ServiceReportAttachment.objects.get()
    assert 'service-reports/' in file.file.name
    download = ROOT+f'{item.public_id}/report-attachments/{file.pk}/'
    for user in [expert, buyer_user, staff_user]:
        api_client.force_authenticate(user)
        response = api_client.get(download)
        assert response.status_code == 200 and response['Cache-Control'] == 'private, no-store'
        assert b''.join(response.streaming_content).startswith(b'\x89PNG')
    api_client.force_authenticate(create_expert('+989121111998'))
    assert api_client.get(download).status_code == 404
    api_client.force_authenticate(None)
    assert api_client.get(download).status_code == 401
    api_client.force_authenticate(expert)
    assert api_client.patch(url, {'status': 'completed', 'expert_note': 'گزارش کامل بررسی', 'files': [photo()]}, format='multipart').status_code == 400
    assert ServiceReportAttachment.objects.count() == 1
    api_client.force_authenticate(buyer_user)
    assert len(api_client.get(ROOT+'mine/').data['results'][0]['report_attachments']) == 1


@pytest.mark.parametrize('invalid', ['type', 'size', 'count'])
def test_invalid_files_do_not_complete_a_mission(api_client, mission, invalid):
    expert, item = mission
    files = [SimpleUploadedFile('fake.png', b'not an image')] if invalid == 'type' else ([photo() for _ in range(6)] if invalid == 'count' else [SimpleUploadedFile('big.pdf', b'x'*(5*1024*1024+1))])
    api_client.force_authenticate(expert)
    response = api_client.patch(ROOT+f'expert/{item.public_id}/', {'status': 'completed', 'expert_note': 'گزارش', 'files': files}, format='multipart')
    assert response.status_code == 400
    item.refresh_from_db(); assert item.status == 'in_progress'
    assert not ServiceReportAttachment.objects.exists()


def test_file_storage_failure_rolls_back_completion(api_client, mission):
    expert, item = mission
    api_client.force_authenticate(expert)
    with patch('django.db.models.fields.files.FieldFile.save', side_effect=OSError('test storage failure')):
        with pytest.raises(OSError):
            api_client.patch(ROOT+f'expert/{item.public_id}/', {'status': 'completed', 'expert_note': 'گزارش', 'files': [photo()]}, format='multipart')
    item.refresh_from_db(); assert item.status == 'in_progress' and item.completed_at is None
    assert not ServiceReportAttachment.objects.exists()
