import pytest
from apps.accounts.models import User
from apps.businesses.models import BusinessProfile
from tests.api.test_catalog_api import create_active_listing


@pytest.mark.django_db
@pytest.mark.parametrize('kind', ['gallery', 'agency'])
def test_business_listing_search_is_global_paginated_and_private(api_client, buyer_user, kind):
    buyer_user.role = kind
    buyer_user.save(update_fields=['role'])
    business = BusinessProfile.objects.create(owner=buyer_user, kind=kind, name='آزمون', slug='filters-'+kind)
    for index in range(28):
        create_active_listing(buyer_user, business=business, model_name=f'Camry {index}', price=100 + index)
    target = create_active_listing(buyer_user, business=business, brand_name='BMW', model_name='Needle', city='شیراز', status='rejected')
    outsider = User.objects.create_user(username='outsider-'+kind)
    create_active_listing(outsider, brand_name='BMW', model_name='Needle', city='شیراز', status='rejected')
    api_client.force_authenticate(buyer_user)
    url = '/api/v1/catalog/listings/'
    params = {'mine': 'true', 'page_size': 25, 'q': 'Camry', 'status': 'active', 'ordering': 'cheapest'}
    first = api_client.get(url, params)
    assert first.status_code == 200 and first.data['count'] == 28
    assert len(first.data['results']) == 25 and first.data['next']
    second = api_client.get(url, {**params, 'page': 2})
    assert len(second.data['results']) == 3 and not second.data['next']
    ids = [row['id'] for page in [first, second] for row in page.data['results']]
    assert len(set(ids)) == 28
    for term in ['BMW', 'Needle', 'شیراز', 'BMW Needle شیراز']:
        filtered = api_client.get(url, {**params, 'q': term, 'status': 'rejected'})
        assert filtered.data['count'] == 1
        assert [row['id'] for row in filtered.data['results']] == [target.pk]
    assert api_client.get(url, {**params, 'q': 'Needle'}).data['results'] == []
