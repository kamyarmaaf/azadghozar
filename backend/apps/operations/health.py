"""Bounded dependency probes; never expose addresses, credentials or exceptions."""
from concurrent.futures import ThreadPoolExecutor
import shutil
import json
from pathlib import Path
from datetime import datetime, timezone
import threading
from django.conf import settings
from django.core.cache import cache
from django.db import connection, close_old_connections
from django.http import JsonResponse
from django.views.decorators.http import require_safe
from redis import Redis
from redis.backoff import NoBackoff
from redis.retry import Retry

# Socket timeouts do not cover DNS resolution. Single-flight probes also bound
# that wait, without creating an unbounded set of threads during an outage.
_pool = ThreadPoolExecutor(max_workers=4, thread_name_prefix="health-probe")
_pending = {}
_lock = threading.Lock()


def bounded_probe(name, callback, timeout=1):
    with _lock:
        future = _pending.get(name)
        if future is None or future.done():
            future = _pool.submit(callback)
            _pending[name] = future
    try:
        return future.result(timeout=timeout)
    except Exception:
        return False


def redis_probe_client(url):
    return Redis.from_url(url, socket_connect_timeout=1, socket_timeout=1, retry=Retry(NoBackoff(), 0))


def cache_probe():
    key = "operations-readiness-probe"
    if settings.REDIS_CACHE_URL:
        client = redis_probe_client(settings.REDIS_CACHE_URL)
        try:
            client.set(key, "ok", ex=10)
            return client.get(key) == b"ok"
        finally:
            client.close()
    cache.set(key, "ok", timeout=10)
    return cache.get(key) == "ok"


def broker_probe():
    client = redis_probe_client(settings.CELERY_BROKER_URL)
    try:
        return bool(client.ping())
    finally:
        client.close()


def database_probe():
    # A monitor loop has no Django request cleanup; do not retain dead or idle DB connections.
    close_old_connections()
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            return cursor.fetchone()[0] == 1
    finally:
        connection.close()


def dependency_checks():
    result = {"database": bool(bounded_probe("database", database_probe, timeout=2))}
    result["cache"] = bool(bounded_probe("cache", cache_probe))
    if settings.CELERY_ENABLED:
        result["broker"] = bool(bounded_probe("broker", broker_probe))
    return result


@require_safe
def readiness(request):
    ready = all(dependency_checks().values())
    response = JsonResponse({"status": "ready" if ready else "unready"}, status=200 if ready else 503)
    response["Cache-Control"] = "no-store"
    return response


def queue_probe():
    client = redis_probe_client(settings.CELERY_BROKER_URL)
    try:
        return client.llen("celery") < settings.OPS_QUEUE_WARNING_THRESHOLD
    finally:
        client.close()


def recent_backup_available(root, max_age_hours):
    now = datetime.now(timezone.utc)
    for manifest in Path(root).glob("*/manifest.json"):
        try:
            data = json.loads(manifest.read_text(encoding="utf-8"))
            age = (now - datetime.fromisoformat(data["created_at"])).total_seconds()
            required = ["database.dump", "media.tar.gz"]
            if data.get("version") == 2:
                required.append("private-media.tar.gz")
            if (0 <= age <= max_age_hours * 3600 and data.get("version") in (1, 2)
                    and all((manifest.parent / name).is_file() for name in required)):
                return True
        except (OSError, ValueError, KeyError, TypeError):
            pass
    return False


def operational_checks():
    checks = dependency_checks()
    from config.celery import app
    if settings.CELERY_ENABLED:
        checks["worker"] = bool(bounded_probe("worker", lambda: bool(app.control.inspect(timeout=2).ping()), timeout=3)) if checks["broker"] else False
        checks["queue_within_limit"] = bool(bounded_probe("queue", queue_probe)) if checks["broker"] else False
    disk = shutil.disk_usage(settings.BASE_DIR)
    checks["disk_space"] = disk.free / disk.total >= settings.OPS_DISK_MIN_FREE_FRACTION
    try:
        disk = shutil.disk_usage(settings.MEDIA_ROOT)
        checks["media_disk_space"] = disk.free / disk.total >= settings.OPS_DISK_MIN_FREE_FRACTION
    except OSError:
        checks["media_disk_space"] = False
    if settings.OPS_BACKUP_ROOT:
        checks["recent_backup"] = recent_backup_available(settings.OPS_BACKUP_ROOT, settings.OPS_BACKUP_MAX_AGE_HOURS)
    return checks
