"""Only fake recipients in the isolated browser database; never sends mail."""
from django.db import connection
assert connection.settings_dict["NAME"] == "karvo_test_db", "Browser fixtures require the isolated database"
from uuid import uuid4
import json
from django.utils import timezone
from apps.accounts.models import User
from apps.operations.models import NewsletterSubscriber, NewsletterCampaign
user, _ = User.objects.get_or_create(username="browser-audit-admin", defaults={"phone_number": "+989120000093"})
user.role, user.is_staff, user.is_active, user.is_phone_verified = "admin", True, True, True
user.profile_completed_at = timezone.now()
user.set_password("Browser-Fixture-2026!")
user.save()
NewsletterCampaign.objects.filter(subject__startswith="browser-newsletter-").delete()
NewsletterCampaign.objects.bulk_create([NewsletterCampaign(subject=f"browser-newsletter-{i}", body="متن آزمایشی",
    created_by=user, request_key=uuid4(), status="completed") for i in range(23)])
subscriber, _ = NewsletterSubscriber.objects.get_or_create(email="newsletter-browser@example.com")
subscriber.is_active = True
subscriber.save()
print(json.dumps({"token": str(subscriber.unsubscribe_token)}))
