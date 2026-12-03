"""Binary-safe PostgreSQL + media backup and isolated restore drill (stdlib only)."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tarfile
import time
from uuid import uuid4


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def db_command(container, tool, arguments=(), database=None):
    if not re.fullmatch(r"[a-zA-Z0-9_.-]+", container):
        raise ValueError("Invalid container name")
    command = ["docker", "exec", "-i"]
    if database:
        if not re.fullmatch(r"[a-zA-Z0-9_]+", database):
            raise ValueError("Invalid database name")
        command += ["-e", "OPS_DB_NAME=" + database]
    command += [container, "sh", "-c", 'exec ' + tool + ' -U "$POSTGRES_USER" -d "${OPS_DB_NAME:-$POSTGRES_DB}" "$@"', "ops"]
    return command + list(arguments)


def query(container, sql, database=None):
    return subprocess.check_output(db_command(container, "psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", sql], database), text=True).strip()


class Snapshot:
    def __init__(self, container, database=None):
        self.process = subprocess.Popen(db_command(container, "psql", ["-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1"], database),
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        self.write("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SELECT pg_export_snapshot();")
        self.snapshot = self.read()
        if not re.fullmatch(r"[0-9A-Fa-f-]+", self.snapshot):
            self.close()
            raise RuntimeError("Could not obtain a database snapshot")

    def write(self, sql):
        self.process.stdin.write(sql + "\n")
        self.process.stdin.flush()

    def read(self):
        line = self.process.stdout.readline()
        if not line:
            raise RuntimeError("Snapshot database session ended unexpectedly")
        return line.strip()

    def inventory(self):
        self.write("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename; SELECT 'OPS_END';")
        tables = []
        while (name := self.read()) != "OPS_END":
            tables.append(name)
        result = {}
        for table in tables:
            quoted = '"' + table.replace('"', '""') + '"'
            self.write(f"SELECT count(*)::text || ':' || coalesce(md5(string_agg(md5(row_to_json(t)::text), '' ORDER BY row_to_json(t)::text)), 'empty') FROM public.{quoted} t;")
            count, checksum = self.read().split(":", 1)
            result[table] = {"rows": int(count), "content_md5": checksum}
        return result

    def close(self):
        if self.process.poll() is None:
            try:
                self.write("ROLLBACK; \\q")
                self.process.communicate(timeout=10)
            except Exception:
                self.process.kill()
                self.process.wait()


def media_inventory(archive):
    result = {}
    with tarfile.open(archive, "r:gz") as source:
        for member in source:
            if member.issym() or member.islnk():
                raise ValueError("Media archive links are not supported")
            if member.isfile():
                name = member.name.removeprefix("./")
                if name.startswith("/") or ".." in Path(name).parts:
                    raise ValueError("Unsafe media archive path")
                with source.extractfile(member) as stream:
                    result[name] = hashlib.file_digest(stream, "sha256").hexdigest()
    return result


def backup(db_container, app_container, output_root):
    destination = output_root.resolve() / (datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid4().hex[:8])
    destination.mkdir(parents=True, exist_ok=False)
    try:
        destination.chmod(0o700)
    except OSError:
        pass
    snapshot = Snapshot(db_container)
    try:
        with (destination / "database.dump").open("wb") as output:
            subprocess.run(db_command(db_container, "pg_dump", ["-Fc", "--no-owner", "--no-privileges", "--snapshot=" + snapshot.snapshot]), stdout=output, check=True)
        inventory = snapshot.inventory()
    finally:
        snapshot.close()
    with (destination / "media.tar.gz").open("wb") as output:
        subprocess.run(["docker", "exec", app_container, "tar", "-C", "/app/media", "-czf", "-", "."], stdout=output, check=True)
    subprocess.run(["docker", "exec", app_container, "mkdir", "-p", "/app/private-media"], check=True)
    with (destination / "private-media.tar.gz").open("wb") as output:
        subprocess.run(["docker", "exec", app_container, "tar", "-C", "/app/private-media", "-czf", "-", "."], stdout=output, check=True)
    manifest = {"version": 2, "created_at": datetime.now(timezone.utc).isoformat(),
        "files": {name: digest(destination / name) for name in ("database.dump", "media.tar.gz", "private-media.tar.gz")},
        "tables": inventory, "media": media_inventory(destination / "media.tar.gz"),
        "private_media": media_inventory(destination / "private-media.tar.gz"),
        "consistency": "Database and fingerprints share a PostgreSQL exported snapshot. Freeze uploads/deletions for a matching media snapshot."}
    (destination / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return destination


def validate_backup(folder):
    manifest = json.loads((folder / "manifest.json").read_text(encoding="utf-8"))
    expected = {"database.dump", "media.tar.gz"}
    if manifest.get("version") == 2:
        expected.add("private-media.tar.gz")
    if manifest.get("version") not in (1, 2) or set(manifest.get("files", {})) != expected:
        raise ValueError("Unsupported backup manifest")
    for name, checksum in manifest["files"].items():
        if digest(folder / name) != checksum:
            raise ValueError("Backup checksum mismatch: " + name)
    if media_inventory(folder / "media.tar.gz") != manifest["media"]:
        raise ValueError("Media inventory mismatch")
    if manifest.get("version") == 2 and media_inventory(folder / "private-media.tar.gz") != manifest.get("private_media"):
        raise ValueError("Private media inventory mismatch")
    return manifest


def drill(folder, target_container, output_root):
    # This command intentionally cannot overwrite or restore a live database.
    if target_container != "karvo-test-db-1":
        raise ValueError("Restore drills only allow the isolated karvo-test-db-1 container")
    if query(target_container, "SELECT current_database()") != "karvo_test_db":
        raise ValueError("Unexpected target container database")
    manifest = validate_backup(folder)
    database = "karvo_restore_drill_" + uuid4().hex
    assert re.fullmatch(r"karvo_restore_drill_[0-9a-f]{32}", database)
    destination = output_root.resolve() / database
    destination.mkdir(parents=True, exist_ok=False)
    started = time.monotonic()
    created = False
    try:
        query(target_container, f'CREATE DATABASE "{database}" TEMPLATE template0', "postgres")
        created = True
        with (folder / "database.dump").open("rb") as source:
            subprocess.run(db_command(target_container, "pg_restore", ["--exit-on-error", "--no-owner", "--no-privileges"], database), stdin=source, check=True)
        snapshot = Snapshot(target_container, database)
        try:
            actual = snapshot.inventory()
        finally:
            snapshot.close()
        if actual != manifest["tables"]:
            raise RuntimeError("Restored table counts or complete row fingerprints differ")
        inventories = [("media", "media.tar.gz", "media")]
        if manifest.get("version") == 2:
            inventories.append(("private-media", "private-media.tar.gz", "private_media"))
        restored_files = 0
        for directory, archive, inventory_key in inventories:
            media_root = destination / directory
            media_root.mkdir()
            with tarfile.open(folder / archive, "r:gz") as source:
                source.extractall(media_root, filter="data")
            actual_media = {str(path.relative_to(media_root)).replace("\\", "/"): digest(path) for path in media_root.rglob("*") if path.is_file()}
            if actual_media != manifest[inventory_key]:
                raise RuntimeError("Restored media checksums differ: " + directory)
            restored_files += len(actual_media)
        result = {"passed": True, "restored_tables": len(actual), "restored_rows": sum(item["rows"] for item in actual.values()),
            "restored_media_files": restored_files, "elapsed_seconds": round(time.monotonic() - started, 2),
            "database_fingerprints_match": True, "media_sha256_match": True}
        (destination / "report.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
        return result
    finally:
        if created:
            # The only dropped DB is the exact random database this invocation created.
            assert re.fullmatch(r"karvo_restore_drill_[0-9a-f]{32}", database)
            query(target_container, f'DROP DATABASE "{database}" WITH (FORCE)', "postgres")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action", required=True)
    capture = sub.add_parser("backup")
    capture.add_argument("--db-container", required=True)
    capture.add_argument("--app-container", required=True)
    capture.add_argument("--output-root", type=Path, default=Path("artifacts/ops/project-backups"))
    restore = sub.add_parser("drill")
    restore.add_argument("folder", type=Path)
    restore.add_argument("--target-container", default="karvo-test-db-1")
    restore.add_argument("--output-root", type=Path, default=Path("artifacts/ops/restore-drills"))
    options = parser.parse_args()
    if options.action == "backup":
        print(backup(options.db_container, options.app_container, options.output_root))
    else:
        print(json.dumps(drill(options.folder.resolve(), options.target_container, options.output_root)))
