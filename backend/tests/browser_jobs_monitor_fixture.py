import base64
import json
import sys
from pathlib import Path
from uuid import uuid4
from datetime import timedelta
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from apps.accounts.tokens import RefreshToken
from apps.accounts.models import User, ReferralPointEntry
from apps.operations.models import NotificationBroadcast
from apps.operations.job_status import write_job_status

assert settings.DATABASES['default']['NAME'] == 'karvo_test_db'
assert settings.HOSTING_MODE and not settings.CELERY_ENABLED
target = Path('/app/artifacts/ops/jobs-monitor-browser.json')
heartbeat = Path(settings.BASE_DIR) / 'tmp' / 'hosting-jobs-status.json'
if 'cleanup' in sys.argv:
    if target.exists():
        data = json.loads(target.read_text()); assert data['prefix'].startswith('jobs-browser-')
        with transaction.atomic():
            users = User.objects.filter(username__startswith=data['prefix'])
            NotificationBroadcast.objects.filter(created_by__in=users).delete()
            ReferralPointEntry.objects.filter(user__in=users).delete()
            users.delete()
        if data['original_status'] is None:
            heartbeat.unlink(missing_ok=True)
        else:
            heartbeat.write_bytes(base64.b64decode(data['original_status'])); heartbeat.chmod(0o600)
        target.unlink()
    print('Jobs monitor browser fixtures removed; original heartbeat restored.')
else:
    assert not target.exists(), 'Clean the previous fixture first'
    prefix = 'jobs-browser-'+uuid4().hex+'-'
    data = {'prefix': prefix, 'original_status': base64.b64encode(heartbeat.read_bytes()).decode() if heartbeat.exists() else None}
    # Preserve restoration information before replacing the test heartbeat.
    target.parent.mkdir(parents=True, exist_ok=True)
    with transaction.atomic():
        user = User.objects.create_user(username=prefix+'admin', role='admin', is_staff=True, first_name='مدیر', last_name='آزمون',
            phone_number='+989'+str(int(uuid4().hex[:9], 16)%1000000000).zfill(9), is_phone_verified=True,
            profile_completed_at=timezone.now(), province='تهران', city='تهران', address='نشانی آزمون')
        token = RefreshToken.for_user(user)
        data.update(id=user.pk, access=str(token.access_token), refresh=str(token))
        item = NotificationBroadcast.objects.create(created_by=user, request_key=uuid4(), title='PRIVATE MONITOR FIXTURE')
        NotificationBroadcast.objects.filter(pk=item.pk).update(created_at=timezone.now()-timedelta(minutes=20))
        target.write_text(json.dumps(data)); target.chmod(0o600)
    write_job_status({'finished_at': (timezone.now()-timedelta(minutes=10)).isoformat(), 'counts': {'broadcast': 1}, 'errors': ['broadcast']})
    print('Jobs monitor browser fixtures ready.')
