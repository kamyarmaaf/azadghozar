import json
import sys
from pathlib import Path
from uuid import uuid4
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from apps.accounts.tokens import RefreshToken
from apps.accounts.models import User, ReferralPointEntry
from apps.service_requests.models import ServiceRequest

assert settings.DATABASES['default']['NAME'] == 'karvo_test_db'
target = Path('/app/artifacts/ops/expert-tools-browser.json')
if 'cleanup' in sys.argv:
    if target.exists():
        data = json.loads(target.read_text()); assert data['prefix'].startswith('expert-browser-')
        users = User.objects.filter(username__startswith=data['prefix'])
        with transaction.atomic():
            ServiceRequest.objects.filter(requester__in=users).delete()
            ReferralPointEntry.objects.filter(user__in=users).delete()
            users.delete()
        target.unlink()
    print('Expert browser fixtures removed.')
else:
    assert not target.exists()
    prefix = 'expert-browser-'+uuid4().hex+'-'
    data = {'prefix': prefix}
    with transaction.atomic():
        for role in ['expert', 'buyer', 'admin']:
            user = User.objects.create_user(username=prefix+role, role=role, is_staff=role == 'admin', first_name='آزمون', last_name=role,
                phone_number='+989'+str(int(uuid4().hex[:9], 16)%1000000000).zfill(9), is_phone_verified=True,
                profile_completed_at=timezone.now(), province='تهران', city='تهران', address='نشانی آزمون')
            token = RefreshToken.for_user(user)
            data[role] = {'id': user.pk, 'access': str(token.access_token), 'refresh': str(token)}
        for index in range(27):
            mission = ServiceRequest.objects.create(requester_id=data['buyer']['id'], assigned_expert_id=data['expert']['id'],
                service_type='inspection', status='in_progress' if index == 0 else 'assigned',
                contact_name='Needle' if index == 0 else f'مأموریت {index}', contact_phone='+989121112233', vehicle_type='سواری')
            if index == 0: data['target'] = str(mission.public_id)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data)); target.chmod(0o600)
    print('Expert browser fixtures ready.')
