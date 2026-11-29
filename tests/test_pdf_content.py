from __future__ import annotations

import unittest
from typing import Any

from reportlab.platypus import KeepTogether, Paragraph, Table

from hd_api.pdf import build_portrait_story
from hd_core.interpretation import build_interpretation


def _texts(flowables: list[Any]) -> list[str]:
    result: list[str] = []
    for item in flowables:
        if isinstance(item, Paragraph):
            result.append(item.text)
        elif isinstance(item, Table):
            for row in item._cellvalues:
                for cell in row:
                    if isinstance(cell, Paragraph):
                        result.append(cell.text)
        elif isinstance(item, KeepTogether):
            result.extend(_texts(list(item._content)))
    return result


def _payload(plan: str = "extended") -> dict[str, Any]:
    return {
        "order": {"plan": plan},
        "subject": {
            "name": "Мария",
            "birth_date": "1990-05-12",
            "birth_time": "09:30",
            "time_accuracy": "exact",
            "place_label": "Москва",
        },
        "portrait": {
            "level": "extended",
            "content_version": "v7",
            "intro": "Вводный текст портрета.",
            "sections": [
                {
                    "id": "essence",
                    "title": "Суть",
                    "claims": [
                        {
                            "text": "Уникальная связь синтеза.",
                            "explanation": "Пояснение к связи.",
                            "system": "design",
                        }
                    ],
                    "connection": "Связь между системами.",
                }
            ],
            "themes": [
                {
                    "id": "work",
                    "title": "Работа",
                    "blocks": [{"text": "Тема из кабинета.", "system": "numerology"}],
                    "connection": "Связь темы.",
                }
            ],
            "details": [
                {
                    "kind": "gate",
                    "key": "gate-10",
                    "title": "Ворота 10",
                    "summary": "Сводка ворот.",
                    "strength": "Не должно попасть в PDF.",
                    "system": "design",
                }
            ],
            "method": {
                "text": "Метод портрета.",
                "calc_version": "c3",
                "content_version": "v7",
                "systems": {"design": {"text": "Метод дизайна."}},
            },
        },
        "numerology": {
            "primary_writing": "Мария",
            "life_path": {"value": 5},
            "birthday_number": {"value": 2},
            "personal_year": {"value": 1, "year": 2026},
            "names": {},
        },
        "astrology": {"planets": []},
        "design": {
            "type": "projector",
            "authority": "splenic",
            "activations": [{"gate": 10}],
            "centers": {"spleen": "defined"},
        },
        "reading": {
            "title": "Полный разбор",
            "intro": "Разбор из сохранённого снимка.",
            "sections": [
                {
                    "id": "type",
                    "title": "Тип",
                    "lead": "Вводка типа.",
                    "blocks": [
                        {
                            "title": "Проектор",
                            "body": "Текст из кабинета.",
                            "personal": "Личное замечание.",
                            "practice": "Практика из разбора.",
                        }
                    ],
                },
                {
                    "id": "gates",
                    "title": "Ворота",
                    "lead": "Активированные ворота.",
                    "blocks": [{"title": "Ворота 10", "body": "Только для расширенного."}],
                },
            ],
        },
        "ai_summary": {
            "lead": "Общий вывод из кабинета.",
            "systems": [{"system": "design", "text": "Системный текст."}],
            "synthesis": "Итог.",
            "experiments": ["Попробовать шаг."],
        },
    }


class PdfContentTests(unittest.TestCase):
    def test_pdf_uses_the_same_stored_reading_as_the_cabinet(self) -> None:
        texts = _texts(build_portrait_story(_payload()))
        joined = "\n".join(texts)
        for expected in (
            "Мария",
            "Расширенный · v7",
            "Вводный текст портрета.",
            "Уникальная связь синтеза.",
            "Пояснение к связи.",
            "Связь между системами.",
            "Общий вывод из кабинета.",
            "Системный текст.",
            "Попробовать шаг.",
            "Сферы жизни",
            "Тема из кабинета.",
            "Связь темы.",
            "Текст из кабинета.",
            "Личное замечание.",
            "Практика из разбора.",
            "Ворота и каналы",
            "Метод портрета.",
            "Метод дизайна.",
        ):
            self.assertIn(expected, joined)
        self.assertNotIn("Не должно попасть в PDF.", joined)

    def test_free_pdf_does_not_regenerate_paid_reading(self) -> None:
        payload = _payload("free")
        payload.pop("reading")
        reading = build_interpretation(payload["design"])
        generated_titles = [
            str(section.get("title"))
            for section in reading["sections"]
            if section.get("title") != "Сферы жизни"
        ]

        texts = "\n".join(_texts(build_portrait_story(payload)))
        for title in generated_titles:
            self.assertNotIn(title, texts)
        for paid_text in (
            "Общий вывод из кабинета.",
            "Тема из кабинета.",
            "Текст из кабинета.",
            "Только для расширенного.",
            "Сводка ворот.",
        ):
            self.assertNotIn(paid_text, texts)
        self.assertIn("В полном портрете больше", texts)
        self.assertIn("Сферы жизни откроются в полном портрете.", texts)

    def test_gates_and_channels_follow_the_plan(self) -> None:
        full = "\n".join(_texts(build_portrait_story(_payload("full"))))
        self.assertIn("Тип", full)
        self.assertNotIn("Только для расширенного.", full)

        extended = "\n".join(_texts(build_portrait_story(_payload("extended"))))
        self.assertIn("Только для расширенного.", extended)
        self.assertIn("Ворота 10", extended)

    def test_old_minimal_payload_still_builds(self) -> None:
        texts = "\n".join(_texts(build_portrait_story({})))
        self.assertIn("Как посчитано", texts)
        self.assertIn("Время не указано", texts)


if __name__ == "__main__":
    unittest.main()
