from datetime import timedelta
from uuid import uuid4

from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalog.models import VehicleAuction, VehicleListing
from apps.operations.models import AuctionDeposit, Wallet, WalletTopUp


@override_settings(WALLET_SANDBOX_ENABLED=True)
class WalletTests(TestCase):
    wallet_url = "/api/v1/operations/wallet/"

    def setUp(self):
        self.buyer = User.objects.create(username="wallet-buyer", role=User.Role.BUYER, is_phone_verified=True)
        self.admin = User.objects.create(username="wallet-admin", is_staff=True)
        self.client = APIClient()
        self.client.force_authenticate(self.buyer)

    def post(self, path, data, key=None):
        return self.client.post(path, data, format="json", HTTP_IDEMPOTENCY_KEY=str(key or uuid4()))

    def test_initial_credit_and_sandbox_charges_are_separate_and_idempotent(self):
        initial = self.client.get(self.wallet_url).data
        self.assertEqual((initial["initial_credit"], initial["available"]), ("20000000", "20000000"))
        key = uuid4()
        first = self.post(self.wallet_url + "topups/", {"amount": 1200}, key)
        self.assertEqual((first.status_code, first.data["provider"]), (201, "parsian"))
        self.assertEqual(self.post(self.wallet_url + "topups/", {"amount": 1200}, key).data["id"], first.data["id"])
        self.assertEqual(self.post(self.wallet_url + "topups/", {"amount": 1300}, key).status_code, 409)
        finish = self.wallet_url + f"topups/{first.data['id']}/finish/"
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.post(finish, {"outcome": "success"}).status_code, 404)
        self.client.force_authenticate(self.buyer)
        for _ in range(2):
            self.assertEqual(self.post(finish, {"outcome": "success"}).data["status"], "succeeded")
        self.assertEqual(WalletTopUp.objects.count(), 1)
        self.assertEqual(Wallet.objects.get(user=self.buyer).sandbox_credit, 1200)
        with override_settings(WALLET_SANDBOX_ENABLED=False):
            self.assertEqual(self.client.get(self.wallet_url).data["available"], "20000000")
            self.assertEqual(self.post(finish, {"outcome": "success"}).status_code, 503)

    def test_gateway_priority_permissions_and_cancel(self):
        url = self.wallet_url + "gateways/"
        config = {"provider": "saman", "enabled": True, "priority": 1}
        self.assertEqual(self.client.patch(url, config, format="json").status_code, 403)
        self.client.force_authenticate(self.admin)
        self.assertEqual(self.client.patch(url, config, format="json").status_code, 200)
        self.assertEqual(self.client.patch(url, {"provider": "parsian", "enabled": False, "priority": 10}, format="json").status_code, 200)
        self.client.force_authenticate(self.buyer)
        self.assertEqual(self.post(self.wallet_url + "topups/", {"amount": 2000, "provider": "parsian"}).status_code, 503)
        topup = self.post(self.wallet_url + "topups/", {"amount": 2000}).data
        self.assertEqual(topup["provider"], "saman")
        finish = self.wallet_url + f"topups/{topup['id']}/finish/"
        self.assertEqual(self.post(finish, {"outcome": "cancel"}).data["status"], "cancelled")
        self.assertEqual(self.post(finish, {"outcome": "success"}).data["status"], "cancelled")
        self.assertEqual(self.client.get(self.wallet_url).data["sandbox_credit"], "0")

    def test_first_bid_reserves_once_and_funds_release_at_end(self):
        seller = User.objects.create(username="wallet-seller", role=User.Role.SELLER)
        listing = VehicleListing.objects.create(
            owner=seller, status=VehicleListing.Status.ACTIVE, production_year=2024,
            brand_name="Toyota", model_name="Camry", mileage=0, price_type=VehicleListing.PriceType.CONTACT,
        )
        now = timezone.now()
        fields = {
            "listing": listing, "start_price": 1000, "min_increment": 100,
            "starts_at": now - timedelta(minutes=5), "ends_at": now + timedelta(minutes=5), "published": True,
        }
        auction = VehicleAuction.objects.create(**fields)
        other = VehicleAuction.objects.create(**fields)
        url = f"/api/v1/catalog/auctions/{auction.pk}/bids/"
        self.assertEqual(self.post(url, {"amount": "1000", "accepted_rules": True}).status_code, 201)
        self.assertEqual(self.post(url, {"amount": "1100", "accepted_rules": True}).status_code, 201)
        self.assertEqual(AuctionDeposit.objects.count(), 1)
        wallet = self.client.get(self.wallet_url).data
        self.assertEqual((wallet["available"], wallet["held"]), ("0", "20000000"))
        other_url = f"/api/v1/catalog/auctions/{other.pk}/bids/"
        self.assertEqual(self.post(other_url, {"amount": "1000", "accepted_rules": True}).status_code, 409)
        other.refresh_from_db()
        self.assertEqual(other.bid_count, 0)
        VehicleAuction.objects.filter(pk=auction.pk).update(ends_at=now - timedelta(seconds=1))
        self.assertEqual(self.client.get(self.wallet_url).data["available"], "20000000")
        self.assertEqual(self.post(other_url, {"amount": "1000", "accepted_rules": True}).status_code, 201)
