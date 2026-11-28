"""Notificore SMS delivery for one-time login codes.

Only the API key is read from the environment. Provider failures are reported
as generic errors to the caller; neither the phone nor the code is logged.
"""

from __future__ import annotations

import json
import os
import secrets
import urllib.request
from uuid import uuid4

DEFAULT_BASE_URL = "https://api.notificore.ru/rest"
TIMEOUT_SECONDS = 10


class SmsError(RuntimeError):
    """Raised when Notificore cannot accept an SMS."""


def api_key() -> str:
    return os.getenv("HD_NOTIFICORE_API_KEY", "").strip()


def mock_mode() -> bool:
    return not api_key()


def make_code() -> str:
    """Return a stable code only when there is no provider key."""
    if mock_mode():
        return "1234"
    return "".join(str(secrets.randbelow(10)) for _ in range(4))


def send_code(phone: str, code: str) -> None:
    """Send one login code through Notificore. No-op in mock mode."""
    key = api_key()
    if not key:
        return

    originator = os.getenv("HD_NOTIFICORE_ORIGINATOR", "Forma").strip() or "Forma"
    base = os.getenv("HD_NOTIFICORE_BASE_URL", DEFAULT_BASE_URL).rstrip("/")
    payload = {
        "destination": "phone",
        "originator": originator,
        "body": f"Код входа в Forma: {code}. Действителен 3 минуты.",
        "msisdn": phone.lstrip("+"),
        "reference": uuid4().hex[:16],
        "validity": 180,
    }
    request = urllib.request.Request(
        f"{base}/sms/create",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "X-API-KEY": key,
            "Content-Type": "application/json; charset=utf-8",
            "Accept": "application/json",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(request, timeout=TIMEOUT_SECONDS) as response:
            body = response.read().decode("utf-8")
    except Exception as exc:  # noqa: BLE001
        raise SmsError("Не удалось отправить SMS.") from exc

    try:
        result = json.loads(body).get("result")
        error = int((result or {}).get("error", -1))
        accepted = bool((result or {}).get("id"))
    except (AttributeError, TypeError, ValueError):
        error, accepted = -1, False
    if error != 0 or not accepted:
        raise SmsError("Не удалось отправить SMS.")
