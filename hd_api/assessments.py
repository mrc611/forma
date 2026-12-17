"""Оценка по методикам Research Core — честный ordered-adapter.

Покрывает все методики по порядку (`METHOD_ORDER`, 29 шт.).

ЧЕСТНО:
- Класс B (астрология/нумерология/Human Design) реально считается в `hd_core`.
- Класс A: собираем ответы/самоотчёт + контекст + недиагностическую гипотезу-каркас.
  **НЕ** выдумываем валидированный инструмент, ключи подсчёта, RU-версию, лицензию,
  психометрию. `scoring_status="not_validated"`, `instrument=None`.
- Это «работающий каркас оценки», не «валидированная оценка по всем методикам».
"""

from __future__ import annotations

import json
import os
import sqlite3
import threading
from datetime import UTC, datetime
from pathlib import Path

from cryptography.fernet import Fernet

from .research_core import ALL_METHODS, CLASS_SYMBOLIC, Method

SCORING_VALIDATED = "validated"
SCORING_SYMBOLIC = "symbolic"
SCORING_NOT_VALIDATED = "not_validated"

MAX_RESPONSES_BYTES = 64 * 1024


def _now() -> str:
    return datetime.now(UTC).isoformat()


# Порядок = порядок регистрации в research_core (29 методик).
METHOD_ORDER: tuple[str, ...] = tuple(m.id for m in ALL_METHODS)


def ordered_methods() -> list[dict[str, object]]:
    """Все 29 методик по порядку."""
    return [m.as_dict() for m in ALL_METHODS]


def assessment_template(method_id: str) -> dict[str, object] | None:
    """Шаблон сбора данных для методики + честные ограничения."""
    m = _method(method_id)
    if m is None:
        return None
    is_symbolic = m.klass == CLASS_SYMBOLIC
    is_open_scored = method_id in ("big_five_ocean", "riasec_holland")
    scoring_status = (
        SCORING_SYMBOLIC
        if is_symbolic
        else "open_source_validated"
        if is_open_scored
        else SCORING_NOT_VALIDATED
    )
    out = {
        "method": m.as_dict(),
        "scoring_status": scoring_status,
        "instrument": m.instrument,
        "requires": m.data_requirements,
        "adapter_steps": [
            "collect_data",
            "ask_or_test",
            "calculate",
            "interpret",
            "generate_hypotheses",
            "create_cards",
        ],
        "honesty": (
            "Класс B: символическая интерпретация, не наука."
            if is_symbolic
            else "Класс A: сбор + самоотчёт + недиагностическая гипотеза; "
            "НЕ валидированный подсчёт; нужен проверенный инструмент + лицензия."
            if not is_open_scored
            else "Класс A: открытый public-domain инструмент; реальный подсчёт; "
            "RU-валидация не верифицирована; не диагноз."
        ),
    }
    if is_open_scored:
        if method_id == "riasec_holland":
            from .instruments.orvis import questionnaire
        else:
            from .instruments.mini_ipip import questionnaire

        out["questionnaire"] = questionnaire()
    return out


def _method(method_id: str) -> Method | None:
    for m in ALL_METHODS:
        if m.id == method_id:
            return m
    return None


def hypothesis_from_assessment(
    method_id: str, responses: dict, notes: str = ""
) -> dict[str, object]:
    """Недиагностическая гипотеза-каркас из собственных данных (не ярлык, не факт)."""
    m = _method(method_id)
    if m is None:
        raise ValueError(f"unknown method {method_id}")
    hint = (m.hypothesis_scope or m.measures or "").strip()
    instrument_result = None
    if m.id == "big_five_ocean" and isinstance(responses, dict):
        from .instruments.mini_ipip import score as mini_ipip_score

        instrument_result = mini_ipip_score(responses)
        scoring_status = "open_source_validated"
    elif m.id == "riasec_holland" and isinstance(responses, dict):
        from .instruments.orvis import score as orvis_score

        instrument_result = orvis_score(responses)
        scoring_status = "open_source_validated"
    else:
        scoring_status = SCORING_SYMBOLIC if m.klass == CLASS_SYMBOLIC else SCORING_NOT_VALIDATED
    return {
        "method": m.id,
        "class": m.klass,
        "scientific_status": m.scientific_status,
        "scoring_status": scoring_status,
        "instrument_result": instrument_result,
        "source": m.name + " + собственные данные пользователя",
        "basis": "Самоотчёт/данные + методика; основание требует проверки; нет вывода о личности.",
        "condition": "Когда [условие, уточнить]",
        "observable_behavior": hint or "[наблюдаемое поведение, уточнить]",
        "formula": "Когда [условие], возможно, [наблюдаемое поведение]. "
        "Проверим через [эксперимент].",
        "experiment": "Небольшой эксперимент с отметкой; сравнить с предыдущим опытом.",
        "not_a_label": True,
        "note": "Предложение, не установленный факт. Пользователь может исправить/удалить.",
        "responses_received": bool(responses),
        "user_notes": notes[:400] if notes else "",
    }


class AssessmentUnavailable(Exception):
    pass


class AssessmentStore:
    """Шифрованное хранение ответов оценки (SQLite + Fernet)."""

    def __init__(self, path: str | os.PathLike[str], key: str) -> None:
        self.path = Path(path)
        self.cipher = Fernet(key.encode() if isinstance(key, str) else key)
        self._lock = threading.RLock()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self._connect() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS assessments (
                    user_id TEXT NOT NULL,
                    method_id TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    encrypted_payload BLOB NOT NULL,
                    PRIMARY KEY (user_id, method_id)
                )
                """
            )

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.path)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys=ON")
        conn.execute("PRAGMA secure_delete=ON")
        return conn

    def record(self, user_id: str, method_id: str, responses: dict, notes: str = "") -> dict:
        if _method(method_id) is None:
            raise ValueError(f"unknown method {method_id}")
        payload = json.dumps({"responses": responses, "notes": notes}, ensure_ascii=False)
        if len(payload.encode()) > MAX_RESPONSES_BYTES:
            raise ValueError("responses too large")
        blob = self.cipher.encrypt(payload.encode())
        now = _now()
        with self._lock, self._connect() as conn:
            conn.execute(
                "INSERT INTO assessments "
                "(user_id, method_id, created_at, updated_at, encrypted_payload) "
                "VALUES (?, ?, ?, ?, ?) "
                "ON CONFLICT(user_id, method_id) DO UPDATE SET updated_at=excluded.updated_at, "
                "encrypted_payload=excluded.encrypted_payload",
                (user_id, method_id, now, now, blob),
            )
        return self.get(user_id, method_id) or {}

    def get(self, user_id: str, method_id: str) -> dict | None:
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM assessments WHERE user_id = ? AND method_id = ?",
                (user_id, method_id),
            ).fetchone()
        if row is None:
            return None
        data = json.loads(self.cipher.decrypt(row["encrypted_payload"]).decode())
        return {
            "method_id": method_id,
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
            "responses": data.get("responses", {}),
            "notes": data.get("notes", ""),
            "assessment": hypothesis_from_assessment(
                method_id, data.get("responses", {}), data.get("notes", "")
            ),
        }

    def list(self, user_id: str) -> list[dict]:
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT method_id FROM assessments WHERE user_id = ? ORDER BY method_id",
                (user_id,),
            ).fetchall()
        return [
            self.get(user_id, r["method_id"]) for r in rows if self.get(user_id, r["method_id"])
        ]

    def delete(self, user_id: str, method_id: str) -> bool:
        with self._lock, self._connect() as conn:
            cur = conn.execute(
                "DELETE FROM assessments WHERE user_id = ? AND method_id = ?", (user_id, method_id)
            )
            return cur.rowcount == 1

    def delete_all(self, user_id: str) -> None:
        with self._lock, self._connect() as conn:
            conn.execute("DELETE FROM assessments WHERE user_id = ?", (user_id,))


def get_assessment_store() -> AssessmentStore:
    key = os.getenv("HD_DATA_ENCRYPTION_KEY", "")
    if not key:
        raise AssessmentUnavailable("Оценки требуют HD_DATA_ENCRYPTION_KEY и HD_DATABASE_PATH.")
    path = os.getenv("HD_DATABASE_PATH") or "./data/library.sqlite3"
    return AssessmentStore(path, key)
