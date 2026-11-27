from __future__ import annotations

import asyncio
import hashlib
import hmac
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

import httpx

from hd_api.app import create_app
from hd_api.auth import reset_auth_store_for_tests
from hd_api.oauth import (
    OAuthError,
    build_authorize_url,
    provider_status,
    sign_state,
    telegram_check_hash,
    telegram_identity,
    verify_state,
)

BOT_TOKEN = "123456:test-token"


def _telegram_payload(bot_token: str = BOT_TOKEN, **extra: str) -> dict[str, str]:
    data = {
        "id": "777000",
        "first_name": "Марк",
        "username": "mark",
        "auth_date": str(int(time.time())),
        **extra,
    }
    check = "\n".join(f"{key}={data[key]}" for key in sorted(data))
    secret = hashlib.sha256(bot_token.encode()).digest()
    data["hash"] = hmac.new(secret, check.encode(), hashlib.sha256).hexdigest()
    return data


class OAuthStateTests(unittest.TestCase):
    def test_state_round_trip_and_tampering(self) -> None:
        state = sign_state("secret-key", "nonce-value")
        self.assertEqual(verify_state("secret-key", state), "nonce-value")
        with self.assertRaises(OAuthError):
            verify_state("other-key", state)
        forged = state[:-2] + ("aa" if not state.endswith("aa") else "bb")
        with self.assertRaises(OAuthError):
            verify_state("secret-key", forged)

    def test_expired_state_is_rejected(self) -> None:
        state = sign_state("secret-key", "nonce", now=time.time() - 5000)
        with self.assertRaises(OAuthError):
            verify_state("secret-key", state)

    def test_providers_are_unavailable_without_credentials(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=False):
            for name in (
                "HD_YANDEX_CLIENT_ID",
                "HD_YANDEX_CLIENT_SECRET",
                "HD_VK_CLIENT_ID",
                "HD_VK_CLIENT_SECRET",
                "HD_TELEGRAM_BOT_TOKEN",
                "HD_TELEGRAM_BOT_USERNAME",
            ):
                os.environ.pop(name, None)
            status = provider_status()
            self.assertFalse(status["yandex"])
            self.assertFalse(status["vk"])
            self.assertFalse(status["telegram"])
            with self.assertRaises(OAuthError):
                build_authorize_url("yandex", "http://localhost/callback")


class TelegramTests(unittest.TestCase):
    def test_hash_is_verified(self) -> None:
        payload = _telegram_payload()
        self.assertTrue(telegram_check_hash(BOT_TOKEN, payload))
        self.assertFalse(telegram_check_hash("other:token", payload))
        self.assertFalse(telegram_check_hash(BOT_TOKEN, {**payload, "id": "1"}))

    def test_identity_uses_placeholder_email_and_checks_age(self) -> None:
        with mock.patch.dict(os.environ, {"HD_TELEGRAM_BOT_TOKEN": BOT_TOKEN}):
            email, name = telegram_identity(_telegram_payload())
            self.assertEqual(email, "telegram_777000@users.forma.local")
            self.assertEqual(name, "Марк")
            old = _telegram_payload(auth_date=str(int(time.time()) - 90_000))
            with self.assertRaises(OAuthError):
                telegram_identity(old)


class TelegramLoginApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(
            os.environ,
            {
                "HD_AUTH_DB_PATH": str(Path(self.tempdir.name) / "auth.sqlite3"),
                "HD_DATA_ENCRYPTION_KEY": "x" * 43 + "=",
                "HD_TELEGRAM_BOT_TOKEN": BOT_TOKEN,
                "HD_TELEGRAM_BOT_USERNAME": "forma_bot",
            },
        )
        self.env.start()
        reset_auth_store_for_tests()
        self.app = create_app()

    def tearDown(self) -> None:
        reset_auth_store_for_tests()
        self.env.stop()
        self.tempdir.cleanup()

    def test_valid_widget_signature_opens_a_session(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                response = await client.post("/auth/telegram", json=_telegram_payload())
                self.assertEqual(response.status_code, 200, response.text)
                self.assertIn("forma_session=", response.headers["set-cookie"])
                me = await client.get("/me")
                self.assertEqual(me.status_code, 200, me.text)
                self.assertIn("telegram_", me.json()["user"]["email"])

                forged = _telegram_payload()
                forged["id"] = "1"
                bad = await client.post("/auth/telegram", json=forged)
                self.assertEqual(bad.status_code, 401)

        asyncio.run(flow())

    def test_widget_redirect_returns_to_the_app(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app),
                base_url="http://test",
                follow_redirects=False,
            ) as client:
                response = await client.get("/auth/telegram", params=_telegram_payload())
                self.assertEqual(response.status_code, 303, response.text)
                self.assertIn("forma_session=", response.headers["set-cookie"])
                self.assertEqual(response.headers["location"], "http://localhost:5173/#/kabinet")

        with mock.patch.dict(os.environ, {"HD_PUBLIC_ORIGIN": "http://localhost:5173"}):
            asyncio.run(flow())

    def test_oauth_start_redirects_when_configured(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                start = await client.get("/auth/oauth/yandex/start", follow_redirects=False)
                self.assertEqual(start.status_code, 302, start.text)
                location = start.headers["location"]
                self.assertTrue(location.startswith("https://oauth.yandex.ru/authorize?"))
                self.assertIn("state=", location)
                self.assertIn("redirect_uri=http%3A%2F%2Flocalhost%3A5173", location)

        with mock.patch.dict(
            os.environ,
            {
                "HD_PUBLIC_ORIGIN": "http://localhost:5173",
                "HD_YANDEX_CLIENT_ID": "client-id",
                "HD_YANDEX_CLIENT_SECRET": "client-secret",
            },
        ):
            asyncio.run(flow())


if __name__ == "__main__":
    unittest.main()
