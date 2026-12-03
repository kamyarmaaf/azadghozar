import json
import sys
from datetime import timedelta, date
from io import BytesIO
from pathlib import Path
from uuid import uuid4
from PIL import Image
from django.conf import settings
from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone
from apps.accounts.tokens import RefreshToken
from apps.accounts.models import User, ReferralPointEntry
from apps.smartvehicles.models import VehicleRecord, OperatorGrant, ServiceRecord, VehicleDocument
from apps.catalog.models import VehicleListing

assert settings.DATABASES['default']['NAME'] == 'karvo_test_db'
target = Path('/app/artifacts/ops/smart-operator-browser.json')
if 'cleanup' in sys.argv:
    if target.exists():
        data = json.loads(target.read_text())
        assert data['prefix'].startswith('operator-browser-')
        users = User.objects.filter(username__startswith=data['prefix'])
        with transaction.atomic():
            VehicleListing.objects.filter(owner__in=users).delete()
            VehicleRecord.objects.filter(owner__in=users).delete()
            ReferralPointEntry.objects.filter(user__in=users).delete()
            users.delete()
        target.unlink()
    print('Smart operator browser fixtures removed.')
else:
    assert not target.exists(), 'Clean the previous fixture first'
    prefix = 'operator-browser-'+uuid4().hex+'-'
    data = {'prefix': prefix}
    def user(name, role):
        obj = User.objects.create_user(username=prefix+name, first_name='آزمون', last_name=name, role=role,
            is_phone_verified=True, profile_completed_at=timezone.now(), province='تهران', city='تهران', address='نشانی آزمون')
        token = RefreshToken.for_user(obj)
        data[name] = {'id': obj.pk, 'role': role, 'access': str(token.access_token), 'refresh': str(token)}
        return obj
    with transaction.atomic():
        owner = user('owner', 'buyer'); operator = user('operator', 'smart_id_operator'); other = user('other', 'buyer')
        for i in range(26):
            v = VehicleRecord.objects.create(owner=other, brand='کیا', model=f'پرونده {i:02d}', year=2024)
            OperatorGrant.objects.create(vehicle=v, operator=operator, expires_at=timezone.now()+timedelta(days=7))
        private = VehicleRecord.objects.create(owner=owner, brand='تویوتا', model='کمری ویژه', year=2024, notes='توضیحات خصوصی مالک')
        ServiceRecord.objects.create(vehicle=private, title='تعویض روغن خصوصی', performed_on=date.today(), cost=2500000, notes='فیلتر تعویض شد')
        output = BytesIO(); Image.new('RGB', (8, 8), 'white').save(output, format='PNG')
        doc = VehicleDocument(vehicle=private, title='کارت خصوصی', original_name='car.png', content_type='image/png', size=len(output.getvalue()))
        data['vehicle'] = str(private.pk)
        for i in range(28):
            VehicleListing.objects.create(owner=owner, status='active', brand_name='صف آزمون', model_name=f'خودرو {i:02d}',
                production_year=2024, mileage=12000, city='تهران', province='تهران', price=4000000000,
                published_at=timezone.now(), is_inspected=i == 27)
        # Write the private asset last so a fixture validation failure cannot orphan it.
        doc.file.save('car.png', ContentFile(output.getvalue()), save=False)
        try:
            doc.save()
        except Exception:
            doc.file.delete(save=False)
            raise
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data), encoding='utf-8'); target.chmod(0o600)
    print('Smart operator browser fixtures ready.')
