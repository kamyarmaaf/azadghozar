"""Accounts and cleanup for the isolated support/complaints browser journey."""
import json
import os
from django.db import connection, transaction
from django.utils import timezone
from apps.accounts.models import User
from apps.operations.models import OrganizationCase
from apps.content.tasks import support_reply_sms_enabled

assert connection.settings_dict['NAME'] == 'karvo_test_db'
assert not support_reply_sms_enabled(), 'External support SMS must be disabled in this test environment'
run = os.environ['SUPPORT_JOURNEY_RUN']
assert run.isdigit() and len(run) == 13
prefix = 'support-journey-' + run + '-'
if os.environ.get('SUPPORT_JOURNEY_ACTION') == 'cleanup':
    with transaction.atomic():
        cases = OrganizationCase.objects.filter(requester__username__startswith=prefix)
        count = cases.count()
        cases.delete()
        User.objects.filter(username__startswith=prefix).delete()
    print(json.dumps({'removed_cases': count}))
else:
    assert not User.objects.filter(username__startswith=prefix).exists()
    users = {}
    with transaction.atomic():
        for i, role in enumerate(['buyer', 'admin', 'outsider']):
            user = User.objects.create_user(
                username=prefix + role, password='Browser-Fixture-2026!',
                phone_number='+989' + str(int(run[-9:]) + i).zfill(9),
                role='admin' if role == 'admin' else 'buyer', is_staff=role == 'admin',
                is_phone_verified=True, first_name='آزمون پشتیبانی', last_name=role,
                province='تهران', city='تهران', address='نشانی آزمایشی', profile_completed_at=timezone.now(),
            )
            users[role] = {'id': user.pk, 'username': user.username, 'phone': user.phone_number}
    print(json.dumps({'users': users}))
