"""Remove only synthetic ops-load fixtures after an isolated volume test."""
from django.db import connection, transaction
from apps.accounts.models import User
from apps.catalog.models import VehicleListing
from apps.content.models import Article, EducationalVideo
from apps.operations.models import Notification, ListingActivity
assert connection.settings_dict["NAME"] == "karvo_test_db"
with transaction.atomic():
    users = User.objects.filter(username__startswith="ops-load-")
    ListingActivity.objects.filter(user__in=users).delete()
    Notification.objects.filter(user__in=users).delete()
    VehicleListing.objects.filter(owner__in=users).delete()
    Article.objects.filter(slug__startswith="ops-load-").delete()
    EducationalVideo.objects.filter(slug__startswith="ops-load-").delete()
    users.delete()
print("Synthetic volume fixtures removed from isolated DB; existing browser fixtures retained.")
