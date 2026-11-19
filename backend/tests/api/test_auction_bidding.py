from datetime import timedelta
from uuid import uuid4

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import ReferralPointEntry, User
from apps.catalog.models import VehicleAuction, VehicleAuctionBid, VehicleListing


class AuctionBiddingTests(TestCase):
    def setUp(self):
        self.owner = self.account("seller", role=User.Role.SELLER)
        self.buyer = self.account("buyer")
        self.other = self.account("other")
        listing = VehicleListing.objects.create(
            owner=self.owner, status=VehicleListing.Status.ACTIVE,
            brand_name="Toyota", model_name="Camry", production_year=2024, mileage=12000,
            price_type=VehicleListing.PriceType.CONTACT,
        )
        now = timezone.now()
        self.auction = VehicleAuction.objects.create(
            listing=listing, start_price=1_000_000, min_increment=100_000,
            starts_at=now - timedelta(minutes=5), ends_at=now + timedelta(minutes=5),
            published=True,
        )
        self.detail = f"/api/v1/catalog/auctions/{self.auction.pk}/"
        self.api = APIClient()

    def account(self, name, role=User.Role.BUYER, verified=True):
        return User.objects.create(username=name, role=role, is_phone_verified=verified)

    def offer(self, user, amount, key=None, accepted=True):
        self.api.force_authenticate(user=user)
        return self.api.post(
            self.detail + "bids/", {"amount": str(amount), "accepted_rules": accepted},
            format="json", HTTP_IDEMPOTENCY_KEY=str(key or uuid4()),
        )

    def test_bids_are_persisted_once_and_update_the_public_minimum(self):
        key = uuid4()
        first = self.offer(self.buyer, 1_000_000, key)
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(self.offer(self.buyer, 1_000_000, key).data, first.data)
        self.assertEqual(self.offer(self.buyer, 1_100_000, key).status_code, 409)
        rejected = self.offer(self.other, 1_050_000)
        self.assertEqual((rejected.status_code, rejected.data["minimum_bid"]), (409, "1100000"))
        self.assertEqual(self.offer(self.other, 1_100_000).status_code, 201)
        result = self.api.get(self.detail).data
        self.assertEqual((result["highest_bid"], result["bid_count"]), ("1100000", 2))
        self.assertEqual(result["minimum_bid"], "1200000")
        self.assertEqual(len(result["bids"]), 2)
        self.assertNotIn("bidder", result["bids"][0])

    def test_eligibility_visibility_and_auction_window_are_enforced(self):
        self.assertIn(self.offer(None, 1_000_000).status_code, (401, 403))
        self.assertEqual(self.offer(self.owner, 1_000_000).status_code, 403)
        self.assertEqual(self.offer(self.account("unverified", verified=False), 1_000_000).status_code, 403)
        self.assertEqual(self.offer(self.buyer, 1_000_000, accepted=False).status_code, 400)
        VehicleAuction.objects.filter(pk=self.auction.pk).update(ends_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.offer(self.buyer, 1_000_000).status_code, 409)
        VehicleAuction.objects.filter(pk=self.auction.pk).update(published=False)
        self.assertEqual(self.api.get(self.detail).status_code, 404)
        self.assertEqual(self.api.get("/api/v1/catalog/auctions/").data["count"], 0)
        self.assertFalse(VehicleAuctionBid.objects.exists())

    def test_search_and_status_filters_use_published_listing_data(self):
        url = "/api/v1/catalog/auctions/"
        matching = self.api.get(url, {"q": "Toyota Camry", "status": "active"}).data
        self.assertEqual(matching["count"], 1)
        self.assertEqual(matching["results"][0]["id"], self.auction.pk)
        self.assertEqual(matching["brands"], ["Toyota"])
        self.assertEqual(self.api.get(url, {"status": "upcoming"}).data["count"], 0)

    def test_results_notify_only_once_and_admin_can_complete_transaction(self):
        from apps.catalog.auction_results import finalize_due_auctions
        from apps.catalog.models import AuctionResult
        from apps.operations.models import Notification

        self.assertEqual(self.offer(self.buyer, 1_000_000).status_code, 201)
        self.assertEqual(self.offer(self.other, 1_100_000).status_code, 201)
        self.assertEqual(finalize_due_auctions(), 0)
        VehicleAuction.objects.filter(pk=self.auction.pk).update(ends_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(finalize_due_auctions(), 1)
        self.assertEqual(finalize_due_auctions(), 0)
        result = AuctionResult.objects.get(auction=self.auction)
        self.assertEqual(result.winning_bid.bidder_id, self.other.pk)
        self.assertCountEqual(Notification.objects.values_list("user_id", flat=True), [self.owner.pk, self.other.pk])
        mine = "/api/v1/catalog/auctions/mine/"
        winner_row = self.api.get(mine, {"side": "buying"}).data["results"][0]
        self.assertEqual((winner_row["my_bid"], winner_row["outcome"], winner_row["result_status"]), ("1100000", "won", "pending"))
        notice = self.api.get("/api/v1/operations/notifications/").data["results"][0]
        self.assertEqual(notice["auction_id"], self.auction.pk)
        self.api.force_authenticate(self.buyer)
        loser_row = self.api.get(mine, {"side": "buying"}).data["results"][0]
        self.assertEqual((loser_row["my_bid"], loser_row["outcome"], loser_row["result_status"]), ("1000000", "lost", None))
        self.assertEqual(self.api.get(mine, {"side": "selling"}).data["results"], [])
        self.api.force_authenticate(self.owner)
        self.assertEqual(self.api.get(mine, {"side": "selling"}).data["results"][0]["result_status"], "pending")
        self.assertEqual(self.api.get(mine, {"side": "buying"}).data["results"], [])
        self.api.force_authenticate(self.other)
        self.assertEqual(self.api.get(self.detail).data["result_status"], "pending")

        path = f"/api/v1/catalog/auctions/admin/{self.auction.pk}/"
        self.assertEqual(self.api.patch(path, {"confirm_party": "buyer"}, format="json").status_code, 403)
        admin = User.objects.create(username="auction-admin", is_staff=True)
        self.api.force_authenticate(admin)
        self.assertEqual(self.api.get("/api/v1/catalog/auctions/admin/").data["results"][0]["winner"], self.other.username)
        profile = f"/api/v1/catalog/auctions/profiles/{self.other.pk}/"
        seller_profile = f"/api/v1/catalog/auctions/profiles/{self.owner.pk}/"
        self.assertEqual(self.api.patch(path, {"status": "completed"}, format="json").status_code, 400)
        self.assertEqual(self.api.patch(path, {"confirm_party": "buyer"}, format="json").status_code, 204)
        self.assertEqual(self.api.get(profile).data["purchases"], 0)
        self.assertEqual(self.api.get(self.detail).data["result_status"], "pending")
        self.assertFalse(result.point_entries.exists())
        for _ in range(2):
            self.assertEqual(self.api.patch(path, {"confirm_party": "seller"}, format="json").status_code, 204)
        self.assertCountEqual(
            result.point_entries.values_list("user_id", "reason", "points"),
            [
                (self.other.pk, ReferralPointEntry.Reason.AUCTION_PURCHASE, 20),
                (self.owner.pk, ReferralPointEntry.Reason.AUCTION_SALE, 15),
            ],
        )
        self.api.force_authenticate(self.other)
        points = self.api.get("/api/v1/auth/referrals/points/").data
        self.assertEqual(points["balance"], 20)
        self.assertEqual([entry["reason"] for entry in points["results"]], ["auction_purchase"])
        self.api.force_authenticate(admin)
        self.assertEqual(self.api.patch(path, {"status": "cancelled"}, format="json").status_code, 409)
        self.assertEqual(Notification.objects.count(), 4)
        self.api.force_authenticate(None)
        VehicleListing.objects.filter(pk=self.auction.listing_id).update(status=VehicleListing.Status.SOLD)
        detail = self.api.get(self.detail).data
        self.assertEqual(detail["winner"]["id"], self.other.pk)
        self.assertEqual(detail["winning_amount"], "1100000")
        self.assertEqual(detail["result_status"], "completed")
        self.assertEqual(set(self.api.get(profile).data), {"id", "name", "purchases", "sales"})
        self.assertEqual(self.api.get(profile).data["purchases"], 1)
        self.assertEqual(self.api.get(seller_profile).data["sales"], 1)
        VehicleAuction.objects.filter(pk=self.auction.pk).update(published=False)
        self.assertEqual(self.api.get(self.detail).status_code, 404)
        self.api.force_authenticate(self.other)
        self.assertEqual(self.api.get(self.detail).data["status"], "unpublished")
        self.api.force_authenticate(self.account("unrelated"))
        self.assertEqual(self.api.get(self.detail).status_code, 404)
        self.assertEqual(self.api.get(f"/api/v1/catalog/auctions/profiles/{self.buyer.pk}/").status_code, 404)

    def test_deposit_can_only_change_before_start(self):
        admin = User.objects.create(username="deposit-admin", is_staff=True)
        self.api.force_authenticate(admin)
        path = f"/api/v1/catalog/auctions/admin/{self.auction.pk}/"
        self.assertEqual(self.api.patch(path, {"deposit_amount": 3_000_000}, format="json").status_code, 409)
        VehicleAuction.objects.filter(pk=self.auction.pk).update(starts_at=timezone.now() + timedelta(minutes=1))
        self.assertEqual(self.api.patch(path, {"deposit_amount": -1}, format="json").status_code, 400)
        self.assertEqual(self.api.patch(path, {"deposit_amount": 3_000_000}, format="json").status_code, 204)
        self.assertEqual(self.api.get(self.detail).data["deposit_amount"], "3000000")
