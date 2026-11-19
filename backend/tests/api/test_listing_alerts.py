from uuid import uuid4
from unittest.mock import patch
import pytest
from django.utils import timezone
from apps.accounts.models import User
from apps.catalog.models import Brand, VehicleModel, VehicleListing
from apps.operations.models import ListingAlert, ListingAlertPublication, Notification
from apps.operations.listing_alerts import process_alert_batch, deliver_listing_alerts, recover_listing_alerts, matching_alerts

BASE = '/api/v1/operations/listing-alerts/'


def alert(user, **kwargs):
    return ListingAlert.objects.create(user=user, client_request_id=uuid4(), name='خودروی دلخواه', max_price=4_000_000_000, **kwargs)


def listing(**kwargs):
    owner = User.objects.create_user(username='seller-' + str(uuid4()), role='seller')
    data = dict(owner=owner, status='pending', brand_name='Toyota', model_name='Camry', production_year=2024,
                mileage=5000, price_type='fixed', price=4_000_000_000, city='تهران', province='تهران', plate_type='national')
    data.update(kwargs)
    return VehicleListing.objects.create(**data)


def publish(item):
    item.status = 'active'
    item.published_at = timezone.now()
    item.save()
    return ListingAlertPublication.objects.get(listing=item)


@pytest.mark.django_db
def test_private_crud_validation_idempotency_and_limit(api_client, buyer_user, staff_user):
    assert api_client.get(BASE).status_code == 401
    api_client.force_authenticate(buyer_user)
    body = {'client_request_id': str(uuid4()), 'name': 'تا چهار میلیارد', 'max_price': '4000000000'}
    first = api_client.post(BASE, body, format='json')
    assert first.status_code == 201
    assert first.data['max_price'] == '4000000000'
    assert api_client.post(BASE, body, format='json').status_code == 200
    assert api_client.post(BASE, {**body, 'name': 'مبلغ دیگر'}, format='json').status_code == 409
    assert ListingAlert.objects.filter(user=buyer_user).count() == 1
    detail = BASE + str(first.data['id']) + '/'
    assert api_client.patch(detail, {'min_price': '5000000000'}, format='json').status_code == 400
    assert api_client.patch(detail, {'enabled': False}, format='json').status_code == 200
    for bad in ({'name': 'همه'}, {'name': 'بد', 'max_price': -1}, {'name': 'بد', 'min_year': 10}):
        assert api_client.post(BASE, {'client_request_id': str(uuid4()), **bad}, format='json').status_code == 400
    api_client.force_authenticate(staff_user)
    assert api_client.get(BASE).data['count'] == 0
    for method in ('get', 'patch', 'delete'):
        response = getattr(api_client, method)(detail, {}, format='json')
        assert response.status_code == 404
    api_client.force_authenticate(buyer_user)
    for _ in range(19):
        alert(buyer_user)
    assert len(api_client.get(BASE).data['results']) == 10
    assert api_client.get(BASE).data['next']
    assert api_client.post(BASE, {**body, 'client_request_id': str(uuid4())}, format='json').status_code == 400
    assert api_client.delete(detail).status_code == 204


@pytest.mark.django_db
def test_all_conditions_aliases_budget_boundaries_and_duplicate_alerts(buyer_user):
    brand, _ = Brand.objects.get_or_create(name='Toyota', defaults={'name_fa': 'تویوتا', 'slug': 'toyota-alerts'})
    brand.name_fa = 'تویوتا'; brand.save()
    model, _ = VehicleModel.objects.get_or_create(brand=brand, name='Camry', defaults={'name_fa': 'کمری', 'slug': 'camry-alerts'})
    model.name_fa = 'کمری'; model.save()
    localized = alert(buyer_user, brand_name='تویوتا', model_name='کمری', city='تهران', plate_type='national', min_year=2020, max_mileage=10000)
    duplicate = alert(buyer_user)
    item = listing()
    assert not ListingAlertPublication.objects.filter(listing=item).exists()
    publication = publish(item)
    assert set(matching_alerts(publication).values_list('pk', flat=True)) == {localized.pk, duplicate.pk}
    assert process_alert_batch(publication.pk, 1) is False
    assert process_alert_batch(publication.pk, 1) is True
    assert process_alert_batch(publication.pk, 1) is True
    assert Notification.objects.filter(user=buyer_user, listing_publication=publication).count() == 1
    item.status = 'pending'; item.save()
    item.status = 'active'; item.save()
    assert ListingAlertPublication.objects.filter(listing=item).count() == 1
    assert Notification.objects.filter(user=buyer_user).count() == 1


@pytest.mark.django_db
@pytest.mark.parametrize('changes', [
    {'price': 4_000_000_001}, {'price_type': 'contact'}, {'price': None, 'price_type': 'contact'},
    {'brand_name': 'BMW'}, {'model_name': 'Corolla'}, {'city': 'شیراز'},
    {'plate_type': 'free_zone', 'free_zone': 'کیش'}, {'production_year': 2019}, {'mileage': 10001},
])
def test_nonmatching_listings_do_not_notify(buyer_user, changes):
    alert(buyer_user, brand_name='Toyota', model_name='Camry', city='تهران', plate_type='national', min_year=2020, max_mileage=10000)
    publication = publish(listing(**changes))
    assert process_alert_batch(publication.pk)
    assert not Notification.objects.filter(user=buyer_user).exists()


@pytest.mark.django_db
def test_no_backfill_for_new_alerts_paused_inactive_deleted_and_owner(buyer_user):
    early = publish(listing())
    existing = alert(buyer_user)
    assert process_alert_batch(early.pk)
    assert not Notification.objects.filter(user=buyer_user).exists()
    existing.enabled = False; existing.save()
    paused = publish(listing())
    process_alert_batch(paused.pk)
    existing.enabled = True; existing.save()
    own = publish(listing(owner=buyer_user))
    process_alert_batch(own.pk)
    buyer_user.is_active = False; buyer_user.save()
    inactive = publish(listing()); process_alert_batch(inactive.pk)
    buyer_user.is_active = True; buyer_user.save()
    removed = publish(listing()); existing.delete(); process_alert_batch(removed.pk)
    assert not Notification.objects.filter(user=buyer_user, listing_publication__isnull=False).exists()


@pytest.mark.django_db
def test_publication_snapshot_and_edits_do_not_send_old_matches(buyer_user):
    saved = alert(buyer_user)
    item = listing(); publication = publish(item)
    # The event describes the newly published listing, even if edited before delivery.
    item.price = 8_000_000_000; item.save()
    process_alert_batch(publication.pk)
    assert Notification.objects.filter(user=buyer_user).count() == 1
    saved.max_price = 10_000_000_000; saved.save()
    next_item = listing(price=9_000_000_000); event = publish(next_item)
    saved.name = 'ویرایش پس از انتشار'; saved.save()
    process_alert_batch(event.pk)
    assert Notification.objects.filter(user=buyer_user).count() == 1


@pytest.mark.django_db
def test_bounded_batches_recovery_atomic_failure_and_private_listing_link(api_client, buyer_user, staff_user):
    users = [buyer_user] + [User.objects.create_user(username=f'alert-user-{i}') for i in range(4)]
    for user in users:
        alert(user)
        alert(user)
    item = listing(); event = publish(item)
    with patch('apps.operations.listing_alerts.Notification.objects.bulk_create', side_effect=RuntimeError('simulate failure')):
        with pytest.raises(RuntimeError):
            process_alert_batch(event.pk, 2)
    event.refresh_from_db(); assert event.last_user_id == 0
    with patch('apps.operations.listing_alerts.enqueue_publication') as queue:
        recover_listing_alerts()
        queue.assert_called_once_with(event.pk)
    assert not process_alert_batch(event.pk, 2)
    assert not process_alert_batch(event.pk, 2)
    deliver_listing_alerts(event.pk)
    deliver_listing_alerts(event.pk)
    assert event.notifications.count() == 5
    api_client.force_authenticate(buyer_user)
    data = api_client.get('/api/v1/operations/notifications/').data['results'][0]
    assert data['listing_id'] == item.pk
    path = f"/api/v1/operations/notifications/{data['id']}/"
    assert '4,000,000,000' in api_client.get(path).data['body']
    api_client.force_authenticate(staff_user)
    assert api_client.get(path).status_code == 404
    api_client.force_authenticate(buyer_user)
    item.status = 'sold'; item.save()
    assert api_client.get(path).data['listing_id'] is None


@pytest.mark.django_db
def test_publication_is_enqueued_after_commit_and_survives_broker_failure(buyer_user, django_capture_on_commit_callbacks):
    alert(buyer_user)
    item = listing()
    with patch('apps.operations.listing_alerts.enqueue_publication') as queue:
        with django_capture_on_commit_callbacks(execute=True):
            event = publish(item)
            queue.assert_not_called()
        queue.assert_called_once_with(event.pk)
    next_item = listing()
    with patch('apps.operations.listing_alerts.deliver_listing_alerts.app.connection_for_write', side_effect=OSError('broker unavailable')):
        with django_capture_on_commit_callbacks(execute=True):
            queued = publish(next_item)
    queued.refresh_from_db()
    assert not queued.completed
    with patch('apps.operations.listing_alerts.enqueue_publication') as queue:
        recover_listing_alerts()
        assert queued.pk in [call.args[0] for call in queue.call_args_list]
