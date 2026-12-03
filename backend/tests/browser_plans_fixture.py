"""Disposable plan accounts; refuses to run against the main database."""
import json
import sys
import base64
from io import BytesIO
from pathlib import Path
from uuid import uuid4
from PIL import Image
from django.conf import settings
from django.db import transaction
from django.core.files.storage import default_storage
from django.utils import timezone
from apps.accounts.tokens import RefreshToken
from apps.accounts.models import User, ReferralPointEntry
from apps.businesses.models import (BusinessProfile, GalleryPlan, GalleryCycle,
    GalleryAllocation, GalleryPurchase, GalleryBoost, AgencyPin)
from apps.catalog.models import Brand, BodyType, VehicleListing, VehicleListingImage
from apps.operations.models import Wallet, WalletTopUp, PaymentGateway, AdminAuditEvent

assert settings.DATABASES['default']['NAME'] == 'karvo_test_db', 'Isolated DB required'
target = Path('/app/artifacts/ops/plans-browser.json')

if 'cleanup' in sys.argv:
    if target.exists():
        data = json.loads(target.read_text())
        prefix = data['prefix']
        assert prefix.startswith('plans-browser-')
        users = User.objects.filter(username__startswith=prefix)
        listings = VehicleListing.objects.filter(owner__in=users)
        files = list(VehicleListingImage.objects.filter(listing__in=listings).values_list('file', flat=True))
        with transaction.atomic():
            plans = GalleryPlan.objects.filter(business__owner__in=users)
            cycles = GalleryCycle.objects.filter(plan__in=plans)
            GalleryPurchase.objects.filter(plan__in=plans).delete()
            GalleryBoost.objects.filter(cycle__in=cycles).delete()
            AgencyPin.objects.filter(cycle__in=cycles).delete()
            GalleryAllocation.objects.filter(cycle__in=cycles).delete()
            cycles.delete()
            plans.delete()
            ReferralPointEntry.objects.filter(user__in=users).delete()
            AdminAuditEvent.objects.filter(actor__in=users).delete()
            listings.delete()
            BusinessProfile.objects.filter(owner__in=users).delete()
            WalletTopUp.objects.filter(wallet__user__in=users).delete()
            users.delete()
            Brand.objects.filter(slug=data['brand_slug']).delete()
            if data['body_created']:
                BodyType.objects.filter(name='سدان').delete()
            for gateway in data['gateways']:
                PaymentGateway.objects.update_or_create(provider=gateway['provider'], defaults={
                    'enabled': gateway['enabled'], 'priority': gateway['priority']})
            if not any(g['provider'] == 'parsian' for g in data['gateways']):
                PaymentGateway.objects.filter(provider='parsian').delete()
        for name in files:
            default_storage.delete(name)
        target.unlink()
    print('Plan browser fixtures removed.')
else:
    assert settings.WALLET_SANDBOX_ENABLED, 'Use compose.plans-browser.yaml'
    assert not target.exists(), 'Clean the previous run first'
    prefix = 'plans-browser-' + uuid4().hex + '-'
    data = {'prefix': prefix, 'brand_slug': prefix+'brand',
        'gateways': list(PaymentGateway.objects.values('provider', 'enabled', 'priority'))}
    image = BytesIO()
    Image.new('RGB', (80, 60), (20, 80, 160)).save(image, format='WEBP')
    data['image'] = base64.b64encode(image.getvalue()).decode('ascii')
    with transaction.atomic():
        PaymentGateway.objects.update_or_create(provider='parsian', defaults={'enabled': True, 'priority': 0})
        Brand.objects.create(name=prefix+'brand', name_fa='برند آزمون پلن', slug=data['brand_slug'])
        _, data['body_created'] = BodyType.objects.get_or_create(name='سدان')
        for i, tier in enumerate(['standard', 'pro', 'agency', 'low', 'upgrade', 'free', 'admin']):
            role = 'agency' if tier == 'agency' else 'buyer' if tier == 'free' else 'admin' if tier == 'admin' else 'gallery'
            user = User.objects.create_user(username=prefix+tier, role=role,
                first_name='آزمون پلن', last_name=tier, is_staff=tier == 'admin',
                phone_number='+989'+str(int(uuid4().hex[:9], 16) % 1_000_000_000).zfill(9),
                is_phone_verified=True, profile_completed_at=timezone.now(),
                province='تهران', city='تهران', address='نشانی آزمایشی')
            if role in ['gallery', 'agency']:
                BusinessProfile.objects.create(owner=user, name='مجموعه آزمون '+tier,
                    slug=prefix+tier, kind=role, verification_status='verified')
            if tier == 'low':
                Wallet.objects.filter(user=user).update(initial_credit=5_000_000, sandbox_credit=0)
            if tier == 'upgrade':
                Wallet.objects.filter(user=user).update(initial_credit=100_000_000, sandbox_credit=0)
            refresh = RefreshToken.for_user(user)
            data[tier] = {'id': user.pk, 'role': role, 'phone': user.phone_number,
                'access': str(refresh.access_token), 'refresh': str(refresh)}
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data), encoding='utf-8')
    target.chmod(0o600)
    print('Isolated plan browser fixtures ready.')
