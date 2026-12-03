"""Verified, reversible local installation. No DB/media/secrets in the payload.

Run from the extracted folder using the application's Python virtualenv, with
the Passenger application STOPPED in cPanel. This script never uploads anything.
"""
import argparse
from contextlib import closing
import hashlib
import json
import os
import shlex
import shutil
import sqlite3
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

RELEASE = Path(__file__).resolve().parent
PAYLOAD = RELEASE / 'payload'
ALLOWED_TOP = {'apps', 'config', 'templates', 'static', 'frontend_public', 'manage.py', 'requirements.txt', 'passenger_wsgi.py', 'hosting_env.py', 'hosting_runner.py'}


def sha(path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()


def safe_target(root, relative):
    target = root / relative
    if not target.resolve().is_relative_to(root.resolve()) or target.is_symlink():
        raise RuntimeError(f'Unsafe deployment path: {relative}')
    return target


def verify_payload():
    manifest = json.loads((RELEASE / 'manifest.json').read_text(encoding='utf-8'))
    actual = {path.relative_to(PAYLOAD).as_posix() for path in PAYLOAD.rglob('*') if path.is_file()}
    if actual != set(manifest['files']):
        raise RuntimeError('Payload file list does not match manifest.')
    for name, digest in manifest['files'].items():
        if Path(name).parts[0] not in ALLOWED_TOP or name.startswith('/') or '..' in Path(name).parts:
            raise RuntimeError('Payload contains an unexpected deployment path.')
        item = safe_target(PAYLOAD, name)
        if sha(item) != digest:
            raise RuntimeError(f'Corrupted payload file: {name}')
    return manifest


def run(root, *command):
    result = subprocess.run([sys.executable, *command], cwd=root)
    if result.returncode:
        raise RuntimeError(f'Command failed: {command[0]} (exit {result.returncode})')


def db_backup(source, destination):
    source = source.resolve()
    with closing(sqlite3.connect('file:' + quote(str(source), safe='/') + '?mode=ro', uri=True, timeout=30)) as src:
        with closing(sqlite3.connect(destination)) as dst:
            src.backup(dst)
            if dst.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
                raise RuntimeError('Database backup integrity check failed.')
    destination.chmod(0o600)


def cron_install(root):
    import fcntl
    marker = '# azadgozar-hosting-jobs'
    quoted_root = shlex.quote(str(root))
    command = f'cd {quoted_root} && {shlex.quote(sys.executable)} hosting_runner.py >> {quoted_root}/tmp/hosting-jobs.log 2>&1'
    if not shutil.which('crontab'):
        print('CRON NOT INSTALLED: use cPanel Cron Jobs, once per minute:\n* * * * * '+command)
        return False
    current = subprocess.run(['crontab', '-l'], text=True, capture_output=True)
    if current.returncode and 'no crontab' not in current.stderr.lower():
        print('CRON NOT INSTALLED: cannot read crontab; configure it in cPanel.\n'+command)
        return False
    lines = [line for line in current.stdout.splitlines() if marker not in line]
    new = '\n'.join([*lines, '* * * * * '+command+' '+marker, ''])
    result = subprocess.run(['crontab', '-'], input=new, text=True, capture_output=True)
    if result.returncode:
        print('CRON NOT INSTALLED: hosting denied crontab; configure cPanel Cron Jobs.\n'+command)
        return False
    print('Cron installed: hosting jobs once per minute. Existing Cron entries preserved.')
    return True


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--app-root', default=str(RELEASE.parent))
    parser.add_argument('--env-file')
    parser.add_argument('--install-cron', action='store_true')
    parser.add_argument('--skip-pip', action='store_true', help='Only if tested requirements are already installed.')
    parser.add_argument('--rollback', metavar='BACKUP_DIRECTORY')
    args = parser.parse_args()
    if sys.version_info < (3, 12):
        raise RuntimeError('Activate the application Python 3.12 virtualenv first.')
    root = Path(args.app_root).resolve()
    if root == PAYLOAD.resolve() or not (root / 'manage.py').is_file() or root == RELEASE:
        raise RuntimeError('App root must be the EXISTING folder containing manage.py. Extract ZIP inside it, not over it.')
    sys.path.insert(0, str(RELEASE))
    from hosting_env import load_hosting_environment
    source = load_hosting_environment(root, args.env_file)
    db = Path(os.environ['SQLITE_PATH']).resolve()
    if not db.is_file():
        raise RuntimeError('Existing SQLite file was not found. Refusing to initialize an empty site.')
    manifest = None if args.rollback else verify_payload()
    temporary = root / 'tmp'; temporary.mkdir(mode=0o700, exist_ok=True)
    import fcntl
    with (temporary / 'hosting-jobs.lock').open('a') as joblock:
        fcntl.flock(joblock, fcntl.LOCK_EX)  # Wait for any in-flight Cron batch.
        flag = temporary / 'hosting-maintenance'
        if args.rollback:
            flag.touch(mode=0o600)
            restore(root, Path(args.rollback).resolve(), db)
            flag.unlink(missing_ok=True)
            (temporary / 'restart.txt').touch()
            print('Rollback completed. Restart the Python application in cPanel.')
            return
        backup = root / 'backups' / ('hosting-'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ'))
        if not backup.resolve().is_relative_to(root):
            raise RuntimeError('Backup folder must stay inside the application root.')
        backup.mkdir(mode=0o700, parents=True, exist_ok=False)
        os.chmod(backup.parent, 0o700)
        db_backup(db, backup / 'db.sqlite3')
        originals = []
        for top in sorted(ALLOWED_TOP):
            target = safe_target(root, top)
            if target.exists():
                originals.append(top)
                if target.is_dir():
                    shutil.copytree(target, backup / top, ignore=shutil.ignore_patterns('__pycache__', '*.pyc'), symlinks=False)
                else:
                    shutil.copy2(target, backup / top)
        metadata = {'app_root': str(root), 'database': str(db), 'originals': originals, 'release': manifest['release'], 'created_at': datetime.now(timezone.utc).isoformat()}
        (backup / 'backup.json').write_text(json.dumps(metadata), encoding='utf-8')
        flag.touch(mode=0o600)
        print('Backup ready:', backup)
        print('Existing database, media, private-media, .htaccess and environment will not be replaced by the package.')
        try:
            if not args.skip_pip:
                run(root, '-m', 'pip', 'install', '-r', str(PAYLOAD / 'requirements.txt'))
            for name in sorted(manifest['files']):
                destination = safe_target(root, name)
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(PAYLOAD / name, destination)
            if source:
                marker = root / '.hosting-env-source'
                marker.write_text(str(source), encoding='utf-8'); marker.chmod(0o600)
            # No legacy data import, flush, fake migrations, initial-credit reset or superuser creation.
            run(root, 'manage.py', 'check', '--settings=config.settings_hosting')
            run(root, 'manage.py', 'migrate', '--noinput', '--settings=config.settings_hosting')
            run(root, 'manage.py', 'createcachetable', '--settings=config.settings_hosting')
            run(root, 'manage.py', 'collectstatic', '--noinput', '--settings=config.settings_hosting')
            run(root, 'manage.py', 'migrate', '--check', '--settings=config.settings_hosting')
        except BaseException:
            restore(root, backup, db)
            flag.unlink(missing_ok=True)
            (temporary / 'restart.txt').touch()
            print('INSTALL FAILED; old code and SQLite restored. No uploaded media was removed.')
            raise
        flag.unlink(missing_ok=True)
        (temporary / 'restart.txt').touch()
        if args.install_cron:
            cron_install(root)
        print('DEPLOYED:', manifest['release'])
        print('Restart/Start the Python application in cPanel. Open https://azadgozar.ir/')
        print('Manual jobs: '+shlex.quote(sys.executable)+' '+shlex.quote(str(root / 'hosting_runner.py')))
        print('Rollback (stop the application first): '+shlex.quote(sys.executable)+' '+shlex.quote(str(RELEASE / 'install.py'))+' --rollback '+shlex.quote(str(backup)))


def restore(root, backup, db):
    if not backup.is_relative_to(root / 'backups'):
        raise RuntimeError('Backup must be inside this application backups folder.')
    metadata = json.loads((backup / 'backup.json').read_text())
    if metadata['app_root'] != str(root) or metadata['database'] != str(db):
        raise RuntimeError('This backup belongs to another app/database.')
    for top in sorted(ALLOWED_TOP):
        target = safe_target(root, top)
        if top in metadata['originals']:
            original = safe_target(backup, top)
            if original.is_dir():
                shutil.copytree(original, target, dirs_exist_ok=True)
                # Remove only new package files absent from the old tree.
                for item in target.rglob('*'):
                    if item.is_file() and not (original / item.relative_to(target)).exists():
                        item.unlink()
            else:
                shutil.copy2(original, target)
        elif target.is_file():
            target.unlink()
        elif target.is_dir():
            shutil.rmtree(target)
    # Application and Cron must be stopped during rollback. Use SQLite backup API
    # rather than replacing an open database file or copying stale WAL sidecars.
    with closing(sqlite3.connect(backup / 'db.sqlite3')) as src:
        with closing(sqlite3.connect(db, timeout=30)) as dst:
            src.backup(dst)


if __name__ == '__main__':
    main()
