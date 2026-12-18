from __future__ import annotations

import asyncio
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from cryptography.fernet import Fernet

from hd_api import ai as ai_module
from hd_api import suggest
from hd_api.app import create_app
from hd_api.auth import ROLE_FREE_UNLIMITED, AuthStore, reset_auth_store_for_tests
from hd_api.suggest import build_suggestions, direction_for, local_suggestions

PORTRAIT = {
    "order": {"plan": "extended"},
    "portrait": {
        "level": "extended",
        "sections": [
            {
                "id": "essence",
                "title": "Суть",
                "claims": [
                    {
                        "system": "astrology",
                        "system_label": "Натальная карта",
                        "text": "Спокойная настойчивость.",
                    },
                ],
            }
        ],
        "numerology_reading": [
            {
                "title": "Число пути",
                "summary": "Тяга к структуре и завершению.",
                "growth": "Нетерпение к чужому темпу и трудности с принятием помощи.",
                "experiment": "Неделю фиксировать свой следующий шаг в проектах.",
                "tags": ["достижения", "структура"],
            }
        ],
    },
}


class SuggestRulesTests(unittest.TestCase):
    def setUp(self) -> None:
        # Правила проверяем без внешнего провайдера, даже если ключи есть в окружении.
        self.env = mock.patch.dict(os.environ, {"OPENROUTER_API_KEY": "", "MISTRAL_API_KEY": ""})
        self.env.start()
        os.environ.pop("FORMA_FREELLMAPI_KEY", None)

    def tearDown(self) -> None:
        self.env.stop()

    def test_thought_becomes_testable_hypothesis(self) -> None:
        result = build_suggestions(
            "Кажется, я постоянно откладываю большие проекты на работе", PORTRAIT, []
        )
        self.assertEqual(result["engine"], "rules")
        suggestions = result["suggestions"]
        self.assertGreaterEqual(len(suggestions), 2)
        first = suggestions[0]
        self.assertEqual(first["id"], "s1")
        self.assertEqual(first["type"], "hypothesis")
        self.assertIn("Когда", first["hypothesis"])
        self.assertIn("возможно", first["hypothesis"])
        self.assertEqual(first["direction"], "career")
        # Основание берётся из портрета, а не придумывается.
        self.assertIn("Нумерология", first["basis"])
        self.assertIn("Нетерпение", first["basis"])

    def test_note_without_portrait_is_honest_about_it(self) -> None:
        result = local_suggestions("Хочу научиться лучше концентрироваться", None, [])
        self.assertEqual(result[0]["direction"], "energy")
        self.assertIn("не даёт опоры", result[0]["basis"])

    def test_related_card_is_offered_as_history_link(self) -> None:
        items = [
            {
                "id": "card-1",
                "title": "Переход от идеи к завершению проекта",
                "status": "in_progress",
                "direction": "career",
                "kind": "hypothesis",
                "created_at": "2026-11-28T09:00:00+00:00",
                "checkins": [],
            }
        ]
        result = local_suggestions("Опять не довожу проект до конца", None, items)
        link = next(entry for entry in result if entry["type"] == "link")
        self.assertEqual(link["card_id"], "card-1")
        self.assertIn("История", link["basis"])

    def test_decision_topic_maps_to_a_board_direction(self) -> None:
        self.assertEqual(direction_for("долго выбираю из нескольких вариантов"), "decisions")
        result = local_suggestions("долго выбираю из нескольких вариантов", None, [])
        allowed = {"self", "energy", "relationships", "career", "creativity", "habits", "emotions"}
        self.assertIn(result[0]["direction"], allowed)

    def test_ai_answer_is_validated_and_falls_back(self) -> None:
        raw = {
            "suggestions": [
                {
                    "type": "hypothesis",
                    "title": "Проверить первый шаг",
                    "hypothesis": "Когда шаг не назван, возможно, вернуться к задаче труднее.",
                    "experiment": "Неделю называть один шаг на день.",
                    "basis": "Ваша запись",
                    "direction": "career",
                    "card_id": "",
                },
                {
                    "type": "hypothesis",
                    "title": "Ярлык",
                    "hypothesis": "Вы склонны бросать начатое.",
                    "experiment": "",
                    "basis": "Портрет",
                    "direction": "career",
                    "card_id": "",
                },
                {
                    "type": "link",
                    "title": "К карточке",
                    "hypothesis": "",
                    "experiment": "",
                    "basis": "История",
                    "direction": "career",
                    "card_id": "missing-card",
                },
                {
                    "type": "diagnosis",
                    "title": "Вы прокрастинатор",
                    "hypothesis": "Вы такой.",
                },
            ]
        }
        with mock.patch.object(suggest, "provider_config", return_value=()):
            with mock.patch.object(suggest, "call_provider_json", return_value=raw):
                result = build_suggestions("Не довожу проекты до конца", PORTRAIT, [])
        self.assertEqual(result["engine"], "ai")
        self.assertEqual(len(result["suggestions"]), 1)
        self.assertEqual(result["suggestions"][0]["type"], "hypothesis")

    def test_ai_experiment_without_hypothesis_is_accepted(self) -> None:
        raw = {
            "suggestions": [
                {
                    "type": "experiment",
                    "title": "Утро без переписки",
                    "hypothesis": "",
                    "experiment": "Три утра подряд поработайте 30 минут до открытия чатов.",
                    "basis": "Слова из записи",
                    "direction": "habits",
                    "card_id": "",
                },
                {
                    "type": "experiment",
                    "title": "Пустое действие",
                    "hypothesis": "",
                    "experiment": "",
                    "basis": "Слова из записи",
                    "direction": "habits",
                    "card_id": "",
                },
            ]
        }
        with mock.patch.object(suggest, "provider_config", return_value=()):
            with mock.patch.object(suggest, "call_provider_json", return_value=raw):
                result = build_suggestions(
                    "После утренней переписки трудно сосредоточиться на работе", PORTRAIT, []
                )
        self.assertEqual(result["engine"], "ai")
        self.assertEqual(len(result["suggestions"]), 1)
        self.assertEqual(result["suggestions"][0]["type"], "experiment")
        self.assertIn("до открытия чатов", result["suggestions"][0]["experiment"])

    def test_provider_failure_keeps_rules_working(self) -> None:
        with mock.patch.object(suggest, "provider_config", return_value=()):
            with mock.patch.object(
                suggest, "call_provider_json", side_effect=RuntimeError("no network")
            ):
                result = build_suggestions("Снова не довожу проект до конца", PORTRAIT, [])
        self.assertEqual(result["engine"], "rules")
        self.assertTrue(result["suggestions"])

    def test_contacts_are_removed_before_anything_else(self) -> None:
        cleaned = suggest.clean_thought("Пишу на почту marck@example.com и +7 999 123-45-67")
        self.assertNotIn("example.com", cleaned)
        self.assertNotIn("999", cleaned)


class SuggestApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(
            os.environ,
            {
                "HD_AUTH_DB_PATH": str(Path(self.tempdir.name) / "auth.sqlite3"),
                "HD_DATABASE_PATH": str(Path(self.tempdir.name) / "library.sqlite3"),
                "HD_DATA_ENCRYPTION_KEY": Fernet.generate_key().decode("ascii"),
                "HD_ENV": "development",
                "HD_PUBLIC_ORIGIN": "",
                "OPENROUTER_API_KEY": "",
                "MISTRAL_API_KEY": "",
            },
        )
        self.env.start()
        reset_auth_store_for_tests()
        self.app = create_app()
        self.auth = AuthStore(Path(self.tempdir.name) / "auth.sqlite3")
        self.user = self.auth.ensure_user("alice@example.com", "Tpmndf123")
        self.session = self.auth.create_session(self.user.id)

    def tearDown(self) -> None:
        reset_auth_store_for_tests()
        self.env.stop()
        self.tempdir.cleanup()

    def client(self, session: str | None = None) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=self.app),
            base_url="http://test",
            cookies={"forma_session": session} if session else {},
        )

    def test_requires_login_and_returns_grounded_steps(self) -> None:
        async def flow() -> None:
            async with self.client() as guest:
                denied = await guest.post("/me/suggestions", json={"text": "Не довожу проекты"})
                self.assertEqual(denied.status_code, 401)

            async with self.client(self.session) as client:
                saved = await client.post(
                    "/me/portraits",
                    json={"portrait": PORTRAIT, "consent": True, "consent_version": "1"},
                )
                self.assertEqual(saved.status_code, 201, saved.text)
                response = await client.post(
                    "/me/suggestions",
                    json={
                        "text": "Кажется, я берусь за несколько проектов и не довожу их до конца"
                    },
                )
            self.assertEqual(response.status_code, 200, response.text)
            body = response.json()
            self.assertEqual(body["engine"], "rules")
            self.assertEqual(body["suggestions"][0]["type"], "hypothesis")
            self.assertIn("Когда", body["suggestions"][0]["hypothesis"])

        asyncio.run(flow())

    def test_short_note_is_rejected(self) -> None:
        async def flow() -> None:
            async with self.client(self.session) as client:
                response = await client.post("/me/suggestions", json={"text": "ok"})
            self.assertEqual(response.status_code, 422)

        asyncio.run(flow())

    def test_saved_conclusion_is_reused_without_a_provider(self) -> None:
        """Открытие портрета не должно собирать вывод, который уже был."""
        self.auth.set_role(self.user.id, ROLE_FREE_UNLIMITED)
        summary = {
            "lead": "Вместе",
            "systems": [],
            "synthesis": "Связь",
            "experiments": [],
        }

        async def flow() -> None:
            with mock.patch.dict(
                os.environ,
                {"FORMA_AI_CACHE_DIR": str(Path(self.tempdir.name) / "ai-cache")},
            ):
                async with self.client(self.session) as client:
                    saved = await client.post(
                        "/me/portraits",
                        json={"portrait": PORTRAIT, "consent": True, "consent_version": "1"},
                    )
                    self.assertEqual(saved.status_code, 201, saved.text)
                    portrait_id = saved.json()["portrait"]["id"]
                    # Строка портрета сохранилась без вывода, но текст уже есть.
                    ai_module.remember_summary(PORTRAIT["portrait"], summary)
                    response = await client.get(f"/me/portraits/{portrait_id}")
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["ai_summary"], summary)

        asyncio.run(flow())

    def test_reflection_privacy_and_fallback(self) -> None:
        async def flow() -> None:
            data = {
                "turns": [{"question": "Что важно?", "answer": "Покой alice@example.com"}],
                "consent": True,
            }
            async with self.client() as guest:
                denied = await guest.post("/me/reflection", json=data)
                self.assertEqual(denied.status_code, 401)
            async with self.client(self.session) as client:
                url = "/me/reflection"
                invalid = await client.post(url, json={**data, "consent": False})
                self.assertEqual(invalid.status_code, 422)
                fallback = await client.post(url, json=data)
                self.assertTrue(fallback.json()["unavailable"])
                reply = {"message": "Что даёт покой?", "choices": ["Тишина", "Люди"]}
                with mock.patch.object(ai_module, "call_provider_json", return_value=reply) as call:
                    response = await client.post(url, json=data)
                    self.assertEqual(response.json(), reply)
                    self.assertEqual(response.headers["cache-control"], "no-store")
                    self.assertNotIn("alice@", call.call_args.args[1])
                    self.assertIn("Покой", call.call_args.args[1])
                    call.return_value = {"message": []}
                    self.assertTrue((await client.post(url, json=data)).json()["unavailable"])

        asyncio.run(flow())
