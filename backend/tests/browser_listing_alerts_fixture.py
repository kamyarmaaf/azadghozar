"""Isolated accounts/listings for the real alert worker browser journey."""
import json
import os
from django.db import connection, transaction
from django.utils import timezone
from apps.accounts.models import User
from apps.catalog.models import VehicleListing
from apps.operations.models import ListingAlertPublication

assert connection.settings_dict['NAME'] == 'karvo_test_db'
run = os.environ['ALERT_JOURNEY_RUN']
assert run.isdigit() and len(run) == 13
prefix = 'alert-journey-' + run + '-'
action = os.environ.get('ALERT_JOURNEY_ACTION', 'seed')
if action == 'cleanup':
    listings = VehicleListing.objects.filter(owner__username=prefix + 'owner')
    count = listings.count()
    listings.delete()
    User.objects.filter(username__startswith=prefix).delete()
    print(json.dumps({'removed_listings': count}))
elif action == 'status':
    listing_id = int(os.environ['ALERT_JOURNEY_LISTING'])
    event = ListingAlertPublication.objects.get(listing_id=listing_id, listing__owner__username=prefix + 'owner')
    print(json.dumps({'completed': event.completed}))
else:
    assert not User.objects.filter(username__startswith=prefix).exists()
    users, ids = {}, {}
    with transaction.atomic():
        for index, role in enumerate(['buyer', 'seller', 'admin', 'owner']):
            user = User.objects.create_user(username=prefix + role, password='Browser-Fixture-2026!',
                phone_number='+989' + str(int(run[-9:]) + index).zfill(9),
                role='seller' if role == 'owner' else role, is_staff=role == 'admin',
                is_phone_verified=True, first_name='آزمون هشدار', last_name=role,
                province='تهران', city='تهران', address='نشانی آزمون', profile_completed_at=timezone.now())
            users[role] = {'id': user.pk, 'username': user.username}
        for name, price, brand, active in [
            ('old', 3_000_000_000, 'Toyota', True), ('match', 3_900_000_000, 'Toyota', False),
            ('expensive', 4_100_000_000, 'Toyota', False), ('other', 3_700_000_000, 'BMW', False),
            ('paused', 3_600_000_000, 'Toyota', False), ('edited_out', 3_400_000_000, 'Toyota', False),
            ('edited_in', 2_900_000_000, 'Toyota', False),
        ]:
            item = VehicleListing.objects.create(owner_id=users['owner']['id'], status='active' if active else 'pending',
                brand_name=brand, model_name='Camry AlertJourney ' + run + ' ' + name,
                production_year=2024, mileage=5000, price_type='fixed', price=price,
                city='تهران', province='تهران', plate_type='national', description='Listing alert browser fixture ' + run)
            ids[name] = item.pk
    print(json.dumps({'users': users, 'listings': ids}))
