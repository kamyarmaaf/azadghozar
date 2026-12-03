import json
import sys
from pathlib import Path
from datetime import timedelta
from uuid import uuid4
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from apps.accounts.tokens import RefreshToken
from apps.accounts.models import User, ReferralPointEntry
from apps.businesses.models import BusinessProfile, GalleryPlan, GalleryCycle, GalleryPurchase, GalleryAllocation
from apps.catalog.models import VehicleListing, FreeListingPeriod
from apps.operations.models import Wallet

assert settings.DATABASES['default']['NAME'] == 'karvo_test_db'
target = Path('/app/artifacts/ops/admin-plans-browser.json')
if 'cleanup' in sys.argv:
    if target.exists():
        data = json.loads(target.read_text())
        assert data['prefix'].startswith('admin-plans-browser-')
        users = User.objects.filter(username__startswith=data['prefix'])
        with transaction.atomic():
            plans = GalleryPlan.objects.filter(business__owner__in=users)
            GalleryPurchase.objects.filter(plan__in=plans).delete()
            GalleryAllocation.objects.filter(cycle__plan__in=plans).delete()
            GalleryCycle.objects.filter(plan__in=plans).delete()
            plans.delete()
            VehicleListing.objects.filter(owner__in=users).delete()
            BusinessProfile.objects.filter(owner__in=users).delete()
            ReferralPointEntry.objects.filter(user__in=users).delete()
            users.delete()
        target.unlink()
    print('Admin plan browser fixtures removed.')
else:
    assert not target.exists(), 'Clean the previous run first'
    prefix = 'admin-plans-browser-'+uuid4().hex+'-'
    now = timezone.now()
    with transaction.atomic():
        admin = User.objects.create_user(username=prefix+'admin', role='admin', is_staff=True, first_name='مدیر آزمون', is_phone_verified=True, profile_completed_at=now)
        owner = User.objects.create_user(username=prefix+'owner', role='gallery', first_name='مدیریت', last_name='اشتراک آزمایشی', phone_number='+989'+str(int(uuid4().hex[:9], 16)%1000000000).zfill(9), is_phone_verified=True)
        business = BusinessProfile.objects.create(owner=owner, kind='gallery', name='گالری آزمون مدیریت پلن', slug=prefix+'gallery', verification_status='verified')
        old = GalleryPlan.objects.create(business=business, tier='standard', starts_at=now-timedelta(days=18), ends_at=now)
        active = GalleryPlan.objects.create(business=business, tier='pro', term_months=6, starts_at=now, ends_at=now+timedelta(days=180))
        old.replaced_by = active; old.save(update_fields=['replaced_by'])
        for plan, amount in [(old, 8000000), (active, 21000000)]:
            GalleryPurchase.objects.create(user=owner, plan=plan, tier=plan.tier, kind='plan', amount=amount, initial_debit=amount, sandbox_debit=0, request_id=uuid4())
        Wallet.objects.filter(user=owner).update(initial_credit=71000000)
        GalleryPlan.objects.bulk_create([GalleryPlan(business=business, tier='standard', starts_at=now-timedelta(days=500), ends_at=now-timedelta(days=410)) for _ in range(28)])
        listing = VehicleListing.objects.create(owner=owner, business=business, status='pending', brand_name='برندآزمون', model_name='خودروی جستجوی مدیریت پلن', production_year=2024, mileage=10, price_type='contact', description='PRIVATE-SEARCH-BODY')
        cycle = GalleryCycle.objects.create(plan=active, number=0)
        GalleryAllocation.objects.create(cycle=cycle, listing=listing)
        FreeListingPeriod.objects.create(user=owner, starts_at=now, ends_at=now+timedelta(days=30))
        seller = User.objects.create_user(username=prefix+'seller', role='seller', first_name='فروشنده', last_name='آزمون اشتراک', phone_number='+989'+str(int(uuid4().hex[:9], 16)%1000000000).zfill(9), province='تهران', city='تهران', address='نشانی آزمون', is_phone_verified=True, profile_completed_at=now)
        reserved = User.objects.create_user(username=prefix+'reserved', role='seller', first_name='فروشنده', last_name='سهمیه رزروشده', phone_number='+989'+str(int(uuid4().hex[:9], 16)%1000000000).zfill(9), province='تهران', city='تهران', address='نشانی آزمون', is_phone_verified=True, profile_completed_at=now)
        FreeListingPeriod.objects.create(user=seller, starts_at=now-timedelta(days=31), ends_at=now-timedelta(days=1), consumed=True)
        pending = VehicleListing.objects.create(owner=reserved, status='pending', brand_name='برندآزمون', model_name='سهمیه رزروشده', production_year=2024, mileage=10, price_type='contact')
        FreeListingPeriod.objects.create(user=reserved, starts_at=now, ends_at=now+timedelta(days=30), listing=pending)
    refresh = RefreshToken.for_user(admin)
    data = {'prefix': prefix, 'admin': {'id': admin.pk, 'access': str(refresh.access_token), 'refresh': str(refresh)},
        'owner_id': owner.pk, 'active_id': active.pk, 'old_id': old.pk, 'business_id': business.pk, 'listing_id': listing.pk}
    for key, user in [('seller', seller), ('reserved', reserved)]:
        token = RefreshToken.for_user(user)
        data[key] = {'id': user.pk, 'access': str(token.access_token), 'refresh': str(token)}
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(data), encoding='utf-8'); target.chmod(0o600)
    print('Admin plan browser fixtures ready.')
