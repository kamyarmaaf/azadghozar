from datetime import timedelta
import pytest
from django.utils import timezone
from apps.accounts.models import User
from apps.businesses.models import BusinessProfile
from tests.api.test_catalog_api import create_active_listing

pytestmark = pytest.mark.django_db
BASE = '/api/v1/operations/organization/'


@pytest.fixture
def organization():
    return User.objects.create_user(username='directory-org', role='org')


def test_directory_access_is_unchanged(api_client, buyer_user, staff_user, organization):
    for kind in ['listings', 'businesses']:
        path = BASE+kind+'/'
        api_client.force_authenticate(None); assert api_client.get(path).status_code == 401
        api_client.force_authenticate(buyer_user); assert api_client.get(path).status_code == 403
        for user in [organization, staff_user, User.objects.create_user(username='supervisor-'+kind, role='free_zone_supervisor')]:
            api_client.force_authenticate(user)
            assert api_client.get(path).status_code == 200


def test_listing_filters_search_all_pages_keep_active_scope_and_minimal_fields(api_client, buyer_user, organization, django_assert_max_num_queries):
    for index in range(23):
        create_active_listing(buyer_user, price=100+index, model_name=f'Camry {index}')
    target = create_active_listing(buyer_user, brand_name='BMW', model_name='Needle', city='شیراز', free_zone='قشم', plate_type='temporary_import', production_year=2024, price=200, description='PRIVATE BODY', contact_number='09120000000')
    create_active_listing(buyer_user, brand_name='BMW', model_name='Needle', status='pending', city='شیراز', price=200)
    unknown = create_active_listing(buyer_user, price=None, price_type='contact')
    api_client.force_authenticate(organization)
    path = BASE+'listings/'
    with django_assert_max_num_queries(2): first = api_client.get(path, {'ordering': 'cheapest'})
    assert first['Cache-Control'] == 'private, no-store'
    assert first.data['count'] == 25 and len(first.data['results']) == 20
    second = api_client.get(first.data['next'])
    assert len(second.data['results']) == 5 and second.data['results'][-1]['id'] == unknown.pk
    params = dict(q='BMW Needle', city='شیراز', free_zone='قشم', plate_type='temporary_import', price_min=200, price_max=200, year_min=2024, year_max=2024)
    result = api_client.get(path, params)
    assert result.status_code == 200 and [row['id'] for row in result.data['results']] == [target.pk]
    assert 'PRIVATE' not in str(result.data) and '09120000000' not in str(result.data)
    assert set(result.data['results'][0]) == {'id', 'brand_name', 'model_name', 'city', 'free_zone', 'plate_type', 'production_year', 'price', 'status'}
    assert api_client.get(path, {'q': str(target.pk)}).data['results'][0]['id'] == target.pk
    assert api_client.get(path, {'q': 'BMW', 'plate_type': 'national'}).data['count'] == 0
    assert api_client.get(path, {'page': 999}).status_code == 404


def test_business_filters_include_kind_state_city_and_registered_expiry(api_client, organization, django_assert_max_num_queries):
    today = timezone.localdate()
    for index in range(23):
        owner = User.objects.create_user(username=f'directory-owner-{index}')
        BusinessProfile.objects.create(owner=owner, name=f'مرکز {index}', slug=f'directory-{index}', city='تهران', kind='gallery', verification_status='verified', license_expires_at=today)
    owner = User.objects.create_user(username='directory-needle', phone_number='+989121234567')
    target = BusinessProfile.objects.create(owner=owner, name='Needle گالری', slug='directory-needle', city='شیراز', kind='agency', verification_status='pending', import_license_number='LIC-123', import_license_expires_at=today-timedelta(days=1), description='PRIVATE DESCRIPTION')
    api_client.force_authenticate(organization)
    path = BASE+'businesses/'
    with django_assert_max_num_queries(2): page = api_client.get(path)
    assert page.data['count'] == 24 and len(page.data['results']) == 20
    assert len(api_client.get(page.data['next']).data['results']) == 4
    result = api_client.get(path, dict(q='Needle LIC-123', city='شیراز', business_kind='agency', verification_status='pending', license_state='expired'))
    assert [row['id'] for row in result.data['results']] == [target.pk]
    assert 'owner' not in result.data['results'][0] and 'PRIVATE' not in str(result.data) and '+989121234567' not in str(result.data)
    assert api_client.get(path, {'license_state': 'current'}).data['count'] == 23
    assert api_client.get(path, {'license_state': 'undated'}).data['count'] == 0
    assert api_client.get(path, {'business_kind': 'gallery', 'verification_status': 'pending'}).data['count'] == 0


@pytest.mark.parametrize('kind,query', [
    ('listings', {'price_min': '-1'}), ('listings', {'price_max': '9'*25}),
    ('listings', {'year_min': 2025, 'year_max': 2020}), ('listings', {'price_min': 200, 'price_max': 100}),
    ('listings', {'plate_type': 'bad'}), ('listings', {'ordering': 'brand_name;DROP TABLE'}),
    ('businesses', {'business_kind': 'bad'}), ('businesses', {'verification_status': 'bad'}),
    ('businesses', {'license_state': 'bad'}), ('businesses', {'q': 'x'*101}),
])
def test_invalid_filters_are_reported(api_client, organization, kind, query):
    api_client.force_authenticate(organization)
    assert api_client.get(BASE+kind+'/', query).status_code == 400
