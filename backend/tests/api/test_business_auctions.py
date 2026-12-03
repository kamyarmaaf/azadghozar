from datetime import timedelta
from uuid import uuid4

import pytest
from django.utils import timezone
from apps.accounts.models import User
from apps.businesses.models import BusinessMembership, BusinessProfile
from apps.catalog.models import AuctionResult, VehicleAuction, VehicleAuctionBid, VehicleListing
from apps.catalog.auctions import auction_status

URL = '/api/v1/businesses/me/auctions/'


def account(role='gallery'):
    return User.objects.create_user(username=f'business-auction-{uuid4().hex}', role=role, is_phone_verified=True)


def business(kind='gallery'):
    owner = account(kind)
    return BusinessProfile.objects.create(owner=owner, kind=kind, name='مجموعه آزمایشی', slug=uuid4().hex, verification_status='verified')


def auction(profile, owner=None, **change):
    listing = VehicleListing.objects.create(owner=owner or profile.owner, business=profile,
        status='active', brand_name='Toyota', model_name='Camry', production_year=2024,
        mileage=10000, price_type='contact', description='PRIVATE LARGE DESCRIPTION' * 1000)
    now = timezone.now()
    args = dict(listing=listing, start_price=1000000, min_increment=100000,
                deposit_amount=20000000, published=True, starts_at=now-timedelta(days=1), ends_at=now+timedelta(days=1))
    args.update(change)
    return VehicleAuction.objects.create(**args)


@pytest.mark.django_db
@pytest.mark.parametrize('kind', ['gallery', 'agency'])
def test_owner_sees_only_business_listings_including_employee_listings(api_client, kind):
    profile = business(kind); employee = account('buyer'); other = business(kind)
    own = auction(profile)
    team = auction(profile, owner=employee)
    unrelated = auction(other)
    personal = auction(profile)
    VehicleListing.objects.filter(pk=personal.listing_id).update(business=None)
    assert api_client.get(URL).status_code == 401
    api_client.force_authenticate(profile.owner)
    response = api_client.get(URL, {'business_id': other.pk})
    assert response.status_code == 200, response.data
    assert {item['id'] for item in response.data['results']} == {own.pk, team.pk}
    assert response.data['count'] == 2 and response['Cache-Control'] == 'private, no-store'
    assert 'description' not in response.data['results'][0]
    assert 'PRIVATE LARGE DESCRIPTION' not in response.content.decode()
    assert api_client.post(URL, {}).status_code == 405
    api_client.force_authenticate(other.owner)
    assert {item['id'] for item in api_client.get(URL).data['results']} == {unrelated.pk}


@pytest.mark.django_db
def test_active_member_read_access_and_revocation_for_private_detail(api_client):
    profile = business(); employee = account('buyer'); outsider = account('buyer')
    membership = BusinessMembership.objects.create(business=profile, user=employee, can_manage_listings=False)
    hidden = auction(profile, published=False)
    detail = f'/api/v1/catalog/auctions/{hidden.pk}/'
    api_client.force_authenticate(employee)
    assert api_client.get(URL).data['count'] == 1
    assert api_client.get(detail).status_code == 200
    assert api_client.patch(f'/api/v1/catalog/auctions/admin/{hidden.pk}/', {'deposit_amount': 0}, format='json').status_code == 403
    membership.status = 'disabled'; membership.save(update_fields=['status'])
    assert api_client.get(URL).status_code == 403
    assert api_client.get(detail).status_code == 404
    api_client.force_authenticate(outsider)
    assert api_client.get(URL).status_code == 403
    assert api_client.get(detail).status_code == 404
    api_client.force_authenticate(profile.owner)
    assert api_client.get(detail).status_code == 200


@pytest.mark.django_db
def test_business_status_filters_match_detail_status_and_unknown_rejected(api_client):
    profile = business(); now = timezone.now()
    records = [auction(profile), auction(profile, starts_at=now+timedelta(hours=1)),
               auction(profile, ends_at=now-timedelta(hours=1), starts_at=now-timedelta(days=2)),
               auction(profile, published=False), auction(profile)]
    VehicleListing.objects.filter(pk=records[-1].listing_id).update(status='pending')
    records[-1].listing.refresh_from_db()
    api_client.force_authenticate(profile.owner)
    for state in ['active', 'upcoming', 'ended', 'unpublished']:
        response = api_client.get(URL, {'status': state})
        assert response.status_code == 200
        assert {row['id'] for row in response.data['results']} == {item.pk for item in records if auction_status(item, now) == state}
    assert api_client.get(URL, {'status': 'other'}).status_code == 400


@pytest.mark.django_db
def test_confirmation_result_and_prices_are_real_without_buyer_private_fields(api_client):
    profile = business(); item = auction(profile); buyer = account('buyer')
    bid = VehicleAuctionBid.objects.create(auction=item, bidder=buyer, amount=1250000, request_id=uuid4())
    VehicleAuction.objects.filter(pk=item.pk).update(highest_bid=bid.amount, bid_count=1, ends_at=timezone.now()-timedelta(hours=1))
    AuctionResult.objects.create(auction=item, seller=profile.owner, winning_bid=bid, status='pending', buyer_confirmed_at=timezone.now())
    api_client.force_authenticate(profile.owner)
    row = api_client.get(URL).data['results'][0]
    assert row['winning_amount'] == '1250000' and row['highest_bid'] == '1250000'
    assert row['start_price'] == '1000000' and row['deposit_amount'] == '20000000' and row['bid_count'] == 1
    assert row['result_status'] == 'pending' and row['buyer_confirmed'] and not row['seller_confirmed']
    assert not {'winner', 'buyer', 'phone', 'email'} & row.keys()


@pytest.mark.django_db
def test_pagination_is_bounded_stable_and_query_count_does_not_grow(api_client, django_assert_num_queries):
    profile = business()
    api_client.force_authenticate(profile.owner)
    auction(profile)
    with django_assert_num_queries(3):
        assert api_client.get(URL).data['count'] == 1
    for _ in range(18):
        auction(profile)
    with django_assert_num_queries(3):
        first = api_client.get(URL).data
    second = api_client.get(URL, {'page': 2}).data
    third = api_client.get(URL, {'page': 3}).data
    assert len(first['results']) == len(second['results']) == 8 and len(third['results']) == 3
    ids = [row['id'] for response in [first, second, third] for row in response['results']]
    assert len(set(ids)) == 19 and first['next'] and second['previous'] and not third['next']


@pytest.mark.django_db
def test_company_list_does_not_collect_personal_bids_of_employees(api_client):
    profile = business(); elsewhere = auction(business()); employee = account('buyer')
    BusinessMembership.objects.create(business=profile, user=employee)
    VehicleAuctionBid.objects.create(auction=elsewhere, bidder=employee, amount=1000000, request_id=uuid4())
    api_client.force_authenticate(profile.owner)
    assert api_client.get(URL).data['count'] == 0
    assert api_client.get('/api/v1/catalog/auctions/mine/?side=buying').data['count'] == 0
    api_client.force_authenticate(employee)
    assert api_client.get('/api/v1/catalog/auctions/mine/?side=buying').data['count'] == 1
