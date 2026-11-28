"""One-shot AI layer for the unified portrait.

Only this module is allowed to reach the LLM provider. It uses a dedicated
proxy (FORMA_AI_PROXY) when configured, so the rest of the application keeps
its normal network route. The model never receives personal data: the caller
passes an already sanitized portrait context.
"""

from __future__ import annotations

import hashlib
import json
import os
import tempfile
from pathlib import Path
from typing import Any

import httpx

PROMPT_VERSION = "ai-summary-v1"
MISTRAL_ENDPOINT = "https://api.mistral.ai/v1/chat/completions"
OPENROUTER_ENDPOINT = "https://openrouter.ai/api/v1/chat/completions"
DEFAULT_MISTRAL_MODEL = "mistral-small-latest"
DEFAULT_OPENROUTER_MODEL = "mistralai/mistral-small-3.2-24b-instruct"


def provider_config() -> tuple[str, str, str, str, dict[str, str]]:
    """Return provider, endpoint, model, API key and extra headers for one call."""
    openrouter_key = os.getenv("OPENROUTER_API_KEY", "").strip()
    if openrouter_key:
        default_model = DEFAULT_OPENROUTER_MODEL
        model = os.getenv("HD_AI_MODEL", "").strip() or default_model
        headers = {
            "HTTP-Referer": os.getenv("HD_AI_REFERER", "").strip() or "https://611.su",
            "X-Title": "Forma",
        }
        return "openrouter", OPENROUTER_ENDPOINT, model, openrouter_key, headers
    mistral_key = os.getenv("MISTRAL_API_KEY", "").strip()
    if mistral_key:
        default_model = DEFAULT_MISTRAL_MODEL
        model = os.getenv("HD_AI_MODEL", "").strip() or default_model
        return "mistral", MISTRAL_ENDPOINT, model, mistral_key, {}
    raise RuntimeError("AI summary is not configured")

SYSTEM_PROMPT = """Вы — редактор раздела «Общий вывод» в сервисе саморефлексии Forma.
Вам передаётся обезличенный портрет: утверждения нумерологии, натальной карты и Human Design.
Модель не считает карту и не добавляет новых фактов. Можно только связать переданные утверждения.

Стиль повествования: спокойный редакционный тон, обращение на «вы», без категоричности,
без ярлыков и без повтора исходных формулировок дословно. Сначала коротко по системам
(числа → небо → дизайн), затем один общий вывод и практические шаги.

Запреты: медицинские, финансовые и юридические советы; диагнозы; прогнозы событий;
утверждения о научной подтверждённости систем; имена, даты и места рождения.
Если в переданных утверждениях звучат темы кризиса или самоповреждения, мягко предложите
обратиться за профессиональной помощью и не продолжайте интерпретацию этой темы.
Если данных для вывода недостаточно — прямо скажите об этом в поле synthesis.

Верните ровно один JSON-объект без обёрток и комментариев:
{
  "lead": "1–2 предложения о портрете в целом",
  "systems": [
    {"system": "numerology", "title": "Числа", "text": "1–2 предложения"},
    {"system": "astrology", "title": "Небо", "text": "1–2 предложения"},
    {"system": "design", "title": "Дизайн", "text": "1–2 предложения"}
  ],
  "synthesis": "2–3 предложения: где системы усиливают друг друга и где расходятся",
  "experiments": ["короткий шаг", "короткий шаг", "короткий шаг"]
}"""

USER_TEMPLATE = """Уровень точности: {level}
Недостающие данные: {missing}

Утверждения по системам:
{claims}

Темы портрета:
{themes}

Соберите один общий вывод по правилам выше."""


MAX_SECTIONS = 8
MAX_CLAIMS_PER_SECTION = 18
MAX_CLAIM_CHARS = 600
MAX_THEMES = 8


def _claim_text(value: Any) -> str:
    return str(value).strip()[:MAX_CLAIM_CHARS] if value else ""


def sanitize_context(portrait: dict[str, Any]) -> dict[str, Any]:
    """Keep only bounded claim texts, themes and accuracy — no identity data."""
    sections = []
    for section in (portrait.get("sections") or [])[:MAX_SECTIONS]:
        if not isinstance(section, dict):
            continue
        claims = []
        for claim in (section.get("claims") or [])[:MAX_CLAIMS_PER_SECTION]:
            if not isinstance(claim, dict):
                continue
            text = _claim_text(claim.get("text"))
            if text:
                claims.append(
                    {
                        "system": claim.get("system_label") or claim.get("system") or "—",
                        "text": text,
                    }
                )
        if claims:
            sections.append({"title": str(section.get("title", ""))[:120], "claims": claims})
    themes = []
    for theme in (portrait.get("themes") or [])[:MAX_THEMES]:
        if not isinstance(theme, dict):
            continue
        themes.append(
            {
                "title": str(theme.get("title", ""))[:120],
                "claims": [
                    _claim_text(block.get("text"))
                    for block in (theme.get("blocks") or [])[:MAX_CLAIMS_PER_SECTION]
                    if isinstance(block, dict) and _claim_text(block.get("text"))
                ],
            }
        )
    method = portrait.get("method") or {}
    if not isinstance(method, dict):
        method = {}
    return {
        # Versions and locale are part of the cache key but are not added to the prompt.
        "calc_version": portrait.get("calc_version") or method.get("calc_version") or "",
        "content_version": portrait.get("content_version") or method.get("content_version") or "",
        "locale": portrait.get("locale") or "ru",
        "level": str(portrait.get("level") or "unknown")[:40],
        "missing": [str(item)[:120] for item in (portrait.get("missing") or [])[:20]],
        "sections": sections,
        "themes": themes,
    }


def context_hash(context: dict[str, Any]) -> str:
    provider, _endpoint, model, _key, _headers = provider_config()
    payload = json.dumps(
        [PROMPT_VERSION, provider, model, context],
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _cache_dir() -> Path:
    return Path(os.getenv("FORMA_AI_CACHE_DIR") or Path(tempfile.gettempdir()) / "forma-ai-cache")


def _cached(digest: str) -> dict[str, Any] | None:
    try:
        payload = json.loads((_cache_dir() / f"{digest}.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return payload if _valid(payload) else None


def _store(digest: str, payload: dict[str, Any]) -> None:
    try:
        directory = _cache_dir()
        directory.mkdir(parents=True, exist_ok=True)
        target = directory / f"{digest}.json"
        temporary = target.with_suffix(f".{os.getpid()}.tmp")
        temporary.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        temporary.replace(target)
    except OSError:
        pass


def _valid(payload: Any) -> bool:
    if not isinstance(payload, dict):
        return False
    if not isinstance(payload.get("lead"), str) or not isinstance(payload.get("synthesis"), str):
        return False
    if not isinstance(payload.get("systems"), list):
        return False
    if not isinstance(payload.get("experiments"), list):
        return False
    return bool(payload["lead"].strip() and payload["synthesis"].strip())


def _normalize(payload: Any) -> dict[str, Any] | None:
    if not _valid(payload):
        return None
    systems = []
    for item in payload["systems"]:
        if not isinstance(item, dict):
            continue
        system = item.get("system")
        text = item.get("text")
        known = system in {"numerology", "astrology", "design"}
        if known and isinstance(text, str) and text.strip():
            systems.append(
                {
                    "system": system,
                    "title": str(item.get("title") or "").strip(),
                    "text": text.strip()[:700],
                }
            )
    experiments = [
        item.strip()[:400]
        for item in payload["experiments"][:3]
        if isinstance(item, str) and item.strip()
    ]
    if not experiments:
        return None
    return {
        "lead": payload["lead"].strip()[:700],
        "systems": systems,
        "synthesis": payload["synthesis"].strip()[:900],
        "experiments": experiments,
        "prompt_version": PROMPT_VERSION,
    }


def build_user_prompt(context: dict[str, Any]) -> str:
    claims = "\n".join(
        f"- {section['title']}:\n"
        + "\n".join(f"  • ({c['system']}) {c['text']}" for c in section["claims"])
        for section in context["sections"]
    )
    themes = "\n".join(
        f"- {theme['title']}: " + "; ".join(str(c) for c in theme["claims"])
        for theme in context["themes"]
    )
    return USER_TEMPLATE.format(
        level=context["level"],
        missing=", ".join(str(item) for item in context["missing"]) or "нет",
        claims=claims or "нет данных",
        themes=themes or "нет данных",
    )


def fetch_ai_summary(portrait: dict[str, Any]) -> dict[str, Any]:
    """Make exactly one LLM call and return a validated, cacheable summary."""
    provider, endpoint, model, api_key, extra_headers = provider_config()
    context = sanitize_context(portrait)
    digest = context_hash(context)
    cached = _cached(digest)
    if cached is not None:
        return cached

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "Accept": "application/json",
        **extra_headers,
    }
    body = {
        "model": model,
        "temperature": 0.25,
        "max_tokens": 1100,
        "messages": [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": build_user_prompt(context)},
        ],
    }
    proxy = os.getenv("FORMA_AI_PROXY") or None
    with httpx.Client(proxy=proxy, timeout=httpx.Timeout(60.0, connect=15.0)) as client:
        response = client.post(endpoint, headers=headers, json=body)
        response.raise_for_status()
        payload = response.json()

    choices = payload.get("choices")
    content = None
    if isinstance(choices, list) and choices and isinstance(choices[0], dict):
        message = choices[0].get("message")
        if isinstance(message, dict):
            content = message.get("content")
    if not isinstance(content, str):
        raise RuntimeError("AI summary response is empty")
    content = content.strip()
    if content.startswith("```"):
        content = content.split("\n", 1)[-1].rsplit("```", 1)[0].strip()
    try:
        raw = json.loads(content)
    except ValueError as exc:
        raise RuntimeError("AI summary response is not JSON") from exc
    normalized = _normalize(raw)
    if normalized is None:
        raise RuntimeError("AI summary response is invalid")
    _store(digest, normalized)
    return normalized
