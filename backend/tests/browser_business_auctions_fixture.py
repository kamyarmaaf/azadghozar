"""Business auction UI fixtures are allowed only on the isolated local DB."""
import json
from datetime import timedelta
from pathlib import Path
import sys
from uuid import uuid4
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from apps.accounts.tokens import RefreshToken
from apps.accounts.models import User, ReferralPointEntry
from apps.businesses.models import BusinessProfile, BusinessMembership
from apps.catalog.models import VehicleListing, VehicleAuction, VehicleAuctionBid, AuctionResult
from apps.operations.models import Notification

if settings.DATABASES['default']['NAME'] != 'karvo_test_db':
    raise RuntimeError('Only karvo_test_db is allowed')
target = Path('/app/artifacts/ops/business-auctions-browser.json')

if 'cleanup' in sys.argv:
    if target.exists():
        fixture = json.loads(target.read_text())
        prefix = fixture['prefix']
        assert prefix.startswith('business-auctions-browser-')
        with transaction.atomic():
            items = VehicleAuction.objects.filter(listing__business__slug__startswith=prefix)
            listing_ids = list(items.values_list('listing_id', flat=True))
            ReferralPointEntry.objects.filter(auction_result__auction__in=items).delete()
            Notification.objects.filter(auction__in=items).delete()
            AuctionResult.objects.filter(auction__in=items).delete()
            VehicleAuctionBid.objects.filter(auction__in=items).delete()
            items.delete()
            VehicleListing.objects.filter(pk__in=listing_ids).delete()
            BusinessProfile.objects.filter(slug__startswith=prefix).delete()
            User.objects.filter(username__startswith=prefix).delete()
        target.unlink()
    print('Business auction browser fixtures removed.')
else:
    prefix = 'business-auctions-browser-' + uuid4().hex + '-'
    now = timezone.now()
    fixture = {'prefix': prefix}
    author = User.objects.create_user(username=prefix+'author', role='buyer', is_phone_verified=True)
    buyer = User.objects.create_user(username=prefix+'buyer', role='buyer', is_phone_verified=True)
    profiles = {}
    for kind in ['gallery', 'agency']:
        owner = User.objects.create_user(username=prefix+kind, first_name='آزمون', last_name=kind, role=kind, is_phone_verified=True)
        profile = BusinessProfile.objects.create(owner=owner, kind=kind, name='مجموعه آزمون '+kind, slug=prefix+kind, verification_status='verified')
        profiles[kind] = profile
        if kind == 'gallery':
            BusinessMembership.objects.create(business=profile, user=author, can_manage_listings=True)
        refresh = RefreshToken.for_user(owner)
        fixture[kind] = {'id': owner.pk, 'access': str(refresh.access_token), 'refresh': str(refresh), 'auctions': []}
        for index in range(10):
            listing = VehicleListing.objects.create(owner=author if index == 0 else owner, business=profile,
                status='active', brand_name='تویوتا', model_name=f'{kind} خودروی {index}',
                production_year=2024, mileage=10000, price_type='contact')
            item = VehicleAuction.objects.create(listing=listing, start_price=1000000, min_increment=100000,
                deposit_amount=20000000, starts_at=now-timedelta(days=1), ends_at=now+timedelta(days=index+1), published=index != 0)
            fixture[kind]['auctions'].append(item.pk)
            if index == 1:
                bid = VehicleAuctionBid.objects.create(auction=item, bidder=buyer, amount=1500000, request_id=uuid4())
                VehicleAuction.objects.filter(pk=item.pk).update(ends_at=now-timedelta(hours=1), highest_bid=1500000, bid_count=1)
                AuctionResult.objects.create(auction=item, seller=owner, winning_bid=bid, status='completed', buyer_confirmed_at=now, seller_confirmed_at=now)
            elif index == 2:
                VehicleAuction.objects.filter(pk=item.pk).update(starts_at=now+timedelta(hours=1))
    personal = fixture['agency']['auctions'][3]
    VehicleAuctionBid.objects.create(auction_id=personal, bidder=profiles['gallery'].owner, amount=1000000, request_id=uuid4())
    VehicleAuction.objects.filter(pk=personal).update(highest_bid=1000000, bid_count=1)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(fixture)); target.chmod(0o600)
    print('Business auction browser fixtures ready.')
