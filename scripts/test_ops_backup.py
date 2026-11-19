import hashlib
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest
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


if __name__ == "__main__":
    unittest.main()
