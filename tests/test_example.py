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
from hd_api.auth import AuthStore, reset_auth_store_for_tests
from hd_api.library import get_library

PORTRAIT: dict[str, object] = {
    "portrait": {"level": "full", "intro": "Портрет собран из трёх систем.", "sections": []},
    "subject": {"name": "Марк"},
    "order": {"plan": "full"},
}


class ExamplePortraitApiTests(unittest.TestCase):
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
        self.owner = self.auth.ensure_user("owner@example.com", "Tpmndf123")
        self.other = self.auth.ensure_user("other@example.com", "Tpmndf123")

    def tearDown(self) -> None:
        reset_auth_store_for_tests()
        self.env.stop()
        self.tempdir.cleanup()

    def get(self, email: str, path: str = "/example/portrait") -> httpx.Response:
        async def flow() -> httpx.Response:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                return await client.get(path)

        with mock.patch.dict(os.environ, {"HD_EXAMPLE_EMAIL": email}):
            return asyncio.run(flow())

    def test_example_opens_without_a_session(self) -> None:
        get_library().save(self.owner.id, PORTRAIT)
        response = self.get("owner@example.com")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["subject"]["name"], "Марк")
        self.assertEqual(response.headers["cache-control"], "public, max-age=60")

    def test_example_never_opens_another_account(self) -> None:
        get_library().save(self.owner.id, PORTRAIT)
        response = self.get("other@example.com")
        self.assertEqual(response.status_code, 404)

    def test_example_without_configured_account(self) -> None:
        get_library().save(self.owner.id, PORTRAIT)
        self.assertEqual(self.get("nobody@example.com").status_code, 404)
