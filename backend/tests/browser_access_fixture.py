"""Two private accounts, never run against the main database."""
import os
import json
from uuid import uuid4
from django.db import connection, transaction
from django.utils import timezone
from apps.accounts.models import User
from apps.operations.models import Notification, OrganizationCase, ListingAlert

assert connection.settings_dict['NAME'] == 'karvo_test_db'
run = os.environ['ACCESS_JOURNEY_RUN']
assert run.isdigit() and len(run) == 13
prefix = 'access-journey-' + run + '-'
if os.environ.get('ACCESS_JOURNEY_ACTION') == 'cleanup':
    OrganizationCase.objects.filter(requester__username__startswith=prefix).delete()
    User.objects.filter(username__startswith=prefix).delete()
    print(json.dumps({'cleaned': True}))
else:
    assert not User.objects.filter(username__startswith=prefix).exists()
    users = {}
    with transaction.atomic():
        for i, role in enumerate(['alpha', 'beta']):
            user = User.objects.create_user(username=prefix + role, password='Browser-Fixture-2026!', role='buyer',
                phone_number='+989' + str(int(run[-9:]) + i).zfill(9),
                is_phone_verified=True, first_name='آزمون دسترسی', last_name=role,
                profile_completed_at=timezone.now(), province='تهران', city='تهران', address='نشانی آزمون')
            marker = f'PRIVATE-{role.upper()}-{run}'
            case = OrganizationCase.objects.create(requester=user, subject=marker, description=marker + ' شرح خصوصی')
            notice = Notification.objects.create(user=user, title=marker, body=marker + ' پاسخ خصوصی')
            alert = ListingAlert.objects.create(user=user, client_request_id=uuid4(), name=marker, max_price=4_000_000_000)
            users[role] = {'id': user.pk, 'username': user.username, 'marker': marker, 'case': case.pk, 'notice': notice.pk, 'alert': alert.pk}
    print(json.dumps(users))
