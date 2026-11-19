"""Opt-in server settings; local development is unchanged."""
import os
from django.core.exceptions import ImproperlyConfigured
from .settings import *  # noqa: F403

if DEBUG:  # noqa: F405
    raise ImproperlyConfigured("Production requires DJANGO_DEBUG=0")
if len(SECRET_KEY) < 50 or "change-me" in SECRET_KEY.lower():  # noqa: F405
    raise ImproperlyConfigured("Production requires a random secret key of at least 50 characters")
if not os.getenv("DJANGO_ALLOWED_HOSTS") or "*" in ALLOWED_HOSTS:  # noqa: F405
    raise ImproperlyConfigured("Production requires explicit allowed hosts")
if OTP_CONSOLE_MODE:  # noqa: F405
    raise ImproperlyConfigured("OTP console mode must be disabled in production")
if not all(origin.startswith("https://") for origin in CORS_ALLOWED_ORIGINS + CSRF_TRUSTED_ORIGINS):  # noqa: F405
    raise ImproperlyConfigured("Production requires HTTPS origins")

if not REDIS_CACHE_URL:  # noqa: F405
    raise ImproperlyConfigured("Production requires REDIS_CACHE_URL")
CACHES["default"]["OPTIONS"] = {"socket_connect_timeout": 1, "socket_timeout": 1}  # noqa: F405

if DATABASE_ENGINE != "postgresql":  # noqa: F405
    raise ImproperlyConfigured("Production requires PostgreSQL")
if not os.getenv("POSTGRES_PASSWORD") or "change-me" in os.getenv("POSTGRES_PASSWORD", ""):
    raise ImproperlyConfigured("Production requires a configured database password")

SECURE_SSL_REDIRECT = True
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SECURE_HSTS_SECONDS = int(os.getenv("DJANGO_HSTS_SECONDS", "3600"))
SECURE_HSTS_INCLUDE_SUBDOMAINS = os.getenv("DJANGO_HSTS_INCLUDE_SUBDOMAINS", "0") == "1"
SECURE_HSTS_PRELOAD = os.getenv("DJANGO_HSTS_PRELOAD", "0") == "1"
SECURE_REFERRER_POLICY = "same-origin"
SECURE_CONTENT_TYPE_NOSNIFF = True
# The supplied reverse proxy replaces this header; backend is not publicly exposed.
if os.getenv("DJANGO_TRUST_PROXY", "0") == "1":
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_REDIRECT_EXEMPT = [r"^api/health/$", r"^api/ready/$"]
DATABASES["default"]["CONN_MAX_AGE"] = 0  # noqa: F405: ASGI uses short-lived connections
DATABASES["default"]["OPTIONS"] = {"connect_timeout": 3}  # noqa: F405
REST_FRAMEWORK = {**REST_FRAMEWORK, "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"]}  # noqa: F405
CELERY_WORKER_PREFETCH_MULTIPLIER = 1
CELERY_BROKER_CONNECTION_RETRY_ON_STARTUP = True
CELERY_RESULT_EXPIRES = 3600
LOGGING = {"version": 1, "disable_existing_loggers": False,
    "formatters": {"plain": {"format": "{asctime} {levelname} {name} {message}", "style": "{"}},
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "plain"}},
    "root": {"handlers": ["console"], "level": "INFO"}}
