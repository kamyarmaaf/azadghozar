"""Atomic, bounded and sanitized Cron heartbeat. Contains no delivery contents."""
import json
import os
import tempfile
from pathlib import Path
from django.conf import settings
from django.utils import timezone
from django.utils.dateparse import parse_datetime

JOB_NAMES = ('expire_listings', 'finalize_auctions', 'broadcast', 'listing_alert', 'support_sms', 'newsletter')
MAX_AGE_SECONDS = 300


def read_job_status(now=None):
    now = now or timezone.now()
    root = Path(settings.BASE_DIR) / 'tmp'
    output = root / 'hosting-jobs-status.json'
    empty = dict(status='missing', started_at=None, finished_at=None, age_seconds=None, counts={}, errors=[], budget_exhausted=False)
    try:
        if not output.resolve().is_relative_to(root.resolve()):
            return {**empty, 'status': 'invalid'}
        with output.open('rb') as source:
            raw = source.read(65537)
        if len(raw) > 65536:
            raise ValueError
        data = json.loads(raw)
        if not isinstance(data, dict):
            raise ValueError
        def date(key):
            value = data.get(key)
            if value is None:
                return None
            if not isinstance(value, str) or len(value) > 64:
                raise ValueError
            parsed = parse_datetime(value)
            if parsed is None or timezone.is_naive(parsed) or (parsed - now).total_seconds() > 60:
                raise ValueError
            return parsed
        started, finished = date('started_at'), date('finished_at')
        state = data.get('state', 'finished')  # Legacy heartbeat only had finished_at.
        if state not in ('running', 'finished'):
            raise ValueError
        anchor = started if state == 'running' else finished
        if anchor is None or state == 'finished' and started and finished < started:
            raise ValueError
        age = max(0, int((now-anchor).total_seconds()))
        errors = data.get('errors', [])
        counts = data.get('counts', {})
        if not isinstance(errors, list) or not isinstance(counts, dict):
            raise ValueError
        errors = [key for key in JOB_NAMES if key in errors]
        counts = {key: value for key, value in counts.items() if key in JOB_NAMES and type(value) is int and 0 <= value <= 1000000000}
        status = 'stale' if age > MAX_AGE_SECONDS else ('running' if state == 'running' else 'failed' if errors else 'ok')
        return dict(status=status, started_at=started.isoformat() if started else None,
            finished_at=finished.isoformat() if finished else None, age_seconds=age,
            counts=counts, errors=errors, budget_exhausted=data.get('budget_exhausted') is True)
    except FileNotFoundError:
        return empty
    except (OSError, ValueError, TypeError, OverflowError):
        return {**empty, 'status': 'invalid'}


def write_job_status(data):
    root = Path(settings.BASE_DIR) / 'tmp'
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode='w', encoding='utf-8', dir=root, prefix='.hosting-status-', delete=False) as target:
            temporary = Path(target.name)
            os.chmod(target.name, 0o600)
            json.dump(data, target)
        os.replace(temporary, root / 'hosting-jobs-status.json')
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)
