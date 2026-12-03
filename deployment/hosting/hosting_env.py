"""Load Passenger SetEnv values for terminal/Cron; never print secret values."""
import os
import shlex
from pathlib import Path

KEYS = {
    'DJANGO_SECRET_KEY', 'DJANGO_DEBUG', 'DJANGO_ALLOWED_HOSTS', 'SQLITE_PATH',
    'DATABASE_ENGINE', 'CELERY_ENABLED', 'OTP_CONSOLE_MODE', 'SMSIR_API_KEY',
    'SMSIR_TEMPLATE_ID', 'SMSIR_CODE_PARAMETER', 'SMSIR_SUPPORT_REPLY_TEMPLATE_ID',
    'SMSIR_SUPPORT_REPLY_SITE_URL', 'CORS_ALLOWED_ORIGINS', 'CSRF_TRUSTED_ORIGINS',
    'PUBLIC_SITE_URL', 'EMAIL_HOST', 'EMAIL_PORT', 'EMAIL_HOST_USER', 'EMAIL_HOST_PASSWORD',
    'EMAIL_USE_TLS', 'EMAIL_USE_SSL', 'EMAIL_TIMEOUT', 'DEFAULT_FROM_EMAIL',
    'NEWSLETTER_EMAIL_ENABLED', 'NEWSLETTER_PUBLIC_URL',
}


def load_hosting_environment(root, explicit=None):
    root = Path(root).resolve()
    marker = root / '.hosting-env-source'
    candidates = [Path(explicit)] if explicit else ([Path(marker.read_text().strip())] if marker.is_file() else [])
    candidates += [root / '.htaccess', root / 'public' / '.htaccess', root.parent / 'public_html' / '.htaccess']
    chosen = None
    for candidate in candidates:
        if not candidate.is_file():
            continue
        values = {}
        for line in candidate.read_text(encoding='utf-8', errors='replace').splitlines():
            try:
                parts = shlex.split(line, comments=True)
            except ValueError:
                continue
            if len(parts) == 3 and parts[0].lower() == 'setenv' and parts[1] in KEYS:
                values[parts[1]] = parts[2]
        if values.get('DJANGO_SECRET_KEY'):
            for key, value in values.items():
                os.environ.setdefault(key, value)
            chosen = candidate.resolve()
            break
    if not os.environ.get('DJANGO_SECRET_KEY'):
        raise RuntimeError('DJANGO_SECRET_KEY is unavailable in this terminal. Pass --env-file /absolute/path/to/.htaccess (never paste secrets into the command).')
    os.environ.setdefault('DATABASE_ENGINE', 'sqlite')
    os.environ.setdefault('SQLITE_PATH', str(root / 'db.sqlite3'))
    os.environ['DJANGO_SETTINGS_MODULE'] = 'config.settings_hosting'
    os.environ['CELERY_ENABLED'] = '0'
    os.environ['DJANGO_DEBUG'] = '0'
    return chosen
