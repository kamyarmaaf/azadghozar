import json
import sys
from pathlib import Path
from uuid import uuid4
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from apps.accounts.tokens import RefreshToken
from apps.accounts.models import User, ReferralPointEntry
from apps.businesses.models import BusinessProfile, BusinessMembership

assert settings.DATABASES['default']['NAME'] == 'karvo_test_db'
target = Path('/app/artifacts/ops/business-team-browser.json')
if 'cleanup' in sys.argv:
    if target.exists():
        data = json.loads(target.read_text())
        assert data['prefix'].startswith('team-browser-')
        users = User.objects.filter(username__startswith=data['prefix'])
        with transaction.atomic():
            BusinessProfile.objects.filter(owner__in=users).delete()
            ReferralPointEntry.objects.filter(user__in=users).delete()
            users.delete()
        target.unlink()
    print('Business team browser fixtures removed.')
else:
    assert not target.exists(), 'Clean the previous run first'
    prefix = 'team-browser-'+uuid4().hex+'-'
    data = {'prefix': prefix}
    def user(name, role='buyer'):
        return User.objects.create_user(username=prefix+name, role=role, first_name='آزمون', last_name=name,
            phone_number='+989'+str(int(uuid4().hex[:9], 16)%1000000000).zfill(9), is_phone_verified=True,
            profile_completed_at=timezone.now(), province='تهران', city='تهران', address='نشانی آزمون')
    with transaction.atomic():
        for kind in ['gallery', 'agency']:
            owner = user(kind, kind)
            business = BusinessProfile.objects.create(owner=owner, name='مجموعه تیم '+kind, kind=kind, slug=prefix+kind, verification_status='verified')
            members = []
            for i in range(1, 26):
                employee = user(kind+'-'+str(i))
                employee.first_name = 'تیم '+kind; employee.last_name = f'عضو {i:02d}'; employee.save()
                member = BusinessMembership.objects.create(business=business, user=employee, can_manage_listings=False)
                members.append({'id': member.pk, 'name': employee.get_full_name(), 'phone': employee.phone_number})
            extra = user(kind+'-extra')
            refresh = RefreshToken.for_user(owner)
            data[kind] = {'id': owner.pk, 'access': str(refresh.access_token), 'refresh': str(refresh), 'members': members,
                'extra_phone': extra.phone_number}
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data), encoding='utf-8'); target.chmod(0o600)
    print('Business team browser fixtures ready.')
