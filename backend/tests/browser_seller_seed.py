"""Isolated inventory for seller pagination browser checks."""
from django.db import connection
from django.utils import timezone
from apps.accounts.models import User
from apps.catalog.models import VehicleListing

assert connection.settings_dict["NAME"] == "karvo_test_db"
user, _ = User.objects.get_or_create(username="browser-pagination-seller", defaults={"phone_number": "+989170000198"})
user.role = "seller"
user.is_active = True
user.is_phone_verified = True
user.first_name = "آزمایش صفحه‌بندی"
user.profile_completed_at = timezone.now()
user.set_password("Browser-Fixture-2026!")
user.save()
VehicleListing.objects.filter(owner=user).delete()
VehicleListing.objects.bulk_create([
    VehicleListing(owner=user, brand_name="Pagination", model_name=f"PageCar {index:03}",
                   production_year=2024, mileage=0, price_type="fixed", status="pending", price=1000000 + index, view_count=2,
                   plate_type="free_zone", free_zone="کیش", city="کیش", description="Isolated pagination fixture")
    for index in range(101)
] + [VehicleListing(owner=user, brand_name="Pagination", model_name="ActiveCar",
                   production_year=2024, mileage=0, price_type="fixed", status="active", price=2000000, view_count=7,
                   plate_type="free_zone", free_zone="کیش", city="کیش", description="Isolated pagination fixture")])
print("Seller pagination fixture ready: 102 isolated listings")
