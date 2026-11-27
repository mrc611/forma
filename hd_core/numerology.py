"""Пифагорейская нумерология по разделу 5.12 технического задания.

Модуль чистый: одинаковый вход даёт одинаковый выход, нет сети, часовых
поясов и побочных эффектов. Имя считается только в переданном написании,
а результат всегда сообщает, какое написание и какая таблица использованы.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import Literal

NUMEROLOGY_VERSION = "1.0.0"

MASTER_NUMBERS = frozenset({11, 22})
MASTER_NUMBER_33 = 33

Script = Literal["cyrillic", "latin", "mixed"]

# Кириллица из ТЗ: буквы, которых нет в таблице (Ё, Ъ, Ь), обрабатываются флагами.
RU_LETTER_VALUES: dict[str, int] = {
    "А": 1,
    "Б": 2,
    "В": 3,
    "Г": 4,
    "Д": 5,
    "Е": 6,
    "Ж": 8,
    "З": 9,
    "И": 1,
    "Й": 2,
    "К": 3,
    "Л": 4,
    "М": 5,
    "Н": 6,
    "О": 7,
    "П": 8,
    "Р": 9,
    "С": 1,
    "Т": 2,
    "У": 3,
    "Ф": 4,
    "Х": 5,
    "Ц": 6,
    "Ч": 7,
    "Ш": 8,
    "Щ": 9,
    "Ы": 2,
    "Э": 4,
    "Ю": 5,
    "Я": 6,
}

LATIN_LETTER_VALUES: dict[str, int] = {
    "A": 1,
    "B": 2,
    "C": 3,
    "D": 4,
    "E": 5,
    "F": 6,
    "G": 7,
    "H": 8,
    "I": 9,
    "J": 1,
    "K": 2,
    "L": 3,
    "M": 4,
    "N": 5,
    "O": 6,
    "P": 7,
    "Q": 8,
    "R": 9,
    "S": 1,
    "T": 2,
    "U": 3,
    "V": 4,
    "W": 5,
    "X": 6,
    "Y": 7,
    "Z": 8,
}

RU_VOWELS = frozenset("АЕИОУЫЭЮЯ")
LATIN_VOWELS = frozenset("AEIOU")

SCRIPT_LABELS: dict[Script, str] = {
    "cyrillic": "кириллица",
    "latin": "латиница",
    "mixed": "смешанное написание",
}


class NumerologyError(ValueError):
    """Raised when numerology input cannot produce a defined number."""


@dataclass(frozen=True)
class NumerologySettings:
    """Flags that the brief defines explicitly."""

    include_33: bool = False
    yo_as_e: bool = True
    ignore_hard_soft_sign: bool = True

    def as_dict(self) -> dict[str, bool]:
        return {
            "include_33": self.include_33,
            "yo_as_e": self.yo_as_e,
            "ignore_hard_soft_sign": self.ignore_hard_soft_sign,
        }


DEFAULT_SETTINGS = NumerologySettings()


def _is_master(value: int, settings: NumerologySettings) -> bool:
    return value in MASTER_NUMBERS or (settings.include_33 and value == MASTER_NUMBER_33)


def reduce_number(value: int, settings: NumerologySettings = DEFAULT_SETTINGS) -> int:
    """Свести число до 1–9, не сводя мастер-числа 11 и 22 (и 33 по флагу)."""
    if not isinstance(value, int) or isinstance(value, bool) or value < 0:
        raise NumerologyError("Число для сведения должно быть неотрицательным целым")
    while value > 9 and not _is_master(value, settings):
        value = sum(int(digit) for digit in str(value))
    return value


def number_value(value: int, settings: NumerologySettings = DEFAULT_SETTINGS) -> dict[str, object]:
    """Полное представление числа: значение, сведённое значение и признак мастера."""
    reduced_value = reduce_number(value, settings)
    master = _is_master(reduced_value, settings)
    if master:
        # Для мастер-числа показываем и сведённое значение: 11/2, 22/4, 33/6.
        collapsed = reduce_number(sum(int(digit) for digit in str(reduced_value)), settings)
        return {
            "value": reduced_value,
            "reduced": collapsed,
            "is_master": True,
            "label": f"{reduced_value}/{collapsed}",
        }
    return {
        "value": reduced_value,
        "reduced": reduced_value,
        "is_master": False,
        "label": str(reduced_value),
    }


def detect_script(name: str) -> Script:
    """Определить, записано ли имя кириллицей, латиницей или смешанно."""
    has_cyrillic = any("а" <= char.lower() <= "я" or char.lower() == "ё" for char in name)
    has_latin = any("a" <= char.lower() <= "z" for char in name)
    if has_cyrillic and has_latin:
        return "mixed"
    if has_latin:
        return "latin"
    return "cyrillic"


@dataclass(frozen=True)
class _LetterTables:
    values: dict[str, int]
    vowels: frozenset[str]


def _tables_for(script: Script) -> _LetterTables:
    if script == "latin":
        return _LetterTables(LATIN_LETTER_VALUES, LATIN_VOWELS)
    return _LetterTables(RU_LETTER_VALUES, RU_VOWELS)


def _normalize_letters(
    name: str, script: Script, settings: NumerologySettings
) -> list[tuple[str, int]]:
    """Привести написание к буквам по правилам ТЗ (Ё→Е, Ъ/Ь не учитываются)."""
    if script == "mixed":
        raise NumerologyError(
            "Имя записано двумя алфавитами; выберите одно написание или используйте "
            "отдельные варианты имени"
        )
    tables = _tables_for(script)
    letters: list[tuple[str, int]] = []
    for raw in name:
        char = raw.upper().replace("Ё", "Е") if settings.yo_as_e else raw.upper()
        if not char.isalpha():
            continue
        if char in "ЪЬ":
            if settings.ignore_hard_soft_sign:
                continue
            # Таблица ТЗ не задаёт этим буквам значения, поэтому они остаются
            # неучтёнными и при выключенном флаге.
            continue
        if char not in tables.values:
            raise NumerologyError(f"Буква {raw!r} не входит в таблицу {SCRIPT_LABELS[script]}")
        letters.append((char, tables.values[char]))
    if not letters:
        raise NumerologyError("В имени нет букв для расчёта")
    return letters


def name_numbers(
    name: str,
    *,
    script: Script | None = None,
    settings: NumerologySettings = DEFAULT_SETTINGS,
) -> dict[str, object]:
    """Выражение, стремление души и число личности для одного написания."""
    resolved_script = script or detect_script(name)
    letters = _normalize_letters(name, resolved_script, settings)
    vowels = _tables_for(resolved_script).vowels

    expression_total = sum(value for _, value in letters)
    soul_total = sum(value for char, value in letters if char in vowels)
    personality_total = sum(value for char, value in letters if char not in vowels)

    return {
        "writing": name.strip(),
        "script": resolved_script,
        "script_label": SCRIPT_LABELS[resolved_script],
        "letters_count": len(letters),
        "expression": number_value(expression_total, settings),
        "soul_urge": number_value(soul_total, settings),
        "personality": number_value(personality_total, settings),
    }


def _date_parts(birth_date: date) -> tuple[int, int, int]:
    if not isinstance(birth_date, date):
        raise NumerologyError("Нужна дата рождения в виде datetime.date")
    return birth_date.day, birth_date.month, birth_date.year


def life_path(
    birth_date: date, settings: NumerologySettings = DEFAULT_SETTINGS
) -> dict[str, object]:
    """Число жизненного пути: день, месяц и год сводятся по отдельности."""
    day, month, year = _date_parts(birth_date)
    day_value = reduce_number(day, settings)
    month_value = reduce_number(month, settings)
    year_value = reduce_number(sum(int(digit) for digit in str(year)), settings)
    total = reduce_number(day_value + month_value + year_value, settings)
    return {
        "value": total,
        "is_master": _is_master(total, settings),
        "parts": {"day": day_value, "month": month_value, "year": year_value},
    }


def birthday_number(
    birth_date: date, settings: NumerologySettings = DEFAULT_SETTINGS
) -> dict[str, object]:
    """Число дня рождения: сводится только число дня."""
    day, _, _ = _date_parts(birth_date)
    return number_value(day, settings)


def personal_year(
    birth_date: date,
    year: int,
    settings: NumerologySettings = DEFAULT_SETTINGS,
) -> dict[str, object]:
    """Личный год: день + месяц + текущий год, каждое слагаемое сведено."""
    day, month, _ = _date_parts(birth_date)
    year_value = reduce_number(sum(int(digit) for digit in str(year)), settings)
    total = reduce_number(
        reduce_number(day, settings) + reduce_number(month, settings) + year_value, settings
    )
    return {
        "year": year,
        "value": total,
        "is_master": _is_master(total, settings),
        "parts": {"day": reduce_number(day, settings), "month": month, "year": year_value},
    }


@dataclass(frozen=True)
class NameVariant:
    """Один вариант написания имени и роль этого варианта."""

    key: str
    writing: str
    label: str = ""


@dataclass(frozen=True)
class NameSet:
    """Варианты имени: полное, короткое и латиницей (все необязательны, кроме одного)."""

    variants: dict[str, NameVariant] = field(default_factory=dict)
    primary: str = "full"

    def resolved(self) -> NameVariant:
        if self.primary not in self.variants:
            raise NumerologyError(f"Основной вариант имени {self.primary!r} не передан")
        return self.variants[self.primary]


def full_numerology(
    birth_date: date,
    names: NameSet | None = None,
    *,
    current_year: int | None = None,
    settings: NumerologySettings = DEFAULT_SETTINGS,
) -> dict[str, object]:
    """Полный нумерологический профиль для одного человека."""
    if names is None or not names.variants:
        raise NumerologyError("Нужен хотя бы один вариант написания имени")

    warnings: list[dict[str, str]] = []
    numbers: dict[str, object] = {}
    for key, variant in names.variants.items():
        try:
            numbers[key] = name_numbers(variant.writing, settings=settings)
        except NumerologyError as exc:
            warnings.append({"code": "name_skipped", "body": f"{variant.writing}: {exc}"})

    primary = names.resolved()
    if names.primary not in numbers:
        raise NumerologyError(f"Основной вариант имени {primary.writing!r} не удалось посчитать")
    if numbers[names.primary]["script"] == "mixed":  # type: ignore[index]
        raise NumerologyError("Смешанное написание имени не считается")

    year = current_year if current_year is not None else date.today().year
    return {
        "calc_version": NUMEROLOGY_VERSION,
        "settings": settings.as_dict(),
        "life_path": life_path(birth_date, settings),
        "birthday_number": birthday_number(birth_date, settings),
        "personal_year": personal_year(birth_date, year, settings),
        "names": numbers,
        "primary_name": names.primary,
        "primary_writing": primary.writing,
        "primary_script_label": numbers[names.primary]["script_label"],  # type: ignore[index]
        "warnings": warnings,
    }
