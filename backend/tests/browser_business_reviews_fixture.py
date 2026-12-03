"""Isolated review moderation fixtures. No real users or outbound messages."""
import json
from pathlib import Path
import sys
from uuid import uuid4
from django.conf import settings
from django.db import transaction
from apps.accounts.tokens import RefreshToken
from apps.accounts.models import User
from apps.businesses.models import BusinessProfile, BusinessReview

if settings.DATABASES['default']['NAME'] != 'karvo_test_db':
    raise RuntimeError('Browser fixtures require karvo_test_db')
target = Path('/app/artifacts/ops/business-reviews-browser.json')
if 'cleanup' in sys.argv:
    if target.exists():
        fixture = json.loads(target.read_text()); prefix = fixture['prefix']
        assert prefix.startswith('business-reviews-browser-')
        with transaction.atomic():
            BusinessProfile.objects.filter(slug__startswith=prefix).delete()
            User.objects.filter(username__startswith=prefix).delete()
        target.unlink()
    print('Business review fixtures removed.')
else:
    assert not target.exists(), 'Clean up the previous fixture first'
    prefix = 'business-reviews-browser-' + uuid4().hex + '-'
    fixture = {'prefix': prefix}
    for role in ['buyer', 'admin', 'gallery', 'agency']:
        user = User.objects.create_user(username=prefix+role, first_name='آزمون', last_name=role,
            role=role, is_staff=role=='admin', is_phone_verified=True)
        refresh = RefreshToken.for_user(user)
        fixture[role] = {'id': user.pk, 'access': str(refresh.access_token), 'refresh': str(refresh)}
        if role in ['gallery', 'agency']:
            profile = BusinessProfile.objects.create(owner=user, kind=role, name='مجموعه نظر آزمایشی '+role,
                slug=prefix+role, verification_status='verified', city='تهران')
            fixture[role].update(slug=profile.slug)
            for index in range(13):
                author = User.objects.create_user(username=f'{prefix}{role}-author-{index}', first_name='کاربر آزمایشی', last_name=str(index))
                BusinessReview.objects.create(business=profile, author=author, rating=3, text='نظر پایه برای آزمون صفحه‌بندی', status='approved')
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(fixture)); target.chmod(0o600)
    print('Business review fixtures ready.')
