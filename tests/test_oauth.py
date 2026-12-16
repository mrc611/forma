from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import os
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock
from urllib.parse import parse_qs, urlparse

import httpx

from hd_api.app import create_app
from hd_api.auth import get_auth_store, reset_auth_store_for_tests
from hd_api.oauth import (
    OAuthError,
    build_authorize_url,
    oauth_redirect_uri,
    provider_status,
    sign_state,
    telegram_check_hash,
    telegram_identity,
    verify_state,
    vk_code_verifier,
    widget_config,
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


class OAuthRedirectUriTests(unittest.TestCase):
    def test_registered_callbacks_are_used_without_override(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("HD_YANDEX_REDIRECT_URI", None)
            os.environ.pop("HD_VK_REDIRECT_URI", None)
            self.assertEqual(oauth_redirect_uri("yandex", "https://611.su/"), "https://611.su/")
            self.assertEqual(oauth_redirect_uri("vk", "https://611.su/"), "https://611.su")
            self.assertEqual(
                oauth_redirect_uri("other", "https://611.su"),
                "https://611.su/auth/oauth/other/callback",
            )

    def test_explicit_override_wins(self) -> None:
        with mock.patch.dict(os.environ, {"HD_YANDEX_REDIRECT_URI": "https://611.su/cb"}):
            self.assertEqual(oauth_redirect_uri("yandex", "https://611.su"), "https://611.su/cb")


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
            subject, email, name = telegram_identity(_telegram_payload())
            self.assertEqual(subject, "777000")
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
                self.assertEqual(response.headers["location"], "http://localhost:5173/kabinet")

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
                self.assertIn("redirect_uri=http%3A%2F%2Flocalhost%3A5173%2F", location)

        with mock.patch.dict(
            os.environ,
            {
                "HD_PUBLIC_ORIGIN": "http://localhost:5173",
                "HD_YANDEX_CLIENT_ID": "client-id",
                "HD_YANDEX_CLIENT_SECRET": "client-secret",
            },
        ):
            asyncio.run(flow())


def _pkce_challenge(verifier: str) -> str:
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return base64.urlsafe_b64encode(digest).decode("ascii").rstrip("=")


class VkWidgetConfigTests(unittest.TestCase):
    def test_config_uses_signed_state_and_matching_pkce(self) -> None:
        with mock.patch.dict(
            os.environ,
            {"HD_OAUTH_STATE_SECRET": "state-secret", "HD_VK_CLIENT_ID": "54927846"},
            clear=False,
        ):
            config = widget_config("vk", "https://611.su")
            verifier = vk_code_verifier(config["state"])
            nonce = config["state"].split(".")[0]
            self.assertEqual(verify_state("state-secret", config["state"]), nonce)
        self.assertEqual(config["app"], 54927846)
        self.assertEqual(config["redirect_uri"], "https://611.su")
        self.assertEqual(config["code_challenge"], _pkce_challenge(verifier))
        self.assertEqual(config["scope"], "email")

    def test_widget_is_unavailable_without_credentials(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=False):
            os.environ.pop("HD_VK_CLIENT_ID", None)
            with self.assertRaises(OAuthError):
                widget_config("vk", "https://611.su")
            with self.assertRaises(OAuthError):
                widget_config("yandex", "https://611.su")


class VkWidgetApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tempdir = tempfile.TemporaryDirectory()
        self.env = mock.patch.dict(
            os.environ,
            {
                "HD_AUTH_DB_PATH": str(Path(self.tempdir.name) / "auth.sqlite3"),
                "HD_DATA_ENCRYPTION_KEY": "x" * 43 + "=",
                "HD_PUBLIC_ORIGIN": "https://611.su",
                "HD_VK_CLIENT_ID": "54927846",
            },
        )
        self.env.start()
        reset_auth_store_for_tests()
        self.app = create_app()

    def tearDown(self) -> None:
        reset_auth_store_for_tests()
        self.env.stop()
        self.tempdir.cleanup()

    def test_widget_endpoint_returns_sdk_config(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                response = await client.get("/auth/oauth/vk/widget")
                self.assertEqual(response.status_code, 200, response.text)
                payload = response.json()
                self.assertEqual(payload["app"], 54927846)
                self.assertEqual(payload["redirect_uri"], "https://611.su")
                self.assertIn("code_challenge", payload)
                self.assertIn("state", payload)

        asyncio.run(flow())

    def test_exchange_finishes_vk_login(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                config = (await client.get("/auth/oauth/vk/widget")).json()
                with (
                    mock.patch(
                        "hd_api.oauth.exchange_code", return_value="access-token"
                    ) as exchange,
                    mock.patch(
                        "hd_api.oauth.fetch_identity",
                        return_value=("42", "vk_42@users.forma.local", "Марк"),
                    ),
                ):
                    response = await client.post(
                        "/auth/oauth/vk/exchange",
                        json={
                            "code": "auth-code",
                            "state": config["state"],
                            "device_id": "device-1",
                        },
                    )
                self.assertEqual(response.status_code, 200, response.text)
                self.assertIn("forma_session=", response.headers["set-cookie"])
                self.assertEqual(response.json()["user"]["email"], "vk_42@users.forma.local")
                exchange.assert_called_once_with(
                    "vk",
                    "auth-code",
                    "https://611.su",
                    device_id="device-1",
                    state=config["state"],
                )

                me = await client.get("/me")
                self.assertEqual(me.status_code, 200, me.text)

        asyncio.run(flow())

    def test_exchange_rejects_foreign_state(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                response = await client.post(
                    "/auth/oauth/vk/exchange",
                    json={
                        "code": "auth-code",
                        "state": sign_state("other", "nonce"),
                        "device_id": "d",
                    },
                )
                self.assertEqual(response.status_code, 401, response.text)

        asyncio.run(flow())

    def test_link_flow_keeps_session_and_signs_in_by_subject(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                created = await client.post(
                    "/auth/register",
                    json={
                        "email": "owner@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                    },
                )
                user_id = created.json()["user"]["id"]
                start = await client.get("/auth/oauth/vk/start?link=1", follow_redirects=False)
                self.assertEqual(start.status_code, 302, start.text)
                state = parse_qs(urlparse(start.headers["location"]).query)["state"][0]

                with (
                    mock.patch("hd_api.oauth.exchange_code", return_value="access-token"),
                    mock.patch(
                        "hd_api.oauth.fetch_identity",
                        return_value=("42", "shared@example.com", "Марк"),
                    ),
                ):
                    linked = await client.post(
                        "/auth/oauth/vk/exchange",
                        json={"code": "auth-code", "state": state, "device_id": ""},
                    )
                self.assertEqual(linked.status_code, 200, linked.text)
                self.assertNotIn("set-cookie", linked.headers)
                self.assertEqual(linked.json()["user"]["id"], user_id)
                self.assertIn("vk", linked.json()["user"]["linked_providers"])

            config = widget_config("vk", "https://611.su")
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                with (
                    mock.patch("hd_api.oauth.exchange_code", return_value="access-token"),
                    mock.patch(
                        "hd_api.oauth.fetch_identity",
                        return_value=("42", "other@example.com", "Марк"),
                    ),
                ):
                    signed_in = await client.post(
                        "/auth/oauth/vk/exchange",
                        json={
                            "code": "auth-code",
                            "state": config["state"],
                            "device_id": "device-2",
                        },
                    )
                self.assertEqual(signed_in.status_code, 200, signed_in.text)
                self.assertIn("forma_session=", signed_in.headers["set-cookie"])
                self.assertEqual(signed_in.json()["user"]["id"], user_id)

        asyncio.run(flow())

    def test_anonymous_oauth_does_not_merge_by_email(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                created = await client.post(
                    "/auth/register",
                    json={
                        "email": "shared@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                    },
                )
                user_id = created.json()["user"]["id"]
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                config = widget_config("vk", "https://611.su")
                with (
                    mock.patch("hd_api.oauth.exchange_code", return_value="access-token"),
                    mock.patch(
                        "hd_api.oauth.fetch_identity",
                        return_value=("99", "shared@example.com", "Марк"),
                    ),
                ):
                    response = await client.post(
                        "/auth/oauth/vk/exchange",
                        json={
                            "code": "auth-code",
                            "state": config["state"],
                            "device_id": "device-3",
                        },
                    )
                self.assertEqual(response.status_code, 409, response.text)
                self.assertIn("Войдите", response.json()["detail"])
            self.assertEqual(get_auth_store().get_user_by_id(user_id).email, "shared@example.com")  # type: ignore[union-attr]

        asyncio.run(flow())

    def test_link_state_requires_the_original_session(self) -> None:
        async def flow() -> None:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                await client.post(
                    "/auth/register",
                    json={
                        "email": "owner@example.com",
                        "password": "Tpmndf123",
                        "age_18_confirmed": True,
                        "personal_data_consent": True,
                    },
                )
                start = await client.get("/auth/oauth/vk/start?link=1", follow_redirects=False)
                state = parse_qs(urlparse(start.headers["location"]).query)["state"][0]
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://test"
            ) as client:
                response = await client.post(
                    "/auth/oauth/vk/exchange",
                    json={"code": "auth-code", "state": state, "device_id": ""},
                )
            self.assertEqual(response.status_code, 401, response.text)

        asyncio.run(flow())


if __name__ == "__main__":
    unittest.main()
