import json
from datetime import timedelta
from pathlib import Path
import sys
from uuid import uuid4
from django.conf import settings
from django.utils import timezone
from apps.accounts.tokens import RefreshToken
from apps.accounts.models import User
from apps.businesses.models import BusinessProfile
from apps.catalog.models import VehicleListing
from apps.content.models import FrequentlyAskedQuestion
from apps.operations.models import AdminAuditEvent, ListingActivity, OrganizationCase, OrganizationPermit

assert settings.DATABASES['default']['NAME'] == 'karvo_test_db'
target = Path('/app/artifacts/ops/reports-browser.json')
if 'cleanup' in sys.argv:
    if target.exists():
        data = json.loads(target.read_text()); prefix = data['prefix']
        assert prefix.startswith('reports-browser-')
        AdminAuditEvent.objects.filter(actor_id__in=[data['admin']['id'], data['org']['id']]).delete()
        FrequentlyAskedQuestion.objects.filter(question__startswith=prefix).delete()
        OrganizationCase.objects.filter(requester__username__startswith=prefix).delete()
        OrganizationPermit.objects.filter(business__slug__startswith=prefix).delete()
        ListingActivity.objects.filter(listing__owner__username__startswith=prefix).delete()
        VehicleListing.objects.filter(owner__username__startswith=prefix).delete()
        BusinessProfile.objects.filter(slug__startswith=prefix).delete()
        User.objects.filter(username__startswith=prefix).delete()
        target.unlink()
    print('Report fixtures removed.')
else:
    assert not target.exists()
    prefix = 'reports-browser-' + uuid4().hex + '-'; data = {'prefix': prefix}
    for role in ['admin', 'org', 'buyer']:
        user = User.objects.create_user(username=prefix+role, first_name='آزمون گزارش', last_name=role,
            role=role, is_staff=role=='admin', is_phone_verified=True)
        token = RefreshToken.for_user(user)
        data[role] = {'id': user.pk, 'access': str(token.access_token), 'refresh': str(token)}
    owner = User.objects.get(pk=data['buyer']['id']); org = User.objects.get(pk=data['org']['id'])
    profile = BusinessProfile.objects.create(owner=owner, kind='gallery', name='مجموعه گزارش آزمایشی', slug=prefix+'gallery')
    OrganizationPermit.objects.create(business=profile, reference=prefix+'ref', issuer='مرجع آزمون', status='recorded', note='PRIVATE-REPORT-NOTE', reviewed_by=org)
    for index in range(28):
        OrganizationCase.objects.create(requester=owner, subject='PRIVATE-REPORT-SUBJECT', description='PRIVATE-REPORT-DESCRIPTION', status='new')
    listing = VehicleListing.objects.create(owner=owner, brand_name='خودرو', model_name='گزارش آزمایشی', production_year=2024, mileage=0, price_type='contact')
    for index in range(5):
        event = ListingActivity.objects.create(listing=listing, kind='view')
        ListingActivity.objects.filter(pk=event.pk).update(created_at=timezone.now()-timedelta(minutes=index+1))
    target.parent.mkdir(parents=True, exist_ok=True); target.write_text(json.dumps(data)); target.chmod(0o600)
    print('Report fixtures ready.')
