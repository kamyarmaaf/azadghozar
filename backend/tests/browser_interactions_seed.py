"""Isolated fixtures for bounded conversations/messages/visits."""
from datetime import timedelta
from zoneinfo import ZoneInfo
from django.db import connection, transaction
from django.utils import timezone
from apps.accounts.models import User
from apps.catalog.models import VehicleListing, ListingConversation, ListingMessage
from apps.service_requests.models import ListingVisitRequest

assert connection.settings_dict["NAME"] == "karvo_test_db"
with transaction.atomic():
    actors = {}
    for name, role, phone in [("buyer", "buyer", "+989170000211"), ("seller", "seller", "+989170000212")]:
        user, _ = User.objects.get_or_create(username="browser-window-" + name, defaults={"phone_number": phone})
        user.role = role
        user.is_active = True
        user.is_phone_verified = True
        user.profile_completed_at = timezone.now()
        user.first_name = "آزمایش پنجره " + name
        user.set_password("Browser-Fixture-2026!")
        user.save()
        actors[name] = user
    buyer, seller = actors["buyer"], actors["seller"]
    ListingConversation.objects.filter(buyer=buyer, owner=seller).delete()
    VehicleListing.objects.filter(owner=seller).delete()
    now = timezone.now()
    for index in range(25):
        listing = VehicleListing.objects.create(owner=seller, brand_name="Window", model_name=f"WindowCar {index:02}", production_year=2024, mileage=0, price_type="fixed", price=1000000, status="active", plate_type="free_zone", free_zone="کیش", city="کیش", contact_preference="both", description="Isolated interaction fixture")
        conversation = ListingConversation.objects.create(listing=listing, listing_title=f"WindowCar {index:02}", buyer=buyer, owner=seller, last_message_at=now - timedelta(minutes=25-index), last_message_text=f"Seed conversation {index:02}")
        ListingMessage.objects.bulk_create([ListingMessage(conversation=conversation, sender=seller, text=f"Seed {index:02} message {number:03}") for number in range(105 if index == 24 else 1)])
        slot = (now.astimezone(ZoneInfo("Asia/Tehran")) + timedelta(days=index+3)).replace(hour=10, minute=0, second=0, microsecond=0)
        ListingVisitRequest.objects.create(listing=listing, requester=buyer, contact_name=f"Window Guest {index:02}", contact_phone=buyer.phone_number, scheduled_for=slot, requester_note="درخواست آزمایشی پنجره")
print("Isolated fixtures ready: 25 conversations, a 105-message thread and 25 visits")
