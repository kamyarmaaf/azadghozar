from urllib.parse import urlsplit

import pytest
from django.utils import timezone
from apps.accounts.models import User
from apps.catalog.models import ListingFavorite, VehicleListing

pytestmark = pytest.mark.django_db
ROOT = '/api/v1/catalog/favorites/'


def seed(user, count=29):
    cars = VehicleListing.objects.bulk_create([
        VehicleListing(owner=user, brand_name='Toyota', model_name=f'Favorite {index}',
                       production_year=2024, mileage=index, price_type='fixed', price=1000000000,
                       status='active', published_at=timezone.now())
        for index in range(count)
    ])
    ListingFavorite.objects.bulk_create([ListingFavorite(user=user, listing=car) for car in cars])
    return cars


def test_pages_are_bounded_stable_and_do_not_return_other_accounts(api_client, buyer_user):
    cars = seed(buyer_user)
    other = User.objects.create_user(username='other-favorite-pages')
    foreign = seed(other, 1)[0]
    api_client.force_authenticate(buyer_user)
    first = api_client.get(ROOT)
    assert first.status_code == 200 and first.data['count'] == 29
    assert first['Cache-Control'] == 'private, no-store'
    assert len(first.data['results']) == 12 and first.data['previous'] is None
    ids = [item['listing']['id'] for item in first.data['results']]
    for _ in range(2):
        first = api_client.get(urlsplit(first.data['next']).path + '?' + urlsplit(first.data['next']).query)
        ids += [item['listing']['id'] for item in first.data['results']]
    assert len(ids) == len(set(ids)) == 29 and first.data['next'] is None
    assert set(ids) == {car.pk for car in cars} and foreign.pk not in ids


def test_page_size_cap_small_preview_and_out_of_range(api_client, buyer_user):
    seed(buyer_user)
    api_client.force_authenticate(buyer_user)
    assert len(api_client.get(ROOT, {'page_size': 100000}).data['results']) == 24
    preview = api_client.get(ROOT, {'page_size': 3})
    assert len(preview.data['results']) == 3 and preview.data['count'] == 29
    missing = api_client.get(ROOT, {'page': 50})
    assert missing.status_code == 404 and missing['Cache-Control'] == 'private, no-store'


def test_membership_only_checks_requested_ids_in_one_query(api_client, buyer_user, django_assert_num_queries):
    cars = seed(buyer_user, 101)
    other = User.objects.create_user(username='other-favorite-status')
    foreign = seed(other, 1)[0]
    VehicleListing.objects.filter(pk=cars[1].pk).update(status='pending')
    api_client.force_authenticate(buyer_user)
    with django_assert_num_queries(1):
        response = api_client.get(ROOT + 'status/', {'ids': f'{cars[0].pk},{cars[1].pk},{foreign.pk},99999999,{cars[0].pk}'})
    assert response.status_code == 200 and response.data == {'favorite_ids': [cars[0].pk]}
    assert response['Cache-Control'] == 'private, no-store'
    all_ids = ','.join(str(car.pk) for car in cars[:100])
    assert api_client.get(ROOT + 'status/', {'ids': all_ids}).status_code == 200
    assert api_client.get(ROOT + 'status/', {'ids': all_ids + f',{cars[-1].pk}'}).status_code == 400


@pytest.mark.parametrize('ids', ['', '-1', '0', '1,,2', '1.2', 'abc', '۹', '999999999999999999999999'])
def test_invalid_membership_queries_are_rejected(api_client, buyer_user, ids):
    api_client.force_authenticate(buyer_user)
    response = api_client.get(ROOT + 'status/', {'ids': ids})
    assert response.status_code == 400 and response['Cache-Control'] == 'private, no-store'


def test_favorites_require_authentication(api_client):
    for url in [ROOT, ROOT + 'status/?ids=1']:
        response = api_client.get(url)
        assert response.status_code == 401 and response['Cache-Control'] == 'private, no-store'


def test_removing_the_last_item_of_a_page_preserves_other_favorites(api_client, buyer_user):
    cars = seed(buyer_user, 13)
    api_client.force_authenticate(buyer_user)
    last = api_client.get(ROOT, {'page': 2}).data['results']
    assert len(last) == 1
    removed = last[0]['listing']['id']
    assert api_client.delete(f'{ROOT}{removed}/').status_code == 204
    assert api_client.get(ROOT, {'page': 2}).status_code == 404
    first = api_client.get(ROOT)
    assert first.data['count'] == 12 and first.data['next'] is None
    assert len(first.data['results']) == 12
