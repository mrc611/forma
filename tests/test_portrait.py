"""Portrait synthesis rules from brief section 5.15."""

from __future__ import annotations

from datetime import UTC, date, datetime

import pytest

from hd_core.content import ALL_BLOCKS, CONTENT, TAG_VOCABULARY
from hd_core.content.base import ContentBlock
from hd_core.natal import natal_chart
from hd_core.numerology import NameSet, NameVariant, full_numerology
from hd_core.portrait import (
    MAX_GROWTH,
    MAX_STRENGTHS,
    TENSION_PAIRS,
    _weight,
    available_sources,
    build_portrait,
    design_details,
)

PROFILE_KEYS = ("1/3 1/4 2/4 2/5 3/5 3/6 4/6 4/1 5/1 5/2 6/2 6/3").split()
TYPE_KEYS = ("generator", "manifesting_generator", "manifestor", "projector", "reflector")
AUTHORITY_KEYS = ("emotional", "sacral", "splenic", "ego", "self_projected", "mental", "lunar")
CENTER_KEYS = ("head", "ajna", "throat", "g", "heart", "sacral", "solar_plexus", "spleen", "root")


class FakeEphemeris:
    def __init__(self, positions: dict[str, float]) -> None:
        self.positions = positions

    def longitudes(self, instant: datetime) -> dict[str, float]:
        return dict(self.positions)

    def longitude(self, instant: datetime, body: str) -> float:
        return self.positions[body]


def _numerology():
    names = NameSet(
        variants={
            "full": NameVariant("full", "Иван"),
            "short": NameVariant("short", "Ваня"),
            "latin": NameVariant("latin", "Ivan"),
        },
        primary="full",
    )
    return full_numerology(date(1990, 5, 17), names, current_year=2026)


def _natal():
    return natal_chart(
        datetime(1990, 5, 17, 10, 0, tzinfo=UTC),
        FakeEphemeris(
            {
                "sun": 56.0,
                "moon": 210.0,
                "mercury": 60.0,
                "venus": 80.0,
                "mars": 100.0,
                "jupiter": 130.0,
                "saturn": 300.0,
            }
        ),
        latitude=56.9496,
        longitude=24.1052,
    )


def _chart():
    return {
        "type": "projector",
        "authority": "mental",
        "profile": "2/4",
        "centers": {
            "head": "defined",
            "ajna": "defined",
            "throat": "defined",
            "g": "open",
            "heart": "open",
            "sacral": "open",
            "solar_plexus": "open",
            "spleen": "open",
            "root": "open",
        },
    }


def test_content_registry_covers_every_element() -> None:
    for key in PROFILE_KEYS:
        assert f"profile.{key}" in CONTENT, key
    for key in TYPE_KEYS:
        assert f"type.{key}" in CONTENT, key
    for key in AUTHORITY_KEYS:
        assert f"authority.{key}" in CONTENT, key
    for key in CENTER_KEYS:
        for state in ("defined", "open"):
            assert f"center.{key}.{state}" in CONTENT, f"{key}.{state}"
    for number in (*range(1, 10), 11, 22, 33):
        assert f"num.{number}" in CONTENT, number
    for sign in (
        "aries taurus gemini cancer leo virgo libra scorpio sagittarius capricorn aquarius pisces"
    ).split():
        assert f"sun.{sign}" in CONTENT, sign


def test_appendix_keys_resolve_to_the_same_blocks() -> None:
    assert CONTENT["type.mg"] is CONTENT["type.manifesting_generator"]
    assert CONTENT["auth.emotional"] is CONTENT["authority.emotional"]
    assert CONTENT["prof.1_3"] is CONTENT["profile.1/3"]
    assert CONTENT["center.solar.open"] is CONTENT["center.solar_plexus.open"]


def test_gates_and_channels_cover_the_appendix() -> None:
    gates = {block.key for block in ALL_BLOCKS if block.key.startswith("gate.")}
    assert gates == {f"gate.{number}" for number in range(1, 65)}
    channels = [block for block in ALL_BLOCKS if block.key.startswith("channel.")]
    assert len(channels) == 36
    assert CONTENT["gate.8"].title == "Ворота 8 · Вклад (Горло)"
    assert CONTENT["channel.1-8"].title == "Канал 1-8 · Вдохновение"


def test_design_details_follow_activation_sides_and_channels() -> None:
    chart = {
        "activations": [
            {"gate": 8, "side": "personality"},
            {"gate": 1, "side": "design"},
            {"gate": 1, "side": "personality"},
        ],
        "channels": ["1-8"],
    }
    details = design_details(chart)
    by_key = {item["key"]: item for item in details}
    assert by_key["gate.8"]["sides"] == ["personality"]
    assert "осознаваемая" in by_key["gate.8"]["side_note"]
    assert by_key["gate.1"]["sides"] == ["personality", "design"]
    assert "осознаваемая и телесная" in by_key["gate.1"]["side_note"]
    assert by_key["channel.1-8"]["kind"] == "channel"
    assert design_details(None) == []


def test_numerology_summary_gets_the_role_prefix() -> None:
    portrait = build_portrait(numerology=_numerology())
    first = portrait["sections"][0]["claims"][0]["text"]
    assert first.startswith("Ваш жизненный путь в нумерологии — число 5.")


def test_every_block_uses_the_closed_tag_vocabulary() -> None:
    assert len({block.key for block in ALL_BLOCKS}) == len(ALL_BLOCKS)
    for block in ALL_BLOCKS:
        assert 1 <= len(block.tags) <= 3
        assert set(block.tags) <= set(TAG_VOCABULARY)


def test_weight_counts_other_systems_with_a_shared_tag() -> None:
    block = ContentBlock("test.a", "design", ("анализ",), "s", "st", "g", "e")
    same_system = ContentBlock("test.b", "design", ("анализ",), "s", "st", "g", "e")
    other_system = ContentBlock("test.c", "astrology", ("анализ",), "s", "st", "g", "e")
    unrelated = ContentBlock("test.d", "numerology", ("воля",), "s", "st", "g", "e")
    assert _weight(block, [block, same_system]) == 1.0
    assert _weight(block, [block, other_system]) == 1.5
    assert _weight(block, [block, other_system, unrelated]) == 1.5

    third = ContentBlock("test.e", "numerology", ("анализ", "воля"), "s", "st", "g", "e")
    assert _weight(block, [block, other_system, third]) == 2.0


def test_sources_map_elements_to_content_keys() -> None:
    sources = available_sources(_numerology(), _natal(), _chart())
    assert sources["life_path"] == "num.5"
    assert sources["sun_sign"] == "sun.taurus"
    assert sources["moon_sign"] == "moon.scorpio"
    assert sources["type"] == "type.projector"
    assert sources["authority"] == "authority.mental"
    assert sources["profile"] == "profile.2/4"
    assert sources["center.sacral"] == "center.sacral.open"
    assert sources["ascendant"].startswith("asc.")


def test_portrait_is_deterministic_and_marks_sources() -> None:
    first = build_portrait(
        numerology=_numerology(), natal=_natal(), chart=_chart(), level="extended"
    )
    second = build_portrait(
        numerology=_numerology(), natal=_natal(), chart=_chart(), level="extended"
    )
    assert first == second
    essence = first["sections"][0]
    assert essence["id"] == "essence"
    assert essence["claims"]
    for claim in essence["claims"]:
        assert claim["text"].endswith(f"({claim['system_label']}).")
    assert first["method"]["level"] == "extended"


def test_claims_carry_ready_explanations() -> None:
    portrait = build_portrait(numerology=_numerology(), natal=_natal(), chart=_chart())
    for section_id in ("essence", "strengths", "growth", "week"):
        section = next(item for item in portrait["sections"] if item["id"] == section_id)
        assert section["claims"]
        for claim in section["claims"]:
            assert claim["explanation"] == CONTENT[claim["key"]].summary
            assert claim["explanation"] not in ("", claim["text"])


def test_portrait_limits_and_no_repeated_blocks_within_a_section() -> None:
    portrait = build_portrait(numerology=_numerology(), natal=_natal(), chart=_chart())
    sections = {section["id"]: section for section in portrait["sections"]}
    strengths = sections["strengths"]["claims"]
    growth = sections["growth"]["claims"]
    week = sections["week"]["claims"]
    assert 3 <= len(strengths) <= MAX_STRENGTHS
    assert 1 <= len(growth) <= MAX_GROWTH
    assert 1 <= len(week) <= 3
    assert len({claim["key"] for claim in strengths}) == len(strengths)
    assert len({claim["key"] for claim in growth}) == len(growth)
    assert len({claim["key"] for claim in week}) == len(week)
    assert len({claim["system"] for claim in week}) == len(week)


def test_growth_includes_open_centers() -> None:
    portrait = build_portrait(numerology=_numerology(), natal=_natal(), chart=_chart())
    growth = next(section for section in portrait["sections"] if section["id"] == "growth")
    assert any(claim["key"].startswith("center.") for claim in growth["claims"])


def test_tensions_use_the_template_from_the_brief() -> None:
    portrait = build_portrait(numerology=_numerology(), natal=_natal(), chart=_chart())
    tensions = next(section for section in portrait["sections"] if section["id"] == "tensions")
    for item in tensions["claims"]:
        assert item["tags"] in [list(pair) for pair in TENSION_PAIRS]
        assert "подчёркивает" in item["text"]
        assert "обе стороны могут проявляться в разных ситуациях" in item["text"]


def test_portrait_word_count_is_within_the_required_range() -> None:
    portrait = build_portrait(numerology=_numerology(), natal=_natal(), chart=_chart())
    assert 400 <= portrait["word_count"] <= 600, portrait["word_count"]


def test_numerology_reading_covers_each_role() -> None:
    portrait = build_portrait(numerology=_numerology(), natal=_natal(), chart=_chart())
    reading = portrait["numerology_reading"]
    assert [item["role"] for item in reading] == [
        "life_path",
        "birthday_number",
        "personal_year",
        "expression",
        "soul_urge",
        "personality",
    ]
    assert reading[0]["summary"].startswith("Ваш жизненный путь в нумерологии — число 5.")
    assert all(item["strength"] and item["growth"] and item["experiment"] for item in reading)


def test_natal_reading_covers_sun_moon_and_ascendant() -> None:
    portrait = build_portrait(numerology=_numerology(), natal=_natal(), chart=_chart())
    reading = portrait["natal_reading"]
    assert [item["body"] for item in reading] == ["sun", "moon", "ascendant"]
    assert reading[0]["title"] == "Солнце в Тельце"
    assert reading[2]["title"].startswith("Асцендент в ")
    assert all(item["summary"] and item["strength"] for item in reading)


def test_free_preview_keeps_only_the_free_part() -> None:
    portrait = build_portrait(numerology=_numerology(), natal=_natal(), chart=_chart())
    preview = portrait["free_preview"]
    assert preview["essence"] and all(item["practice"] for item in preview["essence"])
    assert len(preview["strengths"]) == 2
    assert len(preview["growth"]) == 1
    assert len(preview["week"]) == 1
    assert preview["locked"]["themes"] == len(portrait["themes"])


def test_portrait_requires_at_least_one_calculation() -> None:
    with pytest.raises(ValueError):
        build_portrait()


def test_portrait_degrades_to_a_single_system() -> None:
    portrait = build_portrait(numerology=_numerology())
    assert {claim["system"] for claim in portrait["sections"][0]["claims"]} == {"numerology"}
    assert portrait["method"]["sources"] == ["numerology"]


def test_restore_legacy_practices_only_from_matching_content() -> None:
    import json

    from hd_core.portrait import restore_practices

    saved = json.loads(json.dumps(build_portrait(numerology=_numerology())))
    claim = saved["free_preview"]["essence"][0]
    practice = claim.pop("practice")
    full = saved["sections"][0]["claims"][0]
    full.pop("practice")
    full["explanation"] = "Изменённый текст"
    restore_practices(saved)
    assert claim["practice"] == practice
    assert "practice" not in full
