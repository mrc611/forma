"""Small, dependency-free account store with hashed passwords and cookie sessions."""

from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
import secrets
import sqlite3
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from threading import Lock


class AuthUnavailable(RuntimeError):
    """Raised when the local account store cannot be used."""


class AuthError(ValueError):
    """Raised for invalid account input."""


class EmailAlreadyUsed(AuthError):
    """Raised when an account with this email already exists."""


class PhoneAlreadyUsed(AuthError):
    """Raised when an account with this phone already exists."""


class IdentityConflict(AuthError):
    """Raised when a link would merge two different accounts."""


ROLE_USER = "user"
# Выдаётся из админки: полный доступ без возможности открыть /staff.
ROLE_FREE_UNLIMITED = "free_unlimited"
# Только bootstrap-идентификаторы; админку не выдаём через интерфейс.
ROLE_STAFF = "staff"

_USER_SELECT = (
    "SELECT id, email, phone, created_at, role, email_verified, must_change_password FROM users"
)

_SCRYPT_N = 2**14
_SCRYPT_R = 8
_SCRYPT_P = 1
_SCRYPT_DKLEN = 32


def _b64(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii")


def _unb64(value: str) -> bytes:
    return base64.urlsafe_b64decode(value.encode("ascii"))


_EMAIL_RE = re.compile(
    r"^[a-z0-9!#$%&'*+/=?^_`{|}~_-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~_-]+)*"
    r"@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$"
)


def normalize_email(email: str) -> str:
    """Validate and canonicalize an email address used as a login alias.

    Provider-supplied addresses are hints, but every address stored as a
    unique login alias must still pass this conservative check.
    """
    value = email.strip().casefold()
    if len(value) > 254 or not _EMAIL_RE.fullmatch(value):
        raise AuthError("Введите корректный email.")
    return value


def normalize_phone(phone: str) -> str:
    """Normalize a phone to a compact +<digits> form used as a login alias."""
    raw = phone.strip()
    digits = "".join(character for character in raw if character.isdigit())
    if raw.startswith("8") and len(digits) == 11:
        digits = "7" + digits[1:]
    elif len(digits) == 10 and not raw.startswith("+"):
        digits = "7" + digits
    if not 10 <= len(digits) <= 15:
        raise AuthError("Введите корректный номер телефона.")
    return "+" + digits


def _validate_password(password: str) -> None:
    if len(password) < 8:
        raise AuthError("Пароль должен быть не короче 8 символов.")
    if len(password) > 128:
        raise AuthError("Пароль слишком длинный.")


def hash_password(password: str) -> str:
    _validate_password(password)
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
        dklen=_SCRYPT_DKLEN,
    )
    return f"scrypt${_SCRYPT_N}${_SCRYPT_R}${_SCRYPT_P}${_b64(salt)}${_b64(digest)}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        scheme, n, r, p, salt, expected = encoded.split("$", 5)
        if scheme != "scrypt":
            return False
        digest = hashlib.scrypt(
            password.encode("utf-8"),
            salt=_unb64(salt),
            n=int(n),
            r=int(r),
            p=int(p),
            dklen=len(_unb64(expected)),
        )
        return hmac.compare_digest(digest, _unb64(expected))
    except (ValueError, TypeError):
        return False


# A fixed hash keeps a missing-account login roughly as expensive as a real one.
_DUMMY_HASH = hash_password("not-a-real-password")


def _now() -> datetime:
    return datetime.now(UTC)


def _default_db_path() -> Path:
    configured = os.getenv("HD_AUTH_DB_PATH")
    if configured:
        return Path(configured).expanduser()
    return Path(__file__).resolve().parents[1] / "data" / "auth.sqlite3"


# Начальные идентификаторы с безлимитным доступом. Дальше список живёт в БД
# и меняется из админки; при первом запуске только заполняем таблицу.
_DEFAULT_UNLIMITED_IDENTIFIERS = {
    "markazhusin@gmail.com",
    "+79122455521",
    "+79502008594",
    "+79826277021",
    "+79528259578",
    "+79193888730",
}


def normalize_identifier(value: str) -> str:
    """Normalize an admin-facing email/phone identifier for storage."""
    if "@" in value:
        return normalize_email(value)
    return normalize_phone(value)


def _bootstrap_staff_identifiers() -> set[str]:
    """Identifiers that get the superuser role on sight (first bootstrap)."""
    raw = os.getenv("HD_STAFF_IDENTIFIERS", "markazhusin@gmail.com")
    result: set[str] = set()
    for item in raw.split(","):
        value = item.strip()
        if not value:
            continue
        try:
            result.add(normalize_identifier(value))
        except AuthError:
            continue
    return result


def _effective_role(email: str, phone: str | None, stored: str = ROLE_USER) -> str:
    if stored == ROLE_STAFF:
        return ROLE_STAFF
    bootstrap = _bootstrap_staff_identifiers()
    if email in bootstrap or (phone is not None and phone in bootstrap):
        return ROLE_STAFF
    return stored or ROLE_USER


@dataclass(frozen=True)
class User:
    id: str
    email: str
    created_at: str
    phone: str | None = None
    role: str = ROLE_USER
    # Resolved by the account store that loaded the user, never by the client.
    entitlement: str | None = None
    # Existing/OAuth accounts stay verified; new email/password accounts get a link.
    email_verified: bool = True
    # When true, the UI should prompt the user to set a new password.
    must_change_password: bool = False

    def as_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "email": self.email,
            "phone": self.phone,
            "created_at": self.created_at,
            "entitlement": user_entitlement(self),
            "role": self.role,
            "email_verified": self.email_verified,
            "must_change_password": self.must_change_password,
        }


def user_entitlement(user: User, store: AuthStore | None = None) -> str | None:
    """Полный тираж даёт серверная роль или список идентификаторов."""
    if user.role in (ROLE_STAFF, ROLE_FREE_UNLIMITED):
        return "extended"
    if user.entitlement is not None:
        return user.entitlement
    if store is None:
        return None
    try:
        identifiers = store.list_unlimited()
    except AuthUnavailable:
        # Отказ хранилища никогда не должен открывать платные возможности.
        return None
    if user.email in identifiers or (user.phone is not None and user.phone in identifiers):
        return "extended"
    return None


def is_staff(user: User) -> bool:
    """Только суперпользователи получают доступ к админке."""
    return user.role == ROLE_STAFF


class AuthStore:
    def __init__(self, path: Path | None = None) -> None:
        self.path = path or _default_db_path()
        self._lock = Lock()
        self._init()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=5)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("PRAGMA journal_mode = WAL")
        return connection

    def _init(self) -> None:
        try:
            self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            try:
                self.path.parent.chmod(0o700)
            except OSError:
                pass
            with self._connect() as connection:
                connection.executescript(
                    """
                    CREATE TABLE IF NOT EXISTS users (
                        id TEXT PRIMARY KEY,
                        email TEXT NOT NULL UNIQUE,
                        phone TEXT,
                        password_hash TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        email_verified INTEGER NOT NULL DEFAULT 1
                    );
                    CREATE TABLE IF NOT EXISTS sessions (
                        token_hash TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                        created_at TEXT NOT NULL,
                        expires_at TEXT NOT NULL
                    );
                    CREATE INDEX IF NOT EXISTS sessions_user_id ON sessions(user_id);
                    CREATE INDEX IF NOT EXISTS sessions_expires_at ON sessions(expires_at);
                    CREATE TABLE IF NOT EXISTS identities (
                        provider TEXT NOT NULL,
                        subject TEXT NOT NULL,
                        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                        created_at TEXT NOT NULL,
                        PRIMARY KEY (provider, subject)
                    );
                    CREATE INDEX IF NOT EXISTS identities_user ON identities(user_id);
                    CREATE TABLE IF NOT EXISTS unlimited_access (
                        identifier TEXT PRIMARY KEY,
                        created_at TEXT NOT NULL,
                        created_by TEXT
                    );
                    CREATE TABLE IF NOT EXISTS staff_invites (
                        code_hash TEXT PRIMARY KEY,
                        target TEXT NOT NULL,
                        role TEXT NOT NULL DEFAULT 'free_unlimited',
                        created_by TEXT,
                        created_at TEXT NOT NULL,
                        expires_at TEXT NOT NULL,
                        used_by TEXT
                    );
                    CREATE TABLE IF NOT EXISTS email_activations (
                        token_hash TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                        created_at TEXT NOT NULL,
                        expires_at TEXT NOT NULL,
                        used_at TEXT
                    );
                    CREATE INDEX IF NOT EXISTS email_activations_user
                        ON email_activations(user_id);
                    CREATE TABLE IF NOT EXISTS email_logins (
                        token_hash TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                        email TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        expires_at TEXT NOT NULL,
                        used_at TEXT
                    );
                    CREATE INDEX IF NOT EXISTS email_logins_user
                        ON email_logins(user_id);
                    CREATE TABLE IF NOT EXISTS passkey_credentials (
                        credential_id TEXT PRIMARY KEY,
                        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                        public_key BLOB NOT NULL,
                        sign_count INTEGER NOT NULL DEFAULT 0,
                        transports TEXT NOT NULL DEFAULT '',
                        name TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL,
                        last_used_at TEXT
                    );
                    CREATE INDEX IF NOT EXISTS passkey_credentials_user
                        ON passkey_credentials(user_id);
                    CREATE TABLE IF NOT EXISTS passkey_challenges (
                        challenge TEXT PRIMARY KEY,
                        user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
                        kind TEXT NOT NULL,
                        created_at TEXT NOT NULL,
                        expires_at TEXT NOT NULL
                    );
                    CREATE TABLE IF NOT EXISTS consents (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                        kind TEXT NOT NULL,
                        version TEXT NOT NULL,
                        text_sha256 TEXT NOT NULL DEFAULT '',
                        created_at TEXT NOT NULL,
                        withdrawn_at TEXT
                    );
                    CREATE INDEX IF NOT EXISTS consents_user ON consents(user_id);
                    CREATE INDEX IF NOT EXISTS consents_kind ON consents(kind);
                    """
                )
                columns = {
                    row["name"] for row in connection.execute("PRAGMA table_info(users)").fetchall()
                }
                if "phone" not in columns:
                    connection.execute("ALTER TABLE users ADD COLUMN phone TEXT")
                if "role" not in columns:
                    connection.execute(
                        f"ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT '{ROLE_USER}'"
                    )
                if "email_verified" not in columns:
                    connection.execute(
                        "ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 1"
                    )
                if "age_18_confirmed" not in columns:
                    connection.execute(
                        "ALTER TABLE users ADD COLUMN age_18_confirmed INTEGER NOT NULL DEFAULT 0"
                    )
                if "subject_for" not in columns:
                    connection.execute(
                        "ALTER TABLE users ADD COLUMN subject_for TEXT NOT NULL DEFAULT 'self'"
                    )
                if "stage" not in columns:
                    connection.execute(
                        "ALTER TABLE users ADD COLUMN stage TEXT NOT NULL DEFAULT 'registered'"
                    )
                if "last_activity_at" not in columns:
                    connection.execute("ALTER TABLE users ADD COLUMN last_activity_at TEXT")
                if "must_change_password" not in columns:
                    connection.execute(
                        "ALTER TABLE users ADD COLUMN must_change_password "
                        "INTEGER NOT NULL DEFAULT 0"
                    )
                connection.execute(
                    "CREATE UNIQUE INDEX IF NOT EXISTS users_phone "
                    "ON users(phone) WHERE phone IS NOT NULL"
                )
                # Роли, выданные ранее через админку, больше не дают доступ к ней.
                connection.execute(
                    "UPDATE users SET role = ? WHERE role = ?",
                    (ROLE_FREE_UNLIMITED, ROLE_STAFF),
                )
                for identifier in _bootstrap_staff_identifiers():
                    connection.execute(
                        "UPDATE users SET role = ? WHERE email = ? OR phone = ?",
                        (ROLE_STAFF, identifier, identifier),
                    )
                connection.execute(
                    "UPDATE staff_invites SET role = ? WHERE role = ?",
                    (ROLE_FREE_UNLIMITED, ROLE_STAFF),
                )
                for identifier in _DEFAULT_UNLIMITED_IDENTIFIERS:
                    connection.execute(
                        "INSERT OR IGNORE INTO unlimited_access "
                        "(identifier, created_at, created_by) VALUES (?, ?, ?)",
                        (identifier, _now().isoformat(), "bootstrap"),
                    )
            try:
                self.path.chmod(0o600)
            except OSError:
                pass
        except (OSError, sqlite3.Error) as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def _entitlement_for(self, email: str, phone: str | None, role: str = ROLE_USER) -> str | None:
        if role in (ROLE_STAFF, ROLE_FREE_UNLIMITED):
            return "extended"
        # Always read the live table: access can be granted or revoked while a
        # session is active, and a stale in-memory cache would keep old perks.
        try:
            with self._connect() as connection:
                rows = connection.execute(
                    "SELECT identifier FROM unlimited_access WHERE identifier IN (?, ?)",
                    (email, phone or ""),
                ).fetchall()
        except sqlite3.Error:
            return None
        identifiers = {row["identifier"] for row in rows}
        if email in identifiers or (phone is not None and phone in identifiers):
            return "extended"
        return None

    def _user(self, row: sqlite3.Row) -> User:
        columns = row.keys()
        stored_role = row["role"] if "role" in columns else ROLE_USER
        role = _effective_role(row["email"], row["phone"], stored_role)
        verified = bool(row["email_verified"]) if "email_verified" in columns else True
        must_change_password = (
            bool(row["must_change_password"]) if "must_change_password" in columns else False
        )
        return User(
            id=row["id"],
            email=row["email"],
            phone=row["phone"],
            created_at=row["created_at"],
            role=role,
            entitlement=self._entitlement_for(row["email"], row["phone"], role),
            email_verified=verified,
            must_change_password=must_change_password,
        )

    def create_user(
        self,
        email: str,
        password: str,
        phone: str | None = None,
        *,
        email_verified: bool = True,
        must_change_password: bool = False,
    ) -> User:
        normalized = normalize_email(email)
        normalized_phone = normalize_phone(phone) if phone else None
        encoded = hash_password(password)
        role = _effective_role(normalized, normalized_phone)
        user = User(
            id=secrets.token_urlsafe(12),
            email=normalized,
            phone=normalized_phone,
            created_at=_now().isoformat(),
            role=role,
            entitlement=self._entitlement_for(normalized, normalized_phone, role),
            email_verified=email_verified,
            must_change_password=must_change_password,
        )
        try:
            with self._lock, self._connect() as connection:
                connection.execute(
                    "INSERT INTO users "
                    "(id, email, phone, password_hash, created_at, role, "
                    "email_verified, must_change_password) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    (
                        user.id,
                        user.email,
                        user.phone,
                        encoded,
                        user.created_at,
                        user.role,
                        int(email_verified),
                        int(must_change_password),
                    ),
                )
        except sqlite3.IntegrityError as exc:
            if "users.phone" in str(exc):
                raise PhoneAlreadyUsed("Этот телефон уже привязан к другому аккаунту.") from exc
            raise EmailAlreadyUsed("Аккаунт с таким email уже существует.") from exc
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc
        return user

    def ensure_user(self, email: str, password: str, phone: str | None = None) -> User:
        normalized = normalize_email(email)
        normalized_phone = normalize_phone(phone) if phone else None
        _validate_password(password)
        try:
            with self._lock, self._connect() as connection:
                row = connection.execute(
                    _USER_SELECT + " WHERE email = ?",
                    (normalized,),
                ).fetchone()
                if row is not None:
                    return self._user(row)
                role = _effective_role(normalized, normalized_phone)
                user = User(
                    id=secrets.token_urlsafe(12),
                    email=normalized,
                    phone=normalized_phone,
                    created_at=_now().isoformat(),
                    role=role,
                    entitlement=self._entitlement_for(normalized, normalized_phone, role),
                )
                connection.execute(
                    "INSERT INTO users (id, email, phone, password_hash, created_at, role) "
                    "VALUES (?, ?, ?, ?, ?, ?)",
                    (
                        user.id,
                        user.email,
                        user.phone,
                        hash_password(password),
                        user.created_at,
                        user.role,
                    ),
                )
                return user
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    @staticmethod
    def _placeholder_email(provider: str, subject: str) -> str:
        safe_subject = "".join(char for char in subject if char.isalnum() or char in "_-")[:64]
        return f"{provider}_{safe_subject or 'unknown'}@users.forma.local"

    def find_or_create_oauth_user(self, provider: str, subject: str, email_hint: str) -> User:
        """Resolve a provider login by its stable ``(provider, subject)`` key.

        Email is a verified contact hint, not an identity. If the hint points at
        an existing account, the user must sign in and link the provider from
        the cabinet; an anonymous OAuth callback never merges accounts by email.
        """
        try:
            initial_email = normalize_email(email_hint)
        except AuthError:
            initial_email = self._placeholder_email(provider, subject)
        try:
            with self._lock, self._connect() as connection:
                row = connection.execute(
                    "SELECT u.id, u.email, u.phone, u.created_at, u.role, u.email_verified "
                    "FROM identities i "
                    "JOIN users u ON u.id = i.user_id "
                    "WHERE i.provider = ? AND i.subject = ?",
                    (provider, subject),
                ).fetchone()
                if row is not None:
                    return self._user(row)

                existing = connection.execute(
                    "SELECT id FROM users WHERE email = ?", (initial_email,)
                ).fetchone()
                if existing is not None:
                    raise IdentityConflict(
                        "Этот email уже привязан к аккаунту. Войдите в него и подключите "
                        "внешний вход в личных данных."
                    )

                # A provider id is stable; a fallback address never becomes a login alias.
                if initial_email == email_hint.strip().casefold():
                    account_email = initial_email
                else:
                    account_email = self._placeholder_email(provider, subject)
                role = _effective_role(account_email, None)
                user = User(
                    id=secrets.token_urlsafe(12),
                    email=account_email,
                    created_at=_now().isoformat(),
                    role=role,
                    entitlement=self._entitlement_for(account_email, None, role),
                )
                connection.execute(
                    "INSERT INTO users (id, email, phone, password_hash, created_at, role) "
                    "VALUES (?, ?, ?, ?, ?, ?)",
                    (
                        user.id,
                        user.email,
                        None,
                        hash_password(secrets.token_urlsafe(32)),
                        user.created_at,
                        role,
                    ),
                )
                connection.execute(
                    "INSERT INTO identities (provider, subject, user_id, created_at) "
                    "VALUES (?, ?, ?, ?)",
                    (provider, subject, user.id, _now().isoformat()),
                )
                return user
        except IdentityConflict:
            raise
        except (sqlite3.Error, AuthError) as exc:
            raise AuthUnavailable("Не удалось войти через внешний сервис.") from exc

    def record_consent(
        self,
        user_id: str,
        kind: str,
        version: str,
        text_sha256: str = "",
    ) -> None:
        """Записать согласие (дата, версия текста, хэш текста)."""
        from .consents import CONSENT_KINDS

        if kind not in CONSENT_KINDS:
            raise AuthError("Неизвестный вид согласия.")
        try:
            with self._lock, self._connect() as connection:
                connection.execute(
                    "INSERT INTO consents (user_id, kind, version, text_sha256, created_at) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (user_id, kind, version, text_sha256, _now().isoformat()),
                )
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось записать согласие.") from exc

    def list_consents(self, user_id: str) -> list[dict[str, object]]:
        """Все записи согласий пользователя (включая отозванные)."""
        try:
            with self._connect() as connection:
                rows = connection.execute(
                    "SELECT kind, version, text_sha256, created_at, withdrawn_at "
                    "FROM consents WHERE user_id = ? ORDER BY id",
                    (user_id,),
                ).fetchall()
                return [dict(row) for row in rows]
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def has_active_consent(self, user_id: str, kind: str) -> bool:
        try:
            with self._connect() as connection:
                row = connection.execute(
                    "SELECT 1 FROM consents WHERE user_id = ? AND kind = ? "
                    "AND withdrawn_at IS NULL LIMIT 1",
                    (user_id, kind),
                ).fetchone()
                return row is not None
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def withdraw_consent(self, user_id: str, kind: str | None = None) -> int:
        """Отозвать согласие(я). kind=None — отозвать все активные."""
        try:
            with self._lock, self._connect() as connection:
                if kind is None:
                    cursor = connection.execute(
                        "UPDATE consents SET withdrawn_at = ? "
                        "WHERE user_id = ? AND withdrawn_at IS NULL",
                        (_now().isoformat(), user_id),
                    )
                else:
                    cursor = connection.execute(
                        "UPDATE consents SET withdrawn_at = ? "
                        "WHERE user_id = ? AND kind = ? AND withdrawn_at IS NULL",
                        (_now().isoformat(), user_id, kind),
                    )
                return cursor.rowcount
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось отозвать согласие.") from exc

    def set_subject_for(self, user_id: str, subject_for: str) -> None:
        if subject_for not in ("self", "other"):
            raise AuthError("subject_for: ожидается 'self' или 'other'.")
        try:
            with self._lock, self._connect() as connection:
                connection.execute(
                    "UPDATE users SET subject_for = ? WHERE id = ?", (subject_for, user_id)
                )
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def mark_age_18_confirmed(self, user_id: str) -> None:
        try:
            with self._lock, self._connect() as connection:
                connection.execute("UPDATE users SET age_18_confirmed = 1 WHERE id = ?", (user_id,))
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def touch_activity(self, user_id: str) -> None:
        """Обновить время последней активности (для стадии аккаунта)."""
        try:
            with self._lock, self._connect() as connection:
                connection.execute(
                    "UPDATE users SET last_activity_at = ? WHERE id = ?",
                    (_now().isoformat(), user_id),
                )
        except sqlite3.Error:
            pass  # активность не критична для запроса

    def set_account_stage(self, user_id: str, stage: str) -> None:
        allowed = {
            "registered",
            "activated",
            "active",
            "sparse",
            "sleeping",
            "archived",
            "graduated",
        }
        if stage not in allowed:
            raise AuthError("Неизвестная стадия аккаунта.")
        try:
            with self._lock, self._connect() as connection:
                connection.execute("UPDATE users SET stage = ? WHERE id = ?", (stage, user_id))
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def account_stage(self, user_id: str, *, activated: bool = False) -> str:
        """Вычисленная стадия аккаунта по правилам ТЗ (§6).

        Хранимый override (`archived`/`graduated`) побеждает; `sleeping` и
        `sparse` выводятся из времени последней активности.
        """
        try:
            with self._connect() as connection:
                row = connection.execute(
                    "SELECT stage, last_activity_at, created_at FROM users WHERE id = ?",
                    (user_id,),
                ).fetchone()
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc
        if row is None:
            return "registered"
        stored = row["stage"] if "stage" in row.keys() else "registered"
        if stored in ("archived", "graduated"):
            return stored
        anchor_raw = row["last_activity_at"] or row["created_at"]
        try:
            anchor = datetime.fromisoformat(anchor_raw)
        except (TypeError, ValueError):
            anchor = _now()
        if anchor.tzinfo is None:
            anchor = anchor.replace(tzinfo=UTC)
        days = (_now() - anchor).total_seconds() / 86400.0
        if days >= 60:
            return "sleeping"
        if days >= 14:
            return "sparse"
        if stored == "activated" or activated:
            return "active" if days < 14 else "activated"
        return "registered"

    def delete_user(self, user_id: str) -> bool:
        """Удалить аккаунт вместе с сессиями и связанными входами."""
        try:
            with self._lock, self._connect() as connection:
                # Полное каскадное удаление: сессии, входы, привязки, согласия.
                connection.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
                connection.execute("DELETE FROM identities WHERE user_id = ?", (user_id,))
                connection.execute("DELETE FROM consents WHERE user_id = ?", (user_id,))
                connection.execute("DELETE FROM email_activations WHERE user_id = ?", (user_id,))
                connection.execute("DELETE FROM email_logins WHERE user_id = ?", (user_id,))
                connection.execute("DELETE FROM passkey_credentials WHERE user_id = ?", (user_id,))
                connection.execute("DELETE FROM passkey_challenges WHERE user_id = ?", (user_id,))
                row = connection.execute(
                    "SELECT email, phone FROM users WHERE id = ?", (user_id,)
                ).fetchone()
                cursor = connection.execute("DELETE FROM users WHERE id = ?", (user_id,))
                # Удалённый аккаунт не должен восстанавливать привилегии при повторной регистрации.
                if row is not None:
                    identifiers = [row["email"]]
                    if row["phone"]:
                        identifiers.append(row["phone"])
                    connection.executemany(
                        "DELETE FROM unlimited_access WHERE identifier = ?",
                        [(identifier,) for identifier in identifiers],
                    )
                return cursor.rowcount == 1
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось удалить аккаунт.") from exc

    def set_password(self, email: str, password: str) -> User:
        normalized = normalize_email(email)
        _validate_password(password)
        encoded = hash_password(password)
        try:
            with self._lock, self._connect() as connection:
                row = connection.execute(
                    _USER_SELECT + " WHERE email = ?",
                    (normalized,),
                ).fetchone()
                if row is None:
                    raise AuthError("Аккаунт не найден.")
                connection.execute(
                    "UPDATE users SET password_hash = ? WHERE id = ?", (encoded, row["id"])
                )
                connection.execute("DELETE FROM sessions WHERE user_id = ?", (row["id"],))
                row = connection.execute(_USER_SELECT + " WHERE id = ?", (row["id"],)).fetchone()
                return self._user(row)
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def ensure_phone_user(
        self,
        phone: str,
        password: str,
        *,
        must_change_password: bool = False,
    ) -> User:
        """Create or update a phone-first account (synthetic internal email)."""
        normalized_phone = normalize_phone(phone)
        _validate_password(password)
        encoded = hash_password(password)
        synthetic_email = f"phone{normalized_phone}@users.forma.local"
        try:
            with self._lock, self._connect() as connection:
                row = connection.execute(
                    _USER_SELECT + " WHERE phone = ?",
                    (normalized_phone,),
                ).fetchone()
                if row is not None:
                    connection.execute(
                        "UPDATE users SET password_hash = ?, must_change_password = ? WHERE id = ?",
                        (encoded, int(must_change_password), row["id"]),
                    )
                    connection.execute("DELETE FROM sessions WHERE user_id = ?", (row["id"],))
                    row = connection.execute(
                        _USER_SELECT + " WHERE id = ?", (row["id"],)
                    ).fetchone()
                    return self._user(row)
                role = _effective_role(synthetic_email, normalized_phone)
                user = User(
                    id=secrets.token_urlsafe(12),
                    email=synthetic_email,
                    phone=normalized_phone,
                    created_at=_now().isoformat(),
                    role=role,
                    entitlement=self._entitlement_for(synthetic_email, normalized_phone, role),
                    email_verified=True,
                    must_change_password=must_change_password,
                )
                connection.execute(
                    "INSERT INTO users "
                    "(id, email, phone, password_hash, created_at, role, "
                    "email_verified, must_change_password) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    (
                        user.id,
                        user.email,
                        user.phone,
                        encoded,
                        user.created_at,
                        user.role,
                        1,
                        int(must_change_password),
                    ),
                )
                return user
        except sqlite3.IntegrityError as exc:
            if "users.email" in str(exc):
                raise EmailAlreadyUsed("Аккаунт с таким email уже существует.") from exc
            raise PhoneAlreadyUsed("Этот телефон уже привязан к другому аккаунту.") from exc
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def set_phone(self, user_id: str, phone: str) -> User:
        """Attach or replace a phone that can be used as a login alias."""
        normalized_phone = normalize_phone(phone)
        try:
            with self._lock, self._connect() as connection:
                row = connection.execute(
                    _USER_SELECT + " WHERE id = ?",
                    (user_id,),
                ).fetchone()
                if row is None:
                    raise AuthError("Аккаунт не найден.")
                connection.execute(
                    "UPDATE users SET phone = ? WHERE id = ?", (normalized_phone, row["id"])
                )
                role = _effective_role(row["email"], normalized_phone, row["role"])
                return User(
                    id=row["id"],
                    email=row["email"],
                    phone=normalized_phone,
                    created_at=row["created_at"],
                    role=role,
                    entitlement=self._entitlement_for(row["email"], normalized_phone, role),
                )
        except sqlite3.IntegrityError as exc:
            raise PhoneAlreadyUsed("Этот телефон уже привязан к другому аккаунту.") from exc
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def get_user_by_id(self, user_id: str) -> User | None:
        try:
            with self._connect() as connection:
                row = connection.execute(_USER_SELECT + " WHERE id = ?", (user_id,)).fetchone()
                if row is None:
                    return None
                return self._user(row)
        except sqlite3.Error:
            return None

    def create_email_activation(self, user_id: str, *, ttl_hours: int = 24) -> str:
        token = secrets.token_urlsafe(24)
        token_hash = hashlib.sha256(token.encode("ascii")).hexdigest()
        now = _now()
        try:
            with self._lock, self._connect() as connection:
                connection.execute(
                    "UPDATE email_activations SET used_at = ? "
                    "WHERE user_id = ? AND used_at IS NULL",
                    (now.isoformat(), user_id),
                )
                connection.execute(
                    "INSERT INTO email_activations "
                    "(token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
                    (
                        token_hash,
                        user_id,
                        now.isoformat(),
                        (now + timedelta(hours=ttl_hours)).isoformat(),
                    ),
                )
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc
        return token

    def recent_email_activation(self, user_id: str, *, seconds: int = 60) -> bool:
        try:
            with self._connect() as connection:
                row = connection.execute(
                    "SELECT created_at FROM email_activations "
                    "WHERE user_id = ? ORDER BY created_at DESC LIMIT 1",
                    (user_id,),
                ).fetchone()
            if row is None:
                return False
            created = datetime.fromisoformat(row["created_at"])
            return _now() - created < timedelta(seconds=seconds)
        except (sqlite3.Error, ValueError):
            return False

    def verify_email_activation(self, token: str) -> User | None:
        token_hash = hashlib.sha256(token.strip().encode("utf-8")).hexdigest()
        now = _now()
        try:
            with self._lock, self._connect() as connection:
                row = connection.execute(
                    "SELECT user_id, expires_at FROM email_activations "
                    "WHERE token_hash = ? AND used_at IS NULL",
                    (token_hash,),
                ).fetchone()
                if row is None:
                    return None
                try:
                    expires = datetime.fromisoformat(row["expires_at"])
                except ValueError:
                    return None
                if expires <= now:
                    return None
                connection.execute(
                    "UPDATE email_activations SET used_at = ? WHERE token_hash = ?",
                    (now.isoformat(), token_hash),
                )
                connection.execute(
                    "UPDATE users SET email_verified = 1 WHERE id = ?", (row["user_id"],)
                )
                user_row = connection.execute(
                    "SELECT id, email, phone, created_at, role, email_verified "
                    "FROM users WHERE id = ?",
                    (row["user_id"],),
                ).fetchone()
                if user_row is None:
                    return None
                return self._user(user_row)
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def user_for_used_email_activation(self, token: str) -> User | None:
        """Look up an already confirmed token so a retried click is harmless."""
        token_hash = hashlib.sha256(token.strip().encode("utf-8")).hexdigest()
        try:
            with self._connect() as connection:
                row = connection.execute(
                    "SELECT u.id, u.email, u.phone, u.created_at, u.role, u.email_verified "
                    "FROM users u "
                    "JOIN email_activations a ON a.user_id = u.id "
                    "WHERE a.token_hash = ? AND a.used_at IS NOT NULL",
                    (token_hash,),
                ).fetchone()
                return self._user(row) if row is not None else None
        except sqlite3.Error:
            return None

    def find_user_by_email(self, email: str) -> User | None:
        try:
            normalized = normalize_email(email)
        except AuthError:
            return None
        try:
            with self._connect() as connection:
                row = connection.execute(
                    _USER_SELECT + " WHERE email = ?", (normalized,)
                ).fetchone()
                return self._user(row) if row is not None else None
        except sqlite3.Error:
            return None

    def create_email_login(self, user_id: str, email: str, *, ttl_minutes: int = 15) -> str:
        token = secrets.token_urlsafe(24)
        token_hash = hashlib.sha256(token.encode("ascii")).hexdigest()
        now = _now()
        try:
            with self._lock, self._connect() as connection:
                connection.execute(
                    "UPDATE email_logins SET used_at = ? WHERE user_id = ? AND used_at IS NULL",
                    (now.isoformat(), user_id),
                )
                connection.execute(
                    "INSERT INTO email_logins "
                    "(token_hash, user_id, email, created_at, expires_at) VALUES (?, ?, ?, ?, ?)",
                    (
                        token_hash,
                        user_id,
                        email,
                        now.isoformat(),
                        (now + timedelta(minutes=ttl_minutes)).isoformat(),
                    ),
                )
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc
        return token

    def recent_email_login(self, user_id: str, *, seconds: int = 60) -> bool:
        try:
            with self._connect() as connection:
                row = connection.execute(
                    "SELECT created_at FROM email_logins "
                    "WHERE user_id = ? ORDER BY created_at DESC LIMIT 1",
                    (user_id,),
                ).fetchone()
            if row is None:
                return False
            return _now() - datetime.fromisoformat(row["created_at"]) < timedelta(seconds=seconds)
        except (sqlite3.Error, ValueError):
            return False

    def verify_email_login(self, token: str) -> User | None:
        token_hash = hashlib.sha256(token.strip().encode("utf-8")).hexdigest()
        now = _now()
        try:
            with self._lock, self._connect() as connection:
                row = connection.execute(
                    "SELECT user_id, email, expires_at FROM email_logins "
                    "WHERE token_hash = ? AND used_at IS NULL",
                    (token_hash,),
                ).fetchone()
                if row is None:
                    return None
                try:
                    expires = datetime.fromisoformat(row["expires_at"])
                except ValueError:
                    return None
                if expires <= now:
                    return None
                user_row = connection.execute(
                    _USER_SELECT + " WHERE id = ?", (row["user_id"],)
                ).fetchone()
                if user_row is None or user_row["email"] != row["email"]:
                    return None
                connection.execute(
                    "UPDATE email_logins SET used_at = ? WHERE token_hash = ?",
                    (now.isoformat(), token_hash),
                )
                return self._user(user_row)
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def set_own_password(
        self, user_id: str, password: str, *, keep_session: str | None = None
    ) -> User:
        """Set or replace a password for an already authenticated, verified account."""
        _validate_password(password)
        encoded = hash_password(password)
        keep_hash = hashlib.sha256(keep_session.encode("utf-8")).hexdigest() if keep_session else ""
        try:
            with self._lock, self._connect() as connection:
                row = connection.execute(_USER_SELECT + " WHERE id = ?", (user_id,)).fetchone()
                if row is None:
                    raise AuthError("Аккаунт не найден.")
                if not row["email_verified"]:
                    raise AuthError("Сначала подтвердите email.")
                connection.execute(
                    "UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?",
                    (encoded, user_id),
                )
                connection.execute(
                    "DELETE FROM sessions WHERE user_id = ? AND token_hash != ?",
                    (user_id, keep_hash),
                )
                row = connection.execute(_USER_SELECT + " WHERE id = ?", (user_id,)).fetchone()
                return self._user(row)
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def list_passkeys(self, user_id: str) -> list[dict[str, object]]:
        try:
            with self._connect() as connection:
                rows = connection.execute(
                    "SELECT credential_id, name, created_at, last_used_at "
                    "FROM passkey_credentials WHERE user_id = ? ORDER BY created_at",
                    (user_id,),
                ).fetchall()
                return [dict(row) for row in rows]
        except sqlite3.Error:
            return []

    def get_passkey(self, credential_id: str) -> dict[str, object] | None:
        try:
            with self._connect() as connection:
                row = connection.execute(
                    "SELECT credential_id, user_id, public_key, sign_count, transports, name "
                    "FROM passkey_credentials WHERE credential_id = ?",
                    (credential_id,),
                ).fetchone()
                return dict(row) if row is not None else None
        except sqlite3.Error:
            return None

    def add_passkey(
        self,
        user_id: str,
        credential_id: str,
        public_key: bytes,
        sign_count: int,
        transports: str,
        name: str,
    ) -> None:
        try:
            with self._lock, self._connect() as connection:
                connection.execute(
                    "INSERT INTO passkey_credentials "
                    "(credential_id, user_id, public_key, sign_count, transports, name, "
                    "created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (
                        credential_id,
                        user_id,
                        sqlite3.Binary(public_key),
                        sign_count,
                        transports,
                        name[:80],
                        _now().isoformat(),
                    ),
                )
        except sqlite3.IntegrityError as exc:
            raise AuthError("Этот ключ уже привязан к аккаунту.") from exc
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось сохранить ключ доступа.") from exc

    def update_passkey(self, credential_id: str, sign_count: int) -> None:
        try:
            with self._lock, self._connect() as connection:
                connection.execute(
                    "UPDATE passkey_credentials SET sign_count = ?, last_used_at = ? "
                    "WHERE credential_id = ?",
                    (sign_count, _now().isoformat(), credential_id),
                )
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось обновить ключ доступа.") from exc

    def delete_passkey(self, user_id: str, credential_id: str) -> bool:
        try:
            with self._lock, self._connect() as connection:
                cursor = connection.execute(
                    "DELETE FROM passkey_credentials WHERE user_id = ? AND credential_id = ?",
                    (user_id, credential_id),
                )
                return cursor.rowcount == 1
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось удалить ключ доступа.") from exc

    def create_passkey_challenge(
        self, challenge: str, kind: str, user_id: str | None = None, *, ttl_seconds: int = 300
    ) -> None:
        now = _now()
        try:
            with self._lock, self._connect() as connection:
                connection.execute(
                    "INSERT INTO passkey_challenges "
                    "(challenge, user_id, kind, created_at, expires_at) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (
                        challenge,
                        user_id,
                        kind,
                        now.isoformat(),
                        (now + timedelta(seconds=ttl_seconds)).isoformat(),
                    ),
                )
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось подготовить ключ доступа.") from exc

    def consume_passkey_challenge(
        self, challenge: str, kind: str, user_id: str | None = None
    ) -> bool:
        try:
            with self._lock, self._connect() as connection:
                row = connection.execute(
                    "SELECT user_id, expires_at FROM passkey_challenges "
                    "WHERE challenge = ? AND kind = ?",
                    (challenge, kind),
                ).fetchone()
                if row is None or (user_id is not None and row["user_id"] != user_id):
                    return False
                connection.execute(
                    "DELETE FROM passkey_challenges WHERE challenge = ?", (challenge,)
                )
                try:
                    expires = datetime.fromisoformat(row["expires_at"])
                except ValueError:
                    return False
                return expires > _now()
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось проверить ключ доступа.") from exc

    def set_email(self, user_id: str, email: str) -> User:
        normalized = normalize_email(email)
        try:
            with self._lock, self._connect() as connection:
                row = connection.execute(_USER_SELECT + " WHERE id = ?", (user_id,)).fetchone()
                if row is None:
                    raise AuthError("Аккаунт не найден.")
                connection.execute(
                    "UPDATE users SET email = ?, email_verified = 0 WHERE id = ?",
                    (normalized, user_id),
                )
                role = _effective_role(normalized, row["phone"], row["role"])
                return User(
                    id=row["id"],
                    email=normalized,
                    phone=row["phone"],
                    created_at=row["created_at"],
                    role=role,
                    entitlement=self._entitlement_for(normalized, row["phone"], role),
                    email_verified=False,
                )
        except sqlite3.IntegrityError as exc:
            raise EmailAlreadyUsed("Этот email уже используется.") from exc
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def list_identities(self, user_id: str) -> list[str]:
        try:
            with self._connect() as connection:
                rows = connection.execute(
                    "SELECT provider FROM identities WHERE user_id = ?", (user_id,)
                ).fetchall()
                return [row["provider"] for row in rows]
        except sqlite3.Error:
            return []

    def list_unlimited(self) -> list[str]:
        try:
            with self._connect() as connection:
                rows = connection.execute(
                    "SELECT identifier FROM unlimited_access ORDER BY identifier"
                ).fetchall()
                return [row["identifier"] for row in rows]
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось прочитать список безлимита.") from exc

    def add_unlimited(self, identifier: str, created_by: str = "staff") -> str:
        normalized = normalize_identifier(identifier)
        try:
            with self._lock, self._connect() as connection:
                connection.execute(
                    "INSERT OR IGNORE INTO unlimited_access "
                    "(identifier, created_at, created_by) VALUES (?, ?, ?)",
                    (normalized, _now().isoformat(), created_by[:64]),
                )
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось добавить безлимитный доступ.") from exc
        return normalized

    def remove_unlimited(self, identifier: str) -> bool:
        normalized = normalize_identifier(identifier)
        try:
            with self._lock, self._connect() as connection:
                cursor = connection.execute(
                    "DELETE FROM unlimited_access WHERE identifier = ?", (normalized,)
                )
                removed = cursor.rowcount == 1
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось убрать безлимитный доступ.") from exc
        return removed

    def list_users(self, limit: int = 200) -> list[User]:
        try:
            with self._connect() as connection:
                rows = connection.execute(
                    _USER_SELECT + " ORDER BY created_at DESC LIMIT ?",
                    (max(1, min(limit, 500)),),
                ).fetchall()
                return [self._user(row) for row in rows]
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось прочитать аккаунты.") from exc

    def find_user(self, identifier: str) -> User | None:
        normalized = normalize_identifier(identifier)
        column = "email" if "@" in normalized else "phone"
        try:
            with self._connect() as connection:
                row = connection.execute(
                    f"{_USER_SELECT} WHERE {column} = ?",
                    (normalized,),
                ).fetchone()
                return self._user(row) if row is not None else None
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось найти аккаунт.") from exc

    def set_role(self, user_id: str, role: str) -> User:
        if role not in (ROLE_USER, ROLE_FREE_UNLIMITED, ROLE_STAFF):
            raise AuthError("Неизвестная роль.")
        try:
            with self._lock, self._connect() as connection:
                cursor = connection.execute(
                    "UPDATE users SET role = ? WHERE id = ?", (role, user_id)
                )
                if cursor.rowcount != 1:
                    raise AuthError("Аккаунт не найден.")
                row = connection.execute(
                    _USER_SELECT + " WHERE id = ?",
                    (user_id,),
                ).fetchone()
                return self._user(row)
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось изменить роль.") from exc

    def _list_by_role(self, role: str, error: str) -> list[User]:
        try:
            with self._connect() as connection:
                rows = connection.execute(
                    _USER_SELECT + " WHERE role = ? ORDER BY created_at DESC",
                    (role,),
                ).fetchall()
                return [self._user(row) for row in rows]
        except sqlite3.Error as exc:
            raise AuthUnavailable(error) from exc

    def list_staff(self) -> list[User]:
        """Только суперпользователи с доступом к админке."""
        return self._list_by_role(ROLE_STAFF, "Не удалось прочитать список доступов.")

    def list_free_unlimited(self) -> list[User]:
        return self._list_by_role(
            ROLE_FREE_UNLIMITED, "Не удалось прочитать список Free Unlimited."
        )

    def create_invite(
        self, target: str, created_by: str, hours: int = 168
    ) -> tuple[str, dict[str, object]]:
        """Issue a single-use Free Unlimited invite; only the hash is stored."""
        normalized = normalize_identifier(target)
        code = secrets.token_urlsafe(18)
        code_hash = hashlib.sha256(code.encode("utf-8")).hexdigest()
        created = _now()
        expires = created + timedelta(hours=max(1, min(hours, 720)))
        payload = {
            "target": normalized,
            "role": ROLE_FREE_UNLIMITED,
            "created_at": created.isoformat(),
            "expires_at": expires.isoformat(),
        }
        try:
            with self._lock, self._connect() as connection:
                connection.execute(
                    "INSERT INTO staff_invites "
                    "(code_hash, target, role, created_by, created_at, expires_at) "
                    "VALUES (?, ?, ?, ?, ?, ?)",
                    (
                        code_hash,
                        normalized,
                        ROLE_FREE_UNLIMITED,
                        created_by[:64],
                        created.isoformat(),
                        expires.isoformat(),
                    ),
                )
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось создать приглашение.") from exc
        return code, payload

    def list_invites(self) -> list[dict[str, object]]:
        try:
            with self._connect() as connection:
                rows = connection.execute(
                    "SELECT code_hash, target, role, created_at, expires_at, used_by "
                    "FROM staff_invites ORDER BY created_at DESC LIMIT 100"
                ).fetchall()
                return [
                    {
                        "id": row["code_hash"][:12],
                        "target": row["target"],
                        "role": row["role"],
                        "created_at": row["created_at"],
                        "expires_at": row["expires_at"],
                        "used_by": row["used_by"],
                    }
                    for row in rows
                ]
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось прочитать приглашения.") from exc

    def redeem_invite(self, code: str, user_id: str) -> User:
        if not isinstance(code, str) or not code.strip():
            raise AuthError("Укажите код приглашения.")
        code_hash = hashlib.sha256(code.strip().encode("utf-8")).hexdigest()
        try:
            with self._lock, self._connect() as connection:
                invite = connection.execute(
                    "SELECT target, role, expires_at, used_by FROM staff_invites "
                    "WHERE code_hash = ?",
                    (code_hash,),
                ).fetchone()
                if invite is None:
                    raise AuthError("Приглашение не найдено.")
                if invite["used_by"]:
                    raise AuthError("Это приглашение уже использовано.")
                if datetime.fromisoformat(invite["expires_at"]) <= _now():
                    raise AuthError("Срок приглашения истёк.")
                row = connection.execute(
                    _USER_SELECT + " WHERE id = ?",
                    (user_id,),
                ).fetchone()
                if row is None:
                    raise AuthError("Аккаунт не найден.")
                target = str(invite["target"])
                expected = row["email"] if "@" in target else row["phone"]
                if expected != target:
                    raise AuthError("Приглашение выдано другому аккаунту.")
                connection.execute(
                    "UPDATE staff_invites SET used_by = ? WHERE code_hash = ? AND used_by IS NULL",
                    (user_id, code_hash),
                )
                # Приглашения из админки никогда не выдают доступ к админке.
                role = _effective_role(row["email"], row["phone"], ROLE_FREE_UNLIMITED)
                connection.execute(
                    "UPDATE users SET role = ? WHERE id = ?", (ROLE_FREE_UNLIMITED, user_id)
                )
                return User(
                    id=row["id"],
                    email=row["email"],
                    phone=row["phone"],
                    created_at=row["created_at"],
                    role=role,
                    entitlement=self._entitlement_for(row["email"], row["phone"], role),
                )
        except AuthError:
            raise
        except (sqlite3.Error, ValueError) as exc:
            raise AuthUnavailable("Не удалось применить приглашение.") from exc

    def link_identity(
        self, provider: str, subject: str, user_id: str, email_hint: str | None = None
    ) -> User:
        """Attach a verified provider identity to the authenticated account only."""
        try:
            hint = normalize_email(email_hint) if email_hint else None
        except AuthError:
            hint = None
        try:
            with self._lock, self._connect() as connection:
                existing = connection.execute(
                    "SELECT user_id FROM identities WHERE provider = ? AND subject = ?",
                    (provider, subject),
                ).fetchone()
                if existing is not None and existing["user_id"] != user_id:
                    raise IdentityConflict("Этот вход уже привязан к другому аккаунту.")
                row = connection.execute(_USER_SELECT + " WHERE id = ?", (user_id,)).fetchone()
                if row is None:
                    raise AuthError("Пользователь не найден.")
                if hint is not None and hint != row["email"]:
                    contact = connection.execute(
                        "SELECT id FROM users WHERE email = ?", (hint,)
                    ).fetchone()
                    if contact is not None:
                        raise IdentityConflict(
                            "Этот email уже используется другим аккаунтом. "
                            "Освободите его или войдите в тот аккаунт."
                        )
                if existing is None:
                    connection.execute(
                        "INSERT INTO identities (provider, subject, user_id, created_at) "
                        "VALUES (?, ?, ?, ?)",
                        (provider, subject, user_id, _now().isoformat()),
                    )
                return self._user(row)
        except IdentityConflict:
            raise
        except (sqlite3.Error, AuthError) as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def authenticate(self, identifier: str, password: str) -> User | None:
        try:
            if "@" in identifier:
                column, normalized = "email", normalize_email(identifier)
            else:
                column, normalized = "phone", normalize_phone(identifier)
        except AuthError:
            column, normalized = "email", ""
        try:
            with self._connect() as connection:
                row = connection.execute(
                    "SELECT id, email, phone, password_hash, created_at, role, "
                    "email_verified, must_change_password "
                    f"FROM users WHERE {column} = ?",
                    (normalized,),
                ).fetchone()
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc
        encoded = row["password_hash"] if row is not None else _DUMMY_HASH
        valid = verify_password(password, encoded)
        if row is None or not valid:
            return None
        return self._user(row)

    def create_session(self, user_id: str, *, days: int | None = None) -> str:
        lifetime = days if days is not None else int(os.getenv("HD_SESSION_DAYS", "30"))
        lifetime = max(1, min(lifetime, 90))
        token = secrets.token_urlsafe(32)
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        now = _now()
        expires = now + timedelta(days=lifetime)
        try:
            with self._lock, self._connect() as connection:
                connection.execute("DELETE FROM sessions WHERE expires_at <= ?", (now.isoformat(),))
                connection.execute(
                    "INSERT INTO sessions (token_hash, user_id, created_at, expires_at) "
                    "VALUES (?, ?, ?, ?)",
                    (token_hash, user_id, now.isoformat(), expires.isoformat()),
                )
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось открыть сессию.") from exc
        return token

    def user_for_session(self, token: str | None) -> User | None:
        if not token:
            return None
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        try:
            with self._connect() as connection:
                row = connection.execute(
                    "SELECT u.id, u.email, u.phone, u.created_at, u.role, u.email_verified, "
                    "s.expires_at "
                    "FROM sessions s JOIN users u ON u.id = s.user_id "
                    "WHERE s.token_hash = ?",
                    (token_hash,),
                ).fetchone()
                if row is None:
                    return None
                if datetime.fromisoformat(row["expires_at"]) <= _now():
                    connection.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
                    return None
                return self._user(row)
        except (sqlite3.Error, ValueError) as exc:
            raise AuthUnavailable("Не удалось проверить сессию.") from exc

    def delete_session(self, token: str | None) -> None:
        if not token:
            return
        token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()
        try:
            with self._lock, self._connect() as connection:
                connection.execute("DELETE FROM sessions WHERE token_hash = ?", (token_hash,))
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось закрыть сессию.") from exc

    def delete_expired_sessions(self) -> int:
        try:
            with self._lock, self._connect() as connection:
                cursor = connection.execute(
                    "DELETE FROM sessions WHERE expires_at <= ?", (_now().isoformat(),)
                )
                return cursor.rowcount
        except sqlite3.Error as exc:
            raise AuthUnavailable("Не удалось очистить сессии.") from exc


_STORE: AuthStore | None = None
_STORE_LOCK = Lock()


def get_auth_store() -> AuthStore:
    global _STORE
    with _STORE_LOCK:
        if _STORE is None:
            _STORE = AuthStore()
        return _STORE


def reset_auth_store_for_tests() -> None:
    global _STORE
    with _STORE_LOCK:
        _STORE = None


def seed_from_env() -> User | None:
    email = os.getenv("HD_SEED_USER_EMAIL", "").strip()
    password = os.getenv("HD_SEED_USER_PASSWORD", "")
    phone = os.getenv("HD_SEED_USER_PHONE", "").strip()
    if not email or not password:
        return None
    store = get_auth_store()
    user = store.ensure_user(email, password)
    if phone:
        user = store.set_phone(user.id, phone)
    return user


def _main() -> None:
    import argparse

    parser = argparse.ArgumentParser(description="Manage local Human Design accounts")
    parser.add_argument("email", nargs="?")
    parser.add_argument("password", nargs="?")
    parser.add_argument(
        "--reset-password",
        action="store_true",
        help="replace the password and revoke all active sessions",
    )
    parser.add_argument(
        "--phone",
        help="attach a phone number for phone + password login",
    )
    parser.add_argument(
        "--must-change-password",
        action="store_true",
        help="require the user to change password after next login",
    )
    parser.add_argument(
        "--add-unlimited",
        metavar="IDENTIFIER",
        help="add an email or phone to the unlimited-access list",
    )
    parser.add_argument(
        "--grant-free-unlimited",
        metavar="IDENTIFIER",
        help="give the Free Unlimited role without admin access",
    )
    parser.add_argument(
        "--grant-staff",
        metavar="IDENTIFIER",
        help="give the superuser role manually (admin access)",
    )
    args = parser.parse_args()
    store = get_auth_store()
    if args.add_unlimited:
        print(f"unlimited access: {store.add_unlimited(args.add_unlimited, 'cli')}")
        return
    if args.grant_free_unlimited:
        target = store.find_user(args.grant_free_unlimited)
        if target is None:
            parser.error("Аккаунт с таким идентификатором не найден.")
        print(f"Free Unlimited: {store.set_role(target.id, ROLE_FREE_UNLIMITED).email}")
        return
    if args.grant_staff:
        target = store.find_user(args.grant_staff)
        if target is None:
            parser.error("Аккаунт с таким идентификатором не найден.")
        print(f"superuser role: {store.set_role(target.id, ROLE_STAFF).email}")
        return
    if not args.email or not args.password:
        parser.error("укажите email/телефон и пароль или одну из команд администрирования")
    identifier = args.email.strip()
    if "@" in identifier:
        user = (
            store.set_password(identifier, args.password)
            if args.reset_password
            else store.ensure_user(identifier, args.password)
        )
        if args.phone:
            user = store.set_phone(user.id, args.phone)
    else:
        user = store.ensure_phone_user(
            identifier,
            args.password,
            must_change_password=args.must_change_password,
        )
    if args.must_change_password and "@" in identifier and not args.reset_password:
        # ensure flag for email users too
        with store._lock, store._connect() as connection:
            connection.execute(
                "UPDATE users SET must_change_password = 1 WHERE id = ?",
                (user.id,),
            )
        user = store.get_user_by_id(user.id) or user
    print(
        f"account ready: {user.email} phone={user.phone} "
        f"must_change_password={user.must_change_password}"
    )


if __name__ == "__main__":
    _main()
