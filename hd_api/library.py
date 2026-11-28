"""Личная библиотека портретов: шифрованное хранение по аккаунту.

Каждая запись принадлежит пользователю из сессии, поэтому доступ к чужим
портретам невозможен даже при знании идентификатора. JSON портрета шифруется
Fernet до записи на диск; в открытом виде хранятся только метаданные списка
(дата, имя, тип), необходимые для отображения кабинета.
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

MAX_PAYLOAD_BYTES = 512 * 1024


class LibraryUnavailable(RuntimeError):
    """Raised when the encrypted library is not configured or unreadable."""


class PortraitLimitError(RuntimeError):
    """Raised when an account already has its single allowed portrait."""


@dataclass(frozen=True)
class PortraitSummary:
    id: str
    created_at: str
    title: str
    level: str
    name: str | None
    birth_date: str | None
    life_path: int | None
    design_type: str | None
    sun_sign: str | None

    def as_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "created_at": self.created_at,
            "title": self.title,
            "level": self.level,
            "name": self.name,
            "birth_date": self.birth_date,
            "life_path": self.life_path,
            "design_type": self.design_type,
            "sun_sign": self.sun_sign,
        }


def _dig(payload: dict[str, Any], *path: str) -> Any:
    value: Any = payload
    for key in path:
        if not isinstance(value, dict):
            return None
        value = value.get(key)
    return value


def _summary_fields(payload: dict[str, Any], created_at: datetime) -> dict[str, Any]:
    name = _dig(payload, "numerology", "primary_writing")
    birth_date = _dig(payload, "subject", "birth_date")
    level = _dig(payload, "portrait", "level") or "basic"
    life_path = _dig(payload, "numerology", "life_path", "value")
    design_type = _dig(payload, "design", "type")
    sun_sign = None
    planets = _dig(payload, "astrology", "planets") or []
    if isinstance(planets, list):
        for planet in planets:
            if isinstance(planet, dict) and planet.get("body") == "sun":
                sun_sign = planet.get("sign")
                break
    pretty_date = created_at.astimezone(UTC).strftime("%d.%m.%Y")
    title = f"{name} · {pretty_date}" if isinstance(name, str) and name.strip() else pretty_date
    return {
        "title": title,
        "level": str(level),
        "name": name if isinstance(name, str) else None,
        "birth_date": birth_date if isinstance(birth_date, str) else None,
        "life_path": int(life_path) if isinstance(life_path, int) else None,
        "design_type": design_type if isinstance(design_type, str) else None,
        "sun_sign": sun_sign if isinstance(sun_sign, str) else None,
    }


class PortraitLibrary:
    """SQLite store of encrypted portraits, scoped by user id."""

    def __init__(self, path: str | Path, encryption_key: str) -> None:
        try:
            self._cipher = Fernet(encryption_key.encode("ascii"))
        except (ValueError, UnicodeEncodeError) as exc:
            raise LibraryUnavailable("Нужен корректный ключ HD_DATA_ENCRYPTION_KEY.") from exc
        self.path = Path(path).expanduser()
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
            self.path.touch(mode=0o600, exist_ok=True)
            self.path.chmod(0o600)
            with self._connect() as connection:
                connection.execute(
                    """CREATE TABLE IF NOT EXISTS portraits (
                        id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        encrypted_payload BLOB NOT NULL
                    )"""
                )
                # Ранние сборки держали имя и тип открытым текстом: убираем их.
                columns = {row[1] for row in connection.execute("PRAGMA table_info(portraits)")}
                for legacy in ("title", "level", "name", "life_path", "design_type", "sun_sign"):
                    if legacy in columns:
                        connection.execute(f"ALTER TABLE portraits DROP COLUMN {legacy}")
                connection.execute(
                    "CREATE INDEX IF NOT EXISTS portraits_user_created "
                    "ON portraits(user_id, created_at DESC)"
                )
        except (OSError, sqlite3.Error) as exc:
            raise LibraryUnavailable("Хранилище портретов недоступно.") from exc

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=5)
        connection.execute("PRAGMA busy_timeout=5000")
        connection.execute("PRAGMA secure_delete=ON")
        return connection

    def _encode(self, payload: dict[str, Any]) -> bytes:
        encoded = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if len(encoded) > MAX_PAYLOAD_BYTES:
            raise ValueError("Портрет слишком большой для сохранения.")
        return self._cipher.encrypt(encoded)

    def save(
        self, user_id: str, payload: dict[str, Any], *, allow_multiple: bool = False
    ) -> PortraitSummary:
        if not user_id:
            raise LibraryUnavailable("Портрет можно сохранить только в аккаунт.")
        encrypted = self._encode(payload)
        created = datetime.now(UTC).replace(microsecond=0)
        portrait_id = secrets.token_urlsafe(12)
        try:
            with self._connect() as connection:
                # Count and insert share one write transaction: two parallel
                # requests cannot both slip past the single-portrait limit.
                connection.execute("BEGIN IMMEDIATE")
                if not allow_multiple:
                    row = connection.execute(
                        "SELECT COUNT(*) FROM portraits WHERE user_id = ?", (user_id,)
                    ).fetchone()
                    if row is not None and int(row[0]) >= 1:
                        raise PortraitLimitError(
                            "В аккаунте может быть только один портрет. "
                            "Пересчитайте существующий, чтобы изменить данные."
                        )
                connection.execute(
                    "INSERT INTO portraits (id, user_id, created_at, encrypted_payload) "
                    "VALUES (?, ?, ?, ?)",
                    (
                        portrait_id,
                        user_id,
                        created.isoformat(),
                        encrypted,
                    ),
                )
        except sqlite3.Error as exc:
            raise LibraryUnavailable("Не удалось сохранить портрет.") from exc
        return PortraitSummary(
            id=portrait_id, created_at=created.isoformat(), **_summary_fields(payload, created)
        )

    def replace(
        self, user_id: str, portrait_id: str, payload: dict[str, Any]
    ) -> PortraitSummary | None:
        """Recalculate an existing portrait in place, keeping its id and date."""
        if not user_id or not portrait_id:
            raise LibraryUnavailable("Портрет можно сохранить только в аккаунт.")
        encrypted = self._encode(payload)
        try:
            with self._connect() as connection:
                connection.execute("BEGIN IMMEDIATE")
                row = connection.execute(
                    "SELECT created_at FROM portraits WHERE id = ? AND user_id = ?",
                    (portrait_id, user_id),
                ).fetchone()
                if row is None:
                    return None
                connection.execute(
                    "UPDATE portraits SET encrypted_payload = ? WHERE id = ? AND user_id = ?",
                    (encrypted, portrait_id, user_id),
                )
                created_at = str(row[0])
        except sqlite3.Error as exc:
            raise LibraryUnavailable("Не удалось пересчитать портрет.") from exc
        try:
            created = datetime.fromisoformat(created_at)
        except ValueError:
            created = datetime.now(UTC).replace(microsecond=0)
        return PortraitSummary(
            id=portrait_id, created_at=created_at, **_summary_fields(payload, created)
        )

    def list(self, user_id: str) -> list[PortraitSummary]:
        try:
            with self._connect() as connection:
                rows = connection.execute(
                    "SELECT id, created_at, encrypted_payload FROM portraits "
                    "WHERE user_id = ? ORDER BY created_at DESC",
                    (user_id,),
                ).fetchall()
        except sqlite3.Error as exc:
            raise LibraryUnavailable("Не удалось прочитать список портретов.") from exc
        summaries: list[PortraitSummary] = []
        for portrait_id, created_at, encrypted in rows:
            try:
                payload = json.loads(self._cipher.decrypt(encrypted))
                created = datetime.fromisoformat(created_at)
            except (InvalidToken, json.JSONDecodeError, TypeError, ValueError) as exc:
                raise LibraryUnavailable("Портрет не удалось расшифровать.") from exc
            summaries.append(
                PortraitSummary(
                    id=portrait_id,
                    created_at=created_at,
                    **_summary_fields(payload if isinstance(payload, dict) else {}, created),
                )
            )
        return summaries

    def get(self, user_id: str, portrait_id: str) -> dict[str, Any] | None:
        try:
            with self._connect() as connection:
                row = connection.execute(
                    "SELECT encrypted_payload FROM portraits WHERE id = ? AND user_id = ?",
                    (portrait_id, user_id),
                ).fetchone()
        except sqlite3.Error as exc:
            raise LibraryUnavailable("Не удалось прочитать портрет.") from exc
        if row is None:
            return None
        try:
            payload = json.loads(self._cipher.decrypt(row[0]))
        except (InvalidToken, json.JSONDecodeError, TypeError) as exc:
            raise LibraryUnavailable("Портрет не удалось расшифровать.") from exc
        return payload if isinstance(payload, dict) else None

    def delete(self, user_id: str, portrait_id: str) -> bool:
        try:
            with self._connect() as connection:
                cursor = connection.execute(
                    "DELETE FROM portraits WHERE id = ? AND user_id = ?", (portrait_id, user_id)
                )
                return cursor.rowcount == 1
        except sqlite3.Error as exc:
            raise LibraryUnavailable("Не удалось удалить портрет.") from exc

    def delete_all(self, user_id: str) -> int:
        try:
            with self._connect() as connection:
                cursor = connection.execute("DELETE FROM portraits WHERE user_id = ?", (user_id,))
                return cursor.rowcount
        except sqlite3.Error as exc:
            raise LibraryUnavailable("Не удалось удалить портреты.") from exc

    def count(self, user_id: str) -> int:
        try:
            with self._connect() as connection:
                row = connection.execute(
                    "SELECT COUNT(*) FROM portraits WHERE user_id = ?", (user_id,)
                ).fetchone()
        except sqlite3.Error as exc:
            raise LibraryUnavailable("Не удалось посчитать портреты.") from exc
        return int(row[0]) if row else 0


def get_library() -> PortraitLibrary:
    key = os.getenv("HD_DATA_ENCRYPTION_KEY", "")
    if not key:
        raise LibraryUnavailable(
            "Личный кабинет не настроен: задайте HD_DATA_ENCRYPTION_KEY и HD_DATABASE_PATH."
        )
    path = os.getenv("HD_DATABASE_PATH") or "./data/library.sqlite3"
    return PortraitLibrary(path, key)
