import json
import sys
from datetime import timedelta
from pathlib import Path
from uuid import uuid4
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from apps.accounts.tokens import RefreshToken
from apps.accounts.models import User, ReferralPointEntry, PointRedemption, PointListingCredit
from apps.operations.models import SiteSettings, AdminAuditEvent
from apps.businesses.models import BusinessProfile, GalleryPlan, GalleryCycle, GalleryAllocation
from apps.catalog.models import VehicleListing, FreeListingPeriod

assert settings.DATABASES['default']['NAME'] == 'karvo_test_db'
target = Path('/app/artifacts/ops/point-rewards-browser.json')
if 'cleanup' in sys.argv:
    if target.exists():
        data = json.loads(target.read_text()); assert data['prefix'].startswith('points-browser-')
        users = User.objects.filter(username__startswith=data['prefix'])
        with transaction.atomic():
            AdminAuditEvent.objects.filter(actor__in=users).delete()
            PointListingCredit.objects.filter(user__in=users).delete()
            PointRedemption.objects.filter(user__in=users).delete()
            VehicleListing.objects.filter(owner__in=users).delete()
            GalleryAllocation.objects.filter(cycle__plan__business__owner__in=users).delete()
            GalleryCycle.objects.filter(plan__business__owner__in=users).delete()
            GalleryPlan.objects.filter(business__owner__in=users).delete()
            BusinessProfile.objects.filter(owner__in=users).delete()
            ReferralPointEntry.objects.filter(user__in=users).delete()
            users.delete()
            SiteSettings.objects.filter(pk=1).update(**data['old_rates'])
        target.unlink()
    print('Point rewards browser fixtures removed.')
else:
    assert not target.exists(), 'Clean the previous fixture first'
    prefix = 'points-browser-'+uuid4().hex+'-'
    config, _ = SiteSettings.objects.get_or_create(pk=1)
    data = {'prefix': prefix, 'old_rates': {'point_boost_cost': config.point_boost_cost, 'point_listing_credit_cost': config.point_listing_credit_cost}}
    with transaction.atomic():
        config.point_boost_cost = config.point_listing_credit_cost = 0; config.save()
        for role in ['buyer', 'seller', 'gallery', 'agency', 'expert', 'smart_id_operator', 'org', 'free_zone_supervisor', 'admin']:
            user = User.objects.create_user(username=prefix+role, first_name='امتیاز', last_name=role, role=role,
                is_staff=role == 'admin', is_phone_verified=True, profile_completed_at=timezone.now(), province='تهران', city='تهران', address='نشانی آزمون')
            ReferralPointEntry.objects.update_or_create(user=user, reason='profile', defaults={'points': 125 if role == 'buyer' else 100})
            token = RefreshToken.for_user(user)
            data[role] = {'id': user.pk, 'role': role, 'access': str(token.access_token), 'refresh': str(token)}
            if role in ['gallery', 'agency']:
                business = BusinessProfile.objects.create(owner=user, name='امتیاز '+role, kind=role, slug=prefix+role, verification_status='verified')
                plan = GalleryPlan.objects.create(business=business, tier='agency' if role == 'agency' else 'standard', starts_at=timezone.now(), ends_at=timezone.now()+timedelta(days=90))
                GalleryCycle.objects.create(plan=plan, number=0)
            if role in ['buyer', 'seller']:
                listings = []
                for i in range(25 if role == 'buyer' else 1):
                    listings.append(VehicleListing.objects.create(owner=user, status='active', brand_name='تویوتا', model_name=f'پاداش {role} {i:02d}', mileage=12000, production_year=2024, published_at=timezone.now(), expires_at=timezone.now()+timedelta(days=30), city='تهران', province='تهران', price=4000000000))
                FreeListingPeriod.objects.create(user=user, starts_at=timezone.now(), ends_at=timezone.now()+timedelta(days=30), consumed=True, listing=listings[0])
                data[role]['listing'] = listings[0].pk
            if role == 'buyer':
                for _ in range(25):
                    PointRedemption.objects.create(user=user, request_id=uuid4(), kind='boost', cost=1, listing_label='بوست قبلی آزمایشی')
    target.parent.mkdir(parents=True, exist_ok=True); target.write_text(json.dumps(data), encoding='utf-8'); target.chmod(0o600)
    print('Point rewards browser fixtures ready.')
