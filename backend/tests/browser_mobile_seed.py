"""Additional dashboard identities; isolated browser database only."""
from uuid import uuid4
from django.db import connection
from django.utils import timezone
from apps.accounts.models import User
from apps.businesses.models import BusinessProfile

assert connection.settings_dict['NAME'] == 'karvo_test_db'
for name, role in [('agency', 'agency'), ('smart-id', 'smart_id_operator'), ('supervisor', 'free_zone_supervisor')]:
    user, _ = User.objects.get_or_create(username='browser-audit-' + name, defaults={'phone_number': '+98910' + str(uuid4().int % 10000000).zfill(7)})
    user.role = role
    user.is_active = True
    user.is_staff = False
    user.is_phone_verified = True
    user.profile_completed_at = timezone.now()
    user.first_name = 'آزمایش'
    user.set_password('Browser-Fixture-2026!')
    user.save()
    if name == 'agency':
        BusinessProfile.objects.get_or_create(owner=user, defaults={'kind': 'agency', 'slug': 'mobile-audit-agency', 'name': 'نمایندگی آزمایشی', 'verification_status': 'verified'})
print('Additional isolated mobile identities ready')
