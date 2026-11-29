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
from hd_api.app import create_app
from hd_api.auth import AuthStore, ROLE_FREE_UNLIMITED, reset_auth_store_for_tests
from hd_api.library import LibraryUnavailable, PortraitLibrary, PortraitLimitError
from hd_api.pdf import build_portrait_pdf

PORTRAIT: dict[str, object] = {
    "portrait": {
        "level": "extended",
        "intro": "Портрет собран из трёх систем.",
        "sections": [
            {"id": "essence", "title": "Суть", "claims": [{"text": "Спокойная настойчивость."}]},
            {"id": "week", "title": "Неделя", "claims": [{"text": "Один разговор важнее десяти."}]},
        ],
        "method": {"text": "Skyfield DE440s, Плацидус."},
    },
    "numerology": {
        "primary_writing": "Марк",
        "primary_name": "latin",
        "primary_script_label": "латиница",
        "life_path": {"value": 7},
        "birthday_number": {"value": 8},
        "personal_year": {"value": 3, "year": 2026},
        "names": {
            "latin": {
                "writing": "Mark",
                "script_label": "латиница",
                "expression": {"label": "7"},
                "soul_urge": {"label": "9"},
                "personality": {"label": "8"},
            }
        },
    },
    "astrology": {
        "planets": [
            {"body": "sun", "sign": "taurus", "formatted": "Телец 26°"},
            {"body": "moon", "sign": "scorpio", "formatted": "Скорпион 4°"},
        ],
        "angles": {"ascendant": {"formatted": "Весы 12°"}},
        "houses": {"system": "placidus"},
        "aspects": [{"a": "sun", "b": "moon", "aspect_name": "Оппозиция", "orb": 1.2}],
    },
    "design": {
        "type": "generator",
        "authority": "sacral",
        "profile": "1/3",
        "definition": "single",
        "centers": {"head": "open", "sacral": "defined"},
        "channels": ["34-57"],
    },
}


def _key() -> str:
    return Fernet.generate_key().decode("ascii")


class PortraitLibraryTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.path = Path(self.tempdir.name) / "library.sqlite3"
        self.library = PortraitLibrary(self.path, _key())

    def tearDown(self) -> None:
        self.tempdir.cleanup()

    def test_payload_is_encrypted_at_rest_and_listed(self) -> None:
        summary = self.library.save("user-a", PORTRAIT)
        self.assertEqual(summary.name, "Марк")
        self.assertEqual(summary.life_path, 7)
        self.assertEqual(summary.design_type, "generator")
        self.assertEqual(summary.sun_sign, "taurus")
        self.assertIn("Марк", summary.title)
        raw = self.path.read_bytes()
        self.assertNotIn("Спокойная настойчивость".encode(), raw)
        self.assertNotIn("Марк".encode(), raw)
        restored = self.library.get("user-a", summary.id)
        self.assertEqual(restored, PORTRAIT)
        self.assertEqual([item.id for item in self.library.list("user-a")], [summary.id])

    def test_each_summary_keeps_its_own_birth_date_for_unlimited_accounts(self) -> None:
        first = self.library.save(
            "user-a", {**PORTRAIT, "subject": {"birth_date": "2001-02-03"}}, allow_multiple=True
        )
        second = self.library.save(
            "user-a", {**PORTRAIT, "subject": {"birth_date": "1995-11-20"}}, allow_multiple=True
        )
        by_id = {item.id: item.birth_date for item in self.library.list("user-a")}
        self.assertEqual(by_id[first.id], "2001-02-03")
        self.assertEqual(by_id[second.id], "1995-11-20")

    def test_one_portrait_limit_and_in_place_recalculation(self) -> None:
        first = self.library.save("user-a", PORTRAIT)
        with self.assertRaises(PortraitLimitError):
            self.library.save("user-a", {**PORTRAIT, "subject": {"birth_date": "2001-02-03"}})

        numerology = {**PORTRAIT["numerology"], "primary_writing": "Марк №2"}
        updated_payload = {**PORTRAIT, "numerology": numerology}
        updated = self.library.replace("user-a", first.id, updated_payload)
        self.assertIsNotNone(updated)
        assert updated is not None
        self.assertEqual(updated.id, first.id)
        self.assertEqual(updated.created_at, first.created_at)
        self.assertEqual([item.id for item in self.library.list("user-a")], [first.id])
        self.assertEqual(self.library.get("user-a", first.id), updated_payload)
        self.assertIsNone(self.library.replace("user-b", first.id, PORTRAIT))

    def test_other_accounts_cannot_read_or_delete(self) -> None:
        summary = self.library.save("user-a", PORTRAIT)
        self.assertIsNone(self.library.get("user-b", summary.id))
        self.assertFalse(self.library.delete("user-b", summary.id))
        self.assertEqual(self.library.count("user-b"), 0)
        self.assertTrue(self.library.delete("user-a", summary.id))
        self.assertEqual(self.library.count("user-a"), 0)

    def test_invalid_key_is_reported(self) -> None:
        with self.assertRaises(LibraryUnavailable):
            PortraitLibrary(Path(self.tempdir.name) / "other.sqlite3", "not-a-fernet-key")

    def test_oversized_payload_is_rejected(self) -> None:
        huge = {"portrait": {"intro": "x" * (600 * 1024)}}
        with self.assertRaises(ValueError):
            self.library.save("user-a", huge)


class PortraitPdfTests(unittest.TestCase):
    def test_pdf_is_generated_and_deterministic(self) -> None:
        first = build_portrait_pdf(PORTRAIT)
        second = build_portrait_pdf(PORTRAIT)
        self.assertTrue(first.startswith(b"%PDF"))
        self.assertGreater(len(first), 3000)
        self.assertAlmostEqual(len(first), len(second), delta=200)

    def test_pdf_renders_with_minimal_payload(self) -> None:
        document = build_portrait_pdf({})
        self.assertTrue(document.startswith(b"%PDF"))


class AccountLibraryApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(
            os.environ,
            {
                "HD_AUTH_DB_PATH": str(Path(self.tempdir.name) / "auth.sqlite3"),
                "HD_DATABASE_PATH": str(Path(self.tempdir.name) / "library.sqlite3"),
                "HD_DATA_ENCRYPTION_KEY": _key(),
                "HD_ENV": "development",
                "HD_PUBLIC_ORIGIN": "",
                "HD_YANDEX_CLIENT_ID": "",
                "HD_YANDEX_CLIENT_SECRET": "",
                "HD_TELEGRAM_BOT_TOKEN": "",
                "HD_TELEGRAM_BOT_USERNAME": "",
            },
        )
        self.env.start()
        reset_auth_store_for_tests()
        self.app = create_app()
        self.auth = AuthStore(Path(self.tempdir.name) / "auth.sqlite3")
        self.alice = self.auth.ensure_user("alice@example.com", "Tpmndf123")
        self.bob = self.auth.ensure_user("bob@example.com", "Tpmndf123")
        self.alice_session = self.auth.create_session(self.alice.id)
        self.bob_session = self.auth.create_session(self.bob.id)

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

    def test_library_requires_login(self) -> None:
        async def flow() -> None:
            async with self.client() as client:
                self.assertEqual((await client.get("/me")).status_code, 401)
                self.assertEqual((await client.get("/me/portraits")).status_code, 401)

        asyncio.run(flow())

    def test_tarot_ai_requires_extended_plan(self) -> None:
        context = {
            "topic": "Свой вопрос",
            "question": "",
            "spread": "day",
            "cards": [
                {
                    "position": "Ситуация",
                    "name": "Маг",
                    "orientation": "upright",
                    "meaning": "инициатива",
                }
            ],
        }
        reading = {
            "lead": "Карта задаёт точку входа.",
            "cards": [{"position": "Ситуация", "text": "Наблюдение."}],
            "connections": "Связей нет.",
            "tension": "Напряжение не обозначено.",
            "questions": ["Что откликается?"],
            "practice": "Заметить один шаг.",
        }

        async def flow() -> None:
            with mock.patch("hd_api.ai.fetch_tarot_reading", return_value=reading) as provider:
                async with self.client(self.alice_session) as client:
                    response = await client.post("/tarot/reading", json={"context": context})
                self.assertEqual(response.status_code, 403)
                self.assertEqual(provider.call_count, 0)

            self.auth.set_role(self.bob.id, ROLE_FREE_UNLIMITED)
            with mock.patch("hd_api.ai.fetch_tarot_reading", return_value=reading) as provider:
                async with self.client(self.bob_session) as client:
                    response = await client.post("/tarot/reading", json={"context": context})
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json(), {"reading": reading})
                self.assertEqual(provider.call_count, 1)

        asyncio.run(flow())

    def test_free_plan_keeps_only_public_parts_of_portrait(self) -> None:
        payload = {
            **PORTRAIT,
            "reading": {"sections": [{"id": "type", "title": "Тип"}]},
            "subject": {"birth_date": "1995-03-07"},
        }

        async def flow() -> None:
            async with self.client(self.alice_session) as client:
                saved = await client.post(
                    "/me/portraits",
                    json={"portrait": payload, "consent": True, "consent_version": "1"},
                )
                self.assertEqual(saved.status_code, 201, saved.text)
                portrait_id = saved.json()["portrait"]["id"]
                full = await client.get(f"/me/portraits/{portrait_id}")
                self.assertEqual(full.status_code, 200, full.text)
                body = full.json()
                self.assertEqual(body["order"]["plan"], "free")
                self.assertEqual(body["numerology"]["life_path"]["value"], 7)
                self.assertEqual(body["subject"]["birth_date"], "1995-03-07")
                for key in ("reading", "ai_summary"):
                    self.assertNotIn(key, body)
                for key in ("details", "themes", "numerology_reading", "natal_reading"):
                    self.assertNotIn(key, body["portrait"])

        asyncio.run(flow())

    def test_ai_summary_requires_saved_full_portrait(self) -> None:
        privileged = self.auth.ensure_user("markazhusin@gmail.com", "Tpmndf123")
        session = self.auth.create_session(privileged.id)
        payload = {
            **PORTRAIT,
            "reading": {"sections": [{"id": "type", "title": "Тип"}]},
        }
        summary = {"lead": "Вместе", "systems": [], "synthesis": "Связь", "experiments": []}

        async def flow() -> None:
            async with self.client() as guest:
                denied = await guest.post("/portraits/ai-summary", json={"portrait_id": "any"})
                self.assertEqual(denied.status_code, 401)

            async with self.client(self.alice_session) as client:
                free = await client.post(
                    "/me/portraits",
                    json={"portrait": payload, "consent": True, "consent_version": "1"},
                )
                self.assertEqual(free.status_code, 201, free.text)
                free_id = free.json()["portrait"]["id"]
                blocked = await client.post(
                    "/portraits/ai-summary", json={"portrait_id": free_id}
                )
                self.assertEqual(blocked.status_code, 403)

            async with self.client(session) as client:
                saved = await client.post(
                    "/me/portraits",
                    json={"portrait": payload, "consent": True, "consent_version": "1"},
                )
                self.assertEqual(saved.status_code, 201, saved.text)
                portrait_id = saved.json()["portrait"]["id"]
                with mock.patch.object(
                    ai_module, "fetch_ai_summary", return_value=summary
                ) as fetch:
                    first = await client.post(
                        "/portraits/ai-summary", json={"portrait_id": portrait_id}
                    )
                    second = await client.post(
                        "/portraits/ai-summary", json={"portrait_id": portrait_id}
                    )
                self.assertEqual(first.status_code, 200, first.text)
                self.assertEqual(second.status_code, 200, second.text)
                self.assertEqual(first.json()["summary"], summary)
                self.assertEqual(second.json()["summary"], summary)
                # The conclusion is now saved with the portrait, so a second
                # open reuses it without another provider call.
                self.assertEqual(fetch.call_count, 1)
                context = fetch.call_args_list[0].args[0]
                self.assertEqual(context["level"], "extended")
                self.assertNotIn("subject", context)
                full = await client.get(f"/me/portraits/{portrait_id}")
                self.assertEqual(full.status_code, 200, full.text)
                self.assertEqual(full.json()["ai_summary"], summary)

        asyncio.run(flow())

    def test_saved_ai_summary_survives_unchanged_save_but_not_changed_data(self) -> None:
        privileged = self.auth.ensure_user("markazhusin@gmail.com", "Tpmndf123")
        session = self.auth.create_session(privileged.id)
        payload = {
            **PORTRAIT,
            "reading": {"sections": [{"id": "type", "title": "Тип"}]},
        }
        summary = {
            "lead": "Вместе",
            "systems": [],
            "synthesis": "Связь",
            "experiments": ["Шаг"],
        }

        async def flow() -> None:
            async with self.client(session) as client:
                saved = await client.post(
                    "/me/portraits",
                    json={"portrait": payload, "consent": True, "consent_version": "1"},
                )
                self.assertEqual(saved.status_code, 201, saved.text)
                portrait_id = saved.json()["portrait"]["id"]

                with mock.patch.object(
                    ai_module, "fetch_ai_summary", return_value=summary
                ) as fetch:
                    generated = await client.post(
                        "/portraits/ai-summary", json={"portrait_id": portrait_id}
                    )
                    self.assertEqual(generated.status_code, 200, generated.text)
                    await client.post(
                        "/me/portraits",
                        json={
                            "portrait": payload,
                            "consent": True,
                            "consent_version": "1",
                            "replace_id": portrait_id,
                        },
                    )
                    reused = await client.post(
                        "/portraits/ai-summary", json={"portrait_id": portrait_id}
                    )
                self.assertEqual(fetch.call_count, 1)
                self.assertEqual(reused.json()["summary"], summary)
                full = await client.get(f"/me/portraits/{portrait_id}")
                self.assertEqual(full.json()["ai_summary"], summary)

                changed = {
                    **payload,
                    "portrait": {
                        **payload["portrait"],
                        "sections": [
                            {
                                "id": "essence",
                                "title": "Суть",
                                "claims": [{"text": "Совершенно другая формулировка."}],
                            }
                        ],
                    },
                }
                await client.post(
                    "/me/portraits",
                    json={
                        "portrait": changed,
                        "consent": True,
                        "consent_version": "1",
                        "replace_id": portrait_id,
                    },
                )
                stale = await client.get(f"/me/portraits/{portrait_id}")
                self.assertNotIn("ai_summary", stale.json())

                with mock.patch.object(
                    ai_module, "fetch_ai_summary", return_value=summary
                ) as fetch:
                    regenerated = await client.post(
                        "/portraits/ai-summary", json={"portrait_id": portrait_id}
                    )
                self.assertEqual(fetch.call_count, 1)
                self.assertEqual(regenerated.json()["summary"], summary)
                full = await client.get(f"/me/portraits/{portrait_id}")
                self.assertEqual(full.json()["ai_summary"], summary)

        asyncio.run(flow())

    def test_privileged_account_keeps_full_narrative(self) -> None:
        privileged = self.auth.ensure_user("markazhusin@gmail.com", "Tpmndf123")
        session = self.auth.create_session(privileged.id)
        payload = {
            **PORTRAIT,
            "reading": {"sections": [{"id": "type", "title": "Тип"}]},
        }

        async def flow() -> None:
            async with self.client(session) as client:
                saved = await client.post(
                    "/me/portraits",
                    json={"portrait": payload, "consent": True, "consent_version": "1"},
                )
                self.assertEqual(saved.status_code, 201, saved.text)
                portrait_id = saved.json()["portrait"]["id"]
                full = await client.get(f"/me/portraits/{portrait_id}")
                self.assertEqual(full.status_code, 200, full.text)
                body = full.json()
                self.assertEqual(body["order"]["plan"], "extended")
                self.assertEqual(body["reading"]["sections"][0]["id"], "type")

        asyncio.run(flow())

    def test_pdf_uses_cached_ai_summary_without_a_provider_call(self) -> None:
        privileged = self.auth.ensure_user("markazhusin@gmail.com", "Tpmndf123")
        session = self.auth.create_session(privileged.id)
        payload = {
            **PORTRAIT,
            "reading": {"sections": [{"id": "type", "title": "Тип"}]},
        }
        summary = {
            "lead": "Вместе",
            "systems": [],
            "synthesis": "Связь",
            "experiments": ["Шаг"],
        }

        async def flow() -> None:
            async with self.client(session) as client:
                saved = await client.post(
                    "/me/portraits",
                    json={"portrait": payload, "consent": True, "consent_version": "1"},
                )
                self.assertEqual(saved.status_code, 201, saved.text)
                portrait_id = saved.json()["portrait"]["id"]
                with mock.patch.object(
                    ai_module, "cached_ai_summary", return_value=summary
                ) as cached, mock.patch(
                    "hd_api.pdf.build_portrait_pdf", return_value=b"%PDF"
                ) as render:
                    response = await client.get(f"/me/portraits/{portrait_id}/pdf")
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(cached.call_count, 1)
                self.assertEqual(render.call_count, 1)
                exported = render.call_args.args[0]
                self.assertEqual(exported["ai_summary"], summary)
                self.assertEqual(exported["order"]["plan"], "extended")

        asyncio.run(flow())

    def test_save_list_pdf_and_delete_are_scoped_to_the_owner(self) -> None:
        async def flow() -> None:
            async with self.client(self.alice_session) as client:
                me = await client.get("/me")
                self.assertEqual(me.status_code, 200, me.text)
                self.assertEqual(me.json()["portraits"], 0)
                self.assertTrue(me.json()["storage_ready"])

                missing_consent = await client.post(
                    "/me/portraits",
                    json={"portrait": PORTRAIT, "consent": False, "consent_version": "1"},
                )
                self.assertEqual(missing_consent.status_code, 400)

                saved = await client.post(
                    "/me/portraits",
                    json={"portrait": PORTRAIT, "consent": True, "consent_version": "1"},
                )
                self.assertEqual(saved.status_code, 201, saved.text)
                portrait_id = saved.json()["portrait"]["id"]
                self.assertEqual(saved.json()["portrait"]["name"], "Марк")

                listed = await client.get("/me/portraits")
                self.assertEqual(len(listed.json()["items"]), 1)

                full = await client.get(f"/me/portraits/{portrait_id}")
                self.assertEqual(full.status_code, 200)
                self.assertEqual(full.json()["numerology"]["life_path"]["value"], 7)

                pdf = await client.get(f"/me/portraits/{portrait_id}/pdf")
                self.assertEqual(pdf.status_code, 200, pdf.text)
                self.assertEqual(pdf.headers["content-type"], "application/pdf")
                self.assertTrue(pdf.content.startswith(b"%PDF"))
                self.assertIn("attachment", pdf.headers["content-disposition"])

                export = await client.get("/me/export")
                self.assertEqual(export.status_code, 200)
                self.assertEqual(len(export.json()["portraits"]), 1)

            async with self.client(self.bob_session) as other:
                self.assertEqual((await other.get(f"/me/portraits/{portrait_id}")).status_code, 404)
                self.assertEqual(
                    (await other.get(f"/me/portraits/{portrait_id}/pdf")).status_code, 404
                )
                self.assertEqual((await other.get("/me/portraits")).json()["items"], [])
                removed = await other.delete(f"/me/portraits/{portrait_id}")
                self.assertEqual(removed.status_code, 404)

            async with self.client(self.alice_session) as client:
                deleted = await client.delete(f"/me/portraits/{portrait_id}")
                self.assertEqual(deleted.status_code, 204)
                self.assertEqual((await client.get("/me/portraits")).json()["items"], [])

        asyncio.run(flow())

    def test_account_deletion_removes_sessions_and_portraits(self) -> None:
        async def flow() -> None:
            async with self.client(self.alice_session) as client:
                await client.post(
                    "/me/portraits",
                    json={"portrait": PORTRAIT, "consent": True, "consent_version": "1"},
                )
                deleted = await client.delete("/me")
                self.assertEqual(deleted.status_code, 204)
                self.assertEqual((await client.get("/me")).status_code, 401)
            self.assertIsNone(self.auth.user_for_session(self.alice_session))
            self.assertIsNone(self.auth.authenticate("alice@example.com", "Tpmndf123"))

        asyncio.run(flow())

    def test_providers_report_configured_methods(self) -> None:
        async def flow() -> None:
            async with self.client() as client:
                response = await client.get("/auth/providers")
                self.assertEqual(response.status_code, 200)
                body = response.json()
                self.assertTrue(body["email"])
                self.assertFalse(body["yandex"])
                self.assertFalse(body["telegram"])
                start = await client.get("/auth/oauth/yandex/start", follow_redirects=False)
                self.assertEqual(start.status_code, 503)

        asyncio.run(flow())


if __name__ == "__main__":
    unittest.main()
