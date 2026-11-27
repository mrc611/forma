"""Модель блока контента и общий словарь тегов (раздел 5.15 ТЗ).

Блок — единица текста, из которой собирается единый портрет. Каждый блок
принадлежит одной системе, имеет 1–3 тега из закрытого словаря и четыре поля:
суть, сильная сторона, зона роста и эксперимент на неделю.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

CONTENT_VERSION = "1.1.0"

System = Literal["numerology", "astrology", "design"]

SYSTEM_ORDER: tuple[System, ...] = ("numerology", "astrology", "design")

SYSTEM_LABELS_RU: dict[System, str] = {
    "numerology": "нумерология",
    "astrology": "астрология",
    "design": "Human Design",
}

# Словарь открыт для приложения А: базовые темы остались первыми, далее —
# уточняющие теги ворот и каналов. Вес темы считается по пересечению тегов,
# поэтому новые теги не меняют уже собранные портреты.
TAG_VOCABULARY: tuple[str, ...] = (
    "инициатива",
    "независимость",
    "сотрудничество",
    "чувствительность",
    "творчество",
    "структура",
    "перемены",
    "забота",
    "анализ",
    "достижения",
    "идеализм",
    "интуиция",
    "эмоциональность",
    "воля",
    "общение",
    "ожидание",
    "свобода",
    "устойчивость",
    "любопытство",
    "интенсивность",
    "направление",
    "мастерство",
    "оригинальность",
    "память",
    "осмысление",
    "смелость",
    "открытость",
    "опыт",
    "желание",
    "воображение",
    "принципы",
    "ресурсы",
    "организация",
    "улучшение",
    "действие",
    "убеждение",
    "распознавание",
    "потребности",
    "смысл",
    "настойчивость",
    "циклы",
    "развитие",
    "эмоции",
    "настроение",
    "чувства",
    "амбиции",
    "договорённости",
    "взаимность",
    "энергия",
)


@dataclass(frozen=True)
class ContentBlock:
    """Один блок текста с системой-источником и тегами."""

    key: str
    system: System
    tags: tuple[str, ...]
    summary: str
    strength: str
    growth: str
    experiment: str
    title: str = ""

    def __post_init__(self) -> None:
        if not 1 <= len(self.tags) <= 3:
            raise ValueError(f"{self.key}: нужно 1–3 тега, получено {len(self.tags)}")
        unknown = set(self.tags).difference(TAG_VOCABULARY)
        if unknown:
            raise ValueError(f"{self.key}: теги вне словаря: {sorted(unknown)}")
        for field_name in ("summary", "strength", "growth", "experiment"):
            if not getattr(self, field_name).strip():
                raise ValueError(f"{self.key}: поле {field_name} пустое")
