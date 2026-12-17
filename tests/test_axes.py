from __future__ import annotations

import asyncio
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

import httpx
from cryptography.fernet import Fernet

from hd_api.app import create_app
from hd_api.assessments import get_assessment_store
from hd_api.auth import AuthStore, reset_auth_store_for_tests
from hd_api.axes import AxesUnavailable
from hd_api.board import get_board_store
from hd_api.library import get_library

PORTRAIT = {
    "portrait": {
        "themes": [
            {
                "blocks": [
                    {"key": "sun.a", "system": "astrology", "tags": ["структура"]},
                    {"key": "gate.a", "system": "design", "tags": ["организация"]},
                ]
            }
        ]
    }
}


class AxesApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(
            os.environ,
            {
                "HD_AUTH_DB_PATH": str(Path(self.tempdir.name) / "auth.sqlite3"),
                "HD_SESSION_DAYS": "30",
                "HD_DATABASE_PATH": str(Path(self.tempdir.name) / "library.sqlite3"),
                "HD_DATA_ENCRYPTION_KEY": Fernet.generate_key().decode("ascii"),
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

    def test_axes_requires_login(self) -> None:
        async def flow() -> None:
            async with self.client() as client:
                response = await client.get("/me/axes")
                self.assertEqual(response.status_code, 401)

        asyncio.run(flow())

    def test_axes_passes_only_current_user_data_to_core(self) -> None:
        answers = {"con_1": 5, "con_2": 4, "con_3": 1, "con_4": 2}
        get_assessment_store().record(self.alice.id, "big_five_ocean", answers)
        library = get_library()
        summary = library.save(self.alice.id, PORTRAIT)
        get_board_store().create(
            self.alice.id,
            {
                "kind": "hypothesis",
                "title": "Проверить структуру",
                "axis": "structure",
                "pole": "a",
                "outcome": "confirmed",
            },
        )
        # Bob's data must never leak into Alice's payload.
        get_assessment_store().record(self.bob.id, "big_five_ocean", {"ext_1": 1})
        get_board_store().create(
            self.bob.id,
            {
                "kind": "hypothesis",
                "title": "Чужое любопытство",
                "axis": "curiosity",
                "pole": "a",
                "outcome": "confirmed",
            },
        )

        async def flow() -> None:
            with mock.patch("hd_api.axes.evaluate") as evaluate:
                evaluate.return_value = {"version": "1.0.0", "axes": [], "notes": []}
                async with self.client(self.alice_session) as client:
                    response = await client.get("/me/axes")
                self.assertEqual(response.status_code, 200, response.text)
                payload = evaluate.call_args.args[0]
                self.assertEqual(payload["test"], {"answers": answers})
                self.assertEqual(payload["portrait"], library.get(self.alice.id, summary.id))
                self.assertEqual(
                    payload["cards"],
                    [
                        {
                            "kind": "hypothesis",
                            "axis": "structure",
                            "pole": "a",
                            "outcome": "confirmed",
                        }
                    ],
                )
                body = response.json()
                self.assertEqual(
                    body["sources"],
                    {"test": "ok", "portrait": "ok", "experience": "ok"},
                )

        asyncio.run(flow())

    def test_axes_without_data_sends_none_and_empty_cards(self) -> None:
        async def flow() -> None:
            with mock.patch("hd_api.axes.evaluate") as evaluate:
                evaluate.return_value = {"version": "1.0.0", "axes": [], "notes": []}
                async with self.client(self.bob_session) as client:
                    response = await client.get("/me/axes")
                self.assertEqual(response.status_code, 200, response.text)
                payload = evaluate.call_args.args[0]
                self.assertIsNone(payload["test"])
                self.assertIsNone(payload["portrait"])
                self.assertEqual(payload["cards"], [])
                self.assertEqual(
                    response.json()["sources"],
                    {"test": "none", "portrait": "none", "experience": "ok"},
                )

        asyncio.run(flow())

    def test_axes_invalid_responses_are_not_sent(self) -> None:
        get_assessment_store().record(
            self.alice.id,
            "big_five_ocean",
            {"ext_1": "5", "ext_2": 9, "ext_3": True, "ext_4": 3.0},
        )

        async def flow() -> None:
            with mock.patch("hd_api.axes.evaluate") as evaluate:
                evaluate.return_value = {"version": "1.0.0", "axes": [], "notes": []}
                async with self.client(self.alice_session) as client:
                    response = await client.get("/me/axes")
                self.assertEqual(response.status_code, 200, response.text)
                self.assertIsNone(evaluate.call_args.args[0]["test"])
                self.assertEqual(response.json()["sources"]["test"], "invalid")

        asyncio.run(flow())

    def test_axes_core_unavailable_returns_503(self) -> None:
        async def flow() -> None:
            with mock.patch("hd_api.axes.evaluate", side_effect=AxesUnavailable("нет ядра")):
                async with self.client(self.alice_session) as client:
                    response = await client.get("/me/axes")
                self.assertEqual(response.status_code, 503)
                self.assertIn("нет ядра", response.text)

        asyncio.run(flow())

    def test_context_psychology_is_implemented(self) -> None:
        async def flow() -> None:
            async with self.client(self.alice_session) as client:
                response = await client.get("/me/context")
                self.assertEqual(response.status_code, 200, response.text)
                psychology = response.json()["psychology"]
                self.assertTrue(psychology["implemented"])
                self.assertIn("раздельно", psychology["note"])

        asyncio.run(flow())
