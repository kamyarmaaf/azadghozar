"""Reset only the isolated activity browser account and its fixture records."""
from django.db import connection
from django.utils import timezone
from apps.accounts.models import User
from apps.catalog.models import VehicleListing
from apps.operations.models import Notification, ListingActivity

assert connection.settings_dict["NAME"] == "karvo_test_db"
user, _ = User.objects.get_or_create(username="browser-activity-buyer", defaults={"phone_number": "+989170000199"})
user.role = "buyer"
user.is_active = True
user.is_phone_verified = True
user.first_name = "آزمایش اعلان"
user.profile_completed_at = timezone.now()
user.set_password("Browser-Fixture-2026!")
user.save()
Notification.objects.filter(user=user).delete()
ListingActivity.objects.filter(user=user).delete()
VehicleListing.objects.filter(owner=user).delete()
listings = VehicleListing.objects.bulk_create([
    VehicleListing(owner=user, brand_name="Activity", model_name=f"HistoryCar {index:02}",
                   production_year=2024, mileage=0, price_type="fixed", status="active", price=1000000 + index,
                   plate_type="free_zone", free_zone="کیش", city="کیش", description="Isolated history fixture")
    for index in range(25)
])
ListingActivity.objects.bulk_create([ListingActivity(user=user, listing=item, kind="view") for item in listings])
Notification.objects.bulk_create([Notification(user=user, title=f"اعلان آزمایشی {index:02}") for index in range(25)])
print("Activity fixture ready: 25 history entries and notifications")
