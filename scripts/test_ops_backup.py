"""Run with python -m unittest discover -s scripts -p test_ops_backup.py."""
from datetime import datetime, timezone
from io import BytesIO
import json
from pathlib import Path
import tarfile
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch, MagicMock
import ops_backup as ops
import io
import tempfile
from ops_backup import digest, media_inventory, validate_backup, drill


class BackupSafetyTests(unittest.TestCase):
    def test_binary_hash_and_corruption_detection(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            dump = folder / "database.dump"
            dump.write_bytes(bytes(range(256)) * 32)
            with tarfile.open(folder / "media.tar.gz", "w:gz") as tar:
                entry = tarfile.TarInfo("photo.bin")
                entry.size = 4
                tar.addfile(entry, io.BytesIO(b"\x00\r\n\xff"))
            manifest = {"version": 1, "files": {name: digest(folder / name) for name in ("database.dump", "media.tar.gz")},
                "media": media_inventory(folder / "media.tar.gz")}
            (folder / "manifest.json").write_text(json.dumps(manifest))
            self.assertEqual(validate_backup(folder), manifest)
            dump.write_bytes(b"corrupted")
            with self.assertRaisesRegex(ValueError, "checksum"):
                validate_backup(folder)

    def test_archive_path_traversal_is_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            archive = Path(temp) / "unsafe.tar.gz"
            with tarfile.open(archive, "w:gz") as tar:
                entry = tarfile.TarInfo("../../outside.bin")
                entry.size = 1
                tar.addfile(entry, io.BytesIO(b"x"))
            with self.assertRaisesRegex(ValueError, "Unsafe"):
                media_inventory(archive)

    def test_live_database_target_is_refused_without_any_docker_call(self):
        with self.assertRaisesRegex(ValueError, "isolated"):
            drill(Path("missing"), "karvo-db-1", Path("unused"))


class PrivateBackupTests(unittest.TestCase):
    def snapshot(self, root, version):
        root.mkdir()
        (root / 'database.dump').write_bytes(b'fixture-db')
        files = ['database.dump', 'media.tar.gz']
        for archive in ['media.tar.gz'] + (['private-media.tar.gz'] if version == 2 else []):
            with tarfile.open(root / archive, 'w:gz') as output:
                content = b'private-document' if archive.startswith('private') else b'public-image'
                item = tarfile.TarInfo('fixture'); item.size = len(content)
                output.addfile(item, BytesIO(content))
        if version == 2:
            files.append('private-media.tar.gz')
        manifest = {'version': version, 'created_at': datetime.now(timezone.utc).isoformat(), 'tables': {},
                    'files': {name: ops.digest(root / name) for name in files},
                    'media': ops.media_inventory(root / 'media.tar.gz')}
        if version == 2:
            manifest['private_media'] = ops.media_inventory(root / 'private-media.tar.gz')
        (root / 'manifest.json').write_text(json.dumps(manifest))
        return manifest

    def test_old_and_new_backup_versions_validate(self):
        with TemporaryDirectory() as tmp:
            for version in [1, 2]:
                root = Path(tmp) / str(version)
                self.snapshot(root, version)
                self.assertEqual(ops.validate_backup(root)['version'], version)

    def test_private_file_checksum_or_inventory_tampering_rejected(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp) / 'backup'
            manifest = self.snapshot(root, 2)
            manifest['private_media']['fixture'] = 'incorrect-hash'
            (root / 'manifest.json').write_text(json.dumps(manifest))
            with self.assertRaisesRegex(ValueError, 'Private media inventory'):
                ops.validate_backup(root)
            (root / 'private-media.tar.gz').write_bytes(b'corrupt')
            with self.assertRaisesRegex(ValueError, 'checksum'):
                ops.validate_backup(root)

    def test_drill_extracts_private_files_and_checks_hashes(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp) / 'backup'
            self.snapshot(root, 2)
            snapshot = MagicMock(); snapshot.inventory.return_value = {}
            with patch.object(ops, 'query', return_value='karvo_test_db'), patch.object(ops, 'Snapshot', return_value=snapshot), patch.object(ops.subprocess, 'run'):
                result = ops.drill(root, 'karvo-test-db-1', Path(tmp) / 'restore')
            self.assertTrue(result['passed'])
            self.assertEqual(result['restored_media_files'], 2)
            restored = list((Path(tmp) / 'restore').glob('*/private-media/fixture'))
            self.assertEqual(restored[0].read_bytes(), b'private-document')


if __name__ == '__main__':
    unittest.main()
