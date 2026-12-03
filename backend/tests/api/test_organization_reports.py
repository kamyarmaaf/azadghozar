import csv
from io import StringIO
from unittest.mock import patch
import pytest
from apps.accounts.models import User
from apps.businesses.models import BusinessProfile
from apps.operations.models import OrganizationCase, OrganizationPermit

ROOT = '/api/v1/operations/reports/organization/'


@pytest.fixture
def organization(db):
    return User.objects.create_user(username='report-org', role='org')


@pytest.mark.django_db
def test_organization_report_permissions_and_state_validation(api_client, buyer_user, organization):
    for suffix in ['summary/', 'rows/', 'export/']:
        assert api_client.get(ROOT+suffix).status_code == 401
    api_client.force_authenticate(buyer_user)
    assert api_client.get(ROOT+'summary/').status_code == 403
    api_client.force_authenticate(organization)
    assert api_client.get(ROOT+'summary/').status_code == 200
    assert api_client.get(ROOT+'rows/?dataset=permits&state=resolved').status_code == 400
    assert api_client.get(ROOT+'rows/?days=999').status_code == 400
    assert api_client.get('/api/v1/operations/reports/audit/').status_code == 403


@pytest.mark.django_db
def test_rows_and_complete_csv_are_filtered_bounded_and_private(api_client, buyer_user, organization):
    for index in range(28):
        OrganizationCase.objects.create(requester=buyer_user, subject='PRIVATE PHONE 09121234567', description='SECRET description', response='SECRET response', status='resolved' if index < 2 else 'new')
    api_client.force_authenticate(organization)
    first = api_client.get(ROOT+'rows/?dataset=cases').data
    assert first['count'] == 28 and len(first['results']) == 25
    assert 'PRIVATE' not in str(first) and 'SECRET' not in str(first)
    assert len(api_client.get(ROOT+'rows/?dataset=cases&page=2').data['results']) == 3
    summary = api_client.get(ROOT+'summary/').data
    assert summary['totals']['cases'] == 28 and summary['groups']['cases'] == {'new': 26, 'resolved': 2}
    response = api_client.get(ROOT+'export/?dataset=cases&state=new')
    assert response.status_code == 200 and response['Cache-Control'] == 'private, no-store'
    content = b''.join(response.streaming_content).decode('utf-8-sig')
    assert len(list(csv.reader(StringIO(content)))) == 27
    assert 'PRIVATE' not in content and 'SECRET' not in content and '09121234567' not in content


@pytest.mark.django_db
def test_permits_export_prevents_csv_formulas_and_caps_large_exports(api_client, buyer_user, organization):
    profile = BusinessProfile.objects.create(owner=buyer_user, kind='gallery', name='=HYPERLINK("bad")', slug='csv-report-test')
    OrganizationPermit.objects.create(business=profile, reference='@SUM(1+1)', issuer='+CMD', reviewed_by=organization, status='recorded', note='PRIVATE NOTE')
    api_client.force_authenticate(organization)
    response = api_client.get(ROOT+'export/?dataset=permits')
    content = b''.join(response.streaming_content).decode('utf-8-sig')
    row = list(csv.reader(StringIO(content)))[1]
    assert any(value.startswith("'=HYPERLINK") for value in row)
    assert "'@SUM(1+1)" in row and "'+CMD" in row and 'PRIVATE NOTE' not in content
    with patch('apps.operations.organization_reports.EXPORT_LIMIT', 0):
        assert api_client.get(ROOT+'export/?dataset=permits').status_code == 413
