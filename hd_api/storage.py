"""Consent-gated encrypted chart storage with per-chart export/delete credentials."""

from __future__ import annotations

import hashlib
import json
import os
import secrets
import sqlite3
from datetime import UTC, datetime, timedelta
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken


class StorageUnavailable(RuntimeError):
    """Raised when encrypted storage cannot be configured safely."""


class SavedChartStore:
    """SQLite metadata store; birth/chart JSON is encrypted before it reaches disk."""

    def __init__(self, path: str | Path, encryption_key: str, retention_days: int = 365) -> None:
        try:
            self._cipher = Fernet(encryption_key.encode("ascii"))
        except (ValueError, UnicodeEncodeError) as exc:
            raise StorageUnavailable("HD_DATA_ENCRYPTION_KEY must be a valid Fernet key") from exc
        if retention_days < 1 or retention_days > 3650:
            raise StorageUnavailable("HD_DATA_RETENTION_DAYS must be between 1 and 3650")
        self.path = Path(path).expanduser()
        self.retention_days = retention_days
        try:
            if not self.path.parent.exists():
                self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            self.path.touch(mode=0o600, exist_ok=True)
            if self.path.parent.stat().st_mode & 0o077:
                raise StorageUnavailable(
                    "HD_DATABASE_PATH parent directory must be private (mode 0700)"
                )
            self.path.chmod(0o600)
            with self._connect() as connection:
                connection.execute(
                    """CREATE TABLE IF NOT EXISTS saved_charts (
                        id TEXT PRIMARY KEY,
                        access_token_hash TEXT NOT NULL,
                        encrypted_payload BLOB NOT NULL,
                        consent_version TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        expires_at TEXT NOT NULL
                    )"""
                )
                connection.execute(
                    "CREATE INDEX IF NOT EXISTS saved_charts_expires_at ON saved_charts(expires_at)"
                )
            self.path.chmod(0o600)
            for suffix in ("-wal", "-shm", "-journal"):
                sidecar = Path(f"{self.path}{suffix}")
                if sidecar.exists():
                    sidecar.chmod(0o600)
        except (OSError, sqlite3.Error) as exc:
            raise StorageUnavailable("Encrypted chart storage is unavailable") from exc

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=5)
        connection.execute("PRAGMA busy_timeout=5000")
        connection.execute("PRAGMA secure_delete=ON")
        return connection

    @staticmethod
    def _utc_now() -> datetime:
        return datetime.now(UTC).replace(microsecond=0)

    def create(self, payload: dict[str, object], consent_version: str) -> dict[str, str]:
        """Insert one explicitly consented chart and return its one-time access token."""
        now = self._utc_now()
        expires = now + timedelta(days=self.retention_days)
        chart_id = secrets.token_urlsafe(18)
        access_token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(access_token.encode("ascii")).hexdigest()
        encrypted_payload = self._cipher.encrypt(
            json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        )
        try:
            with self._connect() as connection:
                connection.execute(
                    "DELETE FROM saved_charts WHERE expires_at <= ?", (now.isoformat(),)
                )
                connection.execute(
                    """INSERT INTO saved_charts
                    (id, access_token_hash, encrypted_payload, consent_version, created_at,
                     expires_at)
                    VALUES (?, ?, ?, ?, ?, ?)""",
                    (
                        chart_id,
                        token_hash,
                        encrypted_payload,
                        consent_version,
                        now.isoformat(),
                        expires.isoformat(),
                    ),
                )
        except sqlite3.Error as exc:
            raise StorageUnavailable("Could not save chart") from exc
        return {"id": chart_id, "access_token": access_token, "expires_at": expires.isoformat()}

    def get(self, chart_id: str, access_token: str) -> dict[str, object] | None:
        now = self._utc_now().isoformat()
        token_hash = hashlib.sha256(access_token.encode("utf-8")).hexdigest()
        try:
            with self._connect() as connection:
                row = connection.execute(
                    """SELECT encrypted_payload, access_token_hash, expires_at
                    FROM saved_charts WHERE id = ?""",
                    (chart_id,),
                ).fetchone()
        except sqlite3.Error as exc:
            raise StorageUnavailable("Could not read saved chart") from exc
        if row is None:
            return None
        encrypted_payload, stored_hash, expires_at = row
        if expires_at <= now or not secrets.compare_digest(stored_hash, token_hash):
            return None
        try:
            return json.loads(self._cipher.decrypt(encrypted_payload))
        except (InvalidToken, json.JSONDecodeError, TypeError) as exc:
            raise StorageUnavailable("Saved chart could not be decrypted") from exc

    def delete(self, chart_id: str, access_token: str) -> bool:
        token_hash = hashlib.sha256(access_token.encode("utf-8")).hexdigest()
        try:
            with self._connect() as connection:
                connection.execute("PRAGMA secure_delete=ON")
                cursor = connection.execute(
                    "DELETE FROM saved_charts WHERE id = ? AND access_token_hash = ?",
                    (chart_id, token_hash),
                )
                return cursor.rowcount == 1
        except sqlite3.Error as exc:
            raise StorageUnavailable("Could not delete saved chart") from exc

    def cleanup_expired(self) -> int:
        now = self._utc_now().isoformat()
        try:
            with self._connect() as connection:
                cursor = connection.execute(
                    "DELETE FROM saved_charts WHERE expires_at <= ?", (now,)
                )
                return cursor.rowcount
        except sqlite3.Error as exc:
            raise StorageUnavailable("Could not clean up expired charts") from exc


def cleanup_expired_charts() -> int:
    """Remove expired chart records using the configured encrypted store."""
    return get_store().cleanup_expired()


def get_store() -> SavedChartStore:
    key = os.getenv("HD_DATA_ENCRYPTION_KEY", "")
    if not key:
        raise StorageUnavailable("Encrypted chart storage is not configured")
    try:
        retention = int(os.getenv("HD_DATA_RETENTION_DAYS", "365"))
    except ValueError as exc:
        raise StorageUnavailable("HD_DATA_RETENTION_DAYS must be an integer") from exc
    return SavedChartStore(
        os.getenv("HD_DATABASE_PATH", "./data/human-design.sqlite3"), key, retention
    )
