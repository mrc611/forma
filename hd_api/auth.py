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


_PRIVILEGED_IDENTIFIERS = {
    "marazhusin@gmail.com",
    "+79122455521",
    "+79502008594",
    "+79826277021",
}


def user_entitlement(user: User) -> str | None:
    if user.email in _PRIVILEGED_IDENTIFIERS:
        return "extended"
    if user.phone and user.phone in _PRIVILEGED_IDENTIFIERS:
        return "extended"
    return None


@dataclass(frozen=True)
class User:
    id: str
    email: str
    created_at: str
    phone: str | None = None

    def as_dict(self) -> dict[str, str | None]:
        return {
            "id": self.id,
            "email": self.email,
            "phone": self.phone,
            "created_at": self.created_at,
            "entitlement": user_entitlement(self),
        }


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
                        created_at TEXT NOT NULL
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
                    """
                )
                columns = {
                    row["name"] for row in connection.execute("PRAGMA table_info(users)").fetchall()
                }
                if "phone" not in columns:
                    connection.execute("ALTER TABLE users ADD COLUMN phone TEXT")
                connection.execute(
                    "CREATE UNIQUE INDEX IF NOT EXISTS users_phone "
                    "ON users(phone) WHERE phone IS NOT NULL"
                )
            try:
                self.path.chmod(0o600)
            except OSError:
                pass
        except (OSError, sqlite3.Error) as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    @staticmethod
    def _user(row: sqlite3.Row) -> User:
        return User(
            id=row["id"],
            email=row["email"],
            phone=row["phone"],
            created_at=row["created_at"],
        )

    def create_user(self, email: str, password: str, phone: str | None = None) -> User:
        normalized = normalize_email(email)
        normalized_phone = normalize_phone(phone) if phone else None
        encoded = hash_password(password)
        user = User(
            id=secrets.token_urlsafe(12),
            email=normalized,
            phone=normalized_phone,
            created_at=_now().isoformat(),
        )
        try:
            with self._lock, self._connect() as connection:
                connection.execute(
                    "INSERT INTO users (id, email, phone, password_hash, created_at) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (user.id, user.email, user.phone, encoded, user.created_at),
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
                    "SELECT id, email, phone, created_at FROM users WHERE email = ?",
                    (normalized,),
                ).fetchone()
                if row is not None:
                    return self._user(row)
                user = User(
                    id=secrets.token_urlsafe(12),
                    email=normalized,
                    phone=normalized_phone,
                    created_at=_now().isoformat(),
                )
                connection.execute(
                    "INSERT INTO users (id, email, phone, password_hash, created_at) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (
                        user.id,
                        user.email,
                        user.phone,
                        hash_password(password),
                        user.created_at,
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
                    "SELECT u.id, u.email, u.phone, u.created_at FROM identities i "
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
                user = User(
                    id=secrets.token_urlsafe(12),
                    email=account_email,
                    created_at=_now().isoformat(),
                )
                connection.execute(
                    "INSERT INTO users (id, email, phone, password_hash, created_at) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (
                        user.id,
                        user.email,
                        None,
                        hash_password(secrets.token_urlsafe(32)),
                        user.created_at,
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

    def delete_user(self, user_id: str) -> bool:
        """Удалить аккаунт вместе с сессиями и связанными входами."""
        try:
            with self._lock, self._connect() as connection:
                connection.execute("DELETE FROM sessions WHERE user_id = ?", (user_id,))
                connection.execute("DELETE FROM identities WHERE user_id = ?", (user_id,))
                cursor = connection.execute("DELETE FROM users WHERE id = ?", (user_id,))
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
                    "SELECT id, email, phone, created_at FROM users WHERE email = ?",
                    (normalized,),
                ).fetchone()
                if row is None:
                    raise AuthError("Аккаунт не найден.")
                connection.execute(
                    "UPDATE users SET password_hash = ? WHERE id = ?", (encoded, row["id"])
                )
                connection.execute("DELETE FROM sessions WHERE user_id = ?", (row["id"],))
                return self._user(row)
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def set_phone(self, user_id: str, phone: str) -> User:
        """Attach or replace a phone that can be used as a login alias."""
        normalized_phone = normalize_phone(phone)
        try:
            with self._lock, self._connect() as connection:
                row = connection.execute(
                    "SELECT id, email, phone, created_at FROM users WHERE id = ?",
                    (user_id,),
                ).fetchone()
                if row is None:
                    raise AuthError("Аккаунт не найден.")
                connection.execute(
                    "UPDATE users SET phone = ? WHERE id = ?", (normalized_phone, row["id"])
                )
                return User(
                    id=row["id"],
                    email=row["email"],
                    phone=normalized_phone,
                    created_at=row["created_at"],
                )
        except sqlite3.IntegrityError as exc:
            raise PhoneAlreadyUsed("Этот телефон уже привязан к другому аккаунту.") from exc
        except sqlite3.Error as exc:
            raise AuthUnavailable("Хранилище аккаунтов недоступно.") from exc

    def get_user_by_id(self, user_id: str) -> User | None:
        try:
            with self._connect() as connection:
                row = connection.execute(
                    "SELECT id, email, phone, created_at FROM users WHERE id = ?", (user_id,)
                ).fetchone()
                if row is None:
                    return None
                return self._user(row)
        except sqlite3.Error:
            return None

    def set_email(self, user_id: str, email: str) -> User:
        normalized = normalize_email(email)
        try:
            with self._lock, self._connect() as connection:
                row = connection.execute(
                    "SELECT id, email, phone, created_at FROM users WHERE id = ?", (user_id,)
                ).fetchone()
                if row is None:
                    raise AuthError("Аккаунт не найден.")
                connection.execute(
                    "UPDATE users SET email = ? WHERE id = ?", (normalized, user_id)
                )
                # Update password_hash? no. Just email.
                return User(
                    id=row["id"],
                    email=normalized,
                    phone=row["phone"],
                    created_at=row["created_at"],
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
                row = connection.execute(
                    "SELECT id, email, phone, created_at FROM users WHERE id = ?", (user_id,)
                ).fetchone()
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

    def ensure_phone_user(self, phone: str) -> User:
        normalized = normalize_phone(phone)
        try:
            with self._lock, self._connect() as connection:
                row = connection.execute(
                    "SELECT id, email, phone, created_at FROM users WHERE phone = ?", (normalized,)
                ).fetchone()
                if row is not None:
                    return self._user(row)
                placeholder_email = f"phone_{normalized.lstrip('+')}@users.forma.local"
                user = User(
                    id=secrets.token_urlsafe(12),
                    email=placeholder_email,
                    phone=normalized,
                    created_at=_now().isoformat(),
                )
                connection.execute(
                    "INSERT INTO users (id, email, phone, password_hash, created_at) "
                    "VALUES (?, ?, ?, ?, ?)",
                    (
                        user.id,
                        user.email,
                        user.phone,
                        hash_password(secrets.token_urlsafe(32)),
                        user.created_at,
                    ),
                )
                return user
        except sqlite3.Error as exc:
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
                    f"SELECT id, email, phone, password_hash, created_at "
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
                    "SELECT u.id, u.email, u.phone, u.created_at, s.expires_at "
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
    parser.add_argument("email")
    parser.add_argument("password")
    parser.add_argument(
        "--reset-password",
        action="store_true",
        help="replace the password and revoke all active sessions",
    )
    parser.add_argument(
        "--phone",
        help="attach a phone number for phone + password login",
    )
    args = parser.parse_args()
    store = get_auth_store()
    user = (
        store.set_password(args.email, args.password)
        if args.reset_password
        else store.ensure_user(args.email, args.password)
    )
    if args.phone:
        user = store.set_phone(user.id, args.phone)
    print(f"account ready: {user.email}")


if __name__ == "__main__":
    _main()
