"""PDF-отчёт «Полный портрет»: серверный рендер без браузера.

Использует ReportLab и локальный шрифт DejaVu Sans с кириллицей. Отчёт
собирается только из сохранённого JSON, поэтому одинаковый портрет даёт
одинаковый документ и не требует обращений к эфемеридам.
"""

from __future__ import annotations

import io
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

from hd_core.interpretation import build_interpretation

FONT_DIR = Path(__file__).resolve().parents[1] / "assets" / "fonts"

PINE = colors.HexColor("#013230")
PAPER = colors.HexColor("#F3EBDD")
SIGNAL = colors.HexColor("#FF6A1F")
INK_SOFT = colors.HexColor("#4F625C")
LINE = colors.HexColor("#D8CFBE")

LEVEL_LABELS = {"basic": "базовый", "extended": "расширенный"}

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
    "emotional": "Эмоциональный",
    "sacral": "Сакральный",
    "splenic": "Селезёночный",
    "ego": "Эго",
    "self_projected": "Самопроецируемый",
    "mental": "Ментальный (средовой)",
    "lunar": "Лунный",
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
    regular, _bold = _fonts()
    return {
        "kicker": ParagraphStyle(
            "kicker",
            fontName=regular,
            fontSize=8.5,
            leading=12,
            textColor=INK_SOFT,
            spaceAfter=6,
            alignment=TA_LEFT,
        ),
        "title": ParagraphStyle(
            "title", fontName=regular, fontSize=26, leading=31, textColor=PINE, spaceAfter=6
        ),
        "subtitle": ParagraphStyle(
            "subtitle", fontName=regular, fontSize=11.5, leading=17, textColor=INK_SOFT
        ),
        "h2": ParagraphStyle(
            "h2",
            fontName=regular,
            fontSize=15,
            leading=20,
            textColor=PINE,
            spaceBefore=14,
            spaceAfter=6,
        ),
        "h3": ParagraphStyle(
            "h3", fontName=regular, fontSize=10.5, leading=14, textColor=PINE, spaceAfter=2
        ),
        "body": ParagraphStyle(
            "body", fontName=regular, fontSize=9.8, leading=14.6, textColor=PINE, spaceAfter=5
        ),
        "small": ParagraphStyle(
            "small", fontName=regular, fontSize=8.4, leading=12.2, textColor=INK_SOFT
        ),
        "claim": ParagraphStyle(
            "claim", fontName=regular, fontSize=9.8, leading=14.4, textColor=PINE, spaceAfter=6
        ),
        "h4": ParagraphStyle(
            "h4",
            fontName=regular,
            fontSize=9.8,
            leading=13.6,
            textColor=PINE,
            spaceBefore=3,
            spaceAfter=1,
        ),
        "practice": ParagraphStyle(
            "practice",
            fontName=regular,
            fontSize=8.6,
            leading=12.4,
            textColor=INK_SOFT,
            leftIndent=6,
            borderPadding=4,
            backColor=colors.HexColor("#EDE4D4"),
            spaceBefore=2,
            spaceAfter=6,
        ),
    }


def _text(value: object) -> str:
    return escape(str(value)) if value is not None else ""


def _page_decor(canvas, doc) -> None:
    canvas.saveState()
    canvas.setFillColor(PAPER)
    canvas.rect(0, 0, A4[0], A4[1], stroke=0, fill=1)
    canvas.setFillColor(SIGNAL)
    canvas.rect(0, A4[1] - 6 * mm, A4[0], 6 * mm, stroke=0, fill=1)
    canvas.setFillColor(INK_SOFT)
    canvas.setFont("DejaVu", 7.6)
    canvas.drawString(20 * mm, 12 * mm, "Forma · единый портрет")
    canvas.drawRightString(A4[0] - 20 * mm, 12 * mm, f"стр. {doc.page}")
    canvas.restoreState()


def _kv_table(rows: list[tuple[str, str]], styles: dict[str, ParagraphStyle]) -> Table:
    data = [
        [Paragraph(_text(label), styles["small"]), Paragraph(_text(value), styles["body"])]
        for label, value in rows
    ]
    table = Table(data, colWidths=[46 * mm, 124 * mm], hAlign="LEFT")
    table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE),
            ]
        )
    )
    return table


def _field(payload: dict[str, Any], *path: str) -> Any:
    value: Any = payload
    for key in path:
        if not isinstance(value, dict):
            return None
        value = value.get(key)
    return value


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
        topMargin=20 * mm,
        bottomMargin=20 * mm,
        title="Forma — единый портрет",
        author="Forma",
    )
    story: list[Any] = []

    portrait = payload.get("portrait") if isinstance(payload.get("portrait"), dict) else {}
    numerology = payload.get("numerology") if isinstance(payload.get("numerology"), dict) else {}
    astro = payload.get("astrology") if isinstance(payload.get("astrology"), dict) else {}
    design = payload.get("design") if isinstance(payload.get("design"), dict) else {}
    level = str(portrait.get("level") or "basic")
    reading = payload.get("reading") if isinstance(payload.get("reading"), dict) else None
    if reading is None and design and design.get("activations") and not design.get("partial"):
        try:
            reading = build_interpretation(design)
        except (KeyError, TypeError, ValueError):
            reading = None

    name = numerology.get("primary_writing") or "Портрет"
    story.append(Paragraph("FORMA · ЕДИНЫЙ ПОРТРЕТ", styles["kicker"]))
    story.append(Paragraph(_text(name), styles["title"]))
    subtitle = f"Уровень точности: {LEVEL_LABELS.get(level, level)}"
    if numerology.get("primary_script_label"):
        subtitle += f" · написание: {numerology['primary_script_label']}"
    story.append(Paragraph(_text(subtitle), styles["subtitle"]))
    story.append(Spacer(1, 5 * mm))
    story.append(
        Paragraph(
            _text(
                portrait.get("intro")
                or "Портрет собран из нумерологии, натальной карты и Human Design."
            ),
            styles["body"],
        )
    )

    sections = portrait.get("sections") or []
    titles = {
        "essence": "Суть",
        "strengths": "Сильные стороны",
        "growth": "Зоны роста",
        "tensions": "Напряжения",
        "week": "Рекомендации на неделю",
    }
    for section in sections:
        if not isinstance(section, dict):
            continue
        claims = section.get("claims") or []
        if not claims:
            continue
        heading = titles.get(section.get("id"), section.get("title"))
        block: list[Any] = [Paragraph(_text(heading), styles["h2"])]
        for claim in claims:
            text = claim.get("text") if isinstance(claim, dict) else None
            if text:
                block.append(Paragraph(f"• {_text(text)}", styles["claim"]))
        story.append(KeepTogether(block))

    numerology_reading = portrait.get("numerology_reading") or []
    if isinstance(numerology_reading, list) and numerology_reading:
        story.append(CondPageBreak(70 * mm))
        story.append(Paragraph("Числа: что они означают", styles["h2"]))
        for item in numerology_reading:
            if not isinstance(item, dict):
                continue
            flow = [Paragraph(_text(item.get("title")), styles["h3"])]
            if item.get("summary"):
                flow.append(Paragraph(_text(item["summary"]), styles["body"]))
            for label, key in (
                ("Сильная сторона", "strength"),
                ("Зона роста", "growth"),
                ("Эксперимент", "experiment"),
            ):
                value = item.get(key)
                if value:
                    flow.append(Paragraph(f"<b>{label}.</b> {_text(value)}", styles["body"]))
            story.append(KeepTogether(flow))

    if numerology:
        life_path = _field(numerology, "life_path", "value")
        rows = [
            ("Число жизненного пути", str(life_path) if life_path is not None else "—"),
            ("Число дня рождения", str(_field(numerology, "birthday_number", "value") or "—")),
            (
                "Личный год",
                "{} · {}".format(
                    _field(numerology, "personal_year", "value"),
                    _field(numerology, "personal_year", "year"),
                ),
            ),
        ]
        names = numerology.get("names") or {}
        primary = numerology.get("primary_name")
        if isinstance(names, dict) and primary in names:
            chosen = names[primary]
            rows.extend(
                [
                    ("Выражение", f"{_field(chosen, 'expression', 'label')}"),
                    ("Стремление души", f"{_field(chosen, 'soul_urge', 'label')}"),
                    ("Число личности", f"{_field(chosen, 'personality', 'label')}"),
                ]
            )
            rows.append(("Написание", f"{chosen.get('writing')} · {chosen.get('script_label')}"))
        story.append(CondPageBreak(70 * mm))
        story.append(Paragraph("Нумерология", styles["h2"]))
        story.append(_kv_table(rows, styles))

    planets = astro.get("planets") or []
    if planets:
        story.append(Paragraph("Натальная карта", styles["h2"]))
        data = [["Тело", "Положение"]]
        for planet in planets:
            if isinstance(planet, dict):
                data.append(
                    [
                        BODY_LABELS.get(str(planet.get("body")), str(planet.get("body"))),
                        str(planet.get("formatted") or planet.get("sign", "")),
                    ]
                )
        table = Table(data, colWidths=[50 * mm, 120 * mm], hAlign="LEFT")
        table.setStyle(
            TableStyle(
                [
                    ("FONT", (0, 0), (-1, -1), "DejaVu", 9),
                    ("TEXTCOLOR", (0, 0), (-1, -1), PINE),
                    ("TEXTCOLOR", (0, 0), (-1, 0), INK_SOFT),
                    ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                ]
            )
        )
        story.append(table)
        ascendant = _field(astro, "angles", "ascendant", "formatted")
        if ascendant:
            story.append(Spacer(1, 2 * mm))
            story.append(Paragraph(f"Асцендент: {_text(ascendant)}", styles["body"]))
        houses = astro.get("houses") or {}
        if isinstance(houses, dict) and houses.get("system"):
            label = "Целые знаки" if houses["system"] == "whole_sign" else "Плацидус"
            story.append(Paragraph(f"Система домов: {label}", styles["small"]))
        aspects = astro.get("aspects") or []
        if aspects:
            story.append(Paragraph("Аспекты", styles["h3"]))
            for aspect in aspects[:12]:
                if isinstance(aspect, dict):
                    story.append(
                        Paragraph(
                            f"{BODY_LABELS.get(aspect.get('a'), aspect.get('a'))} — "
                            f"{BODY_LABELS.get(aspect.get('b'), aspect.get('b'))}: "
                            f"{_text(aspect.get('aspect_name'))} "
                            f"(орб {round(float(aspect.get('orb') or 0), 1)}°)",
                            styles["small"],
                        )
                    )

    natal_reading = portrait.get("natal_reading") or []
    if isinstance(natal_reading, list) and natal_reading:
        story.append(CondPageBreak(60 * mm))
        story.append(Paragraph("Что говорит карта", styles["h2"]))
        for item in natal_reading:
            if not isinstance(item, dict):
                continue
            story.append(Paragraph(_text(item.get("title")), styles["h3"]))
            story.append(Paragraph(_text(item.get("summary")), styles["body"]))
            for label, key in (
                ("Сильная сторона", "strength"),
                ("Зона роста", "growth"),
                ("Эксперимент", "experiment"),
            ):
                value = item.get(key)
                if value:
                    story.append(Paragraph(f"<b>{label}.</b> {_text(value)}", styles["body"]))

    if design:
        story.append(Paragraph("Human Design", styles["h2"]))
        rows = [
            ("Тип", TYPE_LABELS.get(str(design.get("type")), str(design.get("type")))),
            (
                "Авторитет",
                AUTHORITY_LABELS.get(str(design.get("authority")), str(design.get("authority"))),
            ),
            ("Профиль", str(design.get("profile") or "—")),
            (
                "Определённость",
                DEFINITION_LABELS.get(
                    str(design.get("definition")), str(design.get("definition") or "—")
                ),
            ),
        ]
        centers = design.get("centers") or {}
        if isinstance(centers, dict) and centers:
            defined = [
                CENTER_LABELS.get(key, key) for key, state in centers.items() if state == "defined"
            ]
            opened = [
                CENTER_LABELS.get(key, key) for key, state in centers.items() if state != "defined"
            ]
            rows.append(("Определённые центры", ", ".join(defined) or "нет"))
            rows.append(("Открытые центры", ", ".join(opened) or "нет"))
        channels = design.get("channels") or []
        rows.append(("Каналы", ", ".join(str(channel) for channel in channels) or "нет"))
        if design.get("partial"):
            rows.append(("Примечание", "Показаны только элементы, устойчивые для окна времени."))
        story.append(_kv_table(rows, styles))

    if reading:
        story.append(CondPageBreak(80 * mm))
        story.append(Paragraph(_text(reading.get("title") or "Полный разбор карты"), styles["h2"]))
        if reading.get("intro"):
            story.append(Paragraph(_text(reading["intro"]), styles["body"]))
        for section in reading.get("sections") or []:
            if not isinstance(section, dict) or section.get("id") in {"gates", "method"}:
                continue
            story.append(Paragraph(_text(section.get("title")), styles["h2"]))
            if section.get("lead"):
                story.append(Paragraph(_text(section["lead"]), styles["small"]))
            for block in section.get("blocks") or []:
                if not isinstance(block, dict):
                    continue
                flow: list[Any] = [Paragraph(_text(block.get("title")), styles["h4"])]
                if block.get("body"):
                    flow.append(Paragraph(_text(block["body"]), styles["body"]))
                if block.get("personal"):
                    flow.append(Paragraph(_text(block["personal"]), styles["small"]))
                if block.get("practice"):
                    flow.append(
                        Paragraph(
                            f"<b>Практика.</b> {_text(block['practice'])}", styles["practice"]
                        )
                    )
                story.append(KeepTogether(flow))

    story.append(CondPageBreak(80 * mm))
    story.append(Paragraph("Как посчитано", styles["h2"]))
    method = portrait.get("method") or {}
    method_text = method.get("text") or "Расчёт выполнен детерминированно."
    story.append(Paragraph(_text(method_text), styles["body"]))
    story.append(Spacer(1, 3 * mm))
    story.append(
        Paragraph(
            "Системы самопознания не имеют научного подтверждения. Этот документ — "
            "инструмент саморефлексии, а не характеристика человека, диагноз, прогноз "
            "или рекомендация в вопросах здоровья, денег и права.",
            styles["small"],
        )
    )

    details = portrait.get("details") or []
    if isinstance(details, list) and details:
        story.append(CondPageBreak(70 * mm))
        story.append(Paragraph("Справочник: ворота и каналы", styles["h2"]))
        for item in details:
            if not isinstance(item, dict):
                continue
            flow = [Paragraph(_text(item.get("title") or item.get("key")), styles["h4"])]
            if item.get("side_note"):
                flow.append(Paragraph(_text(item["side_note"]), styles["small"]))
            if item.get("summary"):
                flow.append(Paragraph(_text(item["summary"]), styles["body"]))
            for label, key in (
                ("Сильная сторона", "strength"),
                ("Зона роста", "growth"),
                ("Эксперимент", "experiment"),
            ):
                value = item.get(key)
                if value:
                    flow.append(Paragraph(f"<b>{label}.</b> {_text(value)}", styles["small"]))
            story.append(KeepTogether(flow))

    document.build(story, onFirstPage=_page_decor, onLaterPages=_page_decor)
    return buffer.getvalue()
