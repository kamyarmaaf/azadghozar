"""Temporary owners/listings for the isolated browser check; never the main DB."""
import json
import sys
from pathlib import Path
from uuid import uuid4
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from apps.accounts.tokens import RefreshToken
from apps.accounts.models import User, ReferralPointEntry
from apps.businesses.models import BusinessProfile
from tests.api.test_catalog_api import create_active_listing

assert settings.DATABASES['default']['NAME'] == 'karvo_test_db'
target = Path('/app/artifacts/ops/business-listings-browser.json')
if 'cleanup' in sys.argv:
    if target.exists():
        data = json.loads(target.read_text())
        assert data['prefix'].startswith('listings-browser-')
        users = User.objects.filter(username__startswith=data['prefix'])
        with transaction.atomic():
            BusinessProfile.objects.filter(owner__in=users).delete()
            ReferralPointEntry.objects.filter(user__in=users).delete()
            users.delete()
        target.unlink()
    print('Business listings browser fixtures removed.')
else:
    assert not target.exists(), 'Clean the previous run first'
    prefix = 'listings-browser-'+uuid4().hex+'-'
    data = {'prefix': prefix}
    with transaction.atomic():
        for kind in ['gallery', 'agency']:
            owner = User.objects.create_user(username=prefix+kind, role=kind, first_name='آزمون', last_name=kind,
                phone_number='+989'+str(int(uuid4().hex[:9], 16)%1000000000).zfill(9), is_phone_verified=True,
                profile_completed_at=timezone.now(), province='تهران', city='تهران', address='نشانی آزمون')
            business = BusinessProfile.objects.create(owner=owner, name='مجموعه آزمون '+kind, kind=kind, slug=prefix+kind, verification_status='verified')
            for index in range(31):
                create_active_listing(owner, business=business, model_name=f'Camry {index}', price=1000000000+index*1000000)
            special = create_active_listing(owner, business=business, brand_name='BMW', model_name='Needle', city='شیراز', status='rejected')
            token = RefreshToken.for_user(owner)
            data[kind] = {'id': owner.pk, 'access': str(token.access_token), 'refresh': str(token), 'target': special.pk}
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data), encoding='utf-8'); target.chmod(0o600)
    print('Business listings browser fixtures ready.')
