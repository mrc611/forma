"""Вход через Яндекс, VK и Telegram без обязательных внешних SDK.

Провайдер доступен только если в окружении заданы его ключи. Состояние OAuth
подписывается HMAC и живёт 15 минут, поэтому callback нельзя переиграть.
Telegram проверяется по подписи официального Login Widget.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from dataclasses import dataclass
from typing import Any
from urllib.parse import urlencode
from urllib.request import Request, urlopen

STATE_TTL_SECONDS = 900
HTTP_TIMEOUT_SECONDS = 10


class OAuthError(RuntimeError):
    """Raised when a provider is not configured or its response is unusable."""


class OAuthConflict(OAuthError):
    """Raised when a login would merge two different accounts."""


@dataclass(frozen=True)
class Provider:
    slug: str
    label: str
    authorize_url: str
    token_url: str
    scope: str
    client_id_env: str
    client_secret_env: str
    pkce: bool = False


PROVIDERS: dict[str, Provider] = {
    "yandex": Provider(
        slug="yandex",
        label="Яндекс",
        authorize_url="https://oauth.yandex.ru/authorize",
        token_url="https://oauth.yandex.ru/token",
        scope="",
        client_id_env="HD_YANDEX_CLIENT_ID",
        client_secret_env="HD_YANDEX_CLIENT_SECRET",
    ),
    "vk": Provider(
        slug="vk",
        label="VK",
        authorize_url="https://id.vk.ru/authorize",
        token_url="https://id.vk.ru/oauth2/auth",
        scope="email",
        client_id_env="HD_VK_CLIENT_ID",
        client_secret_env="HD_VK_CLIENT_SECRET",
        pkce=True,
    ),
}


def telegram_bot_token() -> str:
    return os.getenv("HD_TELEGRAM_BOT_TOKEN", "").strip()


def telegram_bot_username() -> str:
    return os.getenv("HD_TELEGRAM_BOT_USERNAME", "").strip().lstrip("@")


def public_origin() -> str:
    return os.getenv("HD_PUBLIC_ORIGIN", "").rstrip("/")


def state_secret() -> str:
    secret = os.getenv("HD_OAUTH_STATE_SECRET") or os.getenv("HD_DATA_ENCRYPTION_KEY", "")
    if not secret:
        raise OAuthError("Не задан секрет для подписи состояния входа.")
    return secret


def provider_status() -> dict[str, Any]:
    """Какие способы входа реально настроены на этом сервере."""
    status: dict[str, Any] = {"email": True, "yandex": False, "vk": False, "telegram": False}
    for slug, provider in PROVIDERS.items():
        if provider.pkce:
            status[slug] = bool(os.getenv(provider.client_id_env))
        else:
            status[slug] = bool(
                os.getenv(provider.client_id_env) and os.getenv(provider.client_secret_env)
            )
    status["telegram"] = bool(telegram_bot_token() and telegram_bot_username())
    status["telegram_bot"] = telegram_bot_username() or None
    status["origin_configured"] = bool(public_origin())
    return status


def _b64encode(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).decode("ascii").rstrip("=")


def _b64decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    return base64.urlsafe_b64decode(value + padding)


def sign_state(secret: str, nonce: str, *, now: float | None = None) -> str:
    timestamp = int(now if now is not None else time.time())
    payload = f"{nonce}.{timestamp}"
    signature = hmac.new(secret.encode("utf-8"), payload.encode("ascii"), hashlib.sha256).digest()
    return f"{payload}.{_b64encode(signature)}"


def verify_state(
    secret: str, state: str, *, now: float | None = None, ttl: int = STATE_TTL_SECONDS
) -> str:
    parts = state.split(".")
    if len(parts) != 3:
        raise OAuthError("Некорректное состояние входа.")
    nonce, timestamp_text, signature_text = parts
    payload = f"{nonce}.{timestamp_text}"
    expected = hmac.new(secret.encode("utf-8"), payload.encode("ascii"), hashlib.sha256).digest()
    try:
        received = _b64decode(signature_text)
    except (ValueError, TypeError) as exc:
        raise OAuthError("Некорректная подпись состояния.") from exc
    if not hmac.compare_digest(expected, received):
        raise OAuthError("Подпись состояния не совпала.")
    try:
        timestamp = int(timestamp_text)
    except ValueError as exc:
        raise OAuthError("Некорректная метка времени состояния.") from exc
    current = now if now is not None else time.time()
    if timestamp > current + 60 or current - timestamp > ttl:
        raise OAuthError("Ссылка входа устарела. Начните заново.")
    return nonce


def new_state(link_user_id: str | None = None) -> str:
    nonce = secrets.token_urlsafe(24)
    if link_user_id:
        nonce = f"link:{link_user_id}:{nonce}"
    return sign_state(state_secret(), nonce)


def linked_user_from_state(state: str) -> str | None:
    """Return the account id encoded in a signed link state, if any."""
    nonce = verify_state(state_secret(), state)
    parts = nonce.split(":", 2)
    if len(parts) == 3 and parts[0] == "link" and parts[1]:
        return parts[1]
    return None


def oauth_redirect_uri(provider_slug: str, origin: str) -> str:
    """Куда провайдер вернёт код.

    В приложении Яндекса зарегистрирован callback `https://611.su/`, в VK ID —
    главная без завершающего слэша. Код и state в обоих случаях читает SPA на
    главной (см. `readOAuthCallback`), поэтому обмен делается с тем же URI, что
    был отправлен в authorize. Точный вид можно переопределить переменной
    `HD_<PROVIDER>_REDIRECT_URI`, если приложение провайдера зарегистрировано
    на другой адрес.
    """
    override = os.getenv(f"HD_{provider_slug.upper()}_REDIRECT_URI", "").strip()
    if override:
        return override
    clean_origin = origin.rstrip("/")
    if provider_slug == "vk":
        return clean_origin
    if provider_slug == "yandex":
        return f"{clean_origin}/"
    return f"{clean_origin}/auth/oauth/{provider_slug}/callback"


def vk_code_verifier(state: str) -> str:
    """Детерминированный PKCE-verifier: его можно восстановить из state."""
    nonce = state.split(".", 1)[0]
    if not nonce:
        raise OAuthError("Некорректное состояние входа.")
    digest = hmac.new(
        state_secret().encode("utf-8"), f"vkid:{nonce}".encode("ascii"), hashlib.sha256
    ).digest()
    return _b64encode(digest)


def _pkce_challenge(verifier: str) -> str:
    return _b64encode(hashlib.sha256(verifier.encode("ascii")).digest())


def widget_config(
    provider_slug: str, origin: str, link_user_id: str | None = None
) -> dict[str, Any]:
    """Параметры VK ID SDK: state и PKCE считает сервер, код обменивает тоже он."""
    provider = PROVIDERS.get(provider_slug)
    if provider is None or not provider.pkce:
        raise OAuthError("Виджет входа доступен только для VK ID.")
    client_id = os.getenv(provider.client_id_env, "").strip()
    if not client_id:
        raise OAuthError(f"Вход через {provider.label} не настроен на сервере.")
    state = new_state(link_user_id)
    return {
        "app": int(client_id) if client_id.isdigit() else client_id,
        "redirect_uri": oauth_redirect_uri(provider_slug, origin),
        "state": state,
        "code_challenge": _pkce_challenge(vk_code_verifier(state)),
        "scope": provider.scope,
    }


def build_authorize_url(
    provider_slug: str, redirect_uri: str, link_user_id: str | None = None
) -> str:
    provider = PROVIDERS.get(provider_slug)
    if provider is None:
        raise OAuthError("Неизвестный провайдер входа.")
    client_id = os.getenv(provider.client_id_env, "").strip()
    if not client_id:
        raise OAuthError(f"Вход через {provider.label} не настроен на сервере.")
    state = new_state(link_user_id)
    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "state": state,
    }
    if provider.scope:
        params["scope"] = provider.scope
    if provider.pkce:
        params["code_challenge"] = _pkce_challenge(vk_code_verifier(state))
        params["code_challenge_method"] = "S256"
    return f"{provider.authorize_url}?{urlencode(params)}"


def _http_json(request: Request) -> dict[str, Any]:
    try:
        with urlopen(request, timeout=HTTP_TIMEOUT_SECONDS) as response:  # noqa: S310
            payload = json.loads(response.read().decode("utf-8"))
    except Exception as exc:  # network, TLS, JSON — do not leak details to the client
        raise OAuthError("Провайдер входа не ответил. Попробуйте ещё раз.") from exc
    if not isinstance(payload, dict):
        raise OAuthError("Провайдер входа вернул неожиданный ответ.")
    return payload


def exchange_code(
    provider_slug: str,
    code: str,
    redirect_uri: str,
    *,
    device_id: str = "",
    state: str = "",
) -> str:
    provider = PROVIDERS.get(provider_slug)
    if provider is None:
        raise OAuthError("Неизвестный провайдер входа.")
    client_id = os.getenv(provider.client_id_env, "").strip()
    if not client_id:
        raise OAuthError(f"Вход через {provider.label} не настроен на сервере.")
    if provider.pkce:
        if not device_id or not state:
            raise OAuthError("VK не передал данные устройства. Попробуйте войти снова.")
        form = urlencode(
            {
                "grant_type": "authorization_code",
                "code": code,
                "client_id": client_id,
                "redirect_uri": redirect_uri,
                "device_id": device_id,
                "state": state,
                "code_verifier": vk_code_verifier(state),
            }
        ).encode("ascii")
    else:
        client_secret = os.getenv(provider.client_secret_env, "").strip()
        if not client_secret:
            raise OAuthError(f"Вход через {provider.label} не настроен на сервере.")
        form = urlencode(
            {
                "code": code,
                "client_id": client_id,
                "client_secret": client_secret,
                "redirect_uri": redirect_uri,
                "grant_type": "authorization_code",
            }
        ).encode("ascii")
    request = Request(
        provider.token_url,
        data=form,
        headers={
            "Content-Type": "application/x-www-form-urlencoded",
            "Accept": "application/json",
        },
        method="POST",
    )
    payload = _http_json(request)
    token = payload.get("access_token")
    if not isinstance(token, str) or not token:
        raise OAuthError("Провайдер входа не выдал токен.")
    return token


def fetch_identity(provider_slug: str, access_token: str) -> tuple[str, str, str]:
    """Вернуть (устойчивый id провайдера, email-подсказку, имя)."""
    if provider_slug == "yandex":
        request = Request(
            "https://login.yandex.ru/info?format=json",
            headers={"Authorization": f"OAuth {access_token}", "Accept": "application/json"},
        )
        payload = _http_json(request)
        subject = payload.get("id") or payload.get("user_id")
        if not subject:
            raise OAuthError("Яндекс не передал идентификатор. Повторите вход.")
        email = payload.get("default_email")
        if not email:
            emails = payload.get("emails") or []
            email = emails[0] if emails else None
        if not email:
            raise OAuthError("Яндекс не передал email. Разрешите доступ к почте и повторите вход.")
        name = payload.get("real_name") or payload.get("display_name") or payload.get("login") or ""
        return str(subject), str(email), str(name)
    if provider_slug == "vk":
        client_id = os.getenv("HD_VK_CLIENT_ID", "").strip()
        if not client_id:
            raise OAuthError("Вход через VK не настроен на сервере.")
        form = urlencode({"client_id": client_id, "access_token": access_token}).encode("ascii")
        request = Request(
            "https://id.vk.ru/oauth2/user_info",
            data=form,
            headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "Accept": "application/json",
            },
            method="POST",
        )
        payload = _http_json(request)
        user = payload.get("user")
        if not isinstance(user, dict) or not user.get("user_id"):
            raise OAuthError("VK не передал данные пользователя. Попробуйте войти снова.")
        name = " ".join(
            str(part) for part in (user.get("first_name"), user.get("last_name")) if part
        ).strip()
        email = user.get("email")
        if not email:
            email = f"vk_{user['user_id']}@users.forma.local"
        return str(user["user_id"]), str(email), name
    raise OAuthError("Неизвестный провайдер входа.")


def telegram_check_hash(bot_token: str, data: dict[str, str]) -> bool:
    received = data.get("hash", "")
    if not received or not bot_token:
        return False
    check_string = "\n".join(f"{key}={data[key]}" for key in sorted(data) if key != "hash")
    secret = hashlib.sha256(bot_token.encode("utf-8")).digest()
    expected = hmac.new(secret, check_string.encode("utf-8"), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, received)


def telegram_identity(data: dict[str, str], *, max_age: int = 86_400) -> tuple[str, str, str]:
    """Проверить Login Widget и вернуть (устойчивый id, email-подсказку, имя)."""
    bot_token = telegram_bot_token()
    if not bot_token:
        raise OAuthError("Вход через Telegram не настроен на сервере.")
    if not telegram_check_hash(bot_token, data):
        raise OAuthError("Подпись Telegram не совпала.")
    try:
        auth_date = int(data.get("auth_date", "0"))
    except ValueError as exc:
        raise OAuthError("Telegram передал некорректную дату входа.") from exc
    if auth_date <= 0 or time.time() - auth_date > max_age:
        raise OAuthError("Данные Telegram устарели. Попробуйте войти снова.")
    telegram_id = data.get("id", "").strip()
    if not telegram_id:
        raise OAuthError("Telegram не передал идентификатор.")
    username = data.get("username", "").strip()
    first_name = data.get("first_name", "").strip()
    name = " ".join(part for part in (first_name, data.get("last_name", "").strip()) if part)
    email = f"telegram_{telegram_id}@users.forma.local"
    return telegram_id, email, name or username or f"Telegram {telegram_id}"
