"""Numerology rules from brief section 5.12."""

from __future__ import annotations

from datetime import date

import pytest

from hd_core.numerology import (
    NameSet,
    NameVariant,
    NumerologyError,
    NumerologySettings,
    birthday_number,
    full_numerology,
    life_path,
    name_numbers,
    number_value,
    personal_year,
    reduce_number,
)


def test_reduce_keeps_master_numbers() -> None:
    assert reduce_number(29) == 11
    assert reduce_number(1989) == 9
    assert reduce_number(1984) == 22
    assert reduce_number(38) == 11
    assert reduce_number(4) == 4
    # 33 is only a master number with the explicit flag.
    assert reduce_number(33) == 6
    assert reduce_number(33, NumerologySettings(include_33=True)) == 33


def test_number_value_shows_collapsed_master_value() -> None:
    assert number_value(11) == {"value": 11, "reduced": 2, "is_master": True, "label": "11/2"}
    assert number_value(22) == {"value": 22, "reduced": 4, "is_master": True, "label": "22/4"}
    assert number_value(33, NumerologySettings(include_33=True))["label"] == "33/6"
    assert number_value(7) == {"value": 7, "reduced": 7, "is_master": False, "label": "7"}


def test_life_path_reduces_parts_separately() -> None:
    # 17 -> 8, month 5, 1990 -> 19 -> 10 -> 1, total 14 -> 5.
    assert life_path(date(1990, 5, 17))["value"] == 5
    assert life_path(date(1990, 5, 17))["parts"] == {"day": 8, "month": 5, "year": 1}


def test_life_path_preserves_master_numbers_in_parts() -> None:
    # 29 -> 11 (master), month 2, 1984 -> 22 (master): 11 + 2 + 22 = 35 -> 8.
    result = life_path(date(1984, 2, 29))
    assert result["parts"] == {"day": 11, "month": 2, "year": 22}
    assert result["value"] == 8


def test_birthday_and_personal_year() -> None:
    assert birthday_number(date(1990, 5, 17))["value"] == 8
    # day 8 + month 5 + 2026 -> 10 -> 1 = 14 -> 5
    assert personal_year(date(1990, 5, 17), 2026)["value"] == 5


def test_cyrillic_name_numbers() -> None:
    result = name_numbers("Иван")
    assert result["script"] == "cyrillic"
    # И1 В3 А1 Н6 = 11 -> master
    assert result["expression"]["label"] == "11/2"
    assert result["soul_urge"]["value"] == 2  # И1 + А1
    assert result["personality"]["value"] == 9  # В3 + Н6


def test_latin_name_numbers() -> None:
    result = name_numbers("Ivan")
    assert result["script"] == "latin"
    # I9 V4 A1 N5 = 19 -> 10 -> 1
    assert result["expression"]["value"] == 1
    assert result["letters_count"] == 4


def test_yo_counts_as_e_by_default_and_signs_are_ignored() -> None:
    assert (
        name_numbers("Семён")["expression"]["value"] == name_numbers("Семен")["expression"]["value"]
    )
    # Ъ and Ь are not counted; the word still has letters.
    assert name_numbers("Илья")["letters_count"] == 3


def test_hyphen_and_spaces_are_not_letters() -> None:
    assert name_numbers("Анна-Мария")["letters_count"] == 9


def test_mixed_script_is_rejected() -> None:
    with pytest.raises(NumerologyError):
        name_numbers("Anna Мария")


def test_name_without_letters_is_rejected() -> None:
    with pytest.raises(NumerologyError):
        name_numbers("1234")


def test_full_numerology_reports_primary_writing() -> None:
    names = NameSet(
        variants={
            "full": NameVariant("full", "Иван", "полное"),
            "short": NameVariant("short", "Ваня", "короткое"),
            "latin": NameVariant("latin", "Ivan", "латиница"),
        },
        primary="short",
    )
    result = full_numerology(date(1990, 5, 17), names, current_year=2026)
    assert result["primary_name"] == "short"
    assert result["primary_writing"] == "Ваня"
    assert result["primary_script_label"] == "кириллица"
    assert set(result["names"]) == {"full", "short", "latin"}
    assert result["life_path"]["value"] == 5
    assert result["calc_version"] == "1.0.0"


def test_full_numerology_requires_primary_variant() -> None:
    names = NameSet(variants={"full": NameVariant("full", "Иван")}, primary="latin")
    with pytest.raises(NumerologyError):
        full_numerology(date(1990, 5, 17), names)
