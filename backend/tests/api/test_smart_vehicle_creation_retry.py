"""Creation keys are bound to immutable, validated vehicle input, not mutable records."""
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
BODY = {'brand': 'تویوتا', 'model': 'کمری', 'year': 2024, 'mileage': 42000, 'color': 'سفید', 'fuel': 'بنزین', 'transmission': 'اتوماتیک', 'body_type': 'سدان', 'notes': 'اطلاعات اولیه'}


def post(client, key, body=None):
    return client.post(ROOT, BODY if body is None else body, format='json', HTTP_IDEMPOTENCY_KEY=str(key))


def test_changed_payload_does_not_replay_old_vehicle(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    key = uuid4()
    first = post(api_client, key)
    assert first.status_code == 201
    response = post(api_client, key, {**BODY, 'model': 'خودروی متفاوت'})
    assert response.status_code == 409, response.data
    assert response.data['code'] == 'vehicle_creation_conflict'
    assert not {'id', 'brand', 'model'} & response.data.keys()
    assert VehicleRecord.objects.count() == 1 and VehicleHistory.objects.count() == 1


@pytest.mark.parametrize('field,value', [('brand', 'کیا'), ('year', 2023), ('mileage', 50000), ('color', 'آبی'), ('fuel', 'برقی'), ('transmission', 'دستی'), ('body_type', 'کوپه'), ('notes', 'توضیح متفاوت')])
def test_every_writable_vehicle_field_participates_in_creation_identity(api_client, buyer_user, field, value):
    api_client.force_authenticate(buyer_user)
    key = uuid4()
    first = post(api_client, key)
    before = list(VehicleRecord.objects.values())
    assert post(api_client, key, {**BODY, field: value}).status_code == 409
    assert list(VehicleRecord.objects.values()) == before
    replay = post(api_client, key)
    assert replay.status_code == 200 and replay.data['id'] == first.data['id']
    assert 'creation_fingerprint' not in replay.data


def test_equivalent_validated_defaults_whitespace_numbers_and_key_order_replay(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    key = uuid4()
    first = post(api_client, key, {'brand': ' تویوتا ', 'model': ' کمری ', 'year': '2024', 'mileage': '0'})
    assert first.status_code == 201, first.data
    normalized = {'notes': '  ', 'body_type': '', 'transmission': '', 'fuel': '', 'color': '', 'mileage': '0', 'year': 2024, 'model': 'کمری', 'brand': 'تویوتا'}
    response = post(api_client, key, normalized)
    assert response.status_code == 200 and response.data['id'] == first.data['id']
    assert VehicleRecord.objects.count() == 1 and VehicleHistory.objects.count() == 1


def test_later_edits_do_not_redefine_the_original_request_fingerprint(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    key = uuid4()
    first = post(api_client, key)
    item = VehicleRecord.objects.get(pk=first.data['id'])
    original = item.creation_fingerprint
    assert api_client.patch(f'{ROOT}{item.pk}/', {'version': 1, 'model': 'نام اصلاح‌شده', 'creation_fingerprint': 'forged'}, format='json').status_code == 200
    item.refresh_from_db()
    assert item.creation_fingerprint == original and item.version == 2
    replay = post(api_client, key)
    assert replay.status_code == 200 and replay.data['id'] == first.data['id']
    assert replay.data['model'] == 'نام اصلاح‌شده'
    conflict = post(api_client, key, {**BODY, 'model': 'نام اصلاح‌شده', 'creation_fingerprint': original})
    assert conflict.status_code == 409
    assert VehicleHistory.objects.count() == 2


def test_new_key_and_other_owner_are_distinct_creation_intents(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    key = uuid4()
    first = post(api_client, key)
    changed = post(api_client, uuid4(), {**BODY, 'model': 'جدید'})
    identical = post(api_client, uuid4())
    assert changed.status_code == identical.status_code == 201
    assert len({first.data['id'], changed.data['id'], identical.data['id']}) == 3
    other = User.objects.create(username='other-private-vehicle-owner')
    api_client.force_authenticate(other)
    own = post(api_client, key)
    assert own.status_code == 201 and own.data['id'] != first.data['id']
    assert api_client.get(f'{ROOT}{first.data["id"]}/').status_code == 404


def test_legacy_key_without_known_original_input_fails_closed(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    key = uuid4()
    first = post(api_client, key)
    VehicleRecord.objects.filter(pk=first.data['id']).update(creation_fingerprint='')
    response = post(api_client, key)
    assert response.status_code == 409 and response.data['code'] == 'vehicle_creation_unverifiable'
    assert VehicleRecord.objects.count() == 1 and VehicleHistory.objects.count() == 1


def test_replay_and_conflict_still_work_when_the_twenty_vehicle_quota_is_full(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    key = uuid4()
    first = post(api_client, key)
    VehicleRecord.objects.bulk_create([VehicleRecord(owner=buyer_user, **BODY) for _ in range(19)])
    assert post(api_client, key).status_code == 200
    assert post(api_client, key, {**BODY, 'model': 'دیگر'}).status_code == 409
    assert post(api_client, uuid4()).status_code == 403
    assert VehicleRecord.objects.count() == 20
    assert api_client.get(f'{ROOT}{first.data["id"]}/').status_code == 200


def test_invalid_retry_is_validated_instead_of_returning_a_prior_record(api_client, buyer_user):
    api_client.force_authenticate(buyer_user)
    key = uuid4()
    assert post(api_client, key).status_code == 201
    response = post(api_client, key, {**BODY, 'mileage': -1})
    assert response.status_code == 400 and 'mileage' in response.data
    assert VehicleRecord.objects.count() == 1 and VehicleHistory.objects.count() == 1


@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize('different', [False, True])
def test_parallel_retries_are_serialized_and_never_return_another_payload(api_client, buyer_user, different):
    if connection.vendor != 'postgresql': pytest.skip('Requires PostgreSQL row locks')
    key = uuid4()
    barrier = Barrier(2)

    def submit(index):
        close_old_connections()
        try:
            client = APIClient(); client.force_authenticate(User.objects.get(pk=buyer_user.pk))
            barrier.wait(timeout=10)
            body = {**BODY, 'model': f'خودرو {index}'} if different else BODY
            response = post(client, key, body)
            return response.status_code, response.data
        finally: close_old_connections()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(submit, [0, 1]))
    assert sorted(status for status, _ in results) == ([201, 409] if different else [200, 201])
    assert VehicleRecord.objects.count() == 1 and VehicleHistory.objects.count() == 1
    if not different: assert results[0][1]['id'] == results[1][1]['id']
