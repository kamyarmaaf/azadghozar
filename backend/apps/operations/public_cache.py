"""Short-lived public-only configuration cache, invalidated after committed edits."""
import hashlib
import logging
from uuid import uuid4
from django.core.cache import cache
from django.utils import timezone

VERSION_KEY = 'operations:public-config:version:v1'
logger = logging.getLogger(__name__)


def invalidate_public_configuration():
    try:
        cache.set(VERSION_KEY, uuid4().hex, timeout=86400)
    except Exception:
        logger.warning('Public configuration cache invalidation unavailable.')


def cached_public_configuration(origin, build):
    key = None
    now = timezone.now()
    def response(entry):
        return {**entry['payload'], 'refresh_after': max(0, entry['valid_until'] - timezone.now().timestamp())}
    try:
        version = cache.get_or_set(VERSION_KEY, lambda: uuid4().hex, timeout=86400)
        host = hashlib.sha256(origin.encode()).hexdigest()[:24]
        key = f'operations:public-config:v2:{version}:{host}'
        entry = cache.get(key)
        if entry is not None and entry['valid_until'] > now.timestamp():
            return response(entry)
    except Exception:
        logger.warning('Public configuration cache read unavailable.')
    data = build()
    from .models import HomepageBanner
    due = HomepageBanner.objects.filter(is_published=True, is_archived=False, published_at__gt=now).order_by('published_at').values_list('published_at', flat=True).first()
    valid_until = min(now.timestamp() + 30, due.timestamp() if due else float('inf'))
    entry = {'payload': data, 'valid_until': valid_until}
    if key:
        try:
            cache.set(key, entry, timeout=30)
        except Exception:
            logger.warning('Public configuration cache write unavailable.')
    return response(entry)
