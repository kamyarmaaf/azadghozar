"""Live auctions use the same eligibility as public cars, including at bid commit."""
from datetime import timedelta
from uuid import uuid4

import pytest
from django.test import Client
from django.utils import timezone
from rest_framework.test import APIClient
from apps.accounts.tokens import RefreshToken

from apps.accounts.models import User
from apps.businesses.models import BusinessProfile
from apps.catalog import auctions
from apps.catalog.models import VehicleAuction, VehicleAuctionBid, VehicleListing
from apps.catalog.visibility import is_public_listing, public_listing_q
from apps.operations.models import AuctionDeposit, Wallet

pytestmark = pytest.mark.django_db
AUCTIONS = '/api/v1/catalog/auctions/'


@pytest.fixture
def make_auction(settings):
    settings.CELERY_ENABLED = False

    def create(kind='personal', **listing_values):
        owner = User.objects.create(
            username=f'auction-owner-{uuid4().hex}', role='seller' if kind == 'personal' else kind,
        )
        profile = None
        if kind != 'personal':
            profile = BusinessProfile.objects.create(
                owner=owner, kind=kind, name='Auction business', slug=uuid4().hex,
                verification_status='verified',
            )
        fields = dict(
            owner=owner, business=profile, status='active', brand_name='Toyota', model_name='Camry',
            production_year=2024, mileage=1000, price_type='contact',
            expires_at=timezone.now() + timedelta(days=5),
        )
        fields.update(listing_values)
        listing = VehicleListing.objects.create(**fields)
        now = timezone.now()
        return VehicleAuction.objects.create(
            listing=listing, start_price=1000, min_increment=100, deposit_amount=5_000_000,
            published=True, starts_at=now - timedelta(minutes=5), ends_at=now + timedelta(hours=1),
        )

    return create


@pytest.fixture
def bidder(buyer_user):
    client = APIClient()
    client.credentials(HTTP_AUTHORIZATION=f'Bearer {RefreshToken.for_user(buyer_user).access_token}')
    wallet, _ = Wallet.objects.get_or_create(user=buyer_user)
    return client, buyer_user, wallet


def offer(client, item, amount=1000, key=None):
    return client.post(
        f'{AUCTIONS}{item.pk}/bids/', {'amount': str(amount), 'accepted_rules': True},
        format='json', HTTP_IDEMPOTENCY_KEY=str(key or uuid4()),
    )


def assert_hidden_and_bid_refused(api_client, bidder, item):
    client, _, wallet = bidder
    assert api_client.get(f'/api/v1/catalog/listings/{item.listing_id}/').status_code == 404
    assert api_client.get('/api/v1/catalog/listings/', {'summary': 'true'}).data['count'] == 0
    assert client.get(f'/api/v1/catalog/listings/{item.listing_id}/').status_code == 404
    page = api_client.get(AUCTIONS).data
    assert page['count'] == 0 and page['results'] == []
    assert page['brands'] == [] and page['models'] == []
    assert api_client.get(f'{AUCTIONS}{item.pk}/').status_code == 404
    assert offer(client, item).status_code == 404
    item.refresh_from_db()
    wallet.refresh_from_db()
    assert (item.highest_bid, item.bid_count) == (None, 0)
    assert not VehicleAuctionBid.objects.exists()
    assert not AuctionDeposit.objects.exists()
    assert (wallet.initial_credit, wallet.sandbox_credit) == (20_000_000, 0)


@pytest.mark.parametrize('state', ['expired-date', 'pending', 'rejected', 'sold', 'expired'])
def test_unavailable_car_is_not_a_live_auction_or_bid_target(api_client, bidder, make_auction, state):
    item = make_auction()
    change = {'expires_at': timezone.now() - timedelta(seconds=1)} if state == 'expired-date' else {'status': state}
    VehicleListing.objects.filter(pk=item.listing_id).update(**change)
    # In particular, expiry must apply before a worker changes status to expired.
    assert_hidden_and_bid_refused(api_client, bidder, item)


@pytest.mark.parametrize('kind', ['gallery', 'agency'])
@pytest.mark.parametrize('verification', ['pending', 'rejected', 'suspended'])
def test_unverified_business_cannot_offer_public_auctions(api_client, bidder, make_auction, kind, verification):
    item = make_auction(kind)
    BusinessProfile.objects.filter(pk=item.listing.business_id).update(verification_status=verification)
    assert_hidden_and_bid_refused(api_client, bidder, item)


@pytest.mark.parametrize('kind', ['personal', 'gallery', 'agency'])
@pytest.mark.parametrize('legacy_expiry', [False, True])
def test_valid_live_auction_keeps_bidding_and_one_deposit(api_client, bidder, make_auction, kind, legacy_expiry):
    item = make_auction(kind, expires_at=None) if legacy_expiry else make_auction(kind)
    assert api_client.get(f'/api/v1/catalog/listings/{item.listing_id}/').status_code == 200
    assert api_client.get(AUCTIONS, {'status': 'active'}).data['count'] == 1
    assert api_client.get(f'{AUCTIONS}{item.pk}/').data['status'] == 'active'
    client, _, wallet = bidder
    key = uuid4()
    first = offer(client, item, key=key)
    assert first.status_code == 201, first.data
    assert offer(client, item, key=key).data == first.data
    assert offer(client, item, amount=1100).status_code == 201
    item.refresh_from_db()
    wallet.refresh_from_db()
    assert (item.highest_bid, item.bid_count) == (1100, 2)
    assert VehicleAuctionBid.objects.filter(auction=item).count() == 2
    assert list(AuctionDeposit.objects.filter(wallet=wallet).values_list('amount', flat=True)) == [5_000_000]
    assert (wallet.initial_credit, wallet.sandbox_credit) == (20_000_000, 0)


@pytest.mark.parametrize('change', ['expiry', 'verification'])
@pytest.mark.parametrize('deposit', [0, 5_000_000])
def test_eligibility_is_rechecked_when_bid_is_written(bidder, make_auction, monkeypatch, change, deposit):
    item = make_auction('gallery')
    VehicleAuction.objects.filter(pk=item.pk).update(deposit_amount=deposit)
    original = auctions.minimum_bid

    def change_after_initial_lookup(record):
        minimum = original(record)
        if change == 'expiry':
            VehicleListing.objects.filter(pk=item.listing_id).update(expires_at=timezone.now() - timedelta(seconds=1))
        else:
            BusinessProfile.objects.filter(pk=item.listing.business_id).update(verification_status='suspended')
        return minimum

    monkeypatch.setattr(auctions, 'minimum_bid', change_after_initial_lookup)
    client, _, wallet = bidder
    response = offer(client, item)
    assert response.status_code == 409, response.data
    item.refresh_from_db()
    wallet.refresh_from_db()
    assert (item.highest_bid, item.bid_count) == (None, 0)
    assert not item.bids.exists() and not wallet.deposits.exists()
    assert (wallet.initial_credit, wallet.sandbox_credit) == (20_000_000, 0)


def test_previous_bid_and_private_history_survive_loss_of_eligibility(api_client, bidder, make_auction):
    item = make_auction('gallery')
    client, user, wallet = bidder
    assert offer(client, item).status_code == 201
    original_bid = item.bids.get()
    original_deposit = wallet.deposits.get()
    BusinessProfile.objects.filter(pk=item.listing.business_id).update(verification_status='suspended')
    assert offer(client, item, amount=1100).status_code == 404
    item.refresh_from_db()
    assert (item.highest_bid, item.bid_count) == (1000, 1)
    assert list(item.bids.values_list('pk', 'amount')) == [(original_bid.pk, 1000)]
    assert list(wallet.deposits.values_list('pk', 'amount')) == [(original_deposit.pk, 5_000_000)]
    assert api_client.get(f'{AUCTIONS}{item.pk}/').status_code == 404
    private = client.get(f'{AUCTIONS}{item.pk}/')
    assert private.status_code == 200 and private.data['status'] == 'unpublished'
    mine = client.get(AUCTIONS + 'mine/', {'side': 'buying'}).data['results']
    assert len(mine) == 1 and mine[0]['status'] == 'unpublished' and mine[0]['my_bid'] == '1000'
    api_client.force_authenticate(item.listing.business.owner)
    assert api_client.get(f'{AUCTIONS}{item.pk}/').data['status'] == 'unpublished'
    assert VehicleAuctionBid.objects.get(pk=original_bid.pk).bidder_id == user.pk


def test_upcoming_auction_is_visible_but_cannot_reserve_a_deposit_yet(api_client, bidder, make_auction):
    item = make_auction()
    VehicleAuction.objects.filter(pk=item.pk).update(starts_at=timezone.now() + timedelta(minutes=5))
    assert api_client.get(AUCTIONS, {'status': 'upcoming'}).data['count'] == 1
    assert api_client.get(f'{AUCTIONS}{item.pk}/').data['status'] == 'upcoming'
    assert offer(bidder[0], item).status_code == 409
    assert not item.bids.exists() and not AuctionDeposit.objects.exists()


@pytest.mark.parametrize('state', ['active', 'sold', 'expired'])
def test_ended_public_history_survives_listing_expiry(api_client, bidder, make_auction, state):
    item = make_auction('gallery', status=state, expires_at=timezone.now() - timedelta(days=1))
    VehicleAuction.objects.filter(pk=item.pk).update(ends_at=timezone.now() - timedelta(seconds=1))
    page = api_client.get(AUCTIONS, {'status': 'ended'})
    assert page.status_code == 200 and page.data['count'] == 1
    assert page.data['results'][0]['status'] == 'ended'
    assert api_client.get(f'{AUCTIONS}{item.pk}/').data['status'] == 'ended'
    assert offer(bidder[0], item).status_code == 409
    BusinessProfile.objects.filter(pk=item.listing.business_id).update(verification_status='suspended')
    assert api_client.get(AUCTIONS).data['count'] == 0
    assert api_client.get(f'{AUCTIONS}{item.pk}/').status_code == 404


@pytest.mark.parametrize('kind', ['gallery', 'agency'])
def test_business_tabs_agree_with_private_status_after_expiry_or_suspension(api_client, make_auction, kind):
    active = make_auction(kind)
    # Reuse this business for an upcoming auction as well.
    future = VehicleAuction.objects.create(
        listing=active.listing, start_price=1000, min_increment=100, published=True,
        starts_at=timezone.now() + timedelta(hours=1), ends_at=timezone.now() + timedelta(hours=2),
    )
    api_client.force_authenticate(active.listing.business.owner)
    url = '/api/v1/businesses/me/auctions/'
    assert api_client.get(url, {'status': 'active'}).data['count'] == 1
    assert api_client.get(url, {'status': 'upcoming'}).data['count'] == 1
    for change in ('expiry', 'verification'):
        if change == 'expiry':
            VehicleListing.objects.filter(pk=active.listing_id).update(expires_at=timezone.now() - timedelta(seconds=1))
        else:
            VehicleListing.objects.filter(pk=active.listing_id).update(expires_at=None)
            BusinessProfile.objects.filter(pk=active.listing.business_id).update(verification_status='suspended')
        assert api_client.get(url, {'status': 'active'}).data['count'] == 0
        assert api_client.get(url, {'status': 'upcoming'}).data['count'] == 0
        hidden = api_client.get(url, {'status': 'unpublished'}).data
        assert hidden['count'] == 2
        assert {row['id'] for row in hidden['results']} == {active.pk, future.pk}
        assert {row['status'] for row in hidden['results']} == {'unpublished'}
        assert api_client.get(f'{AUCTIONS}{future.pk}/').data['status'] == 'unpublished'


def test_sitemap_does_not_advertise_ineligible_live_auctions(make_auction):
    valid = make_auction()
    expired = make_auction(expires_at=timezone.now() - timedelta(seconds=1))
    hidden = make_auction('agency')
    BusinessProfile.objects.filter(pk=hidden.listing.business_id).update(verification_status='pending')
    response = Client(HTTP_HOST='localhost').get('/sitemap-auctions-1.xml')
    assert response.status_code == 200
    body = response.content.decode()
    assert f'/auctions/{valid.pk}<' in body
    assert all(f'/auctions/{item.pk}<' not in body for item in (expired, hidden))


def test_expiry_boundary_matches_for_sql_and_private_status(make_auction):
    now = timezone.now()
    item = make_auction(expires_at=now)
    assert not is_public_listing(item.listing, now)
    assert not VehicleListing.objects.filter(public_listing_q(at=now), pk=item.listing_id).exists()
    assert auctions.auction_status(item, now) == 'unpublished'
