"""Fixtures and cleanup restricted to the isolated services browser test."""
import os
from django.db import connection
from django.utils import timezone
from apps.accounts.models import User
from apps.service_requests.models import ServiceRequest
from apps.operations.models import Notification

assert connection.settings_dict['NAME'] == 'karvo_test_db'
if os.environ.get('SERVICE_JOURNEY_CLEANUP') == '1':
    requests = ServiceRequest.objects.filter(
        requester__username='browser-audit-buyer',
        contact_name__startswith='ServiceJourney ',
        details__startswith='Services browser fixture ',
    )
    Notification.objects.filter(service_event__service_request__in=requests).delete()
    count = requests.count()
    requests.delete()
    print(f'Removed {count} isolated service requests')
else:
    user, _ = User.objects.get_or_create(username='browser-service-expert', defaults={'phone_number': '+989120009196'})
    user.role = User.Role.EXPERT
    user.is_active = True
    user.is_staff = False
    user.is_phone_verified = True
    user.first_name = 'کارشناس'
    user.last_name = 'آزمون خدمات'
    user.profile_completed_at = timezone.now()
    user.province = 'تهران'
    user.city = 'تهران'
    user.address = 'نشانی آزمایشی خدمات'
    user.set_password('Browser-Fixture-2026!')
    user.save()
    print(f'Isolated service expert ready: {user.pk}')
