"""Repeatable volume fixture; cannot run against a development or production DB."""
import json
from pathlib import Path
from django.db import connection
from django.utils import timezone
from apps.accounts.models import User
from apps.catalog.models import VehicleListing
from apps.content.models import Article, EducationalVideo
from apps.operations.models import Notification, ListingActivity

assert connection.settings_dict["NAME"] == "karvo_test_db", "Volume fixture is isolated-test-only"
owner, _ = User.objects.get_or_create(username="ops-load-owner", defaults={"role": "seller", "phone_number": "+989190900001"})
admin, _ = User.objects.get_or_create(username="ops-load-admin", defaults={"role": "admin", "is_staff": True, "phone_number": "+989190900002"})
admin.is_staff = admin.is_active = True
admin.save()
now = timezone.now()

def populate(model, query, count, factory):
    existing = query.count()
    for start in range(existing, count, 1000):
        model.objects.bulk_create([factory(i) for i in range(start, min(start + 1000, count))], batch_size=500)
    return query.count()

counts = {}
counts["users"] = populate(User, User.objects.filter(username__startswith="ops-load-user-"), 5000,
    lambda i: User(username=f"ops-load-user-{i:06}", phone_number=f"+989191{i:07}", role="buyer", password="!", is_phone_verified=True))
counts["listings"] = populate(VehicleListing, VehicleListing.objects.filter(owner=owner), 50000,
    lambda i: VehicleListing(owner=owner, brand_name=["Toyota", "BMW", "Mercedes", "Lexus"][i % 4],
        model_name=f"OpsCar {i:06}", production_year=2015 + i % 10, mileage=i * 11, price_type="fixed",
        status="active", price=3000000000 + i * 100000, plate_type="free_zone", free_zone="کیش",
        city="کیش" if i % 2 else "تهران", province="تهران", published_at=now,
        description="داده آزمایشی تست فشار " * 30))
content = "متن کامل آزمایشی که نباید در پاسخ فهرست ارسال شود. " * 400
counts["articles"] = populate(Article, Article.objects.filter(slug__startswith="ops-load-"), 3000,
    lambda i: Article(title=f"مقاله آزمایشی {i}", slug=f"ops-load-{i:06}", summary="خلاصه تست فشار",
        content=content, category="buying_guide" if i % 2 else "news", is_published=True, published_at=now))
counts["videos"] = populate(EducationalVideo, EducationalVideo.objects.filter(slug__startswith="ops-load-"), 3000,
    lambda i: EducationalVideo(title=f"ویدیو آزمایشی {i}", slug=f"ops-load-{i:06}", description="خلاصه تست فشار",
        content=content, category="guide" if i % 2 else "review", is_published=True, published_at=now))
counts["notifications"] = populate(Notification, Notification.objects.filter(user=admin), 20000,
    lambda i: Notification(user=admin, title=f"اعلان تست فشار {i}"))
listing_id = VehicleListing.objects.filter(owner=owner).values_list("id", flat=True).first()
counts["history"] = populate(ListingActivity, ListingActivity.objects.filter(user=admin), 30000,
    lambda i: ListingActivity(user=admin, listing_id=listing_id, kind="view"))
marker = Path("/app/media/ops-drill/marker.bin")
marker.parent.mkdir(parents=True, exist_ok=True)
marker.write_bytes(bytes(range(256)) * 256)
print(json.dumps(counts))
