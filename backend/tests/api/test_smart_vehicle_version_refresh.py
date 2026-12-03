"""Fresh private detail reads recover optimistic edit conflicts without lost updates."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

import pytest
from django.db import close_old_connections, connection
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.smartvehicles.models import VehicleHistory, VehicleRecord

pytestmark = pytest.mark.django_db
ROOT = '/api/v1/smart-vehicles/vehicles/'
BODY = {'brand': 'تویوتا', 'model': 'کمری', 'year': 2024, 'mileage': 42000, 'notes': 'یادداشت اولیه'}


def create(client, user):
    client.force_authenticate(user)
    response = client.post(ROOT, BODY, format='json', HTTP_IDEMPOTENCY_KEY=str(uuid4()))
    assert response.status_code == 201, response.data
    return response.data


def test_two_stale_readers_can_reload_and_save_without_losing_the_first_edit(api_client, buyer_user):
    first = create(api_client, buyer_user)
    url = f'{ROOT}{first["id"]}/'
    initial = api_client.get(url).data
    a = api_client.patch(url, {'version': initial['version'], 'mileage': 50000}, format='json')
    assert a.status_code == 200 and a.data['version'] == 2
    stale = api_client.patch(url, {'version': initial['version'], 'model': 'ویرایش تب دوم', 'mileage': 42000}, format='json')
    assert stale.status_code == 409 and stale.data['code'] == 'vehicle_version_conflict'
    assert stale['Cache-Control'] == 'private, no-store'
    fresh = api_client.get(url)
    assert fresh.status_code == 200 and fresh.data['version'] == 2 and fresh.data['mileage'] == 50000
    assert fresh['Cache-Control'] == 'private, no-store'
    assert fresh['X-Content-Type-Options'] == 'nosniff'
    b = api_client.patch(url, {'version': fresh.data['version'], 'model': 'ویرایش تب دوم', 'mileage': fresh.data['mileage']}, format='json')
    assert b.status_code == 200 and b.data['version'] == 3 and b.data['mileage'] == 50000
    assert VehicleHistory.objects.filter(vehicle_id=first['id']).count() == 3


def test_fresh_reads_are_read_only_and_deleted_vehicle_cannot_be_reopened(api_client, buyer_user):
    first = create(api_client, buyer_user)
    url = f'{ROOT}{first["id"]}/'
    before = VehicleRecord.objects.values().get(pk=first['id'])
    assert api_client.get(url).data['version'] == 1
    assert api_client.get(url).data['version'] == 1
    assert VehicleRecord.objects.values().get(pk=first['id']) == before
    assert VehicleHistory.objects.filter(vehicle_id=first['id']).count() == 1
    assert api_client.delete(url).status_code == 204
    missing = api_client.get(url)
    assert missing.status_code == 404 and missing['Cache-Control'] == 'private, no-store'


@pytest.mark.parametrize('staff', [False, True])
def test_fresh_detail_does_not_grant_other_accounts_or_staff_private_access(api_client, buyer_user, staff):
    first = create(api_client, buyer_user)
    other = User.objects.create(username=f'detail-other-{staff}', is_staff=staff)
    api_client.force_authenticate(other)
    response = api_client.get(f'{ROOT}{first["id"]}/')
    assert response.status_code == 404 and 'model' not in response.data


@pytest.mark.django_db(transaction=True)
def test_parallel_updates_of_one_version_have_one_winner(api_client, buyer_user):
    if connection.vendor != 'postgresql': pytest.skip('Requires PostgreSQL row locks')
    first = create(api_client, buyer_user)
    barrier = Barrier(2)

    def update(index):
        close_old_connections()
        try:
            client = APIClient(); client.force_authenticate(User.objects.get(pk=buyer_user.pk))
            barrier.wait(timeout=10)
            response = client.patch(f'{ROOT}{first["id"]}/', {'version': 1, 'model': f'تب {index}'}, format='json')
            return response.status_code, response.data
        finally: close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(update, [1, 2]))
    assert sorted(status for status, _ in results) == [200, 409]
    assert next(data for status, data in results if status == 409)['code'] == 'vehicle_version_conflict'
    item = VehicleRecord.objects.get(pk=first['id'])
    assert item.version == 2 and item.creation_fingerprint
    assert VehicleHistory.objects.filter(vehicle=item).count() == 2
