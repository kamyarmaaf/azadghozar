import json
from datetime import timedelta
from uuid import uuid4
from unittest.mock import patch
import pytest
from django.utils import timezone
from apps.operations.job_status import read_job_status, write_job_status
from apps.operations.models import NotificationBroadcast, ListingAlertPublication, NewsletterCampaign, NewsletterDelivery, NewsletterSubscriber
from apps.catalog.models import VehicleAuction, AuctionResult
from apps.content.models import SupportConversation, SupportMessage, SupportReplySms
from tests.api.test_catalog_api import create_active_listing

pytestmark = pytest.mark.django_db
URL = '/api/v1/operations/jobs/monitor/'


@pytest.fixture
def cron(settings, tmp_path):
    settings.BASE_DIR = tmp_path
    settings.HOSTING_MODE = True
    settings.CELERY_ENABLED = False
    settings.NEWSLETTER_EMAIL_ENABLED = False
    settings.SMSIR_SUPPORT_REPLY_TEMPLATE_ID = ''
    return tmp_path / 'tmp' / 'hosting-jobs-status.json'


def test_monitor_is_admin_only_and_read_only(api_client, buyer_user, staff_user, cron):
    assert api_client.get(URL).status_code == 401
    api_client.force_authenticate(buyer_user)
    assert api_client.get(URL).status_code == 403
    api_client.force_authenticate(staff_user)
    assert api_client.post(URL, {}).status_code == 405
    with patch('apps.operations.jobs_monitor.worker_responding', side_effect=AssertionError('Cron must not contact Celery')):
        response = api_client.get(URL)
    assert response.status_code == 200 and response['Cache-Control'] == 'private, no-store'
    assert response.data['cron']['status'] == 'missing' and response.data['status'] == 'attention'
    assert response.data['worker_responding'] is None


@pytest.mark.parametrize('scenario,expected', [('legacy', 'ok'), ('running', 'running'), ('old', 'stale'), ('error', 'failed'), ('future', 'invalid'), ('naive', 'invalid')])
def test_heartbeat_legacy_staleness_running_and_sanitizing(cron, scenario, expected):
    now = timezone.now()
    stamp = now-timedelta(minutes=10) if scenario == 'old' else now+timedelta(hours=1) if scenario == 'future' else now
    data = {'finished_at': stamp.isoformat(), 'counts': {'broadcast': 2, 'secret': 'DO-NOT-EXPOSE'}, 'errors': [], 'private': 'DO-NOT-EXPOSE'}
    if scenario == 'running': data.update(state='running', started_at=now.isoformat(), finished_at=None)
    if scenario == 'naive': data['finished_at'] = now.replace(tzinfo=None).isoformat()
    if scenario == 'error': data['errors'] = ['broadcast', 'DO-NOT-EXPOSE']
    write_job_status(data)
    result = read_job_status(now)
    assert result['status'] == expected
    assert 'DO-NOT-EXPOSE' not in json.dumps(result)
    assert not list(cron.parent.glob('.hosting-status-*'))


@pytest.mark.parametrize('body', [b'{broken', b'[]', b'x'*65537])
def test_bad_heartbeat_never_breaks_monitor(cron, body):
    cron.parent.mkdir(); cron.write_bytes(body)
    assert read_job_status()['status'] == 'invalid'


def test_real_queue_counts_ages_and_no_processing(api_client, staff_user, buyer_user, cron, django_assert_max_num_queries):
    now = timezone.now(); old = now-timedelta(minutes=10)
    write_job_status({'finished_at': now.isoformat(), 'errors': [], 'counts': {}})
    broadcast = NotificationBroadcast.objects.create(created_by=staff_user, request_key=uuid4(), title='PRIVATE BROADCAST')
    NotificationBroadcast.objects.filter(pk=broadcast.pk).update(created_at=old)
    listing = create_active_listing(buyer_user, expires_at=old)
    publication, _ = ListingAlertPublication.objects.get_or_create(listing=listing)
    ListingAlertPublication.objects.filter(pk=publication.pk).update(created_at=old)
    VehicleAuction.objects.create(listing=listing, starts_at=old-timedelta(hours=1), ends_at=old, published=True, start_price=100, min_increment=10)
    VehicleAuction.objects.create(listing=listing, starts_at=old, ends_at=now+timedelta(hours=1), published=True, start_price=100, min_increment=10)
    campaign = NewsletterCampaign.objects.create(created_by=staff_user, request_key=uuid4(), subject='PRIVATE SUBJECT', body='PRIVATE EMAIL')
    NewsletterCampaign.objects.filter(pk=campaign.pk).update(created_at=old)
    subscriber = NewsletterSubscriber.objects.create(email='private@example.com')
    NewsletterDelivery.objects.create(campaign=campaign, subscriber=subscriber, status='uncertain')
    conversation = SupportConversation.objects.create(user=buyer_user)
    message = SupportMessage.objects.create(conversation=conversation, sender='user', text='PRIVATE MESSAGE')
    SupportMessage.objects.filter(pk=message.pk).update(created_at=old)
    sms = SupportReplySms.objects.create(message=message, status='sending', phone_number='+989121112233')
    api_client.force_authenticate(staff_user)
    with django_assert_max_num_queries(15): response = api_client.get(URL)
    assert response.status_code == 200
    queues = {row['key']: row for row in response.data['queues']}
    for key in ['broadcast', 'listing_alert', 'finalize_auctions', 'expire_listings', 'newsletter', 'support_sms']:
        assert queues[key]['pending'] == 1 and queues[key]['overdue'] == 1
        assert queues[key]['oldest_age_seconds'] >= 600 and queues[key]['state'] == 'attention'
    assert queues['newsletter']['uncertain'] == 1 and not queues['newsletter']['enabled']
    assert queues['support_sms']['uncertain'] == 1
    for value in ['PRIVATE', 'private@example.com', '+989121112233']:
        assert value not in json.dumps(response.data)
    listing.refresh_from_db(); broadcast.refresh_from_db(); publication.refresh_from_db(); sms.refresh_from_db()
    assert listing.status == 'active' and broadcast.delivered_count == 0 and not publication.completed and sms.status == 'sending'
    assert not AuctionResult.objects.exists()


def test_celery_mode_does_not_report_missing_cron_as_failure(api_client, staff_user, cron, settings):
    settings.CELERY_ENABLED = True
    api_client.force_authenticate(staff_user)
    with patch('apps.operations.jobs_monitor.worker_responding', return_value=True):
        result = api_client.get(URL).data
    assert result['mode'] == 'celery' and result['cron']['status'] == 'not_required' and result['status'] == 'ok'
    with patch('apps.operations.jobs_monitor.worker_responding', return_value=False):
        assert api_client.get(URL).data['status'] == 'attention'


def test_missing_executor_is_visible(api_client, staff_user, cron, settings):
    settings.HOSTING_MODE = False
    api_client.force_authenticate(staff_user)
    assert api_client.get(URL).data['mode'] == 'disabled'
    assert api_client.get(URL).data['status'] == 'attention'
