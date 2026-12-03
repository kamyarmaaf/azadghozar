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
from apps.businesses.models import BusinessProfile
from apps.catalog.models import VehicleListing
from tests.api.test_catalog_api import create_active_listing

assert settings.DATABASES['default']['NAME'] == 'karvo_test_db'
target = Path('/app/artifacts/ops/org-directory-browser.json')
if 'cleanup' in sys.argv:
    if target.exists():
        data = json.loads(target.read_text()); assert data['prefix'].startswith('org-directory-browser-')
        users = User.objects.filter(username__startswith=data['prefix'])
        with transaction.atomic():
            VehicleListing.objects.filter(owner__in=users).delete()
            BusinessProfile.objects.filter(owner__in=users).delete()
            ReferralPointEntry.objects.filter(user__in=users).delete()
            users.delete()
        target.unlink()
    print('Organization directory browser fixtures removed.')
else:
    assert not target.exists()
    prefix = 'org-directory-browser-'+uuid4().hex+'-'
    data = {'prefix': prefix}
    def user(name, role='buyer'):
        return User.objects.create_user(username=prefix+name, role=role, first_name='آزمون', last_name=name,
            phone_number='+989'+str(int(uuid4().hex[:9], 16)%1000000000).zfill(9), is_phone_verified=True,
            profile_completed_at=timezone.now(), province='تهران', city='تهران', address='نشانی آزمون')
    with transaction.atomic():
        org, owner = user('org', 'org'), user('owner')
        token = RefreshToken.for_user(org)
        data.update(id=org.pk, access=str(token.access_token), refresh=str(token))
        listing = create_active_listing(owner, brand_name='BMW', model_name='Needle', city='شیراز', free_zone='قشم', plate_type='temporary_import', production_year=2024, price=2000000000)
        data['listing'] = listing.pk
        business = BusinessProfile.objects.create(owner=owner, name='Needle مجموعه', slug=prefix+'needle', city='شیراز', kind='agency', verification_status='pending', import_license_number='LIC-NEEDLE', import_license_expires_at=timezone.localdate()-timedelta(days=1))
        data['business'] = business.pk
        for index in range(24):
            create_active_listing(owner, model_name=f'Camry {index}', city='تهران', price=3000000000+index)
            BusinessProfile.objects.create(owner=user(f'owner-{index}'), name=f'مجموعه {index}', slug=prefix+str(index), city='تهران', kind='gallery', verification_status='verified', license_expires_at=timezone.localdate()+timedelta(days=1))
        create_active_listing(owner, model_name='Private Pending', status='pending')
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data)); target.chmod(0o600)
    print('Organization directory browser fixtures ready.')
