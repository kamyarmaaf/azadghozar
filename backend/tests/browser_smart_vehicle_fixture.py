"""Isolated local browser fixture; never runs against the main database."""
import json
from pathlib import Path
import sys
from uuid import uuid4
from django.conf import settings
from apps.accounts.models import User
from apps.accounts.tokens import RefreshToken

if settings.DATABASES['default']['NAME'] != 'karvo_test_db':
    raise RuntimeError('Browser fixtures require karvo_test_db')
target = Path('/app/artifacts/ops/smart-vehicle-browser.json')
if 'cleanup' in sys.argv:
    if target.exists():
        fixture = json.loads(target.read_text())
        User.objects.filter(pk=fixture['id'], username__startswith='smart-browser-').delete()
        target.unlink()
else:
    user = User.objects.create_user(username='smart-browser-' + uuid4().hex, first_name='آزمایش', last_name='شناسنامه', role='buyer', is_phone_verified=True)
    user.set_unusable_password(); user.save(update_fields=['password'])
    token = RefreshToken.for_user(user)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps({'id': user.pk, 'access': str(token.access_token), 'refresh': str(token)}))
    target.chmod(0o600)
print('Smart vehicle browser fixture ready.' if 'cleanup' not in sys.argv else 'Smart vehicle browser fixture removed.')
