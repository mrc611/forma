from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from cryptography.fernet import Fernet

from hd_api.storage import SavedChartStore


class SavedChartStoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        private_dir = Path(self.tempdir.name) / "private"
        private_dir.mkdir(mode=0o700)
        private_dir.chmod(0o700)
        self.path = private_dir / "charts.sqlite3"
        self.key = Fernet.generate_key().decode("ascii")
        self.store = SavedChartStore(self.path, self.key)

    def tearDown(self) -> None:
        self.tempdir.cleanup()

    def test_payload_is_encrypted_and_token_is_one_way_hashed(self) -> None:
        sensitive_payload = {"chart": {"place_label": "Secret City", "birth_date": "1990-05-17"}}
        saved = self.store.create(sensitive_payload, "consent-v1")
        raw_database = self.path.read_bytes()
        self.assertEqual(self.path.stat().st_mode & 0o777, 0o600)
        self.assertEqual(self.path.parent.stat().st_mode & 0o777, 0o700)
        self.assertNotIn(b"Secret City", raw_database)
        self.assertNotIn(saved["access_token"].encode("ascii"), raw_database)
        self.assertEqual(self.store.get(saved["id"], saved["access_token"]), sensitive_payload)
        self.assertIsNone(self.store.get(saved["id"], "wrong-token"))

    def test_delete_requires_token_and_removes_record(self) -> None:
        saved = self.store.create({"chart": {}}, "consent-v1")
        self.assertFalse(self.store.delete(saved["id"], "incorrect"))
        self.assertTrue(self.store.delete(saved["id"], saved["access_token"]))
        self.assertIsNone(self.store.get(saved["id"], saved["access_token"]))

    def test_cleanup_removes_expired_charts(self) -> None:
        from datetime import UTC, datetime, timedelta
        from unittest import mock

        now = datetime(2026, 1, 1, tzinfo=UTC)
        with mock.patch.object(SavedChartStore, "_utc_now", return_value=now):
            saved = self.store.create({"chart": {}}, "consent-v1")
        with mock.patch.object(
            SavedChartStore,
            "_utc_now",
            return_value=now + timedelta(days=self.store.retention_days + 1),
        ):
            self.assertIsNone(self.store.get(saved["id"], saved["access_token"]))
            self.assertEqual(self.store.cleanup_expired(), 1)

    def test_rejects_a_database_in_a_non_private_directory(self) -> None:
        public_dir = Path(self.tempdir.name) / "public"
        public_dir.mkdir(mode=0o755)
        public_dir.chmod(0o755)
        with self.assertRaisesRegex(RuntimeError, "parent directory must be private"):
            SavedChartStore(public_dir / "charts.sqlite3", self.key)
        self.assertEqual(public_dir.stat().st_mode & 0o777, 0o755)

    def test_key_rotation_does_not_return_corrupted_payload(self) -> None:
        saved = self.store.create({"chart": {"x": 1}}, "consent-v1")
        rotated_store = SavedChartStore(self.path, Fernet.generate_key().decode("ascii"))
        with self.assertRaisesRegex(RuntimeError, "could not be decrypted"):
            rotated_store.get(saved["id"], saved["access_token"])


if __name__ == "__main__":
    unittest.main()
