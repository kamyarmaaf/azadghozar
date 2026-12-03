from io import StringIO
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4
import json
import pytest
from django.conf import settings
from django.core.management import call_command
from django.db import connection, transaction
from django.test import Client
from django.utils import timezone
from apps.accounts.models import User
from apps.operations.models import NotificationBroadcast, Notification, SiteSettings
from apps.operations.tasks import enqueue_broadcast
from apps.operations.newsletter import enqueue_newsletter
from apps.operations.listing_alerts import enqueue_publication


@pytest.mark.django_db
def test_hosting_has_shared_cache_and_write_serialization():
    assert connection.vendor == 'sqlite'
    assert connection.settings_dict['OPTIONS']['transaction_mode'] == 'IMMEDIATE'
    assert not settings.CELERY_ENABLED and settings.CHANNEL_LAYERS == {}
    assert settings.SESSION_COOKIE_SECURE and settings.CSRF_COOKIE_SECURE
    assert connection.features.has_select_for_update is False


@pytest.mark.django_db
def test_no_disabled_task_uses_redis():
    with patch('celery.app.base.Celery.connection_for_write', side_effect=AssertionError('Redis must not be called')):
        enqueue_broadcast(1); enqueue_newsletter(1); enqueue_publication(1)


@pytest.mark.django_db
def test_queue_is_durable_without_celery(api_client, staff_user, buyer_user):
    api_client.force_authenticate(staff_user)
    result = api_client.post('/api/v1/operations/notification-broadcasts/', {
        'request_key': str(uuid4()), 'title': 'اعلان هاست', 'body': 'متن واقعی',
    }, format='json')
    assert result.status_code == 202, result.data
    item = NotificationBroadcast.objects.get()
    assert item.status == 'queued' and not Notification.objects.filter(broadcast=item).exists()


@pytest.mark.django_db(transaction=True)
def test_hosting_jobs_delivers_bounded_broadcast_once_and_maintenance_skips(settings, tmp_path, buyer_user, staff_user):
    settings.BASE_DIR = tmp_path
    item = NotificationBroadcast.objects.create(created_by=staff_user, request_key=uuid4(), title='اعلان آزمون', upper_user_id=max(buyer_user.pk, staff_user.pk), audience_count=2)
    # No network work exists in this fixture; all external adapters remain mocked.
    output = StringIO()
    call_command('hosting_jobs', stdout=output)
    call_command('hosting_jobs', stdout=output)
    item.refresh_from_db()
    assert item.status == 'completed'
    assert Notification.objects.filter(broadcast=item).count() == 2
    status = json.loads((tmp_path / 'tmp/hosting-jobs-status.json').read_text())
    assert status['errors'] == []
    (tmp_path / 'tmp/hosting-maintenance').touch()
    call_command('hosting_jobs', stdout=output)
    assert 'Deployment in progress' in output.getvalue()


@pytest.mark.django_db
def test_public_media_served_in_production_but_private_and_traversal_denied(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path / 'public-media'; settings.MEDIA_ROOT.mkdir()
    (settings.MEDIA_ROOT / 'car.png').write_bytes(b'public-image')
    private = tmp_path / 'private-media'; private.mkdir(); (private / 'document.pdf').write_bytes(b'private')
    client = Client()
    response = client.get('/media/car.png')
    assert response.status_code == 200 and response['X-Content-Type-Options'] == 'nosniff'
    for url in ['/media/../private-media/document.pdf', '/media/%2e%2e/private-media/document.pdf', '/media/.hidden', '/private-media/document.pdf']:
        assert client.get(url).status_code in [400, 404]


@pytest.mark.django_db
def test_hosting_maintenance_and_readiness_without_broker(settings, tmp_path):
    settings.BASE_DIR = tmp_path
    client = Client()
    with patch('apps.operations.health.broker_probe', side_effect=AssertionError('No broker expected')):
        assert client.get('/api/ready/').status_code == 200
    (tmp_path / 'tmp').mkdir(); (tmp_path / 'tmp/hosting-maintenance').touch()
    response = client.get('/api/health/')
    assert response.status_code == 503 and response['Cache-Control'] == 'no-store'
