"""Клиент детерминированного ядра осей Forma v2 (Go).

Python остаётся оркестратором данных: читает последний Mini-IPIP, сохранённый
портрет и карточки доски из зашифрованных хранилищ, отправляет только данные
текущего пользователя локальному сервису ``forma-core`` и возвращает его ответ.
Ядро не хранит данные и не использует ИИ.
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from typing import Any

DEFAULT_CORE_URL = "http://127.0.0.1:8002"
DEFAULT_TIMEOUT = 3.0


class AxesUnavailable(RuntimeError):
    """Ядро осей недоступно или вернуло некорректный ответ."""


def core_url() -> str:
    return (os.getenv("FORMA_CORE_URL") or DEFAULT_CORE_URL).rstrip("/")


def _request(
    path: str,
    payload: dict[str, Any] | None = None,
    *,
    timeout: float = DEFAULT_TIMEOUT,
) -> dict[str, Any]:
    data: bytes | None = None
    headers = {"Accept": "application/json"}
    method = "GET"
    if payload is not None:
        data = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
        method = "POST"
    request = urllib.request.Request(core_url() + path, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = response.read()
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise AxesUnavailable("Ядро осей недоступно.") from exc
    try:
        decoded = json.loads(body)
    except (json.JSONDecodeError, UnicodeDecodeError) as exc:
        raise AxesUnavailable("Ядро осей вернуло некорректный ответ.") from exc
    if not isinstance(decoded, dict):
        raise AxesUnavailable("Ядро осей вернуло некорректный ответ.")
    return decoded


def evaluate(payload: dict[str, Any], *, timeout: float = DEFAULT_TIMEOUT) -> dict[str, Any]:
    """Посчитать пять осей из данных текущего пользователя."""
    return _request("/evaluate", payload, timeout=timeout)


def registry(*, timeout: float = DEFAULT_TIMEOUT) -> dict[str, Any]:
    """Вернуть публичный реестр осей (без пользовательских данных)."""
    return _request("/registry", timeout=timeout)
