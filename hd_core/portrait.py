"""Единый портрет без AI: темы, веса, напряжения и шаблон (раздел 5.15).

Слой получает уже посчитанные данные трёх систем и собирает текст по правилам:
темы → блоки с весами → сильные стороны и зоны роста → напряжения →
эксперименты на неделю. Каждое утверждение помечено системой-источником,
порядок фиксирован, поэтому одинаковый вход даёт одинаковый текст.
"""

from __future__ import annotations

from typing import Any

from .content import (
    CONTENT_VERSION,
    NUMEROLOGY_PREFIXES,
    SYSTEM_LABELS_RU,
    SYSTEM_ORDER,
    ContentBlock,
    get_block,
)

PORTRAIT_VERSION = "1.1.0"

THEMES: tuple[tuple[str, str, tuple[str, ...]], ...] = (
    ("identity", "Кто вы в целом", ("life_path", "sun_sign", "profile")),
    ("action", "Как вы действуете", ("type", "sun_sign", "expression")),
    (
        "decisions",
        "Как вы принимаете решения",
        ("authority", "center.sacral", "center.solar_plexus", "center.spleen"),
    ),
    ("motivation", "Что вас мотивирует", ("soul_urge", "moon_sign", "center.g")),
    (
        "communication",
        "Как вы общаетесь",
        ("personality", "ascendant", "center.throat", "profile"),
    ),
)

TENSION_PAIRS: tuple[tuple[str, str], ...] = (
    ("независимость", "сотрудничество"),
    ("структура", "перемены"),
    ("инициатива", "ожидание"),
)

MAX_THEME_BLOCKS = 2
MAX_STRENGTHS = 5
MAX_GROWTH = 4
MAX_EXPERIMENTS = 3
WORDS_MIN = 400
WORDS_MAX = 600

PORTRAIT_INTRO = (
    "Портрет собран из трёх систем: нумерологии, натальной карты и Human Design. "
    "Это набор тем для размышления: каждое утверждение помечено системой, из которой оно взято. "
    "Читайте его как карту повторяющихся тем: если два утверждения звучат по-разному, "
    "проверьте их в своих ситуациях. Нет правильного чтения — полезнее заметить, что "
    "откликается, а что кажется чужим."
)


def available_sources(
    numerology: dict[str, Any] | None = None,
    natal: dict[str, Any] | None = None,
    chart: dict[str, Any] | None = None,
) -> dict[str, str]:
    """Сопоставить элементы расчёта с ключами блоков контента."""
    sources: dict[str, str] = {}
    if numerology:
        life_path = numerology.get("life_path") or {}
        if life_path.get("value") is not None:
            sources["life_path"] = f"num.{life_path['value']}"
        primary = (numerology.get("names") or {}).get(numerology.get("primary_name", ""), {})
        if isinstance(primary, dict):
            for field_name in ("expression", "soul_urge", "personality"):
                value = primary.get(field_name)
                if isinstance(value, dict) and value.get("value") is not None:
                    sources[field_name] = f"num.{value['value']}"
    if natal:
        for planet in natal.get("planets") or []:
            if planet.get("body") == "sun":
                sources["sun_sign"] = f"sun.{planet['sign']}"
            elif planet.get("body") == "moon":
                sources["moon_sign"] = f"moon.{planet['sign']}"
        angles = natal.get("angles") or {}
        ascendant = (angles.get("ascendant") or {}).get("sign")
        if ascendant:
            sources["ascendant"] = f"asc.{ascendant}"
    if chart:
        for field_name in ("type", "authority", "profile"):
            value = chart.get(field_name)
            if value:
                sources[field_name] = f"{field_name}.{value}"
        for center, state in (chart.get("centers") or {}).items():
            sources[f"center.{center}"] = f"center.{center}.{state}"
    return sources


NUMEROLOGY_ROLES = ("life_path", "expression", "soul_urge", "personality")


def _summary(block: ContentBlock, sources: dict[str, str]) -> str:
    """Добавить к сути числа подстановку роли из приложения А.1."""
    if block.system == "numerology":
        number = block.key.removeprefix("num.")
        for role in NUMEROLOGY_ROLES:
            if sources.get(role) == block.key:
                return f"{NUMEROLOGY_PREFIXES[role].format(value=number)} {block.summary}"
    return block.summary


_SIDE_NOTES = {
    ("personality",): "Личность: осознаваемая сторона.",
    ("design",): "Дизайн: телесная, часто незаметная вам сторона.",
    ("personality", "design"): "Личность и Дизайн: осознаваемая и телесная стороны.",
}


def design_details(chart: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Тексты активированных ворот и определённых каналов для карточки."""
    if not chart:
        return []
    sides_by_gate: dict[int, list[str]] = {}
    for activation in chart.get("activations") or []:
        try:
            number = int(activation.get("gate"))
        except (TypeError, ValueError):
            continue
        side = activation.get("side")
        if side in ("personality", "design") and side not in sides_by_gate.setdefault(number, []):
            sides_by_gate[number].append(side)

    details: list[dict[str, Any]] = []
    for number in sorted(sides_by_gate):
        block = get_block(f"gate.{number}")
        if block is None:
            continue
        sides = tuple(side for side in ("personality", "design") if side in sides_by_gate[number])
        details.append(_detail(block, "gate", sides=sides, side_note=_SIDE_NOTES.get(sides, "")))
    for gates in chart.get("channels") or []:
        block = get_block(f"channel.{gates}")
        if block is not None:
            details.append(_detail(block, "channel"))
    return details


def _detail(
    block: ContentBlock,
    kind: str,
    *,
    sides: tuple[str, ...] = (),
    side_note: str = "",
) -> dict[str, Any]:
    entry: dict[str, Any] = {
        "key": block.key,
        "kind": kind,
        "title": block.title,
        "system": block.system,
        "system_label": SYSTEM_LABELS_RU[block.system],
        "tags": list(block.tags),
        "summary": block.summary,
        "strength": block.strength,
        "growth": block.growth,
        "experiment": block.experiment,
    }
    if sides:
        entry["sides"] = list(sides)
        entry["side_note"] = side_note
    return entry


def _candidates(theme_sources: tuple[str, ...], sources: dict[str, str]) -> list[ContentBlock]:
    blocks: list[ContentBlock] = []
    for source in theme_sources:
        block = get_block(sources.get(source))
        if block is not None and block not in blocks:
            blocks.append(block)
    return blocks


def _weight(block: ContentBlock, candidates: list[ContentBlock]) -> float:
    """Вес = 1 + 0,5 за каждую другую систему с общим тегом в этой теме."""
    others = {
        other.system
        for other in candidates
        if other.system != block.system and set(other.tags).intersection(block.tags)
    }
    return 1.0 + 0.5 * len(others)


def _rank_key(block: ContentBlock, candidates: list[ContentBlock]) -> tuple[float, int, str]:
    return (-_weight(block, candidates), SYSTEM_ORDER.index(block.system), block.key)


def _select_themes(
    sources: dict[str, str],
) -> tuple[dict[str, list[ContentBlock]], dict[str, float]]:
    selected: dict[str, list[ContentBlock]] = {}
    weights: dict[str, float] = {}
    for theme_id, _title, theme_sources in THEMES:
        candidates = _candidates(theme_sources, sources)
        ordered = sorted(candidates, key=lambda block: _rank_key(block, candidates))
        selected[theme_id] = ordered[:MAX_THEME_BLOCKS]
        for block in candidates:
            weights[block.key] = max(weights.get(block.key, 0.0), _weight(block, candidates))
    return selected, weights


def _claim(text: str, block: ContentBlock, field_name: str) -> dict[str, Any]:
    return {
        "text": f"{text.rstrip('.')} ({SYSTEM_LABELS_RU[block.system]}).",
        "explanation": block.summary,
        "system": block.system,
        "system_label": SYSTEM_LABELS_RU[block.system],
        "key": block.key,
        "field": field_name,
    }


def _connection(first: ContentBlock, second: ContentBlock) -> str:
    shared = [tag for tag in first.tags if tag in second.tags]
    if shared:
        return (
            f"{SYSTEM_LABELS_RU[first.system].capitalize()} и "
            f"{SYSTEM_LABELS_RU[second.system]} сходятся на теме «{shared[0]}»."
        )
    return (
        f"{SYSTEM_LABELS_RU[first.system].capitalize()} говорит о {first.tags[0]}, "
        f"а {SYSTEM_LABELS_RU[second.system]} — о {second.tags[0]}."
    )


def _unique(blocks: list[ContentBlock]) -> list[ContentBlock]:
    seen: set[str] = set()
    result: list[ContentBlock] = []
    for block in blocks:
        if block.key in seen:
            continue
        seen.add(block.key)
        result.append(block)
    return result


def _word_count(parts: list[str]) -> int:
    return sum(len(part.split()) for part in parts)


NUMEROLOGY_READING_ROLES: tuple[tuple[str, str], ...] = (
    ("life_path", "Жизненный путь"),
    ("expression", "Выражение"),
    ("soul_urge", "Стремление души"),
    ("personality", "Личность"),
)

SIGN_PREPOSITIONAL = {
    "aries": "Овне",
    "taurus": "Тельце",
    "gemini": "Близнецах",
    "cancer": "Раке",
    "leo": "Льве",
    "virgo": "Деве",
    "libra": "Весах",
    "scorpio": "Скорпионе",
    "sagittarius": "Стрельце",
    "capricorn": "Козероге",
    "aquarius": "Водолее",
    "pisces": "Рыбах",
}


def _sign_prepositional(sign: dict[str, Any]) -> str:
    key = str(sign.get("sign") or "")
    return SIGN_PREPOSITIONAL.get(key, str(sign.get("sign_name") or key))


def numerology_reading(numerology: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Собрать короткий разбор чисел из тех же блоков, что и синтез.

    Основной портрет остаётся 400–600 слов, а этот слой даёт каждому числу
    отдельный абзац: суть, сильную сторону, зону роста и эксперимент.
    """
    if not numerology:
        return []
    items: list[dict[str, Any]] = []
    seen: set[str] = set()

    def add(role: str, title: str, number: Any, lead: str) -> None:
        if not isinstance(number, int):
            return
        block = get_block(f"num.{number}")
        if block is None or role in seen:
            return
        seen.add(role)
        items.append(
            {
                "key": block.key,
                "role": role,
                "title": f"{title} · {number}",
                "number": number,
                "summary": f"{lead} {block.summary}".strip(),
                "strength": block.strength,
                "growth": block.growth,
                "experiment": block.experiment,
                "tags": list(block.tags),
            }
        )

    life_path = (numerology.get("life_path") or {}).get("value")
    add(
        "life_path",
        "Жизненный путь",
        life_path,
        NUMEROLOGY_PREFIXES["life_path"].format(value=life_path) if life_path else "",
    )

    birthday = (numerology.get("birthday_number") or {}).get("value")
    add(
        "birthday_number",
        "День рождения",
        birthday,
        f"Число дня рождения {birthday} — врождённый ресурс." if birthday else "",
    )

    year = (numerology.get("personal_year") or {}).get("value")
    add(
        "personal_year",
        "Личный год",
        year,
        f"Личный год {year} — тема текущего цикла." if year else "",
    )

    names = numerology.get("names") or {}
    primary = numerology.get("primary_name")
    chosen = names.get(primary) if isinstance(names, dict) else None
    if isinstance(chosen, dict):
        for role, title in NUMEROLOGY_READING_ROLES[1:]:
            value = (chosen.get(role) or {}).get("value")
            add(
                role,
                title,
                value,
                NUMEROLOGY_PREFIXES[role].format(value=value) if value else "",
            )
    return items


def natal_reading(natal: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Короткие абзацы по Солнцу, Луне и асценденту.

    Используются те же блоки приложения А, что и в синтезе, поэтому текст не
    расходится с основным портретом.
    """
    if not natal:
        return []
    items: list[dict[str, Any]] = []
    planets = natal.get("planets") or []
    for body, title, lead in (
        (
            "sun",
            "Солнце",
            "Солнце показывает, как проявляется воля и что даёт ощущение себя.",
        ),
        (
            "moon",
            "Луна",
            "Луна — о том, как вы переживаете и что помогает восстановиться.",
        ),
    ):
        planet = next(
            (item for item in planets if isinstance(item, dict) and item.get("body") == body),
            None,
        )
        if not planet or not planet.get("sign"):
            continue
        block = get_block(f"{body}.{planet['sign']}")
        if block is None:
            continue
        items.append(
            {
                "key": block.key,
                "body": body,
                "title": f"{title} в {_sign_prepositional(planet)}",
                "summary": f"{lead} {block.summary}".strip(),
                "strength": block.strength,
                "growth": block.growth,
                "experiment": block.experiment,
                "tags": list(block.tags),
            }
        )
    ascendant = (natal.get("angles") or {}).get("ascendant") or {}
    if isinstance(ascendant, dict) and ascendant.get("sign"):
        block = get_block(f"asc.{ascendant['sign']}")
        if block is not None:
            items.append(
                {
                    "key": block.key,
                    "body": "ascendant",
                    "title": f"Асцендент в {_sign_prepositional(ascendant)}",
                    "summary": (
                        "Асцендент — о том, как вы входите в контакт и какое впечатление "
                        f"производите. {block.summary}"
                    ),
                    "strength": block.strength,
                    "growth": block.growth,
                    "experiment": block.experiment,
                    "tags": list(block.tags),
                }
            )
    return items


def build_portrait(
    *,
    numerology: dict[str, Any] | None = None,
    natal: dict[str, Any] | None = None,
    chart: dict[str, Any] | None = None,
    level: str = "basic",
    missing: list[str] | None = None,
) -> dict[str, Any]:
    """Собрать единый портрет из доступных систем."""
    if not any((numerology, natal, chart)):
        raise ValueError("Для портрета нужен хотя бы один расчёт")

    sources = available_sources(numerology, natal, chart)
    selected, weights = _select_themes(sources)
    theme_blocks = _unique([block for blocks in selected.values() for block in blocks])

    essence = [_claim(_summary(block, sources), block, "summary") for block in selected["identity"]]

    for claim, block in zip(essence, selected["identity"], strict=True):
        claim["practice"] = block.experiment

    ordered = sorted(
        theme_blocks,
        key=lambda block: (
            -weights.get(block.key, 1.0),
            SYSTEM_ORDER.index(block.system),
            block.key,
        ),
    )
    strengths = [_claim(block.strength, block, "strength") for block in ordered[:MAX_STRENGTHS]]

    # Открытые центры — обязательная часть зон роста, поэтому они идут первыми,
    # а оставшиеся места занимают поля growth выбранных блоков по весу.
    open_blocks: list[ContentBlock] = []
    for center, state in ((chart or {}).get("centers") or {}).items():
        if state != "open":
            continue
        block = get_block(f"center.{center}.open")
        if block is not None:
            open_blocks.append(block)
    open_blocks.sort(key=lambda block: (SYSTEM_ORDER.index(block.system), block.key))
    growth_pool = _unique([*open_blocks[:2], *ordered])[:MAX_GROWTH]
    growth = [_claim(block.growth, block, "growth") for block in growth_pool]

    tensions = []
    for tag_a, tag_b in TENSION_PAIRS:
        block_a = next((block for block in ordered if tag_a in block.tags), None)
        block_b = next((block for block in ordered if tag_b in block.tags), None)
        if block_a is None or block_b is None or block_a.key == block_b.key:
            continue
        # Напряжение имеет смысл только между разными системами: иначе
        # получается «нумерология спорит с нумерологией».
        if block_a.system == block_b.system:
            continue
        system_a = SYSTEM_LABELS_RU[block_a.system]
        system_a = system_a[:1].upper() + system_a[1:]
        system_b = SYSTEM_LABELS_RU[block_b.system]
        tensions.append(
            {
                "text": (
                    f"{system_a} подчёркивает {tag_a}, а {system_b} — {tag_b}: "
                    "обе стороны могут проявляться в разных ситуациях."
                ),
                "systems": [block_a.system, block_b.system],
                "keys": [block_a.key, block_b.key],
                "tags": [tag_a, tag_b],
            }
        )

    # Три эксперимента должны представлять разные системы. Если доступных систем
    # меньше трёх, оставляем столько, сколько есть, вместо повтора одной системы.
    week: list[dict[str, Any]] = []
    used_systems: set[str] = set()
    for block in ordered:
        if block.system in used_systems:
            continue
        week.append(_claim(block.experiment, block, "experiment"))
        used_systems.add(block.system)
        if len(week) == MAX_EXPERIMENTS:
            break

    themes = []
    for theme_id, title, _sources in THEMES:
        blocks = selected[theme_id]
        if not blocks:
            continue
        entry: dict[str, Any] = {
            "id": theme_id,
            "title": title,
            "blocks": [
                {
                    "key": block.key,
                    "system": block.system,
                    "tags": list(block.tags),
                    "text": _claim(_summary(block, sources), block, "summary")["text"],
                }
                for block in blocks
            ],
        }
        if len(blocks) == 2:
            entry["connection"] = _connection(blocks[0], blocks[1])
        entry["text"] = " ".join(
            [f"{title}."]
            + [block_claim["text"] for block_claim in entry["blocks"]]
            + ([entry["connection"]] if "connection" in entry else [])
        )
        themes.append(entry)

    level_label = "расширенный (время и место)" if level == "extended" else "базовый (имя и дата)"
    method = {
        "title": "Как посчитано",
        "text": (
            f"Уровень точности: {level_label}. "
            f"Версия расчёта {PORTRAIT_VERSION}, версия контента {CONTENT_VERSION}. "
            "Портрет собирается по правилам: темы, веса блоков, напряжения и эксперименты; "
            "текст не генерируется моделью и не меняется между одинаковыми запросами."
        ),
        "level": level,
        "missing": list(missing or []),
        "calc_version": PORTRAIT_VERSION,
        "content_version": CONTENT_VERSION,
        "sources": sorted({block.system for block in theme_blocks}),
        "systems": {
            "numerology": {
                "title": "Числа",
                "text": (
                    "Числа выводятся из даты рождения и написания имени. Все заполненные "
                    "варианты считаются отдельно, основное написание выбираете вы."
                ),
                "calc_version": PORTRAIT_VERSION,
            },
            "astrology": {
                "title": "Небо",
                "text": (
                    "Положения светил и домов рассчитываются по эфемеридам и месту рождения. "
                    "Без точного времени остаются только знаки, одинаковые для всего окна; "
                    "асцендент и дома не придумываются."
                ),
                "calc_version": PORTRAIT_VERSION,
            },
            "design": {
                "title": "Дизайн",
                "text": (
                    "Активации и каналы рассчитываются по двум датам — рождения и зачатия — "
                    "и не зависят от самочувствия в момент чтения. При неизвестном времени "
                    "показываются только устойчивые элементы."
                ),
                "calc_version": PORTRAIT_VERSION,
            },
        },
    }

    body_texts = (
        [PORTRAIT_INTRO]
        + [claim["text"] for claim in essence]
        + [claim["text"] for claim in strengths]
        + [claim["text"] for claim in growth]
        + [item["text"] for item in tensions]
        + [claim["text"] for claim in week]
        + [theme["text"] for theme in themes]
        + [method["text"]]
    )

    return {
        "calc_version": PORTRAIT_VERSION,
        "content_version": CONTENT_VERSION,
        "title": "Единый портрет",
        "intro": PORTRAIT_INTRO,
        "level": level,
        "missing": list(missing or []),
        "sections": [
            {"id": "essence", "title": "Суть", "claims": essence},
            {"id": "strengths", "title": "Сильные стороны", "claims": strengths},
            {"id": "growth", "title": "Зоны роста", "claims": growth},
            {"id": "tensions", "title": "Напряжения", "claims": tensions},
            {"id": "week", "title": "Рекомендации на неделю", "claims": week},
        ],
        "themes": themes,
        "details": design_details(chart),
        "numerology_reading": numerology_reading(numerology),
        "natal_reading": natal_reading(natal),
        "method": method,
        "word_count": _word_count(body_texts),
        "free_preview": {
            "essence": essence,
            "strengths": strengths[:2],
            "growth": growth[:1],
            "week": week[:1],
            "locked": {
                "strengths": max(0, len(strengths) - 2),
                "growth": max(0, len(growth) - 1),
                "week": max(0, len(week) - 1),
                "themes": len(themes),
            },
        },
    }


def restore_practices(portrait: dict[str, Any]) -> None:
    """Enrich an in-memory copy of an earlier portrait from matching editorial content."""
    if portrait.get("content_version") != CONTENT_VERSION:
        return
    preview = portrait.get("free_preview")
    groups = [preview.get("essence")] if isinstance(preview, dict) else []
    sections = portrait.get("sections")
    if isinstance(sections, list):
        groups.extend(
            s.get("claims") for s in sections if isinstance(s, dict) and s.get("id") == "essence"
        )
    for claims in groups:
        if not isinstance(claims, list):
            continue
        for claim in claims:
            if not isinstance(claim, dict) or claim.get("practice"):
                continue
            key = claim.get("key")
            if not isinstance(key, str) or not key.startswith(("num.", "sun.", "profile.")):
                continue
            block = get_block(key)
            if block and block.summary == claim.get("explanation"):
                claim["practice"] = block.experiment
