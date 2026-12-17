"""PDF-отчёт портрета: серверный рендер сохранённого разбора.

Документ собирается только из того же JSON, что приходит в кабинете: без
повторного расчёта и без обращений к внешним сервисам. Поэтому скачивание
любого, в том числе старого, портрета показывает актуальную вёрстку и ровно
тот разбор, который видит пользователь.
"""

from __future__ import annotations

import io
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (
    CondPageBreak,
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

FONT_DIR = Path(__file__).resolve().parents[1] / "assets" / "fonts"

# Те же токены, что в frontend/src/styles.css.
PINE = colors.HexColor("#013230")
PAPER = colors.HexColor("#F3EBDD")
PAPER_RAISED = colors.HexColor("#FBF6EC")
SIGNAL = colors.HexColor("#FF6A1F")
SIGNAL_INK = colors.HexColor("#B93F0C")
INK_SOFT = colors.HexColor("#4F625C")
LINE = colors.HexColor("#D8CFBE")

PLAN_LABELS = {"free": "Базовый", "full": "Полный", "extended": "Расширенный"}
SYSTEM_LABELS = {
    "numerology": "Нумерология",
    "astrology": "Натальная карта",
    "design": "Human Design",
}
SOURCE_ORDER = ("numerology", "astrology", "design")
MONTHS = (
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
)

CENTER_LABELS = {
    "head": "Голова",
    "ajna": "Аджна",
    "throat": "Горло",
    "g": "G-центр",
    "heart": "Сердце",
    "sacral": "Сакральный",
    "solar_plexus": "Солнечное сплетение",
    "spleen": "Селезёнка",
    "root": "Корень",
}

TYPE_LABELS = {
    "generator": "Генератор",
    "manifesting_generator": "Манифестирующий генератор",
    "manifestor": "Манифестор",
    "projector": "Проектор",
    "reflector": "Рефлектор",
}

DEFINITION_LABELS = {
    "single": "единое",
    "split": "разделённое",
    "triple_split": "тройное разделение",
    "quadruple_split": "четверное разделение",
    "no_definition": "нет определённости",
}

AUTHORITY_LABELS = {
    "emotional": "эмоциональный",
    "sacral": "сакральный",
    "splenic": "селезёночный",
    "ego": "эго",
    "ego_manifested": "эго (проявленное)",
    "ego_projected": "эго (проецируемое)",
    "self_projected": "самопроецируемый",
    "mental": "ментальный",
    "lunar": "лунный",
}

BODY_LABELS = {
    "sun": "Солнце",
    "earth": "Земля",
    "moon": "Луна",
    "north_node": "Северный узел",
    "south_node": "Южный узел",
    "mercury": "Меркурий",
    "venus": "Венера",
    "mars": "Марс",
    "jupiter": "Юпитер",
    "saturn": "Сатурн",
    "uranus": "Уран",
    "neptune": "Нептун",
    "pluto": "Плутон",
}


@lru_cache(maxsize=1)
def _fonts() -> tuple[str, str]:
    regular = FONT_DIR / "DejaVuSans.ttf"
    bold = FONT_DIR / "DejaVuSans-Bold.ttf"
    if not regular.is_file() or not bold.is_file():
        raise RuntimeError("PDF-шрифты не найдены в assets/fonts")
    pdfmetrics.registerFont(TTFont("DejaVu", str(regular)))
    pdfmetrics.registerFont(TTFont("DejaVu-Bold", str(bold)))
    pdfmetrics.registerFontFamily("DejaVu", normal="DejaVu", bold="DejaVu-Bold")
    return "DejaVu", "DejaVu-Bold"


def _styles() -> dict[str, ParagraphStyle]:
    regular, bold = _fonts()

    def style(
        name: str,
        *,
        font: str | None = None,
        size: float = 10.5,
        leading: float = 17,
        color: colors.Color = PINE,
        **kwargs: Any,
    ) -> ParagraphStyle:
        return ParagraphStyle(
            name,
            fontName=font or regular,
            fontSize=size,
            leading=leading,
            textColor=color,
            alignment=TA_LEFT,
            **kwargs,
        )

    return {
        "kicker": style("kicker", font=bold, size=9, leading=13, color=SIGNAL_INK, spaceAfter=4),
        "title": style("title", font=bold, size=25, leading=30, spaceAfter=6),
        "subtitle": style("subtitle", size=10.5, leading=16, color=INK_SOFT, spaceAfter=14),
        "chapter": style(
            "chapter",
            font=bold,
            size=17,
            leading=22,
            spaceBefore=20,
            spaceAfter=8,
            keepWithNext=True,
        ),
        "subchapter": style(
            "subchapter",
            font=bold,
            size=13,
            leading=18,
            color=SIGNAL_INK,
            spaceBefore=14,
            spaceAfter=6,
            keepWithNext=True,
        ),
        "entry": style(
            "entry",
            font=bold,
            size=11,
            leading=15.5,
            spaceBefore=9,
            spaceAfter=3,
            keepWithNext=True,
        ),
        "body": style("body", size=10.5, leading=17, spaceAfter=7),
        "lead": style("lead", size=10, leading=16, color=INK_SOFT, spaceAfter=9),
        "small": style("small", size=9.2, leading=14.5, color=INK_SOFT, spaceAfter=5),
        "tag": style("tag", size=8.6, leading=12, color=SIGNAL_INK, spaceAfter=4),
        "bullet": style(
            "bullet",
            size=10.5,
            leading=17,
            leftIndent=11,
            firstLineIndent=-9,
            spaceAfter=5,
        ),
        "personal": style(
            "personal", size=10, leading=16, color=INK_SOFT, leftIndent=8, spaceAfter=5
        ),
        "practice": style(
            "practice",
            size=9.8,
            leading=15.5,
            backColor=PAPER_RAISED,
            borderWidth=0.6,
            borderColor=LINE,
            borderPadding=7,
            spaceBefore=4,
            spaceAfter=9,
        ),
        "note": style(
            "note",
            size=9.4,
            leading=15,
            color=SIGNAL_INK,
            backColor=PAPER_RAISED,
            borderPadding=6,
            spaceBefore=5,
            spaceAfter=9,
        ),
        "fact_label": style("fact_label", font=bold, size=9.2, leading=14, color=INK_SOFT),
        "fact_value": style("fact_value", size=10, leading=15.5),
    }


def _text(value: object) -> str:
    return escape(str(value)) if value is not None else ""


def _dict(value: object) -> dict[str, Any]:
    return value if isinstance(value, dict) else {}


def _list(value: object) -> list[Any]:
    return value if isinstance(value, list) else []


def _field(value: object, *path: str) -> Any:
    current: Any = value
    for key in path:
        if not isinstance(current, dict):
            return None
        current = current.get(key)
    return current


def _sources(items: list[Any]) -> str:
    systems = {item.get("system") for item in items if isinstance(item, dict)}
    names = [SYSTEM_LABELS[system] for system in SOURCE_ORDER if system in systems]
    return "Источники: " + " · ".join(names) if names else ""


def _format_date(value: object) -> str:
    if not isinstance(value, str):
        return "Дата не указана"
    try:
        parsed = date.fromisoformat(value[:10])
    except ValueError:
        return value
    return f"{parsed.day} {MONTHS[parsed.month - 1]} {parsed.year}"


def _accuracy(payload: dict[str, Any]) -> str:
    subject = _dict(payload.get("subject"))
    if subject.get("time_accuracy"):
        return str(subject["time_accuracy"])
    kind = str(_field(payload, "range", "kind") or "")
    if kind == "exact":
        return "exact"
    if kind == "approximate_time":
        return "approximate"
    return "unknown"


def _time_text(payload: dict[str, Any], accuracy: str) -> str:
    subject = _dict(payload.get("subject"))
    if accuracy == "unknown" or not subject.get("birth_time"):
        return "Время не указано"
    value = str(subject["birth_time"])[:5]
    if accuracy != "approximate":
        return value
    hours = int(subject.get("approximate_hours") or 1)
    return f"{value} ± {hours} " + ("час" if hours == 1 else "ч")


def _page_decor(canvas, doc) -> None:
    canvas.saveState()
    canvas.setFillColor(PAPER)
    canvas.rect(0, 0, A4[0], A4[1], stroke=0, fill=1)
    canvas.setFillColor(SIGNAL)
    canvas.rect(0, A4[1] - 5 * mm, A4[0], 5 * mm, stroke=0, fill=1)
    canvas.setStrokeColor(LINE)
    canvas.setLineWidth(0.5)
    canvas.line(20 * mm, 18 * mm, A4[0] - 20 * mm, 18 * mm)
    canvas.setFillColor(INK_SOFT)
    canvas.setFont("DejaVu", 8)
    canvas.drawString(20 * mm, 12 * mm, "Forma · единый портрет")
    canvas.drawRightString(A4[0] - 20 * mm, 12 * mm, f"стр. {doc.page}")
    canvas.restoreState()


def _kv_table(rows: list[tuple[str, str]], styles: dict[str, ParagraphStyle]) -> Table:
    data = [
        [
            Paragraph(_text(label), styles["fact_label"]),
            Paragraph(_text(value), styles["fact_value"]),
        ]
        for label, value in rows
        if value not in (None, "")
    ]
    table = Table(data, colWidths=[48 * mm, 122 * mm], hAlign="LEFT")
    table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BACKGROUND", (0, 0), (-1, -1), PAPER_RAISED),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ("LINEBELOW", (0, 0), (-1, -2), 0.4, LINE),
            ]
        )
    )
    return table


def _number_table(rows: list[tuple[str, Any, bool]], styles: dict[str, ParagraphStyle]) -> Table:
    data: list[list[Any]] = []
    for index in range(0, len(rows), 2):
        line: list[Any] = []
        for label, value, master in rows[index : index + 2]:
            title = f"{_text(label)}"
            if master:
                title += ' <font color="#B93F0C">· мастер-число</font>'
            line.extend(
                [
                    Paragraph(title, styles["fact_label"]),
                    Paragraph(_text(value if value is not None else "—"), styles["fact_value"]),
                ]
            )
        if len(line) == 2:
            line.extend([Paragraph("", styles["fact_label"]), Paragraph("", styles["fact_value"])])
        data.append(line)
    table = Table(data, colWidths=[46 * mm, 24 * mm, 46 * mm, 24 * mm], hAlign="LEFT")
    table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BACKGROUND", (0, 0), (-1, -1), PAPER_RAISED),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 5),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    return table


def _add_claims(story: list[Any], claims: list[Any], styles: dict[str, ParagraphStyle]) -> None:
    source = _sources(claims)
    if source:
        story.append(Paragraph(_text(source), styles["tag"]))
    for claim in claims:
        if not isinstance(claim, dict) or not claim.get("text"):
            continue
        story.append(Paragraph(f"• {_text(claim['text'])}", styles["bullet"]))
        if claim.get("explanation"):
            story.append(Paragraph(_text(claim["explanation"]), styles["small"]))


def _add_reading_entry(
    story: list[Any], item: dict[str, Any], styles: dict[str, ParagraphStyle]
) -> None:
    flow: list[Any] = []
    if item.get("title"):
        flow.append(Paragraph(_text(item["title"]), styles["entry"]))
    if item.get("summary"):
        flow.append(Paragraph(_text(item["summary"]), styles["body"]))
    for label, key in (
        ("Сильная сторона", "strength"),
        ("Зона роста", "growth"),
    ):
        if item.get(key):
            flow.append(Paragraph(f"<b>{label}.</b> {_text(item[key])}", styles["body"]))
    if item.get("experiment"):
        flow.append(
            Paragraph(f"<b>Эксперимент.</b> {_text(item['experiment'])}", styles["practice"])
        )
    if flow:
        story.append(KeepTogether(flow))


def _add_hd_chapter(
    story: list[Any], section: dict[str, Any], styles: dict[str, ParagraphStyle]
) -> None:
    flow: list[Any] = [Paragraph(_text(section.get("title")), styles["entry"])]
    if section.get("lead"):
        flow.append(Paragraph(_text(section["lead"]), styles["lead"]))
    for block in _list(section.get("blocks")):
        if not isinstance(block, dict):
            continue
        item: list[Any] = []
        if block.get("title"):
            item.append(Paragraph(_text(block["title"]), styles["subchapter"]))
        if block.get("body"):
            item.append(Paragraph(_text(block["body"]), styles["body"]))
        if block.get("personal"):
            item.append(Paragraph(_text(block["personal"]), styles["personal"]))
        if block.get("practice"):
            item.append(
                Paragraph(f"<b>Практика.</b> {_text(block['practice'])}", styles["practice"])
            )
        if item:
            flow.append(KeepTogether(item))
    if len(flow) > 2:
        story.append(KeepTogether(flow[:2]))
        story.extend(flow[2:])
    else:
        story.extend(flow)


def build_portrait_story(
    payload: dict[str, Any], styles: dict[str, ParagraphStyle] | None = None
) -> list[Any]:
    """Линейная версия того же разбора, который показывает кабинет."""
    styles = styles or _styles()
    story: list[Any] = []

    portrait = _dict(payload.get("portrait"))
    numerology = _dict(payload.get("numerology"))
    astrology = _dict(payload.get("astrology"))
    design = _dict(payload.get("design"))
    subject = _dict(payload.get("subject"))
    order = _dict(payload.get("order"))
    plan = str(order.get("plan") or "free")
    is_free = plan == "free"
    reading = _dict(payload.get("reading")) if not is_free else {}
    accuracy = _accuracy(payload)

    name = subject.get("name") or numerology.get("primary_writing") or "Ваш портрет"
    version = portrait.get("content_version") or "v1"
    kicker = PLAN_LABELS.get(plan, plan)
    story.append(Paragraph(_text(f"{kicker} · {version}"), styles["kicker"]))
    story.append(Paragraph(_text(name), styles["title"]))

    facts: list[tuple[str, str]] = [
        ("Дата рождения", _format_date(subject.get("birth_date"))),
        ("Время", _time_text(payload, accuracy)),
    ]
    if subject.get("place_label"):
        facts.append(("Город", str(subject["place_label"])))
    story.append(_kv_table(facts, styles))
    story.append(Spacer(1, 5 * mm))

    if accuracy == "unknown":
        text = (
            "<b>Время рождения не указано.</b> В портрете оставлено только то, что устойчиво "
            "для всего дня: асцендент, дома и часть карты не рассчитываются."
        )
        if not subject.get("place_label"):
            text += " Город тоже не указан, поэтому проверены все часовые пояса даты."
        story.append(Paragraph(text, styles["note"]))
    elif accuracy == "approximate":
        hours = int(subject.get("approximate_hours") or 1)
        story.append(
            Paragraph(
                f"Время указано приблизительно: показаны элементы, одинаковые "
                f"для окна ±{hours} " + ("час" if hours == 1 else "ч") + ".",
                styles["note"],
            )
        )

    passport: list[tuple[str, str]] = []
    if _field(numerology, "life_path", "value") is not None:
        passport.append(("Путь", str(numerology["life_path"]["value"])))
    if _field(numerology, "birthday_number", "value") is not None:
        passport.append(("День", str(numerology["birthday_number"]["value"])))
    if _field(numerology, "personal_year", "value") is not None:
        year = numerology["personal_year"].get("year")
        suffix = f" · {year}" if year else ""
        passport.append(("Личный год", f"{numerology['personal_year']['value']}{suffix}"))
    primary = _dict(_dict(numerology.get("names")).get(numerology.get("primary_name")))
    for label, key in (
        ("Выражение", "expression"),
        ("Стремление души", "soul_urge"),
        ("Личность", "personality"),
    ):
        if _field(primary, key, "value") is not None:
            passport.append((label, str(primary[key]["value"])))
    for planet in _list(astrology.get("planets")):
        if not isinstance(planet, dict):
            continue
        if planet.get("body") in ("sun", "moon", "mercury", "venus", "mars"):
            passport.append(
                (
                    BODY_LABELS.get(str(planet["body"]), str(planet["body"])),
                    str(planet.get("sign_name") or planet.get("sign") or "—"),
                )
            )
    ascendant = _field(astrology, "angles", "ascendant", "formatted") or _field(
        astrology, "angles", "ascendant", "sign_name"
    )
    if ascendant:
        passport.append(("Асцендент", str(ascendant)))
    elif accuracy != "exact":
        passport.append(("Асцендент", "Нужно время рождения"))
    if design.get("type"):
        passport.append(("Тип", TYPE_LABELS.get(str(design["type"]), str(design["type"]))))
    elif "type" in _list(_field(payload, "range", "unstable")):
        passport.append(("Тип", "Нужно время рождения"))
    authority = design.get("authority_label_ru") or design.get("authority")
    if authority:
        passport.append(("Авторитет", AUTHORITY_LABELS.get(str(authority), str(authority))))
    elif "authority" in _list(_field(payload, "range", "unstable")):
        passport.append(("Авторитет", "Нужно время рождения"))
    if design.get("profile"):
        passport.append(("Профиль", str(design["profile"])))
    if design.get("definition"):
        passport.append(
            (
                "Определённость",
                DEFINITION_LABELS.get(str(design["definition"]), str(design["definition"])),
            )
        )
    if passport:
        story.append(CondPageBreak(60 * mm))
        story.append(_kv_table(passport, styles))

    # Один портрет.
    story.append(Paragraph("Один портрет", styles["chapter"]))
    if portrait.get("intro"):
        story.append(Paragraph(_text(portrait["intro"]), styles["lead"]))
    for section in _list(portrait.get("sections")):
        if not isinstance(section, dict) or not _list(section.get("claims")):
            continue
        story.append(Paragraph(_text(section.get("title")), styles["subchapter"]))
        _add_claims(story, _list(section.get("claims")), styles)
        if section.get("connection"):
            story.append(Paragraph(_text(section["connection"]), styles["personal"]))

    if not is_free:
        summary = _dict(payload.get("ai_summary"))
        if summary:
            story.append(CondPageBreak(70 * mm))
            story.append(Paragraph("Общий вывод", styles["chapter"]))
            if summary.get("lead"):
                story.append(Paragraph(_text(summary["lead"]), styles["body"]))
            for item in _list(summary.get("systems")):
                if not isinstance(item, dict):
                    continue
                story.append(
                    Paragraph(
                        _text(SYSTEM_LABELS.get(str(item.get("system")), item.get("title"))),
                        styles["entry"],
                    )
                )
                if item.get("text"):
                    story.append(Paragraph(_text(item["text"]), styles["body"]))
            if summary.get("synthesis"):
                story.append(Paragraph(_text(summary["synthesis"]), styles["body"]))
            experiments = [item for item in _list(summary.get("experiments")) if item]
            if experiments:
                story.append(Paragraph("Что попробовать", styles["entry"]))
                for index, item in enumerate(experiments, start=1):
                    story.append(Paragraph(f"{index}. {_text(item)}", styles["bullet"]))
            story.append(
                Paragraph(
                    "Текст собран моделью из перечисленных выше утверждений. Он не добавляет "
                    "новых фактов и не заменяет разбор по системам.",
                    styles["small"],
                )
            )
        else:
            story.append(Paragraph("Общий вывод", styles["chapter"]))
            story.append(
                Paragraph(
                    "Общий вывод временно недоступен. Полный разбор по системам ниже.",
                    styles["note"],
                )
            )

        themes = [item for item in _list(portrait.get("themes")) if isinstance(item, dict)]
        if themes:
            story.append(CondPageBreak(70 * mm))
            story.append(Paragraph("Сферы жизни", styles["chapter"]))
            story.append(
                Paragraph(
                    "Те же темы, но в конкретных ситуациях: как вы действуете, решаете "
                    "и общаетесь.",
                    styles["lead"],
                )
            )
            for theme in themes:
                story.append(Paragraph(_text(theme.get("title")), styles["subchapter"]))
                _add_claims(story, _list(theme.get("blocks")), styles)
                if theme.get("connection"):
                    story.append(
                        Paragraph(f"<b>Связь.</b> {_text(theme['connection'])}", styles["personal"])
                    )

        story.append(CondPageBreak(80 * mm))
        story.append(Paragraph("По системам", styles["chapter"]))
        story.append(
            Paragraph(
                "Откуда взялись выводы. Разборы даны по нумерологии, натальной карте "
                "и Human Design.",
                styles["lead"],
            )
        )

        # Нумерология.
        story.append(Paragraph("Нумерология", styles["subchapter"]))
        primary_name = _dict(_dict(numerology.get("names")).get(numerology.get("primary_name")))
        numbers = [
            (
                "Жизненный путь",
                _field(numerology, "life_path", "value"),
                bool(_field(numerology, "life_path", "is_master")),
            ),
            (
                "День рождения",
                _field(numerology, "birthday_number", "value"),
                bool(_field(numerology, "birthday_number", "is_master")),
            ),
            (
                "Личный год",
                _field(numerology, "personal_year", "value"),
                bool(_field(numerology, "personal_year", "is_master")),
            ),
            (
                "Выражение",
                _field(primary_name, "expression", "value"),
                bool(_field(primary_name, "expression", "is_master")),
            ),
            (
                "Стремление души",
                _field(primary_name, "soul_urge", "value"),
                bool(_field(primary_name, "soul_urge", "is_master")),
            ),
            (
                "Личность",
                _field(primary_name, "personality", "value"),
                bool(_field(primary_name, "personality", "is_master")),
            ),
        ]
        story.append(_number_table(numbers, styles))
        if numerology.get("primary_writing"):
            story.append(
                Paragraph(
                    f"Имя: {_text(numerology['primary_writing'])} · "
                    f"{_text(numerology.get('primary_script_label'))}".rstrip(" ·"),
                    styles["small"],
                )
            )
        names = [item for item in _dict(numerology.get("names")).values() if isinstance(item, dict)]
        if len(names) > 1:
            story.append(Paragraph("Все учтённые написания имени", styles["small"]))
            for item in names:
                story.append(
                    Paragraph(
                        f"• {_text(item.get('writing'))} · {_text(item.get('script_label'))}",
                        styles["bullet"],
                    )
                )
        for item in _list(portrait.get("numerology_reading")):
            if isinstance(item, dict):
                _add_reading_entry(story, item, styles)
        method = _field(portrait, "method", "systems", "numerology", "text")
        if method:
            story.append(Paragraph(_text(method), styles["small"]))

        # Натальная карта.
        if astrology:
            story.append(CondPageBreak(60 * mm))
            story.append(Paragraph("Натальная карта", styles["subchapter"]))
            if astrology.get("partial"):
                story.append(
                    Paragraph(
                        "Без точного времени показаны только знаки, одинаковые для всего окна. "
                        "Асцендент и дома требуют точного времени.",
                        styles["note"],
                    )
                )
            unstable = _list(_field(payload, "range", "unstable"))
            planets = _list(astrology.get("planets"))
            planet_rows = [
                (
                    BODY_LABELS.get(str(item.get("body")), str(item.get("body"))),
                    str(item.get("sign_name") or item.get("sign") or "—"),
                )
                for item in _list(astrology.get("planets"))
                if isinstance(item, dict)
            ]
            for code, label in (("sun_sign", "Солнце"), ("moon_sign", "Луна")):
                if code in unstable and not any(
                    isinstance(item, dict) and item.get("body") == label.lower() for item in planets
                ):
                    planet_rows.append((label, "Нужно время рождения"))
            if planet_rows:
                story.append(_kv_table(planet_rows, styles))
            angles = [
                ("Асцендент", _field(astrology, "angles", "ascendant", "formatted")),
                ("MC", _field(astrology, "angles", "mc", "formatted")),
            ]
            house_system = _field(astrology, "houses", "system")
            if house_system:
                angles.append(("Дома", "Плацидус" if house_system == "placidus" else "Целые знаки"))
            angles = [(label, str(value)) for label, value in angles if value]
            if angles:
                story.append(_kv_table(angles, styles))
            elif accuracy != "exact":
                story.append(Paragraph("Асцендент и дома: нужно время рождения.", styles["note"]))
            aspect_names = [
                str(item.get("aspect_name"))
                for item in _list(astrology.get("aspects"))[:8]
                if isinstance(item, dict) and item.get("aspect_name")
            ]
            if aspect_names:
                story.append(Paragraph("Аспекты: " + " · ".join(aspect_names), styles["small"]))
            for item in _list(portrait.get("natal_reading")):
                if isinstance(item, dict):
                    _add_reading_entry(story, item, styles)
            method = _field(portrait, "method", "systems", "astrology", "text")
            if method:
                story.append(Paragraph(_text(method), styles["small"]))

        # Human Design.
        if design:
            story.append(CondPageBreak(65 * mm))
            story.append(Paragraph("Human Design", styles["subchapter"]))
            if design.get("partial"):
                story.append(
                    Paragraph(
                        "Время неизвестно: показаны только элементы, одинаковые для всего "
                        "окна времени.",
                        styles["note"],
                    )
                )
            if "centers" in unstable or "channels" in unstable:
                story.append(
                    Paragraph(
                        "Центры и каналы: нужно время рождения. Остальное оставлено только "
                        "устойчивым.",
                        styles["note"],
                    )
                )
            centers = _dict(design.get("centers"))
            if centers:
                defined = [
                    CENTER_LABELS.get(key, key)
                    for key, state in centers.items()
                    if state == "defined"
                ]
                opened = [
                    CENTER_LABELS.get(key, key)
                    for key, state in centers.items()
                    if state != "defined"
                ]
                story.append(
                    Paragraph(
                        "<b>Определённые центры.</b> " + (_text(", ".join(defined)) or "нет"),
                        styles["small"],
                    )
                )
                story.append(
                    Paragraph(
                        "<b>Открытые центры.</b> " + (_text(", ".join(opened)) or "нет"),
                        styles["small"],
                    )
                )
            for section in _list(reading.get("sections")):
                if not isinstance(section, dict) or section.get("id") == "method":
                    continue
                if plan != "extended" and section.get("id") in ("gates", "channels"):
                    continue
                _add_hd_chapter(story, section, styles)
            details = [item for item in _list(portrait.get("details")) if isinstance(item, dict)]
            if details:
                story.append(CondPageBreak(50 * mm))
                story.append(Paragraph("Ворота и каналы", styles["entry"]))
                source = _sources(details)
                if source:
                    story.append(Paragraph(_text(source), styles["tag"]))
                for kind, label in (("gate", "Ворота"), ("channel", "Каналы")):
                    items = [item for item in details if item.get("kind") == kind]
                    if not items:
                        continue
                    story.append(Paragraph(label, styles["subchapter"]))
                    for item in items:
                        flow = [
                            Paragraph(
                                f"<b>{_text(item.get('title') or item.get('key'))}.</b> "
                                f"{_text(item.get('summary'))}",
                                styles["body"],
                            )
                        ]
                        if item.get("side_note"):
                            flow.append(Paragraph(_text(item["side_note"]), styles["small"]))
                        story.append(KeepTogether(flow))
            method = _field(portrait, "method", "systems", "design", "text")
            if method:
                story.append(Paragraph(_text(method), styles["small"]))
    else:
        story.append(CondPageBreak(60 * mm))
        story.append(Paragraph("В полном портрете больше", styles["entry"]))
        story.append(
            Paragraph(
                "Добавятся все сильные стороны, зоны роста, напряжения, темы и рекомендации, "
                "а также разборы по трём системам и PDF.",
                styles["lead"],
            )
        )
        story.append(Paragraph("Сферы жизни", styles["chapter"]))
        story.append(Paragraph("Сферы жизни откроются в полном портрете.", styles["note"]))
        story.append(Paragraph("По системам", styles["chapter"]))
        story.append(
            Paragraph(
                "Подробные блоки по нумерологии, натальной карте и Human Design открываются "
                "в полном и расширенном портрете.",
                styles["note"],
            )
        )

    # Как посчитано.
    story.append(CondPageBreak(70 * mm))
    story.append(Paragraph("Метод и точность", styles["tag"]))
    story.append(Paragraph("Как посчитано", styles["chapter"]))
    method = _dict(portrait.get("method"))
    if method.get("text"):
        story.append(Paragraph(_text(method["text"]), styles["body"]))
    accuracy_label = {
        "exact": "точное время",
        "approximate": "примерное время",
        "unknown": "время неизвестно",
    }.get(accuracy, accuracy)
    method_facts = [
        (
            "Версия расчёта",
            str(method.get("calc_version") or portrait.get("calc_version") or "—"),
        ),
        (
            "Версия контента",
            str(method.get("content_version") or portrait.get("content_version") or "—"),
        ),
        ("Точность", accuracy_label),
    ]
    story.append(_kv_table(method_facts, styles))
    missing = [item for item in _list(method.get("missing") or portrait.get("missing")) if item]
    if missing:
        labels = {
            "birth_time": "время рождения",
            "birth_place": "город рождения",
        }
        names = ", ".join(labels.get(str(item), str(item)) for item in missing)
        story.append(Paragraph(f"Не рассчитано: {names}.", styles["small"]))
    range_data = _dict(payload.get("range"))
    hint = range_data.get("hint")
    if hint:
        story.append(Paragraph(_text(hint), styles["small"]))
    window = _dict(range_data.get("window"))
    samples = window.get("samples")
    if samples:
        step = window.get("step_minutes")
        suffix = f", шаг {step} минут" if step else ""
        story.append(Paragraph(f"Проверено отсчётов: {samples}{suffix}.", styles["small"]))
    return story


def build_portrait_pdf(payload: dict[str, Any]) -> bytes:
    """Собрать PDF из сохранённого ответа `/portraits`."""
    _fonts()
    styles = _styles()
    buffer = io.BytesIO()
    document = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=20 * mm,
        rightMargin=20 * mm,
        topMargin=18 * mm,
        bottomMargin=22 * mm,
        title="Forma — единый портрет",
        author="Forma",
    )
    document.build(
        build_portrait_story(payload, styles),
        onFirstPage=_page_decor,
        onLaterPages=_page_decor,
    )
    return buffer.getvalue()
