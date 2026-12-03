"""Passenger/Python 3.12, persistent SQLite, no Redis or Celery worker."""
import os

os.environ.setdefault('DATABASE_ENGINE', 'sqlite')
os.environ.setdefault('CELERY_ENABLED', '0')
os.environ.setdefault('DJANGO_ALLOWED_HOSTS', 'azadgozar.ir,www.azadgozar.ir,localhost,127.0.0.1')
from .settings import *  # noqa: F403,E402

if DATABASE_ENGINE != 'sqlite':  # noqa: F405
    raise RuntimeError('settings_hosting requires DATABASE_ENGINE=sqlite.')

HOSTING_MODE = True
MIDDLEWARE = ['config.hosting.MaintenanceMiddleware', *MIDDLEWARE]  # noqa: F405
CELERY_ENABLED = False
REDIS_CACHE_URL = ''
CHANNEL_LAYERS = {}
DATABASES['default']['ENGINE'] = 'config.sqlite_hosting'  # noqa: F405
# No row locks on SQLite: acquire its write lock BEFORE balance/quota reads.
DATABASES['default']['OPTIONS'] = {'timeout': 30, 'transaction_mode': 'IMMEDIATE'}  # noqa: F405
CACHES = {'default': {'BACKEND': 'django.core.cache.backends.db.DatabaseCache', 'LOCATION': 'hosting_cache', 'TIMEOUT': 300}}
WHITENOISE_MAX_AGE = 31536000
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = 'DENY'
PUBLIC_SITE_URL = os.getenv('PUBLIC_SITE_URL', 'https://azadgozar.ir').rstrip('/')
CSRF_TRUSTED_ORIGINS = list(dict.fromkeys([*CSRF_TRUSTED_ORIGINS, 'https://azadgozar.ir', 'https://www.azadgozar.ir']))  # noqa: F405
CORS_ALLOWED_ORIGINS = list(dict.fromkeys([*CORS_ALLOWED_ORIGINS, 'https://azadgozar.ir', 'https://www.azadgozar.ir']))  # noqa: F405
# No Apache media alias on the supplied host. Only public MEDIA_ROOT is exposed.
SERVE_MEDIA_FILES = False
HOSTING_PUBLIC_MEDIA = True
HOSTING_JOBS_BATCH_SIZE = 100
