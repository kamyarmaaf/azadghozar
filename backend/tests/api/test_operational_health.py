import json
from io import StringIO
from unittest.mock import patch
import pytest
from django.core.management import call_command, CommandError
from apps.operations.health import dependency_checks


def test_readiness_is_public_but_hides_dependency_details(client):
    with patch("apps.operations.health.dependency_checks", return_value={"database": True, "cache": True, "broker": True}):
        response = client.get("/api/ready/")
        assert response.status_code == 200 and response.json() == {"status": "ready"}
        assert response["Cache-Control"] == "no-store"
        assert client.post("/api/ready/").status_code == 405
    with patch("apps.operations.health.dependency_checks", return_value={"database": False, "cache": True, "broker": True}):
        response = client.get("/api/ready/")
        assert response.status_code == 503 and response.json() == {"status": "unready"}


def test_dependency_failures_do_not_expose_secrets():
    with patch("apps.operations.health.database_probe", side_effect=RuntimeError("database secret")), patch(
        "apps.operations.health.cache.set", side_effect=RuntimeError("cache secret")), patch(
        "apps.operations.health.Redis.from_url", side_effect=RuntimeError("broker secret")):
        result = dependency_checks()
        assert result == {"database": False, "cache": False, "broker": False}
        assert "secret" not in json.dumps(result)


def test_monitor_command_exits_nonzero_on_failed_dependency():
    output = StringIO()
    with patch("apps.operations.health.operational_checks", return_value={"database": False}):
        # Management command imports the callable, so patch its bound reference.
        with patch("apps.operations.management.commands.ops_check.operational_checks", return_value={"database": False}):
            with pytest.raises(CommandError):
                call_command("ops_check", stdout=output)
    assert json.loads(output.getvalue())["status"] == "alert"


def test_dns_style_stall_is_bounded_and_does_not_spawn_duplicate_probes():
    import threading
    import time
    from apps.operations.health import bounded_probe
    finished = threading.Event()
    calls = []
    def stuck():
        calls.append(True)
        finished.wait(5)
        return True
    start = time.monotonic()
    try:
        assert bounded_probe("test-stalled-dns", stuck, timeout=.1) is False
        assert bounded_probe("test-stalled-dns", stuck, timeout=.1) is False
        assert len(calls) == 1
        assert time.monotonic() - start < 1
    finally:
        finished.set()


def test_backup_age_detects_missing_and_stale_snapshots(tmp_path):
    from datetime import datetime, timedelta, timezone
    from apps.operations.health import recent_backup_available
    assert not recent_backup_available(tmp_path, 26)
    folder = tmp_path / "snapshot"
    folder.mkdir()
    (folder / "database.dump").write_bytes(b"fixture")
    (folder / "media.tar.gz").write_bytes(b"fixture")
    def manifest(age):
        (folder / "manifest.json").write_text(json.dumps({"version": 1, "created_at": (datetime.now(timezone.utc) - timedelta(hours=age)).isoformat()}))
    manifest(1)
    assert recent_backup_available(tmp_path, 26)
    manifest(27)
    assert not recent_backup_available(tmp_path, 26)


def test_private_backup_manifest_needs_private_archive(tmp_path):
    from datetime import datetime, timezone
    from apps.operations.health import recent_backup_available
    folder = tmp_path / 'private-snapshot'
    folder.mkdir()
    (folder / 'database.dump').write_bytes(b'fixture')
    (folder / 'media.tar.gz').write_bytes(b'fixture')
    (folder / 'manifest.json').write_text(json.dumps({'version': 2, 'created_at': datetime.now(timezone.utc).isoformat()}))
    assert not recent_backup_available(tmp_path, 26)
    (folder / 'private-media.tar.gz').write_bytes(b'fixture')
    assert recent_backup_available(tmp_path, 26)
