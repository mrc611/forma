"""Личная доска роста: шифрованные карточки, привязанные к аккаунту.

Карточки лежат в той же приватной SQLite-базе, что и портреты, но в отдельной
таблице. Все запросы фильтруются по user_id из сессии: идентификатор карточки
не даёт доступа к чужой записи. Содержимое шифруется Fernet до записи на диск.
"""

from __future__ import annotations

import json
import os
import secrets
import sqlite3
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from cryptography.fernet import Fernet, InvalidToken

MAX_PAYLOAD_BYTES = 64 * 1024
EDITABLE_FIELDS = frozenset(
    {
        "kind",
        "title",
        "note",
        "status",
        "source",
        "source_section",
        "quote",
        "position",
        "parent_id",
        "counter_started_at",
        "direction",
        "evidence",
        "outcome",
        "outcome_at",
        "due_on",
        "checkins",
        "checkin_log",
    }
)


class BoardUnavailable(RuntimeError):
    """Raised when the encrypted board store is not configured or unreadable."""


@dataclass(frozen=True)
class BoardItem:
    id: str
    created_at: str
    updated_at: str
    payload: dict[str, Any]

    def as_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
            **self.payload,
        }


class BoardStore:
    """SQLite store of encrypted board cards, scoped by user id."""

    def __init__(self, path: str | Path, encryption_key: str) -> None:
        try:
            self._cipher = Fernet(encryption_key.encode("ascii"))
        except (ValueError, UnicodeEncodeError) as exc:
            raise BoardUnavailable("Нужен корректный ключ HD_DATA_ENCRYPTION_KEY.") from exc
        self.path = Path(path).expanduser()
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            self.path.touch(mode=0o600, exist_ok=True)
            self.path.chmod(0o600)
            with self._connect() as connection:
                connection.execute(
                    """CREATE TABLE IF NOT EXISTS board_items (
                        id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        updated_at TEXT NOT NULL,
                        encrypted_payload BLOB NOT NULL
                    )"""
                )
                connection.execute(
                    "CREATE INDEX IF NOT EXISTS board_items_user_created "
                    "ON board_items(user_id, created_at DESC)"
                )
        except (OSError, sqlite3.Error) as exc:
            raise BoardUnavailable("Хранилище доски недоступно.") from exc

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=5)
        connection.execute("PRAGMA busy_timeout=5000")
        connection.execute("PRAGMA secure_delete=ON")
        return connection

    def _encode(self, payload: dict[str, Any]) -> bytes:
        encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if len(encoded) > MAX_PAYLOAD_BYTES:
            raise ValueError("Карточка слишком большая для сохранения.")
        return self._cipher.encrypt(encoded)

    def _decode(self, encrypted: bytes) -> dict[str, Any]:
        try:
            payload = json.loads(self._cipher.decrypt(encrypted))
        except (InvalidToken, json.JSONDecodeError, TypeError) as exc:
            raise BoardUnavailable("Карточку доски не удалось расшифровать.") from exc
        return payload if isinstance(payload, dict) else {}

    def create(self, user_id: str, payload: dict[str, Any]) -> BoardItem:
        if not user_id:
            raise BoardUnavailable("Доска доступна только в аккаунте.")
        encrypted = self._encode(payload)
        now = datetime.now(UTC).replace(microsecond=0).isoformat()
        item_id = secrets.token_urlsafe(10)
        try:
            with self._connect() as connection:
                connection.execute(
                    "INSERT INTO board_items "
                    "(id, user_id, created_at, updated_at, encrypted_payload) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (item_id, user_id, now, now, encrypted),
                )
        except sqlite3.Error as exc:
            raise BoardUnavailable("Не удалось сохранить карточку.") from exc
        return BoardItem(id=item_id, created_at=now, updated_at=now, payload=payload)

    def update(self, user_id: str, item_id: str, patch: dict[str, Any]) -> BoardItem | None:
        if not user_id or not item_id:
            raise BoardUnavailable("Доска доступна только в аккаунте.")
        changes = {key: value for key, value in patch.items() if key in EDITABLE_FIELDS}
        if not changes:
            return self.get(user_id, item_id)
        now = datetime.now(UTC).replace(microsecond=0).isoformat()
        try:
            with self._connect() as connection:
                connection.execute("BEGIN IMMEDIATE")
                row = connection.execute(
                    "SELECT created_at, encrypted_payload FROM board_items "
                    "WHERE id = ? AND user_id = ?",
                    (item_id, user_id),
                ).fetchone()
                if row is None:
                    return None
                current = self._decode(row[1])
                current.update(changes)
                merged = self._encode(current)
                connection.execute(
                    "UPDATE board_items SET encrypted_payload = ?, updated_at = ? "
                    "WHERE id = ? AND user_id = ?",
                    (merged, now, item_id, user_id),
                )
                created_at = str(row[0])
        except sqlite3.Error as exc:
            raise BoardUnavailable("Не удалось обновить карточку.") from exc
        return BoardItem(
            id=item_id, created_at=created_at, updated_at=now, payload=current
        )

    def get(self, user_id: str, item_id: str) -> BoardItem | None:
        try:
            with self._connect() as connection:
                row = connection.execute(
                    "SELECT created_at, updated_at, encrypted_payload FROM board_items "
                    "WHERE id = ? AND user_id = ?",
                    (item_id, user_id),
                ).fetchone()
        except sqlite3.Error as exc:
            raise BoardUnavailable("Не удалось прочитать карточку.") from exc
        if row is None:
            return None
        return BoardItem(
            id=item_id,
            created_at=str(row[0]),
            updated_at=str(row[1]),
            payload=self._decode(row[2]),
        )

    def list(self, user_id: str) -> list[BoardItem]:
        try:
            with self._connect() as connection:
                rows = connection.execute(
                    "SELECT id, created_at, updated_at, encrypted_payload FROM board_items "
                    "WHERE user_id = ? ORDER BY created_at DESC",
                    (user_id,),
                ).fetchall()
        except sqlite3.Error as exc:
            raise BoardUnavailable("Не удалось прочитать доску.") from exc
        return [
            BoardItem(
                id=str(row[0]),
                created_at=str(row[1]),
                updated_at=str(row[2]),
                payload=self._decode(row[3]),
            )
            for row in rows
        ]

    def delete(self, user_id: str, item_id: str) -> bool:
        try:
            with self._connect() as connection:
                connection.execute("BEGIN IMMEDIATE")
                row = connection.execute(
                    "SELECT 1 FROM board_items WHERE id = ? AND user_id = ?",
                    (item_id, user_id),
                ).fetchone()
                if row is None:
                    return False
                connection.execute(
                    "DELETE FROM board_items WHERE id = ? AND user_id = ?", (item_id, user_id)
                )
                now = datetime.now(UTC).replace(microsecond=0).isoformat()
                children = connection.execute(
                    "SELECT id, encrypted_payload FROM board_items WHERE user_id = ?",
                    (user_id,),
                ).fetchall()
                for child_id, encrypted in children:
                    payload = self._decode(encrypted)
                    if payload.get("parent_id") != item_id:
                        continue
                    payload["parent_id"] = None
                    connection.execute(
                        "UPDATE board_items SET encrypted_payload = ?, updated_at = ? "
                        "WHERE id = ? AND user_id = ?",
                        (self._encode(payload), now, child_id, user_id),
                    )
                return True
        except sqlite3.Error as exc:
            raise BoardUnavailable("Не удалось удалить карточку.") from exc

    def delete_all(self, user_id: str) -> int:
        try:
            with self._connect() as connection:
                cursor = connection.execute(
                    "DELETE FROM board_items WHERE user_id = ?", (user_id,)
                )
                return cursor.rowcount
        except sqlite3.Error as exc:
            raise BoardUnavailable("Не удалось удалить доску.") from exc


def get_board_store() -> BoardStore:
    key = os.getenv("HD_DATA_ENCRYPTION_KEY", "")
    if not key:
        raise BoardUnavailable(
            "Личный кабинет не настроен: задайте HD_DATA_ENCRYPTION_KEY и HD_DATABASE_PATH."
        )
    path = os.getenv("HD_DATABASE_PATH") or "./data/library.sqlite3"
    return BoardStore(path, key)
