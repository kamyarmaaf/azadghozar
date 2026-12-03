import os
from pathlib import Path
from datetime import timedelta

BASE_DIR = Path(__file__).resolve().parent.parent

# Public canonical origin; leave empty locally to use the validated request host.
PUBLIC_SITE_URL = os.getenv('PUBLIC_SITE_URL', '').strip().rstrip('/')
SEO_TRUST_PROXY_HEADERS = os.getenv('DJANGO_TRUST_PROXY', '0') == '1'

SECRET_KEY = os.environ["DJANGO_SECRET_KEY"]

DEBUG = os.getenv("DJANGO_DEBUG", "0").lower() in {
    "1",
    "true",
    "yes",
}

ALLOWED_HOSTS = [
    host.strip()
    for host in os.getenv(
        "DJANGO_ALLOWED_HOSTS",
        "localhost,127.0.0.1",
    ).split(",")
    if host.strip()
]


INSTALLED_APPS = [
    "daphne",
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",

    # Third-party applications
    "corsheaders",
    "rest_framework",

    # Local applications
    "apps.accounts.apps.AccountsConfig",
    "apps.businesses.apps.BusinessesConfig",
    "apps.catalog.apps.CatalogConfig",
    "apps.content.apps.ContentConfig",
    "apps.service_requests.apps.ServiceRequestsConfig",
    "apps.operations.apps.OperationsConfig",
    "apps.smartvehicles.apps.SmartVehiclesConfig",
]

# Outside MEDIA_ROOT: served exclusively through authenticated owner-only API.
SMART_VEHICLE_PRIVATE_ROOT = BASE_DIR / 'private-media'


MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "apps.operations.audit.AdminAuditMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]


ROOT_URLCONF = "config.urls"


TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR / "templates"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]


WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"


DATABASE_ENGINE = os.getenv(
    "DATABASE_ENGINE",
    "postgresql",
).strip().lower()

if DATABASE_ENGINE == "sqlite":
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": os.getenv(
                "SQLITE_PATH",
                str(BASE_DIR / "db.sqlite3"),
            ),
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": os.getenv("POSTGRES_DB"),
            "USER": os.getenv("POSTGRES_USER"),
            "PASSWORD": os.getenv("POSTGRES_PASSWORD"),
            "HOST": os.getenv("POSTGRES_HOST", "db"),
            "PORT": os.getenv("POSTGRES_PORT", "5432"),
        }
    }


AUTH_PASSWORD_VALIDATORS = [
    {
        "NAME": (
            "django.contrib.auth.password_validation."
            "UserAttributeSimilarityValidator"
        ),
    },
    {
        "NAME": (
            "django.contrib.auth.password_validation."
            "MinimumLengthValidator"
        ),
    },
    {
        "NAME": (
            "django.contrib.auth.password_validation."
            "CommonPasswordValidator"
        ),
    },
    {
        "NAME": (
            "django.contrib.auth.password_validation."
            "NumericPasswordValidator"
        ),
    },
]


LANGUAGE_CODE = "en-us"

TIME_ZONE = "Asia/Tehran"
WALLET_SANDBOX_ENABLED = DEBUG and os.getenv("WALLET_SANDBOX_ENABLED", "1") == "1"
CELERY_BEAT_SCHEDULE = {
    'expire-free-listings': {'task': 'apps.catalog.listing_plans.expire_free_listings', 'schedule': 60.0, 'options': {'queue': 'listing_alerts'}},
    'recover-listing-alerts': {'task': 'apps.operations.listing_alerts.recover_listing_alerts', 'schedule': 60.0, 'options': {'queue': 'listing_alerts'}},
}

USE_I18N = True

USE_TZ = True


STATIC_URL = "/static/"

STATIC_ROOT = BASE_DIR / "staticfiles"

STATICFILES_DIRS = [BASE_DIR / "static"]

FRONTEND_PUBLIC_ROOT = BASE_DIR / "frontend_public"

STORAGES = {
    "default": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
    },
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage",
    },
}

MEDIA_URL = "/media/"

MEDIA_ROOT = BASE_DIR / "media"


DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"


AUTH_USER_MODEL = "accounts.User"


REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [
        (
            "apps.accounts.authentication.SessionJWTAuthentication"
        ),
    ],
    "DEFAULT_PERMISSION_CLASSES": [
        "rest_framework.permissions.IsAuthenticated",
    ],
    "DEFAULT_RENDERER_CLASSES": [
        "rest_framework.renderers.JSONRenderer",
        "rest_framework.renderers.BrowsableAPIRenderer",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "service_request_create": "10/hour",
        "service_request_track": "30/hour",
        "service_report_otp": "10/hour",
        "service_report_verify": "30/hour",
        "service_report_read": "120/hour",
        "contact_message_create": "5/hour",
        "listing_conversation_create": "10/hour",
        "listing_message_create": "30/hour",
        "support_chat": "60/hour",
        "support_chat_read": "360/hour",
        "visit_request_create": "8/hour",
    },
}


CELERY_BROKER_URL = os.getenv(
    "CELERY_BROKER_URL",
    "redis://redis:6379/0",
)

CELERY_RESULT_BACKEND = os.getenv(
    "CELERY_RESULT_BACKEND",
    "redis://redis:6379/1",
)

CELERY_ACCEPT_CONTENT = ["json"]

CELERY_TASK_SERIALIZER = "json"

CELERY_RESULT_SERIALIZER = "json"

CELERY_TIMEZONE = TIME_ZONE

CELERY_ENABLED = os.getenv(
    "CELERY_ENABLED",
    "1",
).lower() in {
    "1",
    "true",
    "yes",
}

REDIS_CACHE_URL = os.getenv("REDIS_CACHE_URL", "").strip()

CHANNEL_LAYERS = {
    "default": {
        "BACKEND": "channels_redis.core.RedisChannelLayer",
        "CONFIG": {
            "hosts": [os.getenv("CHANNEL_REDIS_URL", "redis://redis:6379/3")],
        },
    },
}

if REDIS_CACHE_URL:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.redis.RedisCache",
            "LOCATION": REDIS_CACHE_URL,
        }
    }
else:
    CACHES = {
        "default": {
            "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
            "LOCATION": "azadgozar-local-cache",
        }
    }


OTP_EXPIRATION_SECONDS = int(
    os.getenv("OTP_EXPIRATION_SECONDS", "120")
)

OTP_RESEND_COOLDOWN_SECONDS = int(
    os.getenv("OTP_RESEND_COOLDOWN_SECONDS", "60")
)

OTP_MAX_VERIFY_ATTEMPTS = int(
    os.getenv("OTP_MAX_VERIFY_ATTEMPTS", "5")
)

OTP_MAX_REQUESTS_PER_HOUR = int(
    os.getenv("OTP_MAX_REQUESTS_PER_HOUR", "5")
)

OTP_CELERY_HEALTH_TIMEOUT_SECONDS = float(
    os.getenv("OTP_CELERY_HEALTH_TIMEOUT_SECONDS", "0.5")
)


SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=15),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=30),
    "ROTATE_REFRESH_TOKENS": False,
    "BLACKLIST_AFTER_ROTATION": False,
    "AUTH_HEADER_TYPES": ("Bearer",),
}

# SMS.ir V2 verification templates (secrets must remain server-side).
SMSIR_API_KEY = os.getenv("SMSIR_API_KEY", "")
SMSIR_TEMPLATE_ID = os.getenv("SMSIR_TEMPLATE_ID", "")
SMSIR_CODE_PARAMETER = os.getenv("SMSIR_CODE_PARAMETER", "code")
SMSIR_SUPPORT_REPLY_TEMPLATE_ID = os.getenv("SMSIR_SUPPORT_REPLY_TEMPLATE_ID", "").strip()
SMSIR_SUPPORT_REPLY_SITE_URL = os.getenv("SMSIR_SUPPORT_REPLY_SITE_URL", "").strip()

OTP_CONSOLE_MODE = os.getenv(
    "OTP_CONSOLE_MODE",
    "0",
).lower() in {
    "1",
    "true",
    "yes",
}


CORS_ALLOWED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CORS_ALLOWED_ORIGINS",
        "http://localhost:3000",
    ).split(",")
    if origin.strip()
]

CSRF_TRUSTED_ORIGINS = [
    origin.strip()
    for origin in os.getenv(
        "CSRF_TRUSTED_ORIGINS",
        "http://localhost:3000",
    ).split(",")
    if origin.strip()
]

SERVE_MEDIA_FILES = os.getenv(
    "DJANGO_SERVE_MEDIA",
    "0",
).lower() in {
    "1",
    "true",
    "yes",
}

REFERRAL_REWARD_VALUE = int(
    os.getenv("REFERRAL_REWARD_VALUE", "500000")
)


# Allow retry-safe listing submissions from the separate frontend origin.
from corsheaders.defaults import default_headers
CORS_ALLOW_HEADERS = (*default_headers, "idempotency-key")


# Explicit opt-in: never report console/file output as delivered mail.
NEWSLETTER_EMAIL_ENABLED = os.getenv("NEWSLETTER_EMAIL_ENABLED", "0").lower() in {"1", "true", "yes"}
NEWSLETTER_PUBLIC_URL = os.getenv("NEWSLETTER_PUBLIC_URL", "").rstrip("/")
EMAIL_BACKEND = "django.core.mail.backends.smtp.EmailBackend"
EMAIL_HOST = os.getenv("EMAIL_HOST", "")
EMAIL_PORT = int(os.getenv("EMAIL_PORT", "587"))
EMAIL_HOST_USER = os.getenv("EMAIL_HOST_USER", "")
EMAIL_HOST_PASSWORD = os.getenv("EMAIL_HOST_PASSWORD", "")
EMAIL_USE_TLS = os.getenv("EMAIL_USE_TLS", "1").lower() in {"1", "true", "yes"}
EMAIL_USE_SSL = os.getenv("EMAIL_USE_SSL", "0").lower() in {"1", "true", "yes"}
EMAIL_TIMEOUT = 15
DEFAULT_FROM_EMAIL = os.getenv("DEFAULT_FROM_EMAIL", "")


OPS_QUEUE_WARNING_THRESHOLD = int(os.getenv("OPS_QUEUE_WARNING_THRESHOLD", "1000"))
OPS_DISK_MIN_FREE_FRACTION = float(os.getenv("OPS_DISK_MIN_FREE_FRACTION", "0.10"))

OPS_BACKUP_ROOT = os.getenv("OPS_BACKUP_ROOT", "")
OPS_BACKUP_MAX_AGE_HOURS = float(os.getenv("OPS_BACKUP_MAX_AGE_HOURS", "26"))
