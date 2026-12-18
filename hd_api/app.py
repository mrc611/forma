"""Minimal stateless FastAPI application for Human Design chart calculations."""

from __future__ import annotations

import hashlib
import json
import logging
import os
import secrets
from collections import deque
from datetime import UTC, date, datetime, time
from functools import lru_cache
from pathlib import Path
from threading import Lock
from time import monotonic
from typing import Any, Literal
from urllib.parse import urlparse
from zoneinfo import ZoneInfoNotFoundError

from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from webauthn import (
    base64url_to_bytes,
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import bytes_to_base64url
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from hd_core import (
    BirthData,
    ChartInputError,
    EphemerisError,
    LocalTimeError,
    SkyfieldEphemeris,
    TimeAccuracy,
    calculate_chart,
)
from hd_core.interpretation import build_interpretation
from hd_core.natal import SIGN_NAMES_RU, natal_chart
from hd_core.numerology import NameSet, NameVariant, NumerologyError, full_numerology
from hd_core.portrait import build_portrait, restore_practices
from hd_core.range import range_analysis

from .reflection import ReflectionRequest, respond

logger = logging.getLogger(__name__)


def _ephemeris_path() -> Path:
    configured = os.getenv("HD_EPHEMERIS_PATH")
    if configured:
        return Path(configured).expanduser()
    return Path(__file__).resolve().parents[1] / "ephemeris" / "de440s.bsp"


@lru_cache(maxsize=1)
def _get_ephemeris(path: str | None = None) -> SkyfieldEphemeris:
    """Load the configured local ephemeris once; never download it implicitly."""
    return SkyfieldEphemeris(path or _ephemeris_path())


class ChartRequest(BaseModel):
    """Validated request for an anonymous single Human Design chart."""

    model_config = ConfigDict(extra="forbid")

    birth_date: date
    birth_time: time | None
    consent: bool
    tz_id: str = Field(min_length=1, max_length=128)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    place_label: str | None = Field(default=None, max_length=256)
    time_accuracy: TimeAccuracy = TimeAccuracy.EXACT
    fold: int | None = Field(default=None, ge=0, le=1)

    @field_validator("birth_time", mode="before")
    @classmethod
    def parse_birth_time(cls, value: object) -> object:
        if value is None or isinstance(value, time):
            return value
        if not isinstance(value, str):
            raise ValueError("birth_time must use ISO 8601 local time, e.g. 13:45")
        try:
            return time.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("birth_time must use ISO 8601 local time, e.g. 13:45") from exc


class PortraitRequest(BaseModel):
    """Validated request for the unified portrait of three systems."""

    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=1, max_length=120)
    name_short: str | None = Field(default=None, max_length=120)
    name_latin: str | None = Field(default=None, max_length=120)
    name_primary: Literal["full", "short", "latin"] = "full"
    birth_date: date
    birth_time: time | None = None
    tz_id: str | None = Field(default=None, max_length=128)
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    place_label: str | None = Field(default=None, max_length=256)
    time_accuracy: TimeAccuracy = TimeAccuracy.UNKNOWN
    fold: int | None = Field(default=None, ge=0, le=1)
    house_system: Literal["whole_sign", "placidus"] = "whole_sign"
    approximate_hours: float = Field(default=1.0, gt=0, le=6)
    consent: bool

    @field_validator("birth_time", mode="before")
    @classmethod
    def parse_birth_time(cls, value: object) -> object:
        if value is None or isinstance(value, time):
            return value
        if not isinstance(value, str):
            raise ValueError("birth_time must use ISO 8601 local time, e.g. 13:45")
        try:
            return time.fromisoformat(value)
        except ValueError as exc:
            raise ValueError("birth_time must use ISO 8601 local time, e.g. 13:45") from exc


class SavedChartRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    chart: dict[str, object]
    consent: bool
    consent_version: str = Field(min_length=1, max_length=40)


class SavePortraitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    portrait: dict[str, object]
    consent: bool
    consent_version: str = Field(min_length=1, max_length=40)
    # Recalculation of an existing portrait must overwrite it, never add a row.
    replace_id: str | None = Field(default=None, max_length=128)


BoardKind = Literal[
    "thought",
    "task",
    "plan",
    "experiment",
    "list",
    "result",
    "counter",
    "hypothesis",
    "habit",
]
BoardDirection = Literal[
    "",
    "self",
    "energy",
    "relationships",
    "career",
    "creativity",
    "habits",
    "emotions",
]
BoardEvidence = Literal["explore", "experience", "practice", "connections"]
BoardOutcome = Literal["", "confirmed", "partial", "rejected", "unknown"]
BoardAxis = Literal["", "structure", "bonding", "initiative", "sensitivity", "curiosity"]
BoardPole = Literal["", "a", "b"]


def _normalize_counter_start(value: object) -> object:
    """Keep counter start times as canonical UTC ISO strings in the payload."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("counter_started_at must be an ISO 8601 timestamp")
    if not value:
        return ""
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError("counter_started_at must be an ISO 8601 timestamp") from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _normalize_outcome_at(value: object) -> object:
    """Timestamp of the personal conclusion, canonical UTC ISO."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("outcome_at must be an ISO 8601 timestamp")
    if not value:
        return ""
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError as exc:
        raise ValueError("outcome_at must be an ISO 8601 timestamp") from exc
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=UTC)
    return parsed.astimezone(UTC).isoformat().replace("+00:00", "Z")


def _normalize_due_on(value: object) -> object:
    """Keep the self-imposed deadline as a plain calendar date."""
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("due_on must use an ISO 8601 date, e.g. 2026-12-05")
    if not value:
        return ""
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError as exc:
        raise ValueError("due_on must use an ISO 8601 date, e.g. 2026-12-05") from exc


def _normalize_checkin_log(value: object) -> object:
    """One observation per day: date, reaction and an optional note."""
    if value is None:
        return None
    if not isinstance(value, list):
        raise ValueError("checkin_log must be a list of observations")
    if len(value) > 400:
        raise ValueError("checkin_log accepts at most 400 observations")
    merged: dict[str, dict[str, str]] = {}
    for entry in value:
        if not isinstance(entry, dict):
            raise ValueError("checkin_log must be a list of observations")
        try:
            day = date.fromisoformat(str(entry.get("date", ""))).isoformat()
        except ValueError as exc:
            raise ValueError("checkin_log dates must use ISO 8601") from exc
        reaction = entry.get("reaction") or "unknown"
        if reaction not in {"similar", "different", "unknown"}:
            raise ValueError("checkin_log reaction must be similar, different or unknown")
        note = entry.get("note") or ""
        if not isinstance(note, str) or len(note) > 400:
            raise ValueError("checkin_log note accepts at most 400 characters")
        merged[day] = {"date": day, "reaction": str(reaction), "note": note}
    return [merged[key] for key in sorted(merged)]


def _normalize_checkins(value: object) -> object:
    """Habit check-ins are unique calendar days, sorted, never duplicates."""
    if value is None:
        return None
    if not isinstance(value, list):
        raise ValueError("checkins must be a list of ISO 8601 dates")
    if len(value) > 400:
        raise ValueError("checkins accepts at most 400 dates")
    days: set[str] = set()
    for entry in value:
        if not isinstance(entry, str):
            raise ValueError("checkins must be a list of ISO 8601 dates")
        try:
            days.add(date.fromisoformat(entry).isoformat())
        except ValueError as exc:
            raise ValueError("checkins must be a list of ISO 8601 dates") from exc
    return sorted(days)


class BoardCheckin(BaseModel):
    model_config = ConfigDict(extra="forbid")

    date: str = Field(min_length=10, max_length=10)
    reaction: Literal["similar", "different", "unknown"] = "unknown"
    note: str = Field(default="", max_length=400)


class BoardPosition(BaseModel):
    model_config = ConfigDict(extra="forbid")

    x: float = Field(ge=0, le=10000)
    y: float = Field(ge=0, le=10000)


class BoardItemRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: BoardKind
    title: str = Field(min_length=1, max_length=160)
    note: str = Field(default="", max_length=2000)
    status: Literal["new", "in_progress", "done"] = "new"
    source: Literal["portrait", "ai", "tarot", "explore", "manual"] = "manual"
    source_section: str = Field(default="", max_length=120)
    quote: str = Field(default="", max_length=2000)
    position: BoardPosition
    parent_id: str | None = Field(default=None, max_length=128)
    counter_started_at: str = Field(default="", max_length=64)
    direction: BoardDirection = ""
    evidence: BoardEvidence = "experience"
    outcome: BoardOutcome = ""
    axis: BoardAxis = ""
    pole: BoardPole = ""
    outcome_at: str = Field(default="", max_length=64)
    due_on: str = Field(default="", max_length=10)
    checkins: list[str] = Field(default_factory=list, max_length=400)
    checkin_log: list[BoardCheckin] = Field(default_factory=list, max_length=400)

    @field_validator("counter_started_at", mode="before")
    @classmethod
    def parse_counter_start(cls, value: object) -> object:
        return _normalize_counter_start(value)

    @field_validator("due_on", mode="before")
    @classmethod
    def parse_due_on(cls, value: object) -> object:
        return _normalize_due_on(value)

    @field_validator("checkins", mode="before")
    @classmethod
    def parse_checkins(cls, value: object) -> object:
        return _normalize_checkins(value)

    @field_validator("outcome_at", mode="before")
    @classmethod
    def parse_outcome_at(cls, value: object) -> object:
        return _normalize_outcome_at(value)

    @field_validator("checkin_log", mode="before")
    @classmethod
    def parse_checkin_log(cls, value: object) -> object:
        return _normalize_checkin_log(value)


class BoardItemPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: BoardKind | None = None
    title: str | None = Field(default=None, min_length=1, max_length=160)
    note: str | None = Field(default=None, max_length=2000)
    status: Literal["new", "in_progress", "done"] | None = None
    source: Literal["portrait", "ai", "tarot", "explore", "manual"] | None = None
    source_section: str | None = Field(default=None, max_length=120)
    quote: str | None = Field(default=None, max_length=2000)
    position: BoardPosition | None = None
    parent_id: str | None = Field(default=None, max_length=128)
    counter_started_at: str | None = Field(default=None, max_length=64)
    direction: BoardDirection | None = None
    evidence: BoardEvidence | None = None
    outcome: BoardOutcome | None = None
    axis: BoardAxis | None = None
    pole: BoardPole | None = None
    outcome_at: str | None = Field(default=None, max_length=64)
    due_on: str | None = Field(default=None, max_length=10)
    checkins: list[str] | None = Field(default=None, max_length=400)
    checkin_log: list[BoardCheckin] | None = Field(default=None, max_length=400)

    @field_validator("counter_started_at", mode="before")
    @classmethod
    def parse_counter_start(cls, value: object) -> object:
        return _normalize_counter_start(value)

    @field_validator("due_on", mode="before")
    @classmethod
    def parse_due_on(cls, value: object) -> object:
        return _normalize_due_on(value)

    @field_validator("checkins", mode="before")
    @classmethod
    def parse_checkins(cls, value: object) -> object:
        return _normalize_checkins(value)

    @field_validator("outcome_at", mode="before")
    @classmethod
    def parse_outcome_at(cls, value: object) -> object:
        return _normalize_outcome_at(value)

    @field_validator("checkin_log", mode="before")
    @classmethod
    def parse_checkin_log(cls, value: object) -> object:
        return _normalize_checkin_log(value)


class StaffActionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    identifier: str | None = Field(default=None, max_length=254)
    target: str | None = Field(default=None, max_length=254)
    email: str | None = Field(default=None, max_length=254)
    code: str | None = Field(default=None, max_length=128)


class AiSummaryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    portrait_id: str = Field(min_length=1, max_length=128)


class ThoughtRequest(BaseModel):
    """Одна запись в рабочем пространстве: мысль, наблюдение, цель, ситуация."""

    model_config = ConfigDict(extra="forbid")

    text: str = Field(min_length=3, max_length=2000)


class TarotReadingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    context: dict[str, object]


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=8, max_length=128)
    # Согласия (ТЗ §1, стадия 1): отдельные, не предустановленные, не внутри оферты.
    age_18_confirmed: bool = False
    personal_data_consent: bool = False
    marketing_consent: bool = False
    # «Для себя или для другого человека?»
    subject_for: str = "self"
    third_party_consent: bool = False


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: str | None = Field(default=None, min_length=3, max_length=254)
    identifier: str | None = Field(default=None, min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)

    @model_validator(mode="after")
    def _require_identifier(self) -> LoginRequest:
        if not (self.email or self.identifier):
            raise ValueError("Укажите телефон или почту.")
        return self


class OAuthExchangeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    code: str = Field(min_length=1, max_length=4096)
    state: str = Field(min_length=1, max_length=4096)
    device_id: str = Field(default="", max_length=256)


def _request_birth(body: ChartRequest) -> BirthData:
    try:
        return BirthData(
            birth_date=body.birth_date,
            birth_time=body.birth_time,
            tz_id=body.tz_id,
            latitude=body.latitude,
            longitude=body.longitude,
            place_label=body.place_label,
            time_accuracy=body.time_accuracy,
            fold=body.fold,
        )
    except (ChartInputError, ZoneInfoNotFoundError) as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


# In-memory SMS verification codes (dev/mock and prod). Keyed by normalized phone.
_SMS_CODES: dict[str, dict[str, object]] = {}
_SMS_LOCK = Lock()


def _normalize_phone_for_sms(phone: str) -> str:
    from .auth import normalize_phone

    return normalize_phone(phone)


def _sms_mock_mode() -> bool:
    from .sms import mock_mode

    return mock_mode()


def _send_sms_code(phone: str, code: str) -> None:
    from .sms import send_code

    send_code(phone, code)


def create_app() -> FastAPI:
    """Create the API app; injectable factory allows deterministic tests."""
    production = os.getenv("HD_ENV", "development").lower() == "production"
    configured_hosts = os.getenv("HD_ALLOWED_HOSTS", "").strip()
    if production and not configured_hosts:
        raise RuntimeError("HD_ALLOWED_HOSTS must be set to public hostnames in production")
    trusted_hosts = [
        host.strip()
        for host in (configured_hosts or "localhost,127.0.0.1,testserver,test").split(",")
        if host.strip()
    ]
    app = FastAPI(
        title="Human Design Chart API",
        description=(
            "Human Design chart calculation with optional local accounts and saved charts."
        ),
        version="1.0.0",
        docs_url=None if production else "/docs",
        redoc_url=None if production else "/redoc",
        openapi_url=None if production else "/openapi.json",
        max_body_size=524_288,
    )
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=trusted_hosts)
    app.state.ephemeris = None
    app.state.ephemeris_path = str(_ephemeris_path())
    allowed_origins = [
        origin.strip()
        for origin in os.getenv("HD_ALLOWED_ORIGINS", "").split(",")
        if origin.strip()
    ]
    if allowed_origins:
        app.add_middleware(
            CORSMiddleware,
            allow_origins=allowed_origins,
            allow_methods=["GET", "POST", "DELETE"],
            allow_headers=["Content-Type", "Authorization"],
            allow_credentials=True,
        )

    request_buckets: dict[str, deque[float]] = {}
    rate_lock = Lock()
    rate_limits = {
        "/places": (20, 60.0),
        "/charts": (12, 60.0),
        "/portraits": (8, 60.0),
        "/portraits/ai-summary": (3, 60.0),
        "/tarot/reading": (3, 60.0),
        "/charts/saved": (8, 60.0),
        "/auth/login": (10, 60.0),
        "/auth/email/login": (5, 60.0),
        "/auth": (60, 60.0),
        "/me": (120, 60.0),
        "/me/reflection": (12, 60.0),
        "/me/suggestions": (6, 60.0),
        "/example/portrait": (30, 60.0),
        "/staff": (60, 60.0),
    }

    @app.middleware("http")
    async def security_and_rate_limit(request: Request, call_next):
        path = request.url.path
        bucket_prefix = max(
            (key for key in rate_limits if path == key or path.startswith(key + "/")),
            key=len,
            default=None,
        )
        if bucket_prefix:
            session_token = request.cookies.get("forma_session", "")
            if session_token:
                # A session token identifies the account without exposing it in logs.
                identity = "user:" + hashlib.sha256(session_token.encode()).hexdigest()[:24]
            else:
                identity = "ip:" + (request.client.host if request.client else "unknown")
            key = f"{bucket_prefix}:{identity}"
            limit, window = rate_limits[bucket_prefix]
            now = monotonic()
            with rate_lock:
                if key not in request_buckets and len(request_buckets) >= 4096:
                    request_buckets.pop(next(iter(request_buckets)))
                events = request_buckets.setdefault(key, deque())
                while events and now - events[0] >= window:
                    events.popleft()
                if len(events) >= limit:
                    response = JSONResponse(
                        {"detail": "Слишком много запросов. Попробуйте позже."}, status_code=429
                    )
                    response.headers["Retry-After"] = str(max(1, int(window - (now - events[0]))))
                    response.headers["Cache-Control"] = "no-store"
                    response.headers["X-Content-Type-Options"] = "nosniff"
                    response.headers["Referrer-Policy"] = "no-referrer"
                    response.headers["X-Frame-Options"] = "DENY"
                    if production:
                        response.headers["Strict-Transport-Security"] = (
                            "max-age=63072000; includeSubDomains"
                        )
                    return response
                events.append(now)
        response = await call_next(request)
        private_path = path.startswith(("/charts", "/auth", "/me", "/portraits", "/staff"))
        if private_path or path == "/places":
            response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "DENY"
        if production:
            response.headers["Strict-Transport-Security"] = "max-age=63072000; includeSubDomains"
        return response

    @app.get("/healthz", include_in_schema=False)
    def healthz() -> dict[str, str]:
        return {"status": "ok"}

    @app.get("/manifest.webmanifest", include_in_schema=False)
    def manifest() -> JSONResponse:
        """PWA manifest served by the API with a manifest MIME type.

        Production nginx publishes only known static asset types, so a manifest
        file in the web root never reached the browser.
        """
        return JSONResponse(
            {
                "id": "/",
                "name": "Forma — портрет и система развития",
                "short_name": "Forma",
                "description": (
                    "Портрет по нумерологии, натальной карте и Human Design, "
                    "личные гипотезы, практики и динамика."
                ),
                "lang": "ru",
                "dir": "ltr",
                "start_url": "/",
                "scope": "/",
                "display": "standalone",
                "display_override": ["standalone", "minimal-ui"],
                "background_color": "#f3ebdd",
                "theme_color": "#f3ebdd",
                "categories": ["lifestyle", "health", "productivity"],
                "icons": [
                    {
                        "src": "/icons/icon-192.png",
                        "sizes": "192x192",
                        "type": "image/png",
                        "purpose": "any",
                    },
                    {
                        "src": "/icons/icon-512.png",
                        "sizes": "512x512",
                        "type": "image/png",
                        "purpose": "any",
                    },
                    {
                        "src": "/icons/maskable-512.png",
                        "sizes": "512x512",
                        "type": "image/png",
                        "purpose": "maskable",
                    },
                ],
                "shortcuts": [
                    {"name": "Моя картина", "short_name": "Картина", "url": "/kabinet"},
                    {"name": "Таро", "short_name": "Таро", "url": "/tarot"},
                ],
            },
            media_type="application/manifest+json",
            headers={"Cache-Control": "public, max-age=3600"},
        )

    def _store():
        from .auth import get_auth_store

        return get_auth_store()

    def _session_days() -> int:
        try:
            value = int(os.getenv("HD_SESSION_DAYS", "30"))
        except ValueError:
            value = 30
        return max(1, min(value, 90))

    def _cookie_domain() -> str | None:
        """Один домен cookie для 611.su и app.611.su; в dev остаётся host-only."""
        value = os.getenv("HD_COOKIE_DOMAIN", "").strip()
        if not value or "/" in value or ":" in value:
            return None
        return value

    def _set_session_cookie(response: Response, token: str) -> None:
        response.set_cookie(
            key="forma_session",
            value=token,
            max_age=_session_days() * 86_400,
            httponly=True,
            secure=production,
            samesite="lax",
            path="/",
            domain=_cookie_domain(),
        )

    @app.post("/auth/register", status_code=201)
    def register(body: RegisterRequest, response: Response) -> dict[str, object]:
        """Create a local account, send an activation link and open its first session."""
        from .auth import AuthError, AuthUnavailable
        from .consents import (
            CONSENT_AGE_18,
            CONSENT_MARKETING,
            CONSENT_PERSONAL_DATA,
            CONSENT_THIRD_PARTY,
            consent_text_sha256,
            consent_version,
        )
        from .email import EmailUnavailable, activation_url, send_activation_email

        # Критерий перехода стадии 1: данные введены, согласия записываются.
        if not body.age_18_confirmed:
            raise HTTPException(
                status_code=400, detail="Нужно подтвердить, что вам исполнилось 18 лет."
            )
        if not body.personal_data_consent:
            raise HTTPException(
                status_code=400,
                detail="Нужно отдельное согласие на обработку персональных данных.",
            )
        if body.subject_for not in ("self", "other"):
            raise HTTPException(status_code=400, detail="subject_for: 'self' или 'other'.")
        if body.subject_for == "other" and not body.third_party_consent:
            raise HTTPException(
                status_code=400,
                detail=(
                    "Для другого человека нужно подтвердить, что его согласие есть "
                    "и это совершеннолетний человек."
                ),
            )

        store = _store()
        try:
            user = store.create_user(body.email, body.password, email_verified=False)
            token = store.create_session(user.id)
        except AuthError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

        # Записываем согласия: дата, версия текста, хэш текста. Рассылки — отдельно.
        store.mark_age_18_confirmed(user.id)
        store.set_subject_for(user.id, body.subject_for)
        store.record_consent(
            user.id,
            CONSENT_AGE_18,
            consent_version(CONSENT_AGE_18),
            consent_text_sha256(CONSENT_AGE_18),
        )
        store.record_consent(
            user.id,
            CONSENT_PERSONAL_DATA,
            consent_version(CONSENT_PERSONAL_DATA),
            consent_text_sha256(CONSENT_PERSONAL_DATA),
        )
        if body.marketing_consent:
            store.record_consent(
                user.id,
                CONSENT_MARKETING,
                consent_version(CONSENT_MARKETING),
                consent_text_sha256(CONSENT_MARKETING),
            )
        if body.subject_for == "other":
            store.record_consent(
                user.id,
                CONSENT_THIRD_PARTY,
                consent_version(CONSENT_THIRD_PARTY),
                consent_text_sha256(CONSENT_THIRD_PARTY),
            )
        store.touch_activity(user.id)
        _set_session_cookie(response, token)
        response.headers["Cache-Control"] = "no-store"
        email_sent = True
        email_detail = ""
        manual_url = ""
        try:
            activation = _store().create_email_activation(user.id)
            try:
                send_activation_email(user.email, activation)
            except EmailUnavailable as exc:
                email_sent = False
                email_detail = str(exc)
                manual_url = activation_url(activation)
        except AuthUnavailable as exc:
            email_sent = False
            email_detail = str(exc)
        return {
            "user": user.as_dict(),
            "email_sent": email_sent,
            "email_detail": email_detail,
            "activation_url": manual_url,
        }

    @app.post("/auth/login")
    def login(body: LoginRequest, response: Response) -> dict[str, object]:
        """Open a persistent cookie session for an existing local account."""
        from .auth import AuthError, AuthUnavailable

        identifier = (body.identifier or body.email or "").strip()
        error = (
            "Неверный email или пароль." if "@" in identifier else "Неверный телефон или пароль."
        )
        try:
            user = _store().authenticate(identifier, body.password)
            if user is None:
                raise HTTPException(status_code=401, detail=error)
            token = _store().create_session(user.id)
        except HTTPException:
            raise
        except AuthError as exc:
            raise HTTPException(status_code=401, detail=error) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        _set_session_cookie(response, token)
        response.headers["Cache-Control"] = "no-store"
        return {"user": user.as_dict()}

    @app.post("/auth/email/login")
    def request_email_login(body: dict[str, Any], request: Request) -> dict[str, object]:
        """Send a one-time sign-in link. Always answers the same way."""
        from .auth import AuthUnavailable
        from .email import EmailUnavailable, public_origin, send_email_login

        email = body.get("email")
        if not isinstance(email, str) or not email.strip():
            raise HTTPException(status_code=400, detail="Укажите email.")
        store = _store()
        user = store.find_user_by_email(email)
        if user is None or not user.email_verified or store.recent_email_login(user.id):
            return {"ok": True}
        try:
            token = store.create_email_login(user.id, user.email)
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        try:
            send_email_login(user.email, token)
        except EmailUnavailable as exc:
            result: dict[str, object] = {"ok": True, "email_detail": str(exc)}
            if os.getenv("HD_ENV", "").lower() != "production":
                origin = request.headers.get("origin", "").strip().rstrip("/") or public_origin()
                result["login_url"] = f"{origin}/vhod?email_login={token}"
            return result
        return {"ok": True}

    @app.post("/auth/email/verify")
    def verify_email_login(body: dict[str, Any], response: Response) -> dict[str, object]:
        from .auth import AuthUnavailable

        token = body.get("token")
        if not isinstance(token, str) or not token.strip():
            raise HTTPException(status_code=400, detail="Укажите код из письма.")
        store = _store()
        try:
            user = store.verify_email_login(token)
            if user is None:
                raise HTTPException(status_code=401, detail="Ссылка недействительна или истекла.")
            session = store.create_session(user.id)
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        _set_session_cookie(response, session)
        response.headers["Cache-Control"] = "no-store"
        return {"user": user.as_dict()}

    @app.post("/me/password")
    def set_password(body: dict[str, Any], request: Request) -> dict[str, object]:
        from .auth import AuthError, AuthUnavailable

        password = body.get("password")
        if not isinstance(password, str) or not password:
            raise HTTPException(status_code=400, detail="Укажите пароль.")
        store = _store()
        try:
            updated = store.set_own_password(
                _current_user(request).id,
                password,
                keep_session=request.cookies.get("forma_session"),
            )
        except AuthError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return {"user": updated.as_dict()}

    def _webauthn_origin(request: Request) -> str:
        """Use the browser origin so proxies and local dev keep the same RP."""
        origin = request.headers.get("origin", "").strip().rstrip("/")
        if origin.startswith(("http://", "https://")):
            return origin
        from .email import public_origin

        return public_origin()

    def _webauthn_rp_id(request: Request) -> str:
        return urlparse(_webauthn_origin(request)).hostname or "localhost"

    @app.get("/me/passkeys")
    def list_passkeys(request: Request) -> dict[str, object]:
        return {"passkeys": _store().list_passkeys(_current_user(request).id)}

    @app.post("/me/passkeys/options")
    def passkey_registration_options(request: Request) -> dict[str, object]:
        from .auth import AuthUnavailable

        user = _current_user(request)
        store = _store()
        challenge = secrets.token_urlsafe(32)
        excluded = [
            PublicKeyCredentialDescriptor(id=base64url_to_bytes(str(item["credential_id"])))
            for item in store.list_passkeys(user.id)
        ]
        options = generate_registration_options(
            rp_id=_webauthn_rp_id(request),
            rp_name="Forma",
            user_name=user.email,
            user_display_name=user.email,
            user_id=user.id.encode("utf-8"),
            challenge=base64url_to_bytes(challenge),
            exclude_credentials=excluded,
            authenticator_selection=AuthenticatorSelectionCriteria(
                resident_key=ResidentKeyRequirement.REQUIRED,
                user_verification=UserVerificationRequirement.REQUIRED,
            ),
        )
        try:
            store.create_passkey_challenge(challenge, "register", user.id)
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return json.loads(options_to_json(options))

    @app.post("/me/passkeys/register")
    def register_passkey(body: dict[str, Any], request: Request) -> dict[str, object]:
        from .auth import AuthError, AuthUnavailable

        challenge = body.get("challenge")
        credential = body.get("credential")
        if not isinstance(challenge, str) or not isinstance(credential, dict):
            raise HTTPException(status_code=400, detail="Некорректный ответ ключа доступа.")
        user = _current_user(request)
        store = _store()
        if not store.consume_passkey_challenge(challenge, "register", user.id):
            raise HTTPException(status_code=400, detail="Запрос на создание ключа устарел.")
        try:
            verified = verify_registration_response(
                credential=credential,
                expected_challenge=base64url_to_bytes(challenge),
                expected_rp_id=_webauthn_rp_id(request),
                expected_origin=_webauthn_origin(request),
                require_user_verification=True,
            )
        except Exception as exc:  # noqa: BLE001 - library raises several validation types
            raise HTTPException(
                status_code=400, detail="Не удалось проверить ключ доступа."
            ) from exc
        response_data = credential.get("response")
        transports = response_data.get("transports") if isinstance(response_data, dict) else []
        try:
            store.add_passkey(
                user.id,
                bytes_to_base64url(verified.credential_id),
                verified.credential_public_key,
                verified.sign_count,
                ",".join(str(item) for item in transports),
                str(body.get("name") or "Ключ на этом устройстве"),
            )
        except AuthError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return {"passkeys": store.list_passkeys(user.id)}

    @app.delete("/me/passkeys/{credential_id}", status_code=204)
    def delete_passkey(credential_id: str, request: Request) -> Response:
        from .auth import AuthUnavailable

        store = _store()
        try:
            removed = store.delete_passkey(_current_user(request).id, credential_id)
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        if not removed:
            raise HTTPException(status_code=404, detail="Ключ доступа не найден.")
        return Response(status_code=204)

    @app.post("/auth/passkey/options")
    def passkey_authentication_options(request: Request) -> dict[str, object]:
        from .auth import AuthUnavailable

        challenge = secrets.token_urlsafe(32)
        options = generate_authentication_options(
            rp_id=_webauthn_rp_id(request),
            challenge=base64url_to_bytes(challenge),
            user_verification=UserVerificationRequirement.REQUIRED,
        )
        try:
            _store().create_passkey_challenge(challenge, "authenticate")
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return json.loads(options_to_json(options))

    @app.post("/auth/passkey/verify")
    def verify_passkey(
        body: dict[str, Any], response: Response, request: Request
    ) -> dict[str, object]:
        from .auth import AuthUnavailable

        challenge = body.get("challenge")
        credential = body.get("credential")
        if not isinstance(challenge, str) or not isinstance(credential, dict):
            raise HTTPException(status_code=400, detail="Некорректный ответ ключа доступа.")
        store = _store()
        if not store.consume_passkey_challenge(challenge, "authenticate"):
            raise HTTPException(status_code=400, detail="Запрос на вход устарел.")
        record = store.get_passkey(str(credential.get("id", "")))
        if record is None:
            raise HTTPException(status_code=401, detail="Ключ доступа не найден.")
        try:
            verified = verify_authentication_response(
                credential=credential,
                expected_challenge=base64url_to_bytes(challenge),
                expected_rp_id=_webauthn_rp_id(request),
                expected_origin=_webauthn_origin(request),
                credential_public_key=record["public_key"],
                credential_current_sign_count=int(record["sign_count"]),
                require_user_verification=True,
            )
        except Exception as exc:  # noqa: BLE001 - library raises several validation types
            raise HTTPException(
                status_code=401, detail="Не удалось проверить ключ доступа."
            ) from exc
        sign_count = int(record["sign_count"])
        if verified.new_sign_count != 0 and verified.new_sign_count <= sign_count:
            raise HTTPException(status_code=401, detail="Ключ доступа уже был использован.")
        try:
            store.update_passkey(
                str(record["credential_id"]), max(sign_count, verified.new_sign_count)
            )
            user = store.get_user_by_id(str(record["user_id"]))
            if user is None:
                raise HTTPException(status_code=401, detail="Аккаунт не найден.")
            session = store.create_session(user.id)
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        _set_session_cookie(response, session)
        response.headers["Cache-Control"] = "no-store"
        return {"user": user.as_dict()}

    @app.get("/auth/me")
    def me(request: Request) -> dict[str, object]:
        """Return the account attached to the current HttpOnly session cookie."""
        from .auth import AuthUnavailable

        try:
            user = _store().user_for_session(request.cookies.get("forma_session"))
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        if user is None:
            raise HTTPException(status_code=401, detail="Сессия не найдена.")
        payload = user.as_dict()
        payload["linked_providers"] = _store().list_identities(user.id)
        return {"user": payload}

    @app.post("/auth/activate")
    def activate_email(
        body: dict[str, Any], request: Request, response: Response
    ) -> dict[str, object]:
        """Confirm an emailed one-time token and open a session for its owner."""
        from .auth import AuthUnavailable

        token = body.get("token")
        if not isinstance(token, str) or not token.strip():
            raise HTTPException(status_code=400, detail="Укажите код подтверждения.")
        try:
            user = _store().verify_email_activation(token)
            if user is None:
                # A retried click from the same browser must not turn into an error.
                confirmed = _store().user_for_used_email_activation(token)
                session_user = _store().user_for_session(request.cookies.get("forma_session"))
                if (
                    confirmed is None
                    or session_user is None
                    or session_user.id != confirmed.id
                    or not confirmed.email_verified
                ):
                    raise HTTPException(
                        status_code=400, detail="Ссылка недействительна или истекла."
                    )
                response.headers["Cache-Control"] = "no-store"
                return {"user": confirmed.as_dict(), "activated": True}
            session = _store().create_session(user.id)
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        _set_session_cookie(response, session)
        response.headers["Cache-Control"] = "no-store"
        return {"user": user.as_dict(), "activated": True}

    @app.post("/auth/activation/resend")
    def resend_activation(request: Request) -> dict[str, object]:
        from .auth import AuthUnavailable
        from .email import EmailUnavailable, activation_url, send_activation_email

        try:
            user = _store().user_for_session(request.cookies.get("forma_session"))
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        if user is None:
            raise HTTPException(status_code=401, detail="Войдите в аккаунт, чтобы продолжить.")
        if user.email_verified:
            return {"sent": False, "detail": "Email уже подтверждён.", "activation_url": ""}
        try:
            if _store().recent_email_activation(user.id):
                return {
                    "sent": False,
                    "detail": "Письмо уже отправлено недавно.",
                    "activation_url": "",
                }
            token = _store().create_email_activation(user.id)
            try:
                send_activation_email(user.email, token)
            except EmailUnavailable as exc:
                return {
                    "sent": False,
                    "detail": str(exc),
                    "activation_url": activation_url(token),
                }
        except AuthUnavailable as exc:
            return {"sent": False, "detail": str(exc), "activation_url": ""}
        return {"sent": True, "detail": "", "activation_url": ""}

    @app.post("/auth/logout")
    def logout(request: Request, response: Response) -> dict[str, bool]:
        """Close the server-side session and expire the browser cookie."""
        from .auth import AuthUnavailable

        try:
            _store().delete_session(request.cookies.get("forma_session"))
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        response.delete_cookie(
            key="forma_session",
            path="/",
            domain=_cookie_domain(),
            secure=production,
            httponly=True,
            samesite="lax",
        )
        response.headers["Cache-Control"] = "no-store"
        return {"ok": True}

    @app.post("/charts")
    def create_chart(body: ChartRequest, request: Request) -> dict[str, object]:
        """Calculate a chart without persisting request or response data."""
        if not body.consent:
            raise HTTPException(
                status_code=400, detail="Для расчёта нужно согласие на обработку данных."
            )
        birth = _request_birth(body)
        if body.time_accuracy is TimeAccuracy.UNKNOWN:
            raise HTTPException(
                status_code=422,
                detail=(
                    "Укажите время рождения для расчёта точечной карты. "
                    "Расчёт диапазона возможных вариантов времени пока не реализован."
                ),
            )
        path = request.app.state.ephemeris_path
        try:
            ephemeris = request.app.state.ephemeris or _get_ephemeris(path)
            chart = calculate_chart(birth, ephemeris)
        except LocalTimeError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except ChartInputError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except EphemerisError as exc:
            # Do not expose local filesystem paths or ephemeris internals to API clients.
            raise HTTPException(
                status_code=503,
                detail="Расчёт временно недоступен. Проверьте конфигурацию эфемериды.",
            ) from exc

        natal = None
        if body.latitude is not None and body.longitude is not None:
            utc_birth = datetime.fromisoformat(str(chart["utc_birth"]).replace("Z", "+00:00"))
            natal = natal_chart(
                utc_birth,
                ephemeris,
                latitude=body.latitude,
                longitude=body.longitude,
                house_system="whole_sign",
            )
        return {"chart": chart, "reading": build_interpretation(chart), "natal": natal}

    def _effective_plan(request: Request | None = None) -> str:
        """Тираж определяет сервер: клиентское `order.plan` не является доказательством."""
        if request is None:
            return "free"
        token = request.cookies.get("forma_session")
        if not token:
            return "free"
        try:
            from .auth import user_entitlement

            user = _store().user_for_session(token)
            if user and user_entitlement(user) == "extended":
                return "extended"
        except Exception:  # storage failures must never grant a paid plan
            logger.exception("Could not resolve portrait entitlement")
        return "free"

    def _with_plan(result: dict[str, object], plan: str) -> dict[str, object]:
        """Убрать платные поля из бесплатного ответа и переписать `order`."""
        payload = dict(result)
        order = dict(result.get("order") or {})
        order["plan"] = plan
        payload["order"] = order
        if plan != "free":
            return payload
        portrait = dict(result.get("portrait") or {})
        preview = portrait.get("free_preview") or {}
        portrait["sections"] = [
            {"id": "essence", "title": "Суть", "claims": preview.get("essence") or []},
            {
                "id": "strengths",
                "title": "Сильные стороны",
                "claims": preview.get("strengths") or [],
            },
            {"id": "growth", "title": "Зоны роста", "claims": preview.get("growth") or []},
            {"id": "week", "title": "Рекомендации на неделю", "claims": preview.get("week") or []},
        ]
        for key in ("details", "themes", "numerology_reading", "natal_reading", "word_count"):
            portrait.pop(key, None)
        payload["portrait"] = portrait
        # Паспортные факты остаются доступны в базовом тираже, а платные
        # интерпретации и общий вывод выдаёт только серверный тираж.
        for key in ("reading", "ai_summary"):
            payload.pop(key, None)
        return payload

    def _is_minor(birth_date: date | str | None) -> bool:
        """Несовершеннолетних не принимаем (ТЗ §1/§8)."""
        if birth_date is None:
            return False
        if isinstance(birth_date, str):
            try:
                birth_date = date.fromisoformat(birth_date[:10])
            except ValueError:
                return False
        today = date.today()
        age = (
            today.year
            - birth_date.year
            - ((today.month, today.day) < (birth_date.month, birth_date.day))
        )
        return age < 18

    @app.post("/portraits")
    def create_portrait(body: PortraitRequest, request: Request) -> dict[str, object]:
        """Build the unified portrait of numerology, natal chart and Human Design."""
        if not body.consent:
            raise HTTPException(
                status_code=400, detail="Для расчёта нужно согласие на обработку данных."
            )
        if _is_minor(body.birth_date):
            raise HTTPException(
                status_code=400,
                detail="Несовершеннолетних не принимаем: нужно подтвердить 18+ и согласие.",
            )

        variants = {"full": NameVariant("full", body.name, "полное")}
        if body.name_short:
            variants["short"] = NameVariant("short", body.name_short, "короткое")
        if body.name_latin:
            variants["latin"] = NameVariant("latin", body.name_latin, "латиница")
        try:
            numerology = full_numerology(
                body.birth_date,
                NameSet(variants=variants, primary=body.name_primary),
                current_year=date.today().year,
            )
        except NumerologyError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        path = request.app.state.ephemeris_path
        ephemeris = request.app.state.ephemeris or _get_ephemeris(path)
        try:
            analysis = range_analysis(
                body.birth_date,
                ephemeris,
                birth_time=body.birth_time,
                tz_id=body.tz_id,
                time_accuracy=body.time_accuracy,
                latitude=body.latitude,
                longitude=body.longitude,
                approximate_hours=body.approximate_hours,
            )
        except LocalTimeError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except ChartInputError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        except EphemerisError as exc:
            raise HTTPException(
                status_code=503,
                detail="Расчёт временно недоступен. Проверьте конфигурацию эфемериды.",
            ) from exc

        design: dict[str, object] | None = None
        natal: dict[str, object] | None = None
        if body.time_accuracy is TimeAccuracy.EXACT:
            try:
                birth = BirthData(
                    birth_date=body.birth_date,
                    birth_time=body.birth_time,
                    tz_id=body.tz_id or "UTC",
                    latitude=body.latitude,
                    longitude=body.longitude,
                    place_label=body.place_label,
                    time_accuracy=TimeAccuracy.EXACT,
                    fold=body.fold,
                )
                design = calculate_chart(birth, ephemeris)
                utc_birth_text = str(design["utc_birth"]).replace("Z", "+00:00")
                utc_birth = datetime.fromisoformat(utc_birth_text)
                natal = natal_chart(
                    utc_birth,
                    ephemeris,
                    latitude=body.latitude,
                    longitude=body.longitude,
                    house_system=body.house_system,
                )
            except LocalTimeError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc
            except ChartInputError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from exc
            except EphemerisError as exc:
                raise HTTPException(
                    status_code=503,
                    detail="Расчёт временно недоступен. Проверьте конфигурацию эфемериды.",
                ) from exc
        else:
            stable = analysis["stable"]
            planets: list[dict[str, object]] = []
            for body_name, key in (("sun", "sun_sign"), ("moon", "moon_sign")):
                if key in stable:
                    sign = str(stable[key])
                    planets.append(
                        {
                            "body": body_name,
                            "sign": sign,
                            "sign_name": SIGN_NAMES_RU.get(sign, sign),
                        }
                    )
            if planets:
                natal = {
                    "system": "astrology",
                    "zodiac": "tropical",
                    "planets": planets,
                    "angles": None,
                    "houses": None,
                    "aspects": [],
                    "partial": True,
                    "warnings": [
                        {
                            "code": "no_exact_time",
                            "body": (
                                "Без точного времени показаны только знаки, одинаковые для всего "
                                "окна времени; асцендент и дома не считаются."
                            ),
                        }
                    ],
                }
            if "type" in stable:
                design = {
                    "type": stable.get("type"),
                    "authority": stable.get("authority"),
                    "profile": stable.get("profile"),
                    "definition": stable.get("definition"),
                    "centers": stable.get("centers", {}),
                    "channels": list(stable.get("channels", [])),
                    "cross": stable.get("cross"),
                    "partial": True,
                    "warnings": [
                        {
                            "code": "no_exact_time",
                            "body": (
                                "Время рождения неизвестно: показаны только элементы, одинаковые "
                                "для всего окна времени."
                            ),
                        }
                    ],
                }

        portrait = build_portrait(
            numerology=numerology,
            natal=natal,
            chart=design,
            level=str(analysis["level"]),
            missing=list(analysis["missing"]),
        )
        result: dict[str, object] = {
            "portrait": portrait,
            "numerology": numerology,
            "astrology": natal,
            "design": design,
            "range": analysis,
            # Метаданные нужны экрану портрета, чтобы показать имя, дату и
            # необязательные время и город, не восстанавливая их из текста.
            "subject": {
                "name": body.name,
                "name_latin": body.name_latin,
                "birth_date": body.birth_date.isoformat(),
                "birth_time": (
                    body.birth_time.isoformat(timespec="minutes") if body.birth_time else None
                ),
                "time_accuracy": body.time_accuracy.value,
                "place_label": body.place_label,
                "tz_id": body.tz_id,
                "latitude": body.latitude,
                "longitude": body.longitude,
                "approximate_hours": body.approximate_hours,
                "house_system": body.house_system,
            },
        }
        # Полный разбор карты уже существует и используется в /charts; в портрет
        # он не попадал, поэтому PDF и экран показывали только краткий синтез.
        # Для диапазонного расчёта активаций нет: там разбор построить нельзя.
        if design and not design.get("partial") and design.get("activations"):
            result["reading"] = build_interpretation(design)
        return _with_plan(result, _effective_plan(request))

    @app.post("/portraits/ai-summary")
    def ai_summary(body: AiSummaryRequest, request: Request) -> dict[str, object]:
        """One shared conclusion, built only from a portrait saved for this account."""
        from .ai import (
            cached_summary_for,
            fetch_ai_summary,
            summary_key,
            valid_stored_summary,
        )

        user = _current_user(request)
        if _effective_plan(request) == "free":
            raise HTTPException(status_code=403, detail="Общий вывод доступен в полном портрете.")
        library = _library()
        stored = library.get(user.id, body.portrait_id)
        if stored is None:
            raise HTTPException(status_code=404, detail="Портрет не найден.")
        context = stored.get("portrait")
        if not isinstance(context, dict):
            raise HTTPException(status_code=422, detail="Портрет не содержит данных для вывода.")
        # An unchanged portrait keeps its already generated conclusion across
        # restarts, so opening it never triggers another provider request.
        reused = valid_stored_summary(context, stored)
        if reused is not None:
            return {"summary": reused}
        # Модель уже писала вывод для этих же данных: берём его без нового
        # запроса, даже если строка портрета была перезаписана без вывода.
        cached = cached_summary_for(context)
        if cached is not None:
            try:
                stored["ai_summary"] = cached
                stored["ai_summary_key"] = summary_key(context)
                library.replace(user.id, body.portrait_id, stored)
            except Exception:
                logger.exception("Could not persist cached AI summary")
            return {"summary": cached}
        try:
            summary = fetch_ai_summary(context)
        except Exception:
            logger.exception("AI summary failed")
            raise HTTPException(status_code=503, detail="Общий вывод временно недоступен") from None
        try:
            stored["ai_summary"] = summary
            stored["ai_summary_key"] = summary_key(context)
            library.replace(user.id, body.portrait_id, stored)
        except Exception:
            # The provider call already succeeded: return its result even if the
            # encrypted portrait row could not be updated right now.
            logger.exception("Could not persist AI summary")
        return {"summary": summary}

    @app.post("/tarot/reading")
    def tarot_reading(body: TarotReadingRequest, request: Request) -> dict[str, object]:
        """One symbolic AI reading, only for paid or Free Unlimited accounts."""
        _current_user(request)
        if _effective_plan(request) == "free":
            raise HTTPException(
                status_code=403, detail="Дополнительный взгляд доступен с полным доступом."
            )
        try:
            from .ai import TAROT_SPREAD_COUNTS, fetch_tarot_reading, sanitize_tarot_context

            context = sanitize_tarot_context(body.context)
            expected = TAROT_SPREAD_COUNTS.get(context["spread"], 3)
            if len(context["cards"]) != expected:
                raise HTTPException(status_code=400, detail="Нужно вытянуть все карты расклада.")
            return {"reading": fetch_tarot_reading(context)}
        except HTTPException:
            raise
        except Exception:
            logger.exception("AI tarot reading failed")
            raise HTTPException(
                status_code=503, detail="Дополнительный взгляд временно недоступен"
            ) from None

    def _current_user(request: Request):
        from .auth import AuthUnavailable

        try:
            user = _store().user_for_session(request.cookies.get("forma_session"))
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        if user is None:
            raise HTTPException(status_code=401, detail="Войдите в аккаунт, чтобы продолжить.")
        return user

    def _library():
        from .library import LibraryUnavailable, get_library

        try:
            return get_library()
        except LibraryUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    def _is_activated(user_id: str) -> bool:
        """Активация за 7 дней (ТЗ §3/§7): минимум одна отметка и один итог."""
        from .board import BoardUnavailable, get_board_store

        try:
            items = get_board_store().list(user_id)
        except (BoardUnavailable, HTTPException):
            return False
        has_checkin = False
        has_result = False
        for item in items:
            data = item.as_dict()
            if data.get("checkin_log") or data.get("checkins"):
                has_checkin = True
            if data.get("kind") == "result" or data.get("outcome"):
                has_result = True
        return has_checkin and has_result

    def _board():
        from .board import BoardUnavailable, get_board_store

        try:
            return get_board_store()
        except BoardUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    def _require_staff(request: Request):
        from .auth import AuthUnavailable, is_staff

        user = _current_user(request)
        try:
            if not is_staff(_store().get_user_by_id(user.id) or user):
                raise HTTPException(status_code=403, detail="Недостаточно прав.")
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return user

    @app.get("/auth/providers")
    def auth_providers() -> dict[str, object]:
        """Какие способы входа настроены на сервере."""
        from .oauth import provider_status

        return provider_status()

    @app.get("/auth/oauth/{provider}/start")
    def oauth_start(request: Request, provider: str, link: bool = False):
        """Начать вход или привязку провайдера к текущему аккаунту."""
        from fastapi.responses import RedirectResponse

        from .oauth import OAuthError, build_authorize_url, oauth_redirect_uri, public_origin

        origin = public_origin()
        if not origin:
            raise HTTPException(
                status_code=503, detail="Внешний вход не настроен: задайте HD_PUBLIC_ORIGIN."
            )
        link_user_id = _current_user(request).id if link else None
        try:
            target = build_authorize_url(
                provider, oauth_redirect_uri(provider, origin), link_user_id=link_user_id
            )
        except OAuthError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return RedirectResponse(target, status_code=302)

    @app.get("/auth/oauth/{provider}/widget")
    def oauth_widget(request: Request, provider: str, link: bool = False) -> JSONResponse:
        """Параметры для VK ID SDK: state и PKCE-челлендж на один вход."""
        from .oauth import OAuthError, public_origin, widget_config

        origin = public_origin()
        if not origin:
            raise HTTPException(
                status_code=503, detail="Внешний вход не настроен: задайте HD_PUBLIC_ORIGIN."
            )
        link_user_id = _current_user(request).id if link else None
        try:
            config = widget_config(provider, origin, link_user_id=link_user_id)
        except OAuthError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        response = JSONResponse(config)
        response.headers["Cache-Control"] = "no-store"
        return response

    def _finish_oauth(
        provider: str,
        code: str,
        state: str,
        device_id: str = "",
        request: Request | None = None,
    ) -> tuple[dict[str, object], str]:
        """Verify the provider, then sign in or link to the authenticated account."""
        from .auth import AuthUnavailable, IdentityConflict
        from .oauth import (
            OAuthConflict,
            OAuthError,
            exchange_code,
            fetch_identity,
            linked_user_from_state,
            oauth_redirect_uri,
            public_origin,
        )

        origin = public_origin()
        if not origin:
            raise OAuthError("Внешний вход не настроен.")
        link_user_id = linked_user_from_state(state)
        if link_user_id:
            if request is None or _current_user(request).id != link_user_id:
                raise OAuthError("Привязку можно завершить только в том же аккаунте.")
        if not code:
            raise OAuthError("Провайдер не вернул код авторизации.")
        redirect_uri = oauth_redirect_uri(provider, origin)
        access_token = exchange_code(provider, code, redirect_uri, device_id=device_id, state=state)
        subject, email_hint, _display_name = fetch_identity(provider, access_token)
        try:
            if link_user_id:
                user = _store().link_identity(provider, subject, link_user_id, email_hint)
                token = ""
            else:
                user = _store().find_or_create_oauth_user(provider, subject, email_hint)
                token = _store().create_session(user.id)
        except IdentityConflict as exc:
            raise OAuthConflict(str(exc)) from exc
        except AuthUnavailable as exc:
            raise OAuthError("Хранилище аккаунтов временно недоступно.") from exc
        payload = user.as_dict()
        payload["linked_providers"] = _store().list_identities(user.id)
        return payload, token

    @app.get("/auth/oauth/{provider}/callback")
    def oauth_callback(
        request: Request,
        provider: str,
        code: str = Query(default=""),
        state: str = Query(default=""),
        device_id: str = Query(default=""),
    ):
        """Завершить вход через провайдера и открыть сессию."""
        from fastapi.responses import RedirectResponse

        from .auth import AuthUnavailable
        from .oauth import OAuthConflict, OAuthError, public_origin

        origin = public_origin()
        if not origin:
            raise HTTPException(status_code=503, detail="Внешний вход не настроен.")
        try:
            _user, token = _finish_oauth(provider, code, state, device_id, request=request)
        except OAuthConflict:
            return RedirectResponse(f"{origin}/vhod?error=conflict", status_code=303)
        except OAuthError:
            return RedirectResponse(f"{origin}/vhod?error=provider", status_code=303)
        except AuthUnavailable:
            return RedirectResponse(f"{origin}/vhod?error=storage", status_code=303)
        response = RedirectResponse(f"{origin}/kabinet", status_code=303)
        if token:
            _set_session_cookie(response, token)
        return response

    @app.post("/auth/oauth/{provider}/exchange")
    def oauth_exchange(
        provider: str, body: OAuthExchangeRequest, request: Request, response: Response
    ) -> dict[str, object]:
        """Обменять код, пришедший на SPA-страницу, и открыть cookie-сессию."""
        from .auth import AuthUnavailable
        from .oauth import OAuthConflict, OAuthError

        try:
            user, token = _finish_oauth(
                provider, body.code, body.state, body.device_id, request=request
            )
        except OAuthConflict as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except OAuthError as exc:
            raise HTTPException(status_code=401, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        if token:
            _set_session_cookie(response, token)
        response.headers["Cache-Control"] = "no-store"
        return {"user": user}

    @app.post("/auth/telegram")
    def telegram_login(request: Request, body: dict[str, Any] | None = None) -> dict[str, object]:
        """Проверить подпись Telegram Login Widget и открыть сессию."""
        from .auth import AuthUnavailable, IdentityConflict
        from .oauth import OAuthError, telegram_identity

        data = {key: value for key, value in request.query_params.items()}
        if body:
            data.update({str(key): str(value) for key, value in body.items()})
        try:
            subject, email_hint, _display_name = telegram_identity(data)
            user = _store().find_or_create_oauth_user("telegram", subject, email_hint)
            token = _store().create_session(user.id)
        except IdentityConflict as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except OAuthError as exc:
            raise HTTPException(status_code=401, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        response = JSONResponse({"user": user.as_dict()})
        _set_session_cookie(response, token)
        return response

    @app.get("/auth/telegram")
    def telegram_login_redirect(request: Request):
        """Вход через Telegram Login Widget: браузер возвращается на фронтенд."""
        from fastapi.responses import RedirectResponse

        from .auth import AuthUnavailable, IdentityConflict
        from .oauth import OAuthError, public_origin, telegram_identity

        origin = public_origin() or str(request.base_url).rstrip("/")
        try:
            subject, email_hint, _display_name = telegram_identity(dict(request.query_params))
            user = _store().find_or_create_oauth_user("telegram", subject, email_hint)
            token = _store().create_session(user.id)
        except IdentityConflict:
            return RedirectResponse(f"{origin}/vhod?error=conflict", status_code=303)
        except (OAuthError, AuthUnavailable):
            return RedirectResponse(f"{origin}/vhod?error=telegram", status_code=303)
        response = RedirectResponse(f"{origin}/kabinet", status_code=303)
        _set_session_cookie(response, token)
        return response

    @app.post("/auth/sms/send")
    def sms_send(body: dict[str, Any]) -> dict[str, object]:
        """Отправить 4-значный код подтверждения на номер телефона."""
        from .auth import AuthError

        phone_raw = body.get("phone")
        if not isinstance(phone_raw, str) or not phone_raw.strip():
            raise HTTPException(status_code=400, detail="Укажите номер телефона.")
        try:
            phone = _normalize_phone_for_sms(phone_raw)
        except AuthError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        now = monotonic()
        with _SMS_LOCK:
            entry = _SMS_CODES.get(phone)
            if entry is not None and now - float(entry.get("sent_at", 0)) < 60:
                raise HTTPException(
                    status_code=429, detail="Код уже отправлен. Повторите через минуту."
                )
            from .sms import make_code

            code = make_code()
            _SMS_CODES[phone] = {
                "code": code,
                "expires_at": now + 180,
                "sent_at": now,
                "attempts": 0,
            }
        try:
            _send_sms_code(phone, code)
        except Exception:  # noqa: BLE001
            with _SMS_LOCK:
                _SMS_CODES.pop(phone, None)
            raise HTTPException(
                status_code=503, detail="Не удалось отправить SMS. Попробуйте позже."
            ) from None
        result: dict[str, object] = {"ok": True}
        # A provider key may be a test key during development; never expose it in production.
        if _sms_mock_mode() and os.getenv("HD_ENV", "").lower() != "production":
            result["dev_code"] = code
        return result

    @app.post("/auth/sms/verify")
    def sms_verify(body: dict[str, Any], response: Response) -> dict[str, object]:
        """Проверить код и открыть сессию."""
        from .auth import AuthError, AuthUnavailable, get_auth_store

        phone_raw = body.get("phone")
        code = body.get("code")
        if not isinstance(phone_raw, str) or not phone_raw.strip():
            raise HTTPException(status_code=400, detail="Укажите номер телефона.")
        if not isinstance(code, str) or not code.strip():
            raise HTTPException(status_code=400, detail="Укажите код из SMS.")
        try:
            phone = _normalize_phone_for_sms(phone_raw)
        except AuthError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        now = monotonic()
        with _SMS_LOCK:
            entry = _SMS_CODES.get(phone)
            if entry is None:
                raise HTTPException(status_code=400, detail="Код не запрашивался или устарел.")
            if now > float(entry.get("expires_at", 0)):
                _SMS_CODES.pop(phone, None)
                raise HTTPException(status_code=400, detail="Код устарел. Запросите новый.")
            attempts = int(entry.get("attempts", 0))
            if attempts >= 5:
                _SMS_CODES.pop(phone, None)
                raise HTTPException(
                    status_code=429, detail="Слишком много попыток. Запросите новый код."
                )
            entry["attempts"] = attempts + 1
            expected = str(entry.get("code", ""))
        if code.strip() != expected:
            raise HTTPException(status_code=400, detail="Неверный код.")

        with _SMS_LOCK:
            _SMS_CODES.pop(phone, None)

        store = get_auth_store()
        try:
            user = store.ensure_phone_user(phone)
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

        token = store.create_session(user.id)
        payload = user.as_dict()
        try:
            payload["linked_providers"] = store.list_identities(user.id)
        except Exception:  # noqa: BLE001
            payload["linked_providers"] = []
        _set_session_cookie(response, token)
        response.headers["Cache-Control"] = "no-store"
        return {"user": payload}

    @app.get("/me")
    def account(request: Request) -> dict[str, object]:
        """Профиль и объём личной библиотеки."""
        user = _current_user(request)
        from .library import LibraryUnavailable, get_library

        portraits = 0
        storage_ready = True
        try:
            portraits = get_library().count(user.id)
        except LibraryUnavailable:
            storage_ready = False
        store = _store()
        store.touch_activity(user.id)
        payload = user.as_dict()
        payload["linked_providers"] = store.list_identities(user.id)
        payload["stage"] = store.account_stage(user.id, activated=_is_activated(user.id))
        payload["consents"] = store.list_consents(user.id)
        return {
            "user": payload,
            "portraits": portraits,
            "storage_ready": storage_ready,
            "session_days": _session_days(),
            "stage": payload["stage"],
        }

    @app.get("/me/consents")
    def list_consents_endpoint(request: Request) -> dict[str, object]:
        """Список согласий пользователя."""
        user = _current_user(request)
        return {"consents": _store().list_consents(user.id)}

    @app.post("/me/age-18")
    def confirm_age_18(request: Request) -> dict[str, object]:
        """Подтвердить 18+ (например, после входа через SMS/OAuth)."""
        from .consents import CONSENT_AGE_18, consent_text_sha256, consent_version

        user = _current_user(request)
        store = _store()
        store.mark_age_18_confirmed(user.id)
        if not store.has_active_consent(user.id, CONSENT_AGE_18):
            store.record_consent(
                user.id,
                CONSENT_AGE_18,
                consent_version(CONSENT_AGE_18),
                consent_text_sha256(CONSENT_AGE_18),
            )
        return {"age_18_confirmed": True}

    @app.post("/me/consents/grant")
    def grant_consent_endpoint(body: dict[str, Any], request: Request) -> dict[str, object]:
        """Записать согласие вида kind (personal_data / marketing / third_party / age_18)."""
        from .auth import AuthError, AuthUnavailable
        from .consents import CONSENT_KINDS, consent_text_sha256, consent_version

        user = _current_user(request)
        kind = body.get("kind")
        if kind not in CONSENT_KINDS:
            raise HTTPException(status_code=400, detail="Неизвестный вид согласия.")
        try:
            _store().record_consent(user.id, kind, consent_version(kind), consent_text_sha256(kind))
        except AuthError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return {"consents": _store().list_consents(user.id)}

    @app.post("/me/consents/withdraw")
    def withdraw_consent_endpoint(body: dict[str, Any], request: Request) -> dict[str, object]:
        """Отозвать согласие(я). kind — вид; пусто/None — все."""
        from .auth import AuthUnavailable
        from .consents import CONSENT_KINDS

        user = _current_user(request)
        kind = body.get("kind")
        if kind is not None and kind not in CONSENT_KINDS:
            raise HTTPException(status_code=400, detail="Неизвестный вид согласия.")

        try:
            withdrawn = _store().withdraw_consent(user.id, kind)
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return {"withdrawn": withdrawn, "consents": _store().list_consents(user.id)}

    @app.post("/me/stage")
    def set_stage(body: dict[str, Any], request: Request) -> dict[str, object]:
        """Выбор человека: архив / выпуск / возврат в активный (ТЗ §6/§8).

        Возврат в «активный» возможен из любого состояния одним действием.
        """
        from .auth import AuthError, AuthUnavailable

        user = _current_user(request)
        stage = body.get("stage")
        # Человек управляет только выбором; авто-стадии (sparse/sleeping) не выставляются вручную.
        if stage not in ("active", "archived", "graduated", "registered"):
            raise HTTPException(
                status_code=400, detail="stage: 'active' | 'archived' | 'graduated' | 'registered'."
            )
        mapped = "registered" if stage == "active" else stage
        try:
            _store().set_account_stage(user.id, mapped)
            _store().touch_activity(user.id)
        except AuthError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return {"stage": _store().account_stage(user.id, activated=_is_activated(user.id))}

    @app.post("/me/phone")
    def update_phone(body: dict[str, Any], request: Request) -> dict[str, object]:
        from .auth import AuthError, AuthUnavailable, PhoneAlreadyUsed

        user = _current_user(request)
        phone = body.get("phone")
        if not isinstance(phone, str) or not phone.strip():
            raise HTTPException(status_code=400, detail="Укажите номер телефона.")
        try:
            updated = _store().set_phone(user.id, phone)
        except PhoneAlreadyUsed as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except AuthError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        payload = updated.as_dict()
        payload["linked_providers"] = _store().list_identities(updated.id)
        return {"user": payload}

    @app.post("/me/email")
    def update_email(body: dict[str, Any], request: Request) -> dict[str, object]:
        from .auth import AuthError, AuthUnavailable, EmailAlreadyUsed

        user = _current_user(request)
        email = body.get("email")
        if not isinstance(email, str) or not email.strip():
            raise HTTPException(status_code=400, detail="Укажите email.")
        try:
            updated = _store().set_email(user.id, email)
        except EmailAlreadyUsed as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except AuthError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        from .email import EmailUnavailable, activation_url, send_activation_email

        email_sent = True
        email_detail = ""
        manual_url = ""
        try:
            token = _store().create_email_activation(updated.id)
            try:
                send_activation_email(updated.email, token)
            except EmailUnavailable as exc:
                email_sent = False
                email_detail = str(exc)
                manual_url = activation_url(token)
        except AuthUnavailable as exc:
            email_sent = False
            email_detail = str(exc)
        payload = updated.as_dict()
        payload["linked_providers"] = _store().list_identities(updated.id)
        return {
            "user": payload,
            "email_sent": email_sent,
            "email_detail": email_detail,
            "activation_url": manual_url,
        }

    @app.get("/me/identities")
    def list_identities(request: Request) -> dict[str, object]:
        user = _current_user(request)
        return {"providers": _store().list_identities(user.id)}

    @app.get("/me/portraits")
    def list_portraits(request: Request) -> dict[str, object]:
        user = _current_user(request)
        return {"items": [summary.as_dict() for summary in _library().list(user.id)]}

    @app.post("/me/portraits", status_code=201)
    def save_portrait(body: SavePortraitRequest, request: Request) -> dict[str, object]:
        user = _current_user(request)
        if not body.consent:
            raise HTTPException(
                status_code=400, detail="Для хранения портрета в кабинете нужно согласие."
            )
        subject = body.portrait.get("subject") if isinstance(body.portrait, dict) else None
        subject_birth = subject.get("birth_date") if isinstance(subject, dict) else None
        if _is_minor(subject_birth):
            raise HTTPException(
                status_code=400,
                detail="Несовершеннолетних не принимаем: нужно подтвердить 18+ и согласие.",
            )
        plan = _effective_plan(request)
        library = _library()
        from .ai import valid_stored_summary
        from .auth import user_entitlement
        from .library import PortraitLimitError

        stored = _with_plan(dict(body.portrait), plan)
        # The conclusion and its fingerprint are server-owned. Drop anything the
        # client sent, then carry over the saved conclusion only if the new
        # portrait data is still the one it was generated from.
        stored.pop("ai_summary", None)
        stored.pop("ai_summary_key", None)
        portrait_data = stored.get("portrait")
        if isinstance(portrait_data, dict) and body.replace_id:
            previous = library.get(user.id, body.replace_id)
            if previous is not None:
                reused = valid_stored_summary(portrait_data, previous)
                if reused is not None:
                    stored["ai_summary"] = reused
                    stored["ai_summary_key"] = previous["ai_summary_key"]
        order = dict(stored.get("order") or {})
        order.setdefault("created_at", datetime.now(UTC).isoformat())
        stored["order"] = order

        try:
            if body.replace_id:
                summary = library.replace(user.id, body.replace_id, stored)
                if summary is None:
                    raise HTTPException(status_code=404, detail="Портрет не найден.")
            else:
                summary = library.save(
                    user.id, stored, allow_multiple=user_entitlement(user) == "extended"
                )
        except PortraitLimitError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(status_code=413, detail=str(exc)) from exc
        return {"portrait": summary.as_dict()}

    @app.get("/me/portraits/{portrait_id}")
    def read_portrait(portrait_id: str, request: Request) -> JSONResponse:
        user = _current_user(request)
        payload = _library().get(user.id, portrait_id)
        if payload is None:
            raise HTTPException(status_code=404, detail="Портрет не найден.")
        plan = _effective_plan(request)
        # Старые записи могли потерять общий вывод при пересчёте: подложим
        # готовый текст, чтобы открытие портрета не запускало модель заново.
        if plan != "free" and not payload.get("ai_summary"):
            from .ai import cached_summary_for

            portrait = payload.get("portrait")
            if isinstance(portrait, dict):
                summary = cached_summary_for(portrait)
                if summary is not None:
                    payload = {**payload, "ai_summary": summary}
        payload = _with_plan(payload, plan)
        if isinstance(payload.get("portrait"), dict):
            restore_practices(payload["portrait"])
        return JSONResponse(
            payload,
            headers={"Cache-Control": "no-store"},
        )

    @app.get("/example/portrait", include_in_schema=False)
    def example_portrait() -> JSONResponse:
        """Открыть пример портрета без входа: только аккаунт из HD_EXAMPLE_EMAIL."""
        email = os.getenv("HD_EXAMPLE_EMAIL", "markazhusin@gmail.com").strip()
        user = _store().find_user_by_email(email) if email else None
        if user is None:
            raise HTTPException(status_code=404, detail="Пример портрета не настроен.")
        library = _library()
        items = library.list(user.id)
        if not items:
            raise HTTPException(status_code=404, detail="В примере пока нет портрета.")
        payload = library.get(user.id, items[0].id)
        if payload is None:
            raise HTTPException(status_code=404, detail="В примере пока нет портрета.")
        # Содержимое то же, что видит владелец в кабинете; аккаунт зашит на
        # сервере, поэтому этот маршрут не открывает чужие портреты.
        return JSONResponse(payload, headers={"Cache-Control": "public, max-age=60"})

    @app.get("/me/portraits/{portrait_id}/pdf")
    def portrait_pdf(portrait_id: str, request: Request) -> Response:
        user = _current_user(request)
        payload = _library().get(user.id, portrait_id)
        if payload is None:
            raise HTTPException(status_code=404, detail="Портрет не найден.")
        from .pdf import build_portrait_pdf

        plan = _effective_plan(request)
        document_payload = _with_plan(payload, plan)
        # Новые портреты хранят общий вывод вместе с данными. Для старых записей
        # подложим готовый текст из файлового кэша, чтобы PDF совпадал с
        # кабинетом и не делал новый запрос к модели при скачивании.
        if plan != "free" and not document_payload.get("ai_summary"):
            from .ai import cached_ai_summary, cached_summary_for

            portrait = document_payload.get("portrait")
            if isinstance(portrait, dict):
                summary = cached_ai_summary(portrait) or cached_summary_for(portrait)
                if summary is not None:
                    document_payload["ai_summary"] = summary
        try:
            document = build_portrait_pdf(document_payload)
        except RuntimeError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return Response(
            content=document,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f'attachment; filename="forma-portrait-{portrait_id}.pdf"',
                "Cache-Control": "no-store",
            },
        )

    @app.delete("/me/portraits/{portrait_id}", status_code=204)
    def delete_portrait(portrait_id: str, request: Request) -> Response:
        user = _current_user(request)
        if not _library().delete(user.id, portrait_id):
            raise HTTPException(status_code=404, detail="Портрет не найден.")
        return Response(status_code=204)

    @app.post("/me/reflection")
    def reflection(
        body: ReflectionRequest, request: Request, response: Response
    ) -> dict[str, object]:
        _current_user(request)
        response.headers["Cache-Control"] = "no-store"
        return respond(body)

    @app.post("/me/suggestions")
    def suggest_steps(body: ThoughtRequest, request: Request) -> dict[str, object]:
        """Шаги под записью в рабочем пространстве: ответ, а не диалог."""
        from .suggest import build_suggestions

        user = _current_user(request)
        library = _library()
        portrait: dict[str, object] | None = None
        # Портрет уже сохранён с учётом тарифа: бесплатный аккаунт не отдаёт
        # платные разделы ни в интерфейс, ни в контекст предложений.
        summaries = library.list(user.id)
        if summaries:
            portrait = library.get(user.id, summaries[0].id)
        items = [item.as_dict() for item in _board().list(user.id)]
        suggestions = build_suggestions(body.text, portrait, items)
        # Research Core: честно помечаем источники; символическое не смешивается с наукой.
        from .research_core import PRINCIPLES, RESEARCH_CORE_VERSION, SYMBOLIC

        suggestions["research_core"] = {
            "version": RESEARCH_CORE_VERSION,
            "sources": [m.name for m in SYMBOLIC] + ["личные записи", "правила Forma"],
            "not_a_label": True,
            "principles": list(PRINCIPLES),
            "note": (
                "Предложения, не утверждения о личности. Класс B символичен; "
                "психометрика класса A не подключена. Нет оснований → ничего не предлагается."
            ),
        }
        return suggestions

    @app.get("/me/assessments")
    def list_assessments_endpoint(request: Request) -> dict[str, object]:
        """Все 29 методик по порядку + оценки пользователя (честно, не валидированный счёт)."""
        user = _current_user(request)
        from .assessments import (
            AssessmentUnavailable,
            assessment_template,
            get_assessment_store,
            ordered_methods,
        )

        methods = ordered_methods()
        try:
            saved = get_assessment_store().list(user.id)
        except AssessmentUnavailable:
            saved = []
        return {
            "order": [m["id"] for m in methods],
            "methods": [assessment_template(str(m["id"])) for m in methods],
            "saved": saved,
            "scoring_note": (
                "Класс B символичен; класс A — сбор+самоотчёт+недиагностическая гипотеза; "
                "НЕ валидированный подсчёт; instrument=None; license unverified."
            ),
        }

    @app.post("/me/assessments/{method_id}")
    def submit_assessment_endpoint(
        method_id: str, body: dict[str, Any], request: Request
    ) -> dict[str, object]:
        """Сохранить ответы/самоотчёт по методике; вернуть недиагностическую гипотезу-каркас."""
        user = _current_user(request)
        from .assessments import AssessmentUnavailable, get_assessment_store

        responses = body.get("responses", {})
        if not isinstance(responses, dict):
            raise HTTPException(status_code=400, detail="responses должен быть объектом.")
        notes = body.get("notes", "")
        if not isinstance(notes, str):
            notes = ""
        try:
            store = get_assessment_store()
            saved = store.record(user.id, method_id, responses, notes)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except AssessmentUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return saved

    @app.get("/me/assessments/{method_id}")
    def get_assessment_endpoint(method_id: str, request: Request) -> dict[str, object]:
        user = _current_user(request)
        from .assessments import AssessmentUnavailable, get_assessment_store

        try:
            saved = get_assessment_store().get(user.id, method_id)
        except AssessmentUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        if saved is None:
            raise HTTPException(status_code=404, detail="Нет оценки по этой методике.")
        return saved

    @app.delete("/me/assessments/{method_id}", status_code=204)
    def delete_assessment_endpoint(method_id: str, request: Request) -> Response:
        user = _current_user(request)
        from .assessments import AssessmentUnavailable, get_assessment_store

        try:
            get_assessment_store().delete(user.id, method_id)
        except AssessmentUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return Response(status_code=204)

    @app.get("/me/axes")
    def axes_endpoint(request: Request) -> dict[str, object]:
        """Forma v2: пять осей, три голоса раздельно, без общего показателя."""
        user = _current_user(request)
        from .axes import AxesUnavailable
        from .axes import evaluate as evaluate_axes
        from .board import BoardUnavailable
        from .library import LibraryUnavailable

        sources = {"test": "none", "portrait": "none", "experience": "ok"}

        test_payload = None
        try:
            from .assessments import AssessmentUnavailable, get_assessment_store

            saved = get_assessment_store().get(user.id, "big_five_ocean")
        except AssessmentUnavailable:
            sources["test"] = "unavailable"
            saved = None
        if saved:
            responses = saved.get("responses")
            answers: dict[str, int] = {}
            if isinstance(responses, dict):
                answers = {
                    key: value
                    for key, value in responses.items()
                    if isinstance(key, str)
                    and isinstance(value, int)
                    and not isinstance(value, bool)
                    and 1 <= value <= 5
                }
            if answers:
                test_payload = {"answers": answers}
                sources["test"] = "ok"
            else:
                sources["test"] = "invalid"

        portrait_payload = None
        try:
            summaries = _library().list(user.id)
            if summaries:
                portrait_payload = _library().get(user.id, summaries[0].id)
                sources["portrait"] = "ok" if portrait_payload else "none"
        except (HTTPException, LibraryUnavailable):
            sources["portrait"] = "unavailable"

        cards: list[dict[str, object]] = []
        try:
            items = [item.as_dict() for item in _board().list(user.id)]
            cards = [
                {
                    "kind": item.get("kind"),
                    "axis": item.get("axis"),
                    "pole": item.get("pole"),
                    "outcome": item.get("outcome"),
                }
                for item in items
            ]
        except (HTTPException, BoardUnavailable):
            sources["experience"] = "unavailable"

        try:
            result = evaluate_axes(
                {"test": test_payload, "portrait": portrait_payload, "cards": cards}
            )
        except AxesUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        result["sources"] = sources
        return result

    @app.get("/me/research-core")
    def research_core_endpoint(request: Request) -> dict[str, object]:
        """Forma Research Core: Knowledge Base + честные ограничения (Фаза 1)."""
        _current_user(request)
        from .research_core import research_core_info

        return research_core_info()

    @app.get("/me/context")
    def forma_context_endpoint(request: Request) -> dict[str, object]:
        """Forma Context: релевантные слои личного контекста (без бесконтрольного доступа)."""
        user = _current_user(request)
        store = _store()
        try:
            items = [item.as_dict() for item in _board().list(user.id)]
        except Exception:  # noqa: BLE001 - контекст не ломает запрос
            items = []
        active = [i for i in items if i.get("status") != "done"]
        archived = [
            i for i in items if i.get("card_state") == "archive" or i.get("status") == "done"
        ]
        portrait = None
        try:
            summaries = _library().list(user.id)
            if summaries:
                portrait = _library().get(user.id, summaries[0].id)
        except Exception:  # noqa: BLE001 - контекст не ломает запрос
            portrait = None
        subject = (portrait or {}).get("subject", {}) if isinstance(portrait, dict) else {}
        systems = [
            k
            for k in ("numerology", "astrology", "design")
            if isinstance(portrait, dict) and portrait.get(k)
        ]
        intentions = [
            i.get("title")
            for i in items
            if i.get("direction") or i.get("kind") in ("goal", "plan")  # type: ignore[comparison-overlap]
        ][:50]
        experience = [
            {
                "kind": i.get("kind"),
                "title": i.get("title"),
                "outcome": i.get("outcome"),
                "conclusion": i.get("note"),
            }
            for i in items
            if i.get("kind") in ("thought", "result") or i.get("outcome")
        ][:50]
        return {
            "context_layers": [
                "identity",
                "portrait",
                "psychology",
                "intentions",
                "experience",
                "lifecycle",
            ],
            "identity": {
                "name": (subject or {}).get("name"),
                "age_category": "18+",  # минимум 18+ (Фаза 0); не используется для диагнозов
                "stage": store.account_stage(user.id, activated=_is_activated(user.id)),
            },
            "portrait": {"systems": systems, "subject": subject},
            "psychology": {
                "implemented": True,
                "note": (
                    "Оси v2: тест, символика и опыт показываются раздельно; "
                    "общего показателя нет. Символика — не измерение."
                ),
            },
            "intentions": [x for x in intentions if x][:50],
            "experience": experience,
            "lifecycle": {
                "active": len(active),
                "archived": len(archived),
                "total": len(items),
                "activated": _is_activated(user.id),
            },
            "privacy": {
                "connections_sharing": "none_by_default",
                "personal_not_shared": True,
                "symbolic_not_scientific": True,
            },
        }

    @app.get("/me/board")
    def list_board(request: Request) -> dict[str, object]:
        user = _current_user(request)
        return {"items": [item.as_dict() for item in _board().list(user.id)]}

    @app.post("/me/board", status_code=201)
    def create_board_item(body: BoardItemRequest, request: Request) -> dict[str, object]:
        user = _current_user(request)
        board = _board()
        try:
            item = board.create(user.id, body.model_dump())
        except ValueError as exc:
            raise HTTPException(status_code=413, detail=str(exc)) from exc
        return {"item": item.as_dict()}

    @app.patch("/me/board/{item_id}")
    def update_board_item(
        item_id: str, body: BoardItemPatch, request: Request
    ) -> dict[str, object]:
        user = _current_user(request)
        patch = body.model_dump(exclude_unset=True)
        if not patch:
            raise HTTPException(status_code=400, detail="Нет изменений для сохранения.")
        if patch.get("parent_id") == item_id:
            raise HTTPException(status_code=400, detail="Карточка не может быть вложена в себя.")
        parent_id = patch.get("parent_id")
        board = _board()
        if parent_id and board.get(user.id, parent_id) is None:
            raise HTTPException(status_code=404, detail="Родительская карточка не найдена.")
        item = board.update(user.id, item_id, patch)
        if item is None:
            raise HTTPException(status_code=404, detail="Карточка не найдена.")
        return {"item": item.as_dict()}

    @app.delete("/me/board/{item_id}", status_code=204)
    def delete_board_item(item_id: str, request: Request) -> Response:
        user = _current_user(request)
        if not _board().delete(user.id, item_id):
            raise HTTPException(status_code=404, detail="Карточка не найдена.")
        return Response(status_code=204)

    @app.get("/me/export")
    def export_account(request: Request) -> JSONResponse:
        """Выгрузить все данные пользователя одним JSON."""
        user = _current_user(request)
        store = _library()
        auth = _store()
        items = []
        for summary in store.list(user.id):
            portrait = store.get(user.id, summary.id)
            # Экспорт своих данных — всегда полный и бесплатный (ТЗ §5/§9): без обрезки тарифом.
            items.append({"meta": summary.as_dict(), "portrait": portrait})
        board = [item.as_dict() for item in _board().list(user.id)]
        payload = {
            "format": "forma-data-v1",
            "exported_at": datetime.now(UTC).isoformat(),
            "user": user.as_dict(),
            "consents": auth.list_consents(user.id),
            "identities": auth.list_identities(user.id),
            "passkeys": [
                {k: v for k, v in pk.items() if k != "public_key"}
                for pk in auth.list_passkeys(user.id)
            ],
            "portraits": items,
            "board": board,
        }
        return JSONResponse(
            payload,
            headers={
                "Content-Disposition": 'attachment; filename="forma-data.json"',
                "Cache-Control": "no-store",
            },
        )

    @app.delete("/me", status_code=204)
    def delete_account(request: Request) -> Response:
        """Удалить аккаунт, сессии и все сохранённые портреты."""
        user = _current_user(request)
        from .library import LibraryUnavailable, get_library

        try:
            get_library().delete_all(user.id)
        except LibraryUnavailable:
            pass
        from .board import BoardUnavailable, get_board_store

        try:
            get_board_store().delete_all(user.id)
        except BoardUnavailable:
            pass
        from .assessments import AssessmentUnavailable, get_assessment_store

        try:
            get_assessment_store().delete_all(user.id)
        except AssessmentUnavailable:
            pass
        _store().delete_user(user.id)
        response = Response(status_code=204)
        response.delete_cookie(
            key="forma_session",
            path="/",
            domain=_cookie_domain(),
            secure=production,
            httponly=True,
            samesite="lax",
        )
        return response

    @app.get("/staff/me")
    def staff_me(request: Request) -> dict[str, object]:
        """Role for the current session; accessible to everyone for invite redemption."""
        from .auth import is_staff

        user = _current_user(request)
        current = _store().get_user_by_id(user.id) or user
        return {"user": current.as_dict(), "is_staff": is_staff(current)}

    @app.post("/staff/invites/redeem")
    def redeem_staff_invite(body: StaffActionRequest, request: Request) -> dict[str, object]:
        from .auth import AuthError, AuthUnavailable

        user = _current_user(request)
        try:
            updated = _store().redeem_invite(body.code or "", user.id)
        except AuthError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        payload = updated.as_dict()
        payload["linked_providers"] = _store().list_identities(updated.id)
        return {"user": payload}

    @app.get("/staff/overview")
    def staff_overview(request: Request) -> dict[str, object]:
        from .auth import AuthUnavailable

        _require_staff(request)
        store = _store()
        try:
            return {
                "unlimited": store.list_unlimited(),
                "staff": [item.as_dict() for item in store.list_staff()],
                "free_unlimited": [item.as_dict() for item in store.list_free_unlimited()],
                "invites": store.list_invites(),
                "users": [item.as_dict() for item in store.list_users()],
            }
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    @app.post("/staff/unlimited")
    def add_unlimited(body: StaffActionRequest, request: Request) -> dict[str, object]:
        from .auth import AuthError, AuthUnavailable

        actor = _require_staff(request)
        try:
            identifier = _store().add_unlimited(body.identifier or "", actor.id)
            items = _store().list_unlimited()
        except AuthError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return {"identifier": identifier, "items": items}

    @app.post("/staff/unlimited/remove")
    def remove_unlimited(body: StaffActionRequest, request: Request) -> dict[str, object]:
        from .auth import AuthError, AuthUnavailable

        _require_staff(request)
        try:
            removed = _store().remove_unlimited(body.identifier or "")
            items = _store().list_unlimited()
        except AuthError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return {"removed": removed, "items": items}

    @app.post("/staff/roles")
    def grant_free_unlimited(body: StaffActionRequest, request: Request) -> dict[str, object]:
        """Выдать Free Unlimited; роль суперпользователя здесь не выдаётся."""
        from .auth import ROLE_FREE_UNLIMITED, AuthError, AuthUnavailable

        _require_staff(request)
        try:
            target = _store().find_user(body.identifier or "")
            if target is None:
                raise HTTPException(status_code=404, detail="Аккаунт не найден.")
            updated = _store().set_role(target.id, ROLE_FREE_UNLIMITED)
        except AuthError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return {"user": updated.as_dict()}

    @app.post("/staff/invites")
    def create_staff_invite(body: StaffActionRequest, request: Request) -> dict[str, object]:
        from .auth import AuthError, AuthUnavailable
        from .email import invite_url

        actor = _require_staff(request)
        try:
            code, invite = _store().create_invite(
                body.target or body.email or body.identifier or "", actor.id
            )
        except AuthError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return {"code": code, "url": invite_url(code), "invite": invite}

    @app.post("/staff/invites/send")
    def send_staff_invite(body: StaffActionRequest, request: Request) -> dict[str, object]:
        from .auth import AuthError, AuthUnavailable
        from .email import EmailUnavailable, invite_url
        from .email import send_staff_invite as deliver

        actor = _require_staff(request)
        try:
            code, invite = _store().create_invite(
                body.email or body.target or body.identifier or "", actor.id
            )
        except AuthError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except AuthUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        url = invite_url(code)
        sent = True
        detail = ""
        try:
            deliver(str(invite["target"]), code)
        except EmailUnavailable as exc:
            sent = False
            detail = str(exc)
        return {"code": code, "url": url, "sent": sent, "detail": detail, "invite": invite}

    @app.get("/places")
    def places(q: str = Query(default="", max_length=120)) -> list[dict[str, str | float]]:
        """Search places using a server-side geocoder; never expose its API key."""
        if len(q.strip()) < 3:
            return []
        from .geocoding import GeocodingUnavailable, get_geocoder

        try:
            return [
                {
                    "label": place.label,
                    "lat": place.lat,
                    "lon": place.lon,
                    "tz_id": place.tz_id,
                    "place_id": place.place_id,
                    "kind": place.kind,
                }
                for place in get_geocoder().search(q)
            ]
        except GeocodingUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    @app.post("/charts/saved", status_code=201)
    def save_chart(body: SavedChartRequest) -> dict[str, str]:
        """Persist an encrypted result only after the user's explicit consent."""
        if not body.consent:
            raise HTTPException(status_code=400, detail="Для сохранения нужно отдельное согласие.")
        if len(body.chart) > 32 or not 1 <= len(body.consent_version) <= 40:
            raise HTTPException(status_code=422, detail="Некорректный результат карты.")
        from .storage import StorageUnavailable, get_store

        try:
            return get_store().create({"chart": body.chart}, body.consent_version)
        except StorageUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    def authorize_saved_chart(chart_id: str, request: Request) -> str:
        from .storage import StorageUnavailable, get_store

        header = request.headers.get("authorization", "")
        scheme, _, token = header.partition(" ")
        if scheme.lower() != "bearer" or not token or len(token) > 128:
            raise HTTPException(status_code=401, detail="Нужен access token карты.")
        try:
            saved = get_store().get(chart_id, token)
        except StorageUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        if saved is None:
            raise HTTPException(status_code=404, detail="Карта не найдена или срок доступа истёк.")
        return token

    @app.get("/charts/saved/{chart_id}/export")
    def export_saved_chart(chart_id: str, request: Request) -> JSONResponse:
        """Export a user's saved chart as a downloadable JSON file."""
        token = authorize_saved_chart(chart_id, request)
        from .storage import get_store

        payload = get_store().get(chart_id, token)
        assert payload is not None
        return JSONResponse(
            payload,
            headers={
                "Content-Disposition": f'attachment; filename="human-design-{chart_id}.json"',
                "Cache-Control": "no-store",
            },
        )

    @app.get("/charts/saved/{chart_id}/interpretation")
    def saved_chart_interpretation(chart_id: str, request: Request) -> JSONResponse:
        """Rebuild the full reading for a saved chart; the chart itself is unchanged."""
        token = authorize_saved_chart(chart_id, request)
        from .storage import get_store

        payload = get_store().get(chart_id, token)
        if payload is None:
            raise HTTPException(status_code=404, detail="Карта не найдена или срок доступа истёк.")
        chart = payload.get("chart") if isinstance(payload, dict) else None
        if not isinstance(chart, dict):
            raise HTTPException(status_code=404, detail="Карта не найдена.")
        return JSONResponse(
            {"reading": build_interpretation(chart)},
            headers={"Cache-Control": "no-store"},
        )

    @app.delete("/charts/saved/{chart_id}", status_code=204)
    def delete_saved_chart(chart_id: str, request: Request) -> Response:
        """Permanently delete one saved chart using its private access token."""
        token = authorize_saved_chart(chart_id, request)
        from .storage import StorageUnavailable, get_store

        try:
            if not get_store().delete(chart_id, token):
                raise HTTPException(status_code=404, detail="Карта не найдена.")
        except StorageUnavailable as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc
        return Response(status_code=204)

    return app


app = create_app()
