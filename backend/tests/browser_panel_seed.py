"""Fixtures for expert/organization browser tests, isolated database only."""
from django.db import connection
from django.utils import timezone
from apps.accounts.models import User
from apps.service_requests.models import ServiceRequest
assert connection.settings_dict["NAME"] == "karvo_test_db", "Only the isolated browser test database is allowed"
buyer = User.objects.get(username="browser-audit-buyer")
users = {}
for name, role, phone in [("expert", "expert", "+989120000096"), ("org", "org", "+989120000097"), ("other-expert", "expert", "+989120000098")]:
    user, _ = User.objects.get_or_create(username="browser-audit-" + name, defaults={"phone_number": phone})
    user.role = role
    user.is_active = True
    user.is_staff = False
    user.is_phone_verified = True
    user.first_name = "آزمایش"
    user.last_name = name
    user.profile_completed_at = timezone.now()
    user.set_password("Browser-Fixture-2026!")
    user.save()
    users[name] = user
for index in range(22):
    item, _ = ServiceRequest.objects.get_or_create(details=f"Panel browser fixture {index}", defaults={"service_type": "inspection", "contact_name": f"مأموریت آزمایشی {index}", "contact_phone": "+989120000092", "vehicle_type": "خودروی آزمایشی"})
    item.requester = buyer
    item.assigned_expert = users["expert"]
    item.status = "assigned"
    item.expert_note = ""
    item.completed_at = None
    item.save()
other, _ = ServiceRequest.objects.get_or_create(details="Panel browser private fixture", defaults={"service_type": "inspection", "contact_name": "مأموریت کارشناس دیگر", "contact_phone": "+989120000092", "vehicle_type": "خودروی دیگر"})
other.assigned_expert = users["other-expert"]
other.status = "assigned"
other.save()
print("Expert and organization browser fixtures ready")
