"""Isolated marketplace pressure drill. Run via manage.py shell, never production.

MARKETPLACE_LOAD_ACTION=seed|profile|http|fanout|cleanup; LOAD_STAGE=before|after.
Only pressure-v2-* accounts/listings/publications are created or removed.
"""
import json
import math
import os
import random
import threading
import time
import uuid
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests
from django.db import connection
from django.db.models import Max
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import AccessToken

from apps.accounts.models import User
from apps.catalog.models import VehicleListing
from apps.operations.listing_alerts import (
    deliver_listing_alerts, matching_alerts, process_alert_batch,
    record_publication, recover_listing_alerts,
)
from apps.operations.models import ListingAlert, ListingAlertPublication, Notification

assert connection.settings_dict['NAME'] == 'karvo_test_db', 'Isolated test DB required'
PREFIX = 'pressure-v2-'
OUT = Path('/app/artifacts/ops/marketplace')
OUT.mkdir(parents=True, exist_ok=True)
STAGE = os.environ.get('LOAD_STAGE', 'before')
assert STAGE in ('before', 'after')


def save(name, data):
    (OUT / f'{STAGE}-{name}.json').write_text(json.dumps(data, ensure_ascii=False, indent=2))
    summary = {key: value for key, value in data.items() if key not in ('queries', 'matching_plan', 'matching_plans_by_batch')} if name == 'profile' else data
    print(json.dumps(summary, ensure_ascii=False), flush=True)


def own_listings():
    return VehicleListing.objects.filter(owner__username=PREFIX + 'owner')


def seed():
    assert not User.objects.filter(username__startswith=PREFIX).exists(), 'Clean prior drill first'
    owner = User.objects.create(username=PREFIX + 'owner', password='!', role='seller')
    for start in range(0, 5000, 500):
        User.objects.bulk_create([User(username=f'{PREFIX}user-{i:05}', password='!', role='buyer',
                                      is_active=i % 10 != 9) for i in range(start, start + 500)])
    users = list(User.objects.filter(username__startswith=PREFIX + 'user-').order_by('username'))
    now = timezone.now()
    for start in range(0, 50000, 500):
        VehicleListing.objects.bulk_create([
            VehicleListing(owner=owner, brand_name=['Toyota', 'BMW', 'Mercedes', 'Lexus'][i % 4],
                model_name=f'PressureCar {i:06}', production_year=2015 + i % 10, mileage=i * 11,
                price_type='fixed', price=3000000000 + i * 100000, status='active',
                city='تهران' if i % 2 == 0 else 'کیش', province='تهران', plate_type='free_zone',
                free_zone='کیش', published_at=now, description='شرح کامل آزمایشی ' * 40)
            for i in range(start, start + 500)])
    for start in range(0, 5000, 100):
        batch = []
        for i in range(start, start + 100):
            group = i % 10
            for j in range(20):
                batch.append(ListingAlert(user=users[i], client_request_id=uuid.uuid4(), name=f'drill {j}',
                    enabled=group != 5, brand_name='Toyota' if j < 2 and group != 8 else 'BMW',
                    model_name='Camry' if j == 1 else '', city='شیراز' if group == 7 else '',
                    max_price=3000000000 if group == 6 else 4000000000,
                    min_year=2025 if j >= 2 else None))
        ListingAlert.objects.bulk_create(batch, batch_size=500)
    # Bulk creation intentionally bypasses publication signals for historical listings.
    VehicleListing.objects.bulk_create([VehicleListing(owner=owner, brand_name=brand,
        model_name=f'Camry {suffix}', production_year=2024, mileage=10000, price_type='fixed',
        price=price, status='pending', city='تهران', province='تهران', plate_type='national')
        for suffix, brand, price in [('A', 'Toyota', 3900000000), ('B', 'Toyota', 3800000000), ('C', 'Lexus', 9000000000)]])
    with connection.cursor() as cursor:
        for model in (User, VehicleListing, ListingAlert):
            cursor.execute(f'ANALYZE {connection.ops.quote_name(model._meta.db_table)}')
    save('seed', {'users': len(users), 'listings': own_listings().count(),
                  'alerts': ListingAlert.objects.filter(user__in=users).count(), 'expected_recipients_per_match': 2500})


def publication(listing):
    return ListingAlertPublication.objects.create(listing=listing,
        upper_alert_id=ListingAlert.objects.aggregate(v=Max('id'))['v'],
        snapshot={k: getattr(listing, k) for k in ('owner_id', 'brand_name', 'model_name', 'city',
                    'plate_type', 'production_year', 'mileage', 'price', 'price_type')})


def percentile(values, p):
    return round(sorted(values)[max(0, math.ceil(len(values) * p) - 1)], 2) if values else None


PATHS = [
    ('newest', '/api/v1/catalog/listings/?summary=true&page_size=20'),
    ('brand_budget', '/api/v1/catalog/listings/?summary=true&page_size=20&brand=Toyota&price_max=4000000000'),
    ('search', '/api/v1/catalog/listings/?summary=true&page_size=20&q=PressureCar%200024'),
    ('cheapest', '/api/v1/catalog/listings/?summary=true&page_size=20&ordering=cheapest'),
    ('deep_page', '/api/v1/catalog/listings/?summary=true&page_size=20&page=1000'),
    ('my_alerts', '/api/v1/operations/listing-alerts/?page=2'),
]


def profile():
    target = own_listings().get(model_name='Camry A')
    ListingAlertPublication.objects.filter(listing=target).delete()
    own_listings().filter(pk=target.pk).update(status='active')
    pub = publication(target)
    result = {'queries': {}, 'matching_plan': None}
    qs = matching_alerts(pub).order_by('user_id').values_list('user_id', flat=True).distinct()[:500]
    result['matching_plan'] = qs.explain(analyze=True, buffers=True)
    started = time.perf_counter()
    batches = 0
    with CaptureQueriesContext(connection) as captured:
        while not process_alert_batch(pub.pk):
            batches += 1
    result['fanout_ms'] = round((time.perf_counter() - started) * 1000, 2)
    result['batch_count'] = batches
    result['query_count'] = len(captured)
    assert Notification.objects.filter(listing_publication=pub).count() == 2500
    result['matching_plans_by_batch'] = []
    for user_offset in (0, 1000, 2500, 4000):
        threshold = User.objects.filter(username=f'{PREFIX}user-{user_offset:05}').get().pk
        batch_qs = matching_alerts(pub).filter(user_id__gt=threshold).order_by('user_id').values_list('user_id', flat=True).distinct()[:500]
        result['matching_plans_by_batch'].append(batch_qs.explain(analyze=True, buffers=True))
    client = APIClient(HTTP_HOST='backend')
    for name, path in PATHS:
        client.force_authenticate(User.objects.get(username=PREFIX + 'user-00000') if name == 'my_alerts' else None)
        assert client.get(path).status_code == 200  # Warm imports/connections separately.
        samples = []
        for _ in range(5):
            started = time.perf_counter()
            with CaptureQueriesContext(connection) as queries:
                response = client.get(path)
            assert response.status_code == 200, (name, response.status_code, response.content[:250])
            samples.append((time.perf_counter() - started) * 1000)
        result['queries'][name] = {'p50_ms': percentile(samples, .5), 'p95_ms': percentile(samples, .95),
                                  'queries': len(queries), 'response_bytes': len(response.content),
                                  'sql': [q['sql'] for q in queries]}
        result['queries'][name]['plans'] = []
        with connection.cursor() as cursor:
            for q in queries:
                if q['sql'].lstrip().upper().startswith('SELECT'):
                    cursor.execute('EXPLAIN (ANALYZE, BUFFERS) ' + q['sql'])
                    result['queries'][name]['plans'].append('\n'.join(row[0] for row in cursor.fetchall()))
    pub.delete()
    # FK is SET_NULL; delete only this drill's orphan notifications too.
    Notification.objects.filter(user__username__startswith=PREFIX).delete()
    own_listings().filter(pk=target.pk).update(status='pending')
    save('profile', result)


def check(name, data):
    rows = data['results']
    assert len(rows) <= (10 if name == 'my_alerts' else 20)
    for row in rows:
        assert 'description' not in row and 'content' not in row
        if name == 'brand_budget':
            assert row['brand_name'].lower() == 'toyota' and int(row['price']) <= 4000000000
        if name == 'search':
            assert 'pressurecar' in row['model_name'].lower() and '0024' in row['model_name']
    if name == 'cheapest':
        prices = [int(row['price']) for row in rows if row['price'] is not None]
        assert prices == sorted(prices)
    if name == 'my_alerts':
        assert data['count'] == 20 and len(rows) == 10


def http():
    assert own_listings().count() == 50003
    token = str(AccessToken.for_user(User.objects.get(username=PREFIX + 'user-00000')))
    with requests.Session() as warmup:
        for name, path in PATHS:
            response = warmup.get('http://backend:8000' + path,
                headers={'Authorization': 'Bearer ' + token} if name == 'my_alerts' else {}, timeout=20)
            assert response.status_code == 200
            check(name, response.json())
    phases = []
    for phase, concurrency, duration in [('baseline', 4, 12), ('steady', 12, 18), ('spike', 24, 12), ('recovery', 4, 12)]:
        deadline = time.monotonic() + duration
        lock = threading.Lock()
        records, failures, sizes = defaultdict(list), [], []
        started_phase = time.monotonic()
        def client(index):
            rng = random.Random(923 + index)
            with requests.Session() as session:
                while time.monotonic() < deadline:
                    name, path = rng.choice(PATHS)
                    headers = {'Authorization': 'Bearer ' + token} if name == 'my_alerts' else {}
                    started = time.monotonic()
                    failure = None
                    size = 0
                    try:
                        response = session.get('http://backend:8000' + path, headers=headers, timeout=12)
                        assert response.status_code == 200, f'HTTP {response.status_code}: {response.text[:100]}'
                        size = len(response.content)
                        assert size < 128 * 1024
                        check(name, response.json())
                    except Exception as exc:
                        failure = f'{name}: {type(exc).__name__}: {exc}'
                    elapsed = (time.monotonic() - started) * 1000
                    with lock:
                        records[name].append(elapsed)
                        sizes.append(size)
                        if failure:
                            failures.append(failure)
        with ThreadPoolExecutor(max_workers=concurrency) as pool:
            list(pool.map(client, range(concurrency)))
        samples = [v for group in records.values() for v in group]
        phases.append({'phase': phase, 'clients': concurrency, 'requests': len(samples),
            'elapsed_seconds': round(time.monotonic() - started_phase, 2), 'p50_ms': percentile(samples, .5),
            'p95_ms': percentile(samples, .95), 'max_ms': round(max(samples), 2),
            'max_response_bytes': max(sizes), 'failure_count': len(failures), 'failures': failures[:10],
            'endpoints': {k: {'requests': len(v), 'p95_ms': percentile(v, .95)} for k, v in records.items()}})
        print(json.dumps(phases[-1], ensure_ascii=False), flush=True)
    save('http', phases)
    assert all(p['failure_count'] == 0 for p in phases), 'HTTP/contract errors'
    assert phases[0]['p95_ms'] < 2000 and phases[-1]['p95_ms'] < 2000, 'Slow baseline/recovery'


def fanout():
    targets = list(own_listings().filter(model_name__startswith='Camry ').order_by('model_name'))
    expected = set(User.objects.filter(username__startswith=PREFIX + 'user-').values_list('id', 'username'))
    expected = {pk for pk, name in expected if int(name.rsplit('-', 1)[1]) % 10 < 5}
    assert len(expected) == 2500
    Notification.objects.filter(user__username__startswith=PREFIX).delete()
    ListingAlertPublication.objects.filter(listing__in=targets).delete()
    own_listings().filter(pk__in=[v.pk for v in targets]).update(status='active')
    publications = [publication(v) for v in targets]
    # Commit one partial batch, then let the real worker resume it via recovery.
    assert process_alert_batch(publications[0].pk) is False
    assert Notification.objects.filter(listing_publication=publications[0]).count() == 500
    started = time.monotonic()
    recover_listing_alerts.delay()
    for pub in publications:
        for _ in range(3):
            deliver_listing_alerts.delay(pub.pk)
    deadline = time.monotonic() + 90
    while ListingAlertPublication.objects.filter(pk__in=[p.pk for p in publications], completed=False).exists():
        assert time.monotonic() < deadline, 'Worker did not finish within 90 seconds'
        time.sleep(.2)
    results = []
    for target, pub in zip(targets, publications):
        received = list(Notification.objects.filter(listing_publication=pub).values_list('user_id', flat=True))
        desired = expected if target.brand_name == 'Toyota' else set()
        assert set(received) == desired and len(received) == len(desired), 'Missing/duplicate/incorrect recipient'
        results.append({'listing': target.model_name, 'recipients': len(received),
                        'missing': len(desired - set(received)), 'unexpected': len(set(received) - desired),
                        'duplicates': len(received) - len(set(received))})
    # Measure synchronous publication cost with the worker performing all fanout.
    target = targets[1]  # Matching Toyota: publication must not insert 2500 notices inline.
    Notification.objects.filter(listing_publication__listing=target).delete()
    ListingAlertPublication.objects.filter(listing=target).delete()
    own_listings().filter(pk=target.pk).update(status='pending', published_at=None)
    target.refresh_from_db()
    started_publish = time.monotonic()
    target.status = 'active'
    target.save(update_fields=['status'])
    publish_ms = (time.monotonic() - started_publish) * 1000
    new_publication = ListingAlertPublication.objects.get(listing=target)
    response = requests.get('http://backend:8000/api/v1/catalog/listings/?summary=true&page_size=20', timeout=12)
    assert response.status_code == 200
    check('newest', response.json())
    deadline = time.monotonic() + 60
    while not ListingAlertPublication.objects.get(pk=new_publication.pk).completed:
        assert time.monotonic() < deadline
        time.sleep(.2)
    final_recipients = list(Notification.objects.filter(listing_publication=new_publication).values_list('user_id', flat=True))
    assert set(final_recipients) == expected and len(final_recipients) == len(expected)
    save('fanout', {'worker_elapsed_ms': round((time.monotonic() - started) * 1000, 2),
         'publication_request_ms': round(publish_ms, 2), 'resumed_after_500': True,
         'published_matching_recipients': 2500, 'parallel_listing_request_status': response.status_code,
         'duplicate_jobs_per_publication': 3, 'results': results})


def cleanup():
    own_listings().delete()
    User.objects.filter(username__startswith=PREFIX).delete()
    assert not User.objects.filter(username__startswith=PREFIX).exists()
    save('cleanup', {'remaining_drill_accounts': 0, 'remaining_drill_listings': own_listings().count()})


action = os.environ.get('MARKETPLACE_LOAD_ACTION')
assert action in ('seed', 'profile', 'http', 'fanout', 'cleanup'), 'Explicit action required'
globals()[action]()
