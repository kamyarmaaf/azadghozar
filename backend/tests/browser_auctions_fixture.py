"""Clock control and fixtures restricted to the isolated auction browser test."""
import json
import os
from datetime import timedelta
from django.conf import settings
from django.db import connection, transaction
from django.utils import timezone
from apps.accounts.models import User, ReferralPointEntry
from apps.catalog.models import VehicleAuction, VehicleAuctionBid, VehicleListing, AuctionResult
from apps.catalog.auction_results import finalize_auction
from apps.operations.models import AuctionDeposit, Notification, WalletTopUp, PaymentGateway

assert connection.settings_dict['NAME'] == 'karvo_test_db'
assert settings.WALLET_SANDBOX_ENABLED
run = os.environ['AUCTION_JOURNEY_RUN']
assert run.isdigit() and len(run) == 13
prefix = 'auction-journey-' + run + '-'
action = os.environ.get('AUCTION_JOURNEY_ACTION', 'seed')
auctions = VehicleAuction.objects.filter(listing__owner__username=prefix + 'seller', listing__description='Auction browser fixture ' + run)
if action == 'seed':
    assert not User.objects.filter(username__startswith=prefix).exists()
    assert PaymentGateway.objects.filter(enabled=True).exists()
    users = {}
    with transaction.atomic():
        for i, role in enumerate(['buyer', 'rival', 'seller', 'admin']):
            user = User.objects.create_user(
                username=prefix + role, password='Browser-Fixture-2026!',
                phone_number='+989' + str(int(run[-9:]) + i).zfill(9),
                role='buyer' if role == 'rival' else role,
                is_phone_verified=True, is_staff=role == 'admin',
                first_name='آزمون مزایده', last_name=role,
                province='تهران', city='تهران', address='نشانی آزمایشی',
                profile_completed_at=timezone.now(),
            )
            users[role] = {'id': user.pk, 'username': user.username}
        ids = []
        now = timezone.now()
        for i in range(2):
            listing = VehicleListing.objects.create(
                owner_id=users['seller']['id'], status='active',
                brand_name='Toyota', model_name=f'AuctionJourney {run} {i}',
                production_year=2024, mileage=12000, price_type='contact',
                description='Auction browser fixture ' + run, city='تهران', province='تهران',
            )
            auction = VehicleAuction.objects.create(
                listing=listing, start_price=1_000_000, min_increment=100_000,
                deposit_amount=20_000_000 if i == 0 else 13_000_000,
                starts_at=now + timedelta(minutes=10), ends_at=now + timedelta(hours=2), published=True,
            )
            ids.append(auction.pk)
    print(json.dumps({'users': users, 'auctions': ids, 'run': run}))
elif action in ('start', 'end'):
    auction = auctions.get(pk=int(os.environ['AUCTION_JOURNEY_ID']))
    now = timezone.now()
    if action == 'start':
        assert not auction.bids.exists() and not hasattr(auction, 'result')
        VehicleAuction.objects.filter(pk=auction.pk).update(starts_at=now - timedelta(minutes=30))
        print(json.dumps({'started': auction.pk}))
    else:
        VehicleAuction.objects.filter(pk=auction.pk).update(starts_at=now - timedelta(hours=1), ends_at=now - timedelta(seconds=1))
        first = finalize_auction(auction.pk)
        again = finalize_auction(auction.pk)
        print(json.dumps({'finalized': first, 'repeated': again}))
elif action == 'cleanup':
    with transaction.atomic():
        auction_ids = list(auctions.values_list('pk', flat=True))
        listing_ids = list(auctions.values_list('listing_id', flat=True))
        ReferralPointEntry.objects.filter(auction_result__auction_id__in=auction_ids).delete()
        Notification.objects.filter(auction_id__in=auction_ids).delete()
        AuctionResult.objects.filter(auction_id__in=auction_ids).delete()
        VehicleAuctionBid.objects.filter(auction_id__in=auction_ids).delete()
        AuctionDeposit.objects.filter(auction_id__in=auction_ids).delete()
        auctions.delete()
        VehicleListing.objects.filter(pk__in=listing_ids).delete()
        WalletTopUp.objects.filter(wallet__user__username__startswith=prefix).delete()
        User.objects.filter(username__startswith=prefix).delete()
    print(json.dumps({'removed_auctions': len(auction_ids)}))
else:
    raise AssertionError('Unknown fixture action')
