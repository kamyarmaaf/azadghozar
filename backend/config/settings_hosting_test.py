"""Isolated SQLite tests of the shared-hosting configuration."""
from .settings_hosting import *  # noqa: F403

DATABASES['default']['TEST'] = {'NAME': str(DATABASES['default']['NAME']) + '.test.sqlite3'}  # noqa: F405

# pytest's pre-DB cache cleanup cannot use DatabaseCache; its real shared cache
# is separately checked after createcachetable in the deployment smoke test.
CACHES = {'default': {'BACKEND': 'django.core.cache.backends.locmem.LocMemCache'}}
EMAIL_BACKEND = 'django.core.mail.backends.locmem.EmailBackend'
NEWSLETTER_EMAIL_ENABLED = False
OTP_CONSOLE_MODE = True
