"""Exercise the delivered archive in a temporary directory, never the real DB."""
import ast
import importlib.util
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import zipfile

archive = Path(sys.argv[1]).resolve()
assert archive.name.startswith('azadgozar-hosting-') and archive.suffix == '.zip'


def command(root, *args, expect=0, env=None):
    result = subprocess.run([sys.executable, *args], cwd=root, env=env, text=True, capture_output=True)
    if result.returncode != expect:
        print(result.stdout[-6000:]); print(result.stderr[-6000:])
        raise AssertionError((args, result.returncode))
    return result


with tempfile.TemporaryDirectory(prefix='karvo-hosting-audit-') as temporary:
    root = Path(temporary) / 'app'; root.mkdir()
    with zipfile.ZipFile(archive) as zipped:
        assert zipped.testzip() is None
        for entry in zipped.infolist():
            target = (root / entry.filename).resolve()
            assert target.is_relative_to(root.resolve())
        zipped.extractall(root)
    releases = [item for item in root.iterdir() if item.is_dir() and (item / 'manifest.json').exists()]
    assert len(releases) == 1
    release = releases[0]; payload = release / 'payload'
    manifest = json.loads((release / 'manifest.json').read_text())
    assert not any('/tests/' in name or name.startswith(('media/', 'private-media/')) or name.endswith(('.sqlite3', '.env', '.htaccess')) for name in manifest['files'])
    for file in release.rglob('*.py'):
        ast.parse(file.read_text(encoding='utf-8'), feature_version=(3, 12))
    print('PASS ZIP integrity, allowed paths and Python 3.12 syntax', flush=True)
    for child in payload.iterdir():
        if child.is_dir():
            shutil.copytree(child, root / child.name)
        else:
            shutil.copy2(child, root / child.name)
    env = os.environ.copy()
    env.update(DJANGO_SECRET_KEY='hosting-audit-only-not-a-real-secret-0123456789-0123456789',
        DJANGO_SETTINGS_MODULE='config.settings_hosting', DATABASE_ENGINE='sqlite', SQLITE_PATH=str(root / 'db.sqlite3'),
        OTP_CONSOLE_MODE='1', DJANGO_ALLOWED_HOSTS='testserver,localhost,127.0.0.1', CELERY_ENABLED='0')
    fake_bin = Path(temporary) / 'bin'; fake_bin.mkdir()
    cron = Path(temporary) / 'cron.txt'; cron.write_text('0 5 * * * echo existing-task\n')
    fake_crontab = fake_bin / 'crontab'
    fake_crontab.write_text('#!/bin/sh\nif [ "$1" = "-l" ]; then cat "$AUDIT_CRON"; else cat > "$AUDIT_CRON"; fi\n')
    fake_crontab.chmod(0o700)
    env.update(PATH=str(fake_bin)+os.pathsep+env.get('PATH', ''), AUDIT_CRON=str(cron))
    # Reproduce a running installation with the most recent features still absent.
    command(root, 'manage.py', 'migrate', '--noinput', env=env)
    command(root, 'manage.py', 'migrate', 'accounts', '0014', '--noinput', env=env)
    command(root, 'manage.py', 'migrate', 'operations', '0013', '--noinput', env=env)
    command(root, 'manage.py', 'migrate', 'smartvehicles', '0001', '--noinput', env=env)
    with sqlite3.connect(root / 'db.sqlite3') as db:
        db.execute('CREATE TABLE preserve_deployment_probe (value TEXT NOT NULL)')
        db.execute("INSERT INTO preserve_deployment_probe VALUES ('existing-user-data')")
    (root / 'media').mkdir(); (root / 'media/keep.txt').write_text('existing-upload')
    (root / 'private-media').mkdir(); (root / 'private-media/keep.txt').write_text('existing-private-document')
    original_htaccess = '# existing passenger configuration\n'
    (root / '.htaccess').write_text(original_htaccess)
    (root / 'config/old-only-probe.py').write_text('VALUE = "old-code"\n')
    installed = command(root, str(release / 'install.py'), '--skip-pip', '--install-cron', env=env)
    assert 'DEPLOYED:' in installed.stdout
    assert '0 5 * * * echo existing-task' in cron.read_text()
    assert cron.read_text().count('# azadgozar-hosting-jobs') == 1
    assert (root / 'media/keep.txt').read_text() == 'existing-upload'
    assert (root / 'private-media/keep.txt').read_text() == 'existing-private-document'
    assert (root / '.htaccess').read_text() == original_htaccess
    assert not (root / 'tmp/hosting-maintenance').exists()
    command(root, 'manage.py', 'migrate', '--check', env=env)
    with sqlite3.connect(root / 'db.sqlite3') as db:
        assert db.execute('SELECT value FROM preserve_deployment_probe').fetchone()[0] == 'existing-user-data'
        assert db.execute("SELECT count(*) FROM sqlite_master WHERE name='accounts_pointredemption'").fetchone()[0] == 1
        assert db.execute("SELECT count(*) FROM sqlite_master WHERE name='hosting_cache'").fetchone()[0] == 1
    command(root, 'manage.py', 'shell', '-c', "from django.core.cache import cache; cache.set('audit','ok'); assert cache.get('audit')=='ok'; from django.test import Client; c=Client(); assert c.get('/api/ready/').status_code==200; assert c.get('/').status_code==200; assert c.get('/dashboard/buyer/referral').status_code==200; assert c.get('/media/keep.txt').status_code==200; assert c.get('/private-media/keep.txt').status_code==404", env=env)
    command(root, str(root / 'hosting_runner.py'), env=env)
    command(root, 'manage.py', 'shell', '-c', """
from unittest.mock import patch
from wsgiref.util import setup_testing_defaults
from passenger_wsgi import application
environ = {}
setup_testing_defaults(environ)
environ.update(PATH_INFO='/images/hero-light-3d/assets/mercedes-640.webp', HTTP_HOST='testserver')
headers = []
with patch('django.core.handlers.wsgi.WSGIHandler.__call__', side_effect=AssertionError('Public asset reached Django')):
    response = application(environ, lambda status, values: headers.extend([status, dict(values)]))
    body = b''.join(response)
    if hasattr(response, 'close'): response.close()
assert headers[0].startswith('200'), headers
assert headers[1]['Content-Type'] == 'image/webp'
assert 'max-age=604800' in headers[1]['Cache-Control']
assert body[:4] == b'RIFF' and len(body) < 220000
""", env=env)
    print('PASS optimized public poster served without entering Django', flush=True)
    print('PASS actual installer: upgrade, cache, WSGI pages, preserved data/media/secrets', flush=True)
    backup = next((root / 'backups').iterdir())
    rolled_back = command(root, str(release / 'install.py'), '--rollback', str(backup), env=env)
    assert 'Rollback completed' in rolled_back.stdout
    assert (root / 'media/keep.txt').read_text() == 'existing-upload'
    assert (root / 'private-media/keep.txt').read_text() == 'existing-private-document'
    with sqlite3.connect(root / 'db.sqlite3') as db:
        assert db.execute('SELECT value FROM preserve_deployment_probe').fetchone()[0] == 'existing-user-data'
        assert db.execute("SELECT count(*) FROM sqlite_master WHERE name='accounts_pointredemption'").fetchone()[0] == 0
    print('PASS rollback restores old SQLite state and preserves uploads', flush=True)
    # Corrupted or edited upload must fail before overwriting the live app.
    (payload / 'manage.py').write_text('# corrupted archive\n')
    failed = subprocess.run([sys.executable, str(release / 'install.py'), '--skip-pip'], cwd=root, env=env, capture_output=True, text=True)
    assert failed.returncode != 0 and 'Corrupted payload file' in failed.stderr
    assert not (root / 'tmp/hosting-maintenance').exists()
    print('PASS corrupt payload refused before maintenance or database changes', flush=True)
