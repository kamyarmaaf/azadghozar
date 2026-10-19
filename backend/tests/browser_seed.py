"""Local browser-test fixtures. Never run against the development/production DB."""
from io import BytesIO
from django.db import connection
from django.core.files.base import ContentFile
from django.utils import timezone
from PIL import Image
from apps.accounts.models import User
from apps.businesses.models import BusinessProfile
from apps.catalog.models import VehicleListing, VehicleListingImage, Brand, VehicleModel, VehicleTrim
assert connection.settings_dict["NAME"] == "karvo_test_db", "Only the isolated browser test database is allowed"
password = "Browser-Fixture-2026!"
users = {}
for name, role, phone in [("seller", "seller", "+989120000091"), ("buyer", "buyer", "+989120000092"), ("admin", "admin", "+989120000093"), ("gallery", "gallery", "+989120000094"), ("employee", "buyer", "+989120000095")]:
    user, _ = User.objects.get_or_create(username="browser-audit-" + name, defaults={"phone_number": phone})
    user.role = role
    user.is_active = True
    user.is_phone_verified = True
    user.is_staff = role == "admin"
    user.first_name = "آزمایش"
    user.last_name = name
    user.profile_completed_at = timezone.now()
    user.province = "تهران"
    user.city = "تهران"
    user.address = "نشانی آزمایشی مرورگر"
    user.set_password(password)
    user.save()
    users[name] = user
profile, _ = BusinessProfile.objects.get_or_create(owner=users["gallery"], defaults={"kind": "gallery", "name": "نمایشگاه آزمایشی مرورگر", "slug": "browser-audit-gallery"})
profile.phone = "02188776655"
profile.province = "تهران"
profile.city = "تهران"
profile.address = "نشانی آزمایشی مرورگر"
profile.postal_code = "1234567890"
profile.license_number = "BROWSER-LICENSE"
profile.license_issuer = "آزمایش"
profile.verification_status = "verified"
profile.verified_at = timezone.now()
profile.save()
owner = users["gallery"]
owner.business_name = profile.name
owner.business_phone = profile.phone
owner.save()
brand, _ = Brand.objects.get_or_create(slug="browser-audit-toyota", defaults={"name": "Browser Toyota", "name_fa": "تویوتا آزمایشی", "is_active": True})
model, _ = VehicleModel.objects.get_or_create(brand=brand, name="Camry Browser", defaults={"name_fa": "کمری آزمایشی", "slug": "browser-audit-camry", "is_active": True})
VehicleTrim.objects.get_or_create(vehicle_model=model, name="XSE Browser", defaults={"is_active": True, "slug": "browser-audit-xse"})
for i in range(6):
    listing, _ = VehicleListing.objects.get_or_create(owner=users["seller"], description=f"Browser audit fixture {i}", defaults={"status": "active", "brand_name": brand.name, "model_name": model.name, "production_year": 2024, "plate_type": "national", "province": "تهران", "city": "تهران", "color": "سفید", "body_type": "سدان", "transmission": "automatic", "fuel_type": "gasoline", "mileage": 12000, "price": 5000000000 + i*100000000, "contact_number": "09120000091", "is_instant_sale": i < 4})
    if not listing.images.exists():
        buf = BytesIO()
        Image.new("RGB", (800, 500), (40 + i*20, 60, 85)).save(buf, format="WEBP")
        image = VehicleListingImage(listing=listing, sort_order=0)
        image.file.save("browser-audit.webp", ContentFile(buf.getvalue()), save=True)
print("Isolated browser fixtures ready")
